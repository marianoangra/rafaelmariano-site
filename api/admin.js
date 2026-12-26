// Painel /admin do Tour Histórias Fortes. Todo dado vem do Blob PRIVADO e só sai com login
// (mesmo usuário/senha do /vida). A página /admin/index.html é só a casca, sem dado nenhum.
// GET  /api/admin              -> { tour, leads, reservas, espera }
// GET  /api/admin?login=1      -> pede o login no navegador e volta para /admin
// POST /api/admin { acao: 'lead', handle, novo?, etapa?, obs?, whatsapp?, cidade?, regiao?, nome?, gravacao?, chamadoEm? } -> cria/atualiza um lead
// POST /api/admin { acao: 'importar', leads: [...] }  -> junta uma lista sem desfazer o que foi marcado no painel
// POST /api/admin { acao: 'cancelar', pathname }      -> apaga uma reserva
import { put, list, get, del, head, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import { TOUR, ORDEM, slotsDe, json, autorizado, negar, lerCorpo, limpa } from './_tour.js';

const LEADS = 'admin/leads.json';
const ETAPAS = ['abordado', 'dm', 'respondeu', 'proposta', 'link', 'topou', 'agendou', 'gravou', 'pagou', 'perdido'];
const N = e => ETAPAS.indexOf(e);
const HANDLE = /^[a-z0-9._]{2,30}$/;
const TEXTOS = [['nome', 80], ['perfil', 200], ['seguidores', 12], ['cidade', 60], ['regiao', 40], ['rodada', 30]];

// Lê sempre da origem (sem cache): o painel grava e relê em seguida.
async function lerJson(pathname) {
  const r = await get(pathname, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return null;
  return JSON.parse(await new Response(r.stream).text());
}
// A versão vem do head(): o etag do get() muda quando a resposta chega comprimida e nunca bate no ifMatch.
const versao = pathname => head(pathname).then(h => h.etag, e => { if (e instanceof BlobNotFoundError) return null; throw e; });

// Telefone do Brasil vira "(11) 99999-9999"; de fora precisa do "+". Qualquer outra coisa volta vazia.
export function telefone(v) {
  const s = String(v ?? '').trim();
  let d = s.replace(/\D/g, '');
  if (s.startsWith('+') && !d.startsWith('55')) return d.length >= 8 && d.length <= 15 ? '+' + d : '';
  d = d.replace(/^0+/, '');
  if (d.length >= 12 && d.length <= 13 && d.startsWith('55')) d = d.slice(2);
  if (!/^[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(d)) return '';
  return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
}

// Lê, altera e grava; se outra gravação entrou no meio (etag mudou), relê e tenta de novo.
async function alterarLeads(mudar) {
  for (let i = 0; ; i++) {
    const etag = await versao(LEADS); // antes da leitura: se algo mudar depois disso, o ifMatch barra
    const base = etag ? await lerJson(LEADS) : { leads: [] };
    if (!base) throw new Error('Lista de leads ilegível.');
    const saida = mudar(base);
    try {
      await put(LEADS, JSON.stringify(base), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', ...(etag ? { ifMatch: etag } : {}) });
      return saida;
    } catch (e) {
      if (!(e instanceof BlobPreconditionFailedError) || i >= 3) throw e;
    }
  }
}

const novoLead = (handle, rodada) => ({ handle, nome: '', perfil: '', seguidores: '', cidade: '', regiao: '', rodada, etapa: 'abordado', whatsapp: '', fontes: [] });

export function juntar(base, lista) {
  const por = new Map(base.leads.map(l => [l.handle, l]));
  const r = { novos: 0, atualizados: 0, ignorados: 0 };
  for (const l of base.leads) l.whatsapp = telefone(l.whatsapp);
  for (const x of lista) {
    const handle = limpa(x && x.handle, 40).replace(/^@/, '').toLowerCase();
    if (!HANDLE.test(handle)) { r.ignorados++; continue; }
    let l = por.get(handle);
    const antes = l && JSON.stringify(l);
    if (!l) { l = novoLead(handle, ''); base.leads.push(l); por.set(handle, l); r.novos++; }
    for (const [k, max] of TEXTOS) if (!l[k]) l[k] = limpa(x[k], max);
    if (!l.whatsapp) l.whatsapp = telefone(x.whatsapp);
    if (ETAPAS.includes(x.etapa) && l.etapa !== 'perdido' && !l.manual && N(x.etapa) > N(l.etapa)) l.etapa = x.etapa;
    if (Array.isArray(x.fontes)) l.fontes = [...new Set([...(l.fontes || []), ...x.fontes.slice(0, 20).map(f => limpa(f, 12))])];
    if (antes && antes !== JSON.stringify(l)) r.atualizados++;
  }
  base.atualizado = new Date().toISOString();
  return r;
}

async function todos(prefix) {
  const { blobs } = await list({ prefix, limit: 1000 });
  const out = await Promise.all(blobs.map(async b => ({ pathname: b.pathname, ...(await lerJson(b.pathname)) })));
  return out.sort((a, b) => a.pathname.localeCompare(b.pathname));
}

export default async function handler(req, res) {
  try { return await atender(req, res); }
  catch (e) { console.error('admin', e); return json(res, 500, { erro: 'O servidor não conseguiu concluir (' + (e.name || 'erro') + '). Tente de novo.' }); }
}

async function atender(req, res) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json(res, 503, { erro: 'Blob não configurado.' });
  if (!autorizado(req)) return negar(res);

  if (req.method === 'GET' && req.query && req.query.login) {
    res.statusCode = 302;
    res.setHeader('Location', '/admin');
    return res.end();
  }

  if (req.method === 'GET') {
    const [base, reservas, espera] = await Promise.all([lerJson(LEADS).catch(() => null), todos('agenda/'), todos('espera/')]);
    const tour = ORDEM.map(c => ({ id: c, ...TOUR[c], slots: slotsDe(c) }));
    return json(res, 200, { tour, etapas: ETAPAS, atualizado: base && base.atualizado, leads: (base && base.leads) || [], reservas, espera });
  }

  if (req.method === 'POST') {
    let b;
    try { b = await lerCorpo(req); } catch (e) { return json(res, 400, { erro: 'Dados inválidos.' }); }

    if (b.acao === 'cancelar') {
      const p = String(b.pathname || '');
      if (!/^agenda\/[a-z0-9-]+\/[0-9-]+_\d{4}\.json$/.test(p)) return json(res, 400, { erro: 'Reserva inválida.' });
      await del(p);
      return json(res, 200, { ok: true });
    }

    if (b.acao === 'importar') {
      if (!Array.isArray(b.leads) || !b.leads.length || b.leads.length > 5000) return json(res, 400, { erro: 'O arquivo não tem uma lista de leads válida.' });
      const r = await alterarLeads(base => juntar(base, b.leads));
      return json(res, 200, { ok: true, ...r });
    }

    if (b.acao === 'lead') {
      const handle = limpa(b.handle, 40).replace(/^@/, '').toLowerCase();
      if (!HANDLE.test(handle)) return json(res, 400, { erro: 'Instagram inválido. Use só letras, números, ponto e _.' });
      if (b.etapa !== undefined && !ETAPAS.includes(b.etapa)) return json(res, 400, { erro: 'Etapa inválida.' });
      if (b.whatsapp && !telefone(b.whatsapp)) return json(res, 400, { erro: 'Telefone inválido. Use DDD + número, ou + e o código do país.' });
      if (b.gravacao && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.gravacao)) return json(res, 400, { erro: 'Dia da gravação inválido.' });
      if (b.chamadoEm && !/^\d{4}-\d{2}-\d{2}$/.test(b.chamadoEm)) return json(res, 400, { erro: 'Data inválida.' });
      const lead = await alterarLeads(base => {
        let l = base.leads.find(x => x.handle === handle);
        if (l && b.novo) return null;
        if (!l) { l = novoLead(handle, 'Manual'); base.leads.push(l); }
        if (b.etapa !== undefined) { l.etapa = b.etapa; l.manual = true; }
        for (const [k, max] of [['obs', 600], ['regiao', 40], ['cidade', 60], ['nome', 80], ['gravacao', 16], ['chamadoEm', 10]]) if (b[k] !== undefined) l[k] = limpa(b[k], max);
        if (b.whatsapp !== undefined) l.whatsapp = telefone(b.whatsapp);
        l.editadoEm = new Date().toISOString();
        return l;
      });
      if (!lead) return json(res, 409, { erro: '@' + handle + ' já está na lista. Procure em Todos.' });
      return json(res, 200, { ok: true, lead });
    }

    return json(res, 400, { erro: 'Ação desconhecida.' });
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { erro: 'Método não permitido.' });
}

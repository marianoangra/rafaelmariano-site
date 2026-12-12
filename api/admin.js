// Painel /admin do Tour Histórias Fortes. Todo dado vem do Blob PRIVADO e só sai com login
// (mesmo usuário/senha do /vida). A página /admin/index.html é só a casca, sem dado nenhum.
// GET  /api/admin              -> { tour, leads, reservas, espera }
// GET  /api/admin?login=1      -> pede o login no navegador e volta para /admin
// POST /api/admin { acao: 'lead', handle, etapa?, obs?, whatsapp?, regiao?, nome? }  -> cria/atualiza um lead
// POST /api/admin { acao: 'cancelar', pathname }                                      -> apaga uma reserva
import { put, list, get, del } from '@vercel/blob';
import { TOUR, ORDEM, slotsDe, json, autorizado, negar, lerCorpo, limpa } from './_tour.js';

const LEADS = 'admin/leads.json';
const ETAPAS = ['abordado', 'dm', 'respondeu', 'proposta', 'link', 'agendou', 'gravou', 'pagou', 'perdido'];

async function lerJson(pathname) {
  const r = await get(pathname, { access: 'private' });
  if (!r || r.statusCode !== 200) return null;
  return JSON.parse(await new Response(r.stream).text());
}

async function todos(prefix) {
  const { blobs } = await list({ prefix, limit: 1000 });
  const out = await Promise.all(blobs.map(async b => ({ pathname: b.pathname, ...(await lerJson(b.pathname)) })));
  return out.sort((a, b) => a.pathname.localeCompare(b.pathname));
}

export default async function handler(req, res) {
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

    if (b.acao === 'lead') {
      const handle = limpa(b.handle, 40).replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9._]{2,30}$/.test(handle)) return json(res, 400, { erro: 'Instagram inválido.' });
      const base = (await lerJson(LEADS).catch(() => null)) || { leads: [] };
      let l = base.leads.find(x => x.handle === handle);
      if (!l) { l = { handle, nome: '', perfil: '', seguidores: '', regiao: '', rodada: 'Manual', etapa: 'abordado', whatsapp: '', fontes: [] }; base.leads.push(l); }
      if (b.etapa !== undefined) {
        if (!ETAPAS.includes(b.etapa)) return json(res, 400, { erro: 'Etapa inválida.' });
        l.etapa = b.etapa; l.manual = true;
      }
      for (const [k, max] of [['obs', 600], ['whatsapp', 30], ['regiao', 40], ['nome', 80]]) if (b[k] !== undefined) l[k] = limpa(b[k], max);
      l.editadoEm = new Date().toISOString();
      await put(LEADS, JSON.stringify(base), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
      return json(res, 200, { ok: true, lead: l });
    }

    return json(res, 400, { erro: 'Ação desconhecida.' });
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { erro: 'Método não permitido.' });
}

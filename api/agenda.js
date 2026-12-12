// Agenda do Tour Histórias Fortes (rafaelmariano.com.br/agenda), por cidade.
// Reservas ficam no Vercel Blob PRIVADO, uma por horário: <prefixo da cidade><slot>.json,
// gravado com allowOverwrite:false => o mesmo horário não é reservado duas vezes.
// Cidades ainda fechadas recebem lista de espera em espera/<cidade>/<data>-<aleatório>.json.
// GET  /api/agenda                -> cidades do tour + horários da 1ª cidade aberta (sem dados pessoais)
// GET  /api/agenda?cidade=sp      -> horários da cidade
// POST /api/agenda                -> { cidade, slot, nome, instagram, whatsapp, local, obs }  (reserva)
//                                    { cidade, espera: 1, nome, instagram, whatsapp, local } (lista de espera)
// O painel das reservas fica em /admin.
import { put, list } from '@vercel/blob';
import { TOUR, ORDEM, slotsDe, json, lerCorpo, limpa } from './_tour.js';

async function ocupados(c) {
  const p = TOUR[c].prefixo;
  const { blobs } = await list({ prefix: p, limit: 1000 });
  return new Set(blobs.map(b => b.pathname.slice(p.length).replace(/\.json$/, '')));
}

function cidades() {
  return ORDEM.map(c => ({ id: c, nome: TOUR[c].nome, cidade: TOUR[c].cidade, aberta: TOUR[c].aberta, periodo: TOUR[c].periodo }));
}

export default async function handler(req, res) {
  if (req.method === 'GET' && req.query && req.query.admin) {
    res.statusCode = 302;
    res.setHeader('Location', '/admin');
    return res.end();
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json(res, 503, { erro: 'Agenda indisponível no momento.' });

  if (req.method === 'GET') {
    let c = String((req.query && req.query.cidade) || '');
    if (!TOUR[c]) c = ORDEM.find(x => TOUR[x].aberta) || ORDEM[0];
    const t = TOUR[c];
    const oc = t.aberta ? await ocupados(c) : new Set();
    return json(res, 200, {
      cidades: cidades(),
      atual: c,
      cidade: t.cidade,
      aberta: t.aberta,
      periodo: t.periodo,
      slots: slotsDe(c).map(s => ({ ...s, livre: !oc.has(s.id) })),
    });
  }

  if (req.method === 'POST') {
    let b;
    try { b = await lerCorpo(req); } catch (e) { return json(res, 400, { erro: 'Dados inválidos.' }); }
    if (b.site) return json(res, 200, { ok: true }); // honeypot
    const c = String(b.cidade || 'sp');
    const t = TOUR[c];
    if (!t) return json(res, 400, { erro: 'Cidade inválida.' });
    const nome = limpa(b.nome, 80), instagram = limpa(b.instagram, 40), whatsapp = limpa(b.whatsapp, 25);
    const local = limpa(b.local, 160), obs = limpa(b.obs, 400);
    if (nome.length < 2 || instagram.length < 2 || whatsapp.replace(/\D/g, '').length < 10) {
      return json(res, 400, { erro: 'Preencha nome, Instagram e WhatsApp com DDD.' });
    }
    const criadoEm = new Date().toISOString();

    if (b.espera) {
      const id = criadoEm.replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 8);
      try {
        await put(`espera/${c}/${id}.json`, JSON.stringify({ cidade: c, nome, instagram, whatsapp, local, criadoEm }), {
          access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json',
        });
      } catch (e) {
        return json(res, 500, { erro: 'Não consegui salvar agora. Tente de novo em instantes.' });
      }
      return json(res, 200, { ok: true, espera: true, nome: t.nome });
    }

    if (!t.aberta) return json(res, 400, { erro: 'A agenda dessa cidade ainda não abriu.' });
    const slot = slotsDe(c).find(s => s.id === b.slot);
    if (!slot) return json(res, 400, { erro: 'Escolha um horário da lista.' });
    const dado = { slot: slot.id, rotulo: slot.rotulo, hora: slot.hora, cidade: t.cidade, cidadeId: c, nome, instagram, whatsapp, local, obs, criadoEm };
    try {
      await put(t.prefixo + slot.id + '.json', JSON.stringify(dado), {
        access: 'private', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json',
      });
    } catch (e) {
      if (/exist/i.test(String(e && e.message))) return json(res, 409, { erro: 'Esse horário acabou de ser reservado. Escolha outro.' });
      return json(res, 500, { erro: 'Não consegui salvar agora. Tente de novo em instantes.' });
    }
    return json(res, 200, { ok: true, rotulo: slot.rotulo, hora: slot.hora });
  }

  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { erro: 'Método não permitido.' });
}

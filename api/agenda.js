// Agenda do tour de entrevistas (rafaelmariano.com.br/agenda).
// Reservas ficam no Vercel Blob PRIVADO do projeto (o mesmo do /vida), uma por horário:
// agenda/<SEMANA>/<slot>.json, gravado com allowOverwrite:false => o mesmo horário não é reservado duas vezes.
// GET  /api/agenda            -> horários e quais estão livres (sem dados pessoais)
// POST /api/agenda            -> reserva { slot, nome, instagram, whatsapp, local, obs }
// GET  /api/agenda?admin=1    -> lista das reservas (login com VIDA_USER / VIDA_PASSWORD)
import { put, list, get } from '@vercel/blob';

const SEMANA = '2026-12-14';
const CIDADE = 'São Paulo (capital)';
const DIAS = [
  ['2026-12-14', 'Segunda, 14/12'],
  ['2026-12-15', 'Terça, 15/12'],
  ['2026-12-16', 'Quarta, 16/12'],
  ['2026-12-17', 'Quinta, 17/12'],
  ['2026-12-18', 'Sexta, 18/12'],
];
const HORAS = ['10:00', '13:30', '15:30', '17:30'];
const SLOTS = DIAS.flatMap(([d, rot]) => HORAS.map(h => ({ id: `${d}_${h.replace(':', '')}`, dia: d, rotulo: rot, hora: h })));
const PREFIXO = `agenda/${SEMANA}/`;

const NOSTORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function json(res, status, obj) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(NOSTORE)) res.setHeader(k, v);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function autorizado(req) {
  const senha = process.env.VIDA_PASSWORD;
  const usuario = process.env.VIDA_USER || 'rafael';
  if (!senha) return false;
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Basic ')) return false;
  try {
    const [u, ...r] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
    return iguais(u, usuario) && iguais(r.join(':'), senha);
  } catch (e) {
    return false;
  }
}

async function ocupados() {
  const { blobs } = await list({ prefix: PREFIXO, limit: 1000 });
  return blobs.map(b => b.pathname.slice(PREFIXO.length).replace(/\.json$/, ''));
}

async function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let s = typeof req.body === 'string' ? req.body : '';
  if (!s) for await (const c of req) s += c;
  return JSON.parse(s || '{}');
}

const limpa = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default async function handler(req, res) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json(res, 503, { erro: 'Agenda indisponível no momento.' });

  if (req.method === 'GET' && req.query && req.query.admin) {
    if (!autorizado(req)) {
      res.statusCode = 401;
      res.setHeader('WWW-Authenticate', 'Basic realm="agenda", charset="UTF-8"');
      for (const [k, v] of Object.entries(NOSTORE)) res.setHeader(k, v);
      return res.end('Login necessário.');
    }
    const { blobs } = await list({ prefix: PREFIXO, limit: 1000 });
    const linhas = [];
    for (const b of blobs.sort((x, y) => x.pathname.localeCompare(y.pathname))) {
      const r = await get(b.pathname, { access: 'private' });
      if (!r || r.statusCode !== 200) continue;
      const d = JSON.parse(await new Response(r.stream).text());
      const wa = d.whatsapp.replace(/\D/g, '');
      linhas.push(`<tr><td>${esc(d.rotulo)}<br><b>${esc(d.hora)}</b></td><td>${esc(d.nome)}</td><td><a href="https://instagram.com/${esc(d.instagram.replace(/^@/, ''))}">${esc(d.instagram)}</a></td><td><a href="https://wa.me/${wa.length <= 11 ? '55' + wa : wa}">${esc(d.whatsapp)}</a></td><td>${esc(d.local)}</td><td>${esc(d.obs)}</td><td>${esc(d.criadoEm)}</td></tr>`);
    }
    res.statusCode = 200;
    for (const [k, v] of Object.entries(NOSTORE)) res.setHeader(k, v);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reservas · Agenda</title><style>body{background:#000;color:#f5f5f2;font:15px/1.5 system-ui;padding:1rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #2a2a2a;padding:.5rem;vertical-align:top;text-align:left}a{color:#d4fc79}</style><h1>Reservas — semana de ${esc(SEMANA)} · ${esc(CIDADE)}</h1><p>${linhas.length} de ${SLOTS.length} horários reservados.</p><table><tr><th>Quando</th><th>Nome</th><th>Instagram</th><th>WhatsApp</th><th>Local</th><th>Obs.</th><th>Reservado em</th></tr>${linhas.join('')}</table>`);
  }

  if (req.method === 'GET') {
    const oc = new Set(await ocupados());
    return json(res, 200, { cidade: CIDADE, slots: SLOTS.map(s => ({ ...s, livre: !oc.has(s.id) })) });
  }

  if (req.method === 'POST') {
    let b;
    try { b = await lerCorpo(req); } catch (e) { return json(res, 400, { erro: 'Dados inválidos.' }); }
    if (b.site) return json(res, 200, { ok: true }); // honeypot
    const slot = SLOTS.find(s => s.id === b.slot);
    if (!slot) return json(res, 400, { erro: 'Escolha um horário da lista.' });
    const nome = limpa(b.nome, 80), instagram = limpa(b.instagram, 40), whatsapp = limpa(b.whatsapp, 25);
    const local = limpa(b.local, 160), obs = limpa(b.obs, 400);
    if (nome.length < 2 || instagram.length < 2 || whatsapp.replace(/\D/g, '').length < 10) {
      return json(res, 400, { erro: 'Preencha nome, Instagram e WhatsApp com DDD.' });
    }
    const dado = { slot: slot.id, rotulo: slot.rotulo, hora: slot.hora, cidade: CIDADE, nome, instagram, whatsapp, local, obs, criadoEm: new Date().toISOString() };
    try {
      await put(PREFIXO + slot.id + '.json', JSON.stringify(dado), {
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

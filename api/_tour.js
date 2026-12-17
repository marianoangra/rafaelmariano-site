// Configuração do Tour Histórias Fortes, compartilhada por /api/agenda e /api/admin.
// Arquivos de /api que começam com "_" não viram rota na Vercel.
//
// Para abrir uma cidade: preencha `dias` e `horas` e mude `aberta` para true.
// `prefixo` é a pasta das reservas no Blob privado; NÃO mude o de uma cidade que já tem reservas
// (São Paulo usa a pasta antiga 2026-12-14 para manter as reservas feitas antes da mudança).
export const TOUR = {
  sp: {
    nome: 'São Paulo',
    cidade: 'São Paulo (capital)',
    // 17/12/2026: fechada — voo cancelado pelas chuvas; reservas de 17 e 18/12 seguem no Blob/admin.
    // Para reabrir com datas novas: troque `dias`, `periodo` e volte `aberta` para true.
    aberta: false,
    prefixo: 'agenda/2026-12-14/',
    periodo: 'em breve',
    dias: [
      ['2026-12-17', 'Quinta, 17/12'],
      ['2026-12-18', 'Sexta, 18/12'],
    ],
    horas: ['09:00', '10:30', '12:00', '14:00', '15:30', '17:30'],
  },
  rj: { nome: 'Rio de Janeiro', cidade: 'Rio de Janeiro', aberta: false, prefixo: 'agenda/rj/', periodo: 'em breve', dias: [], horas: [] },
  mg: { nome: 'Minas Gerais', cidade: 'Minas Gerais', aberta: false, prefixo: 'agenda/mg/', periodo: 'em breve', dias: [], horas: [] },
};

export const ORDEM = ['sp', 'rj', 'mg'];

export function slotsDe(c) {
  const t = TOUR[c];
  if (!t) return [];
  return t.dias.flatMap(([d, rot]) => t.horas.map(h => ({ id: `${d}_${h.replace(':', '')}`, dia: d, rotulo: rot, hora: h })));
}

export const NOSTORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export function json(res, status, obj) {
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

// Mesmo login do /vida (VIDA_USER / VIDA_PASSWORD). Sem senha configurada = fechado.
export function autorizado(req) {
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

export function negar(res, realm = 'rafael') {
  res.statusCode = 401;
  res.setHeader('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
  for (const [k, v] of Object.entries(NOSTORE)) res.setHeader(k, v);
  res.end('Login necessário.');
}

export async function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let s = typeof req.body === 'string' ? req.body : '';
  if (!s) for await (const c of req) s += c;
  return JSON.parse(s || '{}');
}

export const limpa = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);

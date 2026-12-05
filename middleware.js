// /vida = painel privado. O CONTEÚDO não fica neste repositório (que é público):
// ele mora num Vercel Blob PRIVADO e só é buscado depois do login.
// Envs na Vercel: VIDA_PASSWORD (obrigatória), VIDA_USER (opcional, padrão "rafael"),
// VIDA_BLOB_URL (URL do arquivo no Blob) e BLOB_READ_WRITE_TOKEN (vem ao ligar o Blob ao projeto).
// Falta qualquer env => painel FECHADO (fail-closed).
export const config = { matcher: ['/vida', '/vida/:path*'] };

const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function autorizado(request, usuario, senha) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Basic ')) return false;
  try {
    const [u, ...resto] = atob(auth.slice(6)).split(':');
    return iguais(u, usuario) && iguais(resto.join(':'), senha);
  } catch (e) {
    return false;
  }
}

export default async function middleware(request) {
  const senha = process.env.VIDA_PASSWORD;
  const usuario = process.env.VIDA_USER || 'rafael';
  const blobUrl = process.env.VIDA_BLOB_URL;
  const token = process.env.BLOB_READ_WRITE_TOKEN;

  if (!senha || !blobUrl || !token) {
    return new Response('Painel fechado: configuração incompleta.', { status: 503, headers: HEADERS });
  }
  if (!autorizado(request, usuario, senha)) {
    return new Response('Login necessário.', {
      status: 401,
      headers: { ...HEADERS, 'WWW-Authenticate': 'Basic realm="vida", charset="UTF-8"' },
    });
  }
  // /vida/relatorio -> relatorio.html no mesmo Blob; o resto -> index.html
  const caminho = new URL(request.url).pathname.replace(/\/+$/, '');
  const arquivo = caminho === '/vida/relatorio' ? 'relatorio.html' : 'index.html';
  const alvo = blobUrl.replace(/[^/]+$/, arquivo);
  const r = await fetch(alvo, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!r.ok) return new Response('Painel indisponível.', { status: 502, headers: HEADERS });
  return new Response(await r.text(), {
    status: 200,
    headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

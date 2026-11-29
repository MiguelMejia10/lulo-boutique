import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { openDatabase } from './db.js';
import { apiHandler } from './api.js';
import { Problem } from './store.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.APP_ORIGIN || `http://127.0.0.1:${port}`);
if (!['http:', 'https:'].includes(origin.protocol) || origin.href !== `${origin.origin}/`) {
  throw new Error('APP_ORIGIN debe ser el origen completo de la tienda.');
}
if (origin.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
  throw new Error('Configura APP_ORIGIN con HTTPS para publicar la tienda.');
}

const db = openDatabase();
const api = apiHandler(db, origin);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/admin', ['admin.html', 'text/html; charset=utf-8']],
  ['/store.js', ['store.js', 'text/javascript; charset=utf-8']],
  ['/admin.js', ['admin.js', 'text/javascript; charset=utf-8']],
  ['/shared.js', ['shared.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/admin.css', ['admin.css', 'text/css; charset=utf-8']],
]);
const policy = [
  "default-src 'self'", "img-src 'self' https:", "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com",
  "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'", "object-src 'none'",
].join('; ');

function send(res, type, bytes, status = 200) {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(bytes) });
  res.end(bytes);
}

const json = (res, value, status) => send(res, 'application/json; charset=utf-8', JSON.stringify(value), status);

const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', policy);
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store');
  if (origin.protocol === 'https:') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    const { pathname } = new URL(req.url, origin);
    if (pathname.startsWith('/api/')) return json(res, await api(req, res, pathname));
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Problem(405, 'Método no permitido.');

    const media = pathname.match(/^\/media\/([0-9a-f-]{36})$/);
    if (media) {
      const image = db.prepare('SELECT type, bytes FROM images WHERE id = ?').get(media[1]);
      if (!image) throw new Problem(404, 'No se encontró la imagen.');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return send(res, image.type, image.bytes);
    }
    const photo = /^\/img\/[a-z]+\.jpg$/.test(pathname);
    const asset = assets.get(pathname) ?? (photo ? [pathname.slice(1), 'image/jpeg'] : null);
    if (!asset) throw new Problem(404, 'No se encontró la página.');
    const bytes = await readFile(new URL(`../public/${asset[0]}`, import.meta.url));
    if (photo) res.setHeader('Cache-Control', 'public, max-age=86400');
    send(res, asset[1], bytes);
  } catch (error) {
    if (error.code === 'ENOENT') return json(res, { error: 'No se encontró el archivo.' }, 404);
    if (!(error instanceof Problem)) console.error(error);
    json(res, { error: error instanceof Problem ? error.message : 'No pudimos completar la solicitud.' },
      error instanceof Problem ? error.status : 500);
  }
});
server.listen(port, host, () => console.log(`Local: ${origin.origin}`));

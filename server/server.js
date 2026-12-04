/* Finy — serveur de Celestia.
   Sert l'app (fichiers statiques) et répond à /health pour le dashboard.
   Aucune dépendance : seulement les modules intégrés à Node.
   Écoute uniquement sur 127.0.0.1 ; l'accès depuis les appareils passe par `tailscale serve`. */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3200;
// Dossier de l'app : /opt/finy/app en production, la racine du dépôt en local.
const ROOT = path.resolve(process.env.FINY_APP_DIR || path.join(__dirname, '..'));
const VERSION_FILE = process.env.FINY_VERSION_FILE || path.join(ROOT, '..', 'VERSION');

// Seuls ces fichiers et dossiers de l'app sont servis (pas server/, deploy/, push-server/…).
const PUBLIC = ['index.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest', 'icons/', 'vendor/'];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8'
};

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY'
};

function readVersion() {
  try { return fs.readFileSync(VERSION_FILE, 'utf8').trim() || 'dev'; } catch (e) { return 'dev'; }
}
const started = new Date().toISOString();

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({}, BASE_HEADERS, headers || {}));
  res.end(body);
}

function isPublic(rel) {
  return PUBLIC.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (e) { return send(res, 400, 'Bad request'); }
  if (rel === '') rel = 'index.html';
  if (rel.includes('\0')) return send(res, 400, 'Bad request');
  // Chemin normalisé (« vendor/../server » devient « server ») avant de vérifier qu'il est public.
  rel = path.posix.normalize(rel.replace(/\\/g, '/'));
  if (rel.startsWith('../') || !isPublic(rel)) return send(res, 404, 'Not found');
  const file = path.join(ROOT, rel);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 404, 'Not found');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const headers = {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Last-Modified': st.mtime.toUTCString(),
      // Le service worker gère le hors-ligne : on demande au navigateur de toujours revalider.
      'Cache-Control': 'no-cache'
    };
    if (rel === 'sw.js') headers['Service-Worker-Allowed'] = '/';
    const since = req.headers['if-modified-since'];
    if (since && new Date(since).getTime() >= Math.floor(st.mtime.getTime() / 1000) * 1000) {
      return send(res, 304, null, { 'Cache-Control': 'no-cache' });
    }
    res.writeHead(200, Object.assign({}, BASE_HEADERS, headers));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) { return send(res, 400, 'Bad request'); }
  if (pathname === '/health') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    return send(res, 200, req.method === 'HEAD' ? null : JSON.stringify({ ok: true, version: readVersion(), started }), {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  serveStatic(req, res, pathname);
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(PORT, HOST, () => {
  console.log(`Finy écoute sur http://${HOST}:${PORT} (app : ${ROOT}, version ${readVersion()})`);
});

function stop() { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); }
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

/* Finy — serveur de Celestia.
   Sert l'app (fichiers statiques), répond à /health pour le dashboard, et garde une copie du budget
   pour synchroniser les appareils (/api/sync, SQLite dans FINY_DATA_DIR).
   Aucune dépendance : seulement les modules intégrés à Node.
   Écoute uniquement sur 127.0.0.1 ; l'accès depuis les appareils passe par `tailscale serve`. */
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3200;
// Dossier de l'app : /opt/finy/app en production, la racine du dépôt en local.
const ROOT = path.resolve(process.env.FINY_APP_DIR || path.join(__dirname, '..'));
const DATA_DIR = path.resolve(process.env.FINY_DATA_DIR || path.join(__dirname, '..', '.data'));
const BACKUP_DIR = path.join(DATA_DIR, 'sync-backups');
const BACKUP_KEEP = 7;
// Jeton partagé par tes appareils (dans /etc/finy/env). Sans jeton, la synchro est coupée.
const TOKEN = process.env.FINY_SYNC_TOKEN || '';
const MAX_BODY = 8 * 1024 * 1024; // les logos d'abonnements sont gardés en images : on laisse de la marge
const VERSION_FILE = process.env.FINY_VERSION_FILE || path.join(ROOT, '..', 'VERSION');

// Seuls ces fichiers et dossiers de l'app sont servis (pas server/, deploy/, push-server/…).
const PUBLIC = ['index.html', 'styles.css', 'core.js', 'app.js', 'sw.js', 'manifest.webmanifest', 'icons/', 'vendor/'];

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


// ---------- Synchro ----------
// Le serveur garde un seul document (le budget partagé) et son numéro de révision. C'est l'app qui
// fusionne : elle envoie sa version avec la révision qu'elle a vue ; si quelqu'un est passé entre-temps,
// le serveur refuse (409) et renvoie la version à jour pour qu'elle fusionne et réessaie.

let db = null;
function openDb() {
  if (db) return db;
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  db = new DatabaseSync(path.join(DATA_DIR, 'finy.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec('CREATE TABLE IF NOT EXISTS doc (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL, data TEXT NOT NULL, updated TEXT NOT NULL)');
  return db;
}

function readDoc() {
  const row = openDb().prepare('SELECT rev, data, updated FROM doc WHERE id = 1').get();
  return row ? { rev: row.rev, data: JSON.parse(row.data), updated: row.updated } : { rev: 0, data: null, updated: null };
}

function digest(v) { return crypto.createHash('sha256').update(String(v)).digest(); }
const TOKEN_DIGEST = TOKEN.length >= 32 ? digest(TOKEN) : null;

// Limite les essais de jeton : 20 erreurs par quart d'heure, puis on attend.
let failures = [];
function tooManyFailures() {
  const now = Date.now();
  failures = failures.filter((t) => now - t < 15 * 60 * 1000);
  return failures.length >= 20;
}

function authorized(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  return !!m && crypto.timingSafeEqual(digest(m[1]), TOKEN_DIGEST);
}

function json(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > MAX_BODY) return reject(Object.assign(new Error('too large'), { status: 413 }));
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function handleSync(req, res) {
  if (!TOKEN_DIGEST) return json(res, 503, { error: 'sync off' });
  if (tooManyFailures()) return json(res, 429, { error: 'too many attempts' });
  if (!authorized(req)) { failures.push(Date.now()); return json(res, 401, { error: 'token' }); }
  if (req.method === 'GET') return json(res, 200, readDoc());
  if (req.method !== 'PUT') return send(res, 405, 'Method not allowed', { Allow: 'GET, PUT' });
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'json only' });
  let body;
  try { body = await readBody(req); } catch (e) { return json(res, e.status || 400, { error: e.message }); }
  if (!body || !Number.isInteger(body.baseRev) || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    return json(res, 400, { error: 'baseRev and data expected' });
  }
  const d = openDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const cur = readDoc();
    if (body.baseRev !== cur.rev) { d.exec('ROLLBACK'); return json(res, 409, cur); }
    const rev = cur.rev + 1;
    const updated = new Date().toISOString();
    d.prepare('INSERT INTO doc (id, rev, data, updated) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated = excluded.updated')
      .run(rev, JSON.stringify(body.data), updated);
    d.exec('COMMIT');
    json(res, 200, { rev, updated });
    return backup();
  } catch (e) {
    try { d.exec('ROLLBACK'); } catch (e2) { /* déjà annulée */ }
    throw e;
  }
}

// Une copie par jour (VACUUM INTO), les 7 dernières sont gardées.
function backup() {
  if (!TOKEN_DIGEST) return;
  try {
    if (readDoc().rev === 0) return;
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(BACKUP_DIR, 'finy-' + new Date().toISOString().slice(0, 10) + '.db');
    if (!fs.existsSync(file)) openDb().prepare('VACUUM INTO ?').run(file);
    fs.readdirSync(BACKUP_DIR).filter((f) => /^finy-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse()
      .slice(BACKUP_KEEP).forEach((f) => fs.unlinkSync(path.join(BACKUP_DIR, f)));
  } catch (e) {
    console.error('sauvegarde impossible :', e.message);
  }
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
  if (pathname === '/api/sync') {
    return handleSync(req, res).catch((e) => {
      console.error('synchro :', e.message);
      if (!res.headersSent) json(res, 500, { error: 'server' });
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  serveStatic(req, res, pathname);
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(PORT, HOST, () => {
  console.log(`Finy écoute sur http://${HOST}:${PORT} (app : ${ROOT}, version ${readVersion()}, synchro ${TOKEN_DIGEST ? 'active' : 'coupée'})`);
  if (TOKEN && !TOKEN_DIGEST) console.error('FINY_SYNC_TOKEN est trop court (32 caractères minimum) : synchro coupée');
  backup();
  setInterval(backup, 6 * 3600 * 1000).unref();
});

function stop() { server.close(() => { if (db) db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); }
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

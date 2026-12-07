// MBS local server: keeps all data in ONE SQLite file (mbs.db) on this computer.
// No internet and no Google needed. Needs Node.js 22.5 or newer (install from nodejs.org).
const http = require('http'), fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = 8787;
const ROOT = __dirname;
const DB_FILE = path.join(ROOT, 'data', 'mbs.db');
const BK_DIR = path.join(ROOT, 'data', 'backups');
fs.mkdirSync(BK_DIR, { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
db.exec('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, c TEXT, i TEXT, row TEXT NOT NULL)');
const qAll = db.prepare('SELECT row FROM docs');
const qPut = db.prepare('INSERT INTO docs (k,c,i,row) VALUES (?,?,?,?) ON CONFLICT(k) DO UPDATE SET c=excluded.c,i=excluded.i,row=excluded.row');
const qDel = db.prepare('DELETE FROM docs WHERE k=?');

function batch(ops) {
  db.exec('BEGIN');
  try {
    for (const o of ops) {
      if (o.op === 'put' && o.row && typeof o.row.k === 'string') qPut.run(o.row.k, String(o.row.c ?? ''), String(o.row.i ?? ''), JSON.stringify(o.row));
      else if (o.op === 'del' && typeof o.k === 'string') qDel.run(o.k);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Daily backup copy of the database (keeps the last 30 days).
function dailyBackup() {
  try {
    const d = new Date(), n = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const f = path.join(BK_DIR, 'mbs-' + n + '.db');
    if (!fs.existsSync(f)) db.exec("VACUUM INTO '" + f.replace(/'/g, "''") + "'");
    const all = fs.readdirSync(BK_DIR).filter(x => /^mbs-\d{4}-\d\d-\d\d\.db$/.test(x)).sort();
    all.slice(0, Math.max(0, all.length - 30)).forEach(x => fs.unlinkSync(path.join(BK_DIR, x)));
  } catch (e) { console.log('Backup warning:', e.message); }
}
dailyBackup();
setInterval(dailyBackup, 6 * 3600 * 1000);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const STATIC = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png']);

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

http.createServer((req, res) => {
  // Only this computer's own browser may talk to the database.
  const host = (req.headers.host || '').toLowerCase();
  if (host !== 'localhost:' + PORT && host !== '127.0.0.1:' + PORT) return send(res, 403, '{"error":"forbidden"}');
  const org = req.headers.origin;
  if (org && org !== 'http://localhost:' + PORT && org !== 'http://127.0.0.1:' + PORT) return send(res, 403, '{"error":"forbidden"}');

  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/ping') return send(res, 200, '{"mbs":true,"store":"sqlite"}');
    if (url.pathname === '/api/all' && req.method === 'GET') return send(res, 200, '[' + qAll.all().map(r => r.row).join(',') + ']');
    if (url.pathname === '/api/batch' && req.method === 'POST') {
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > 200e6) req.destroy(); else chunks.push(c); });
      req.on('end', () => {
        try { batch(JSON.parse(Buffer.concat(chunks).toString('utf8'))); send(res, 200, '{"ok":true}'); }
        catch (e) { send(res, 500, JSON.stringify({ error: e.message })); }
      });
      return;
    }
    if (req.method === 'GET') {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (STATIC.has(name)) return send(res, 200, fs.readFileSync(path.join(ROOT, name)), MIME[path.extname(name)] || 'application/octet-stream');
    }
    send(res, 404, '{"error":"not found"}');
  } catch (e) { send(res, 500, JSON.stringify({ error: e.message })); }
}).on('error', e => {
  console.log(e.code === 'EADDRINUSE' ? 'MBS is already running (or port ' + PORT + ' is busy). Close the other window.' : e.message);
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => {
  console.log('MBS is running.  Open:  http://localhost:' + PORT);
  console.log('Data file: ' + DB_FILE);
  console.log('Keep this window open while you use MBS. Close it to stop.');
});

const { app, BrowserWindow, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = 8787;
const ROOT = __dirname;
let server;
let db;
let win;
const dataRoot = path.join(app.getPath('userData'), 'data');
const backupDir = path.join(dataRoot, 'backups');
const dbFile = path.join(dataRoot, 'mbs.db');
const STATIC = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png']);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
function batch(ops) {
  if (!Array.isArray(ops) || ops.length > 100000) throw new Error('Invalid batch');
  db.exec('BEGIN');
  try {
    for (const o of ops) {
      if (o?.op === 'put' && o.row && typeof o.row.k === 'string') {
        db.prepare('INSERT INTO docs (k,c,i,row) VALUES (?,?,?,?) ON CONFLICT(k) DO UPDATE SET c=excluded.c,i=excluded.i,row=excluded.row')
          .run(o.row.k, String(o.row.c ?? ''), String(o.row.i ?? ''), JSON.stringify(o.row));
      } else if (o?.op === 'del' && typeof o.k === 'string') {
        db.prepare('DELETE FROM docs WHERE k=?').run(o.k);
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
function dailyBackup() {
  try {
    const d = new Date();
    const name = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const target = path.join(backupDir, `mbs-${name}.db`);
    if (!fs.existsSync(target)) db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    const all = fs.readdirSync(backupDir).filter(x => /^mbs-\d{4}-\d\d-\d\d\.db$/.test(x)).sort();
    all.slice(0, Math.max(0, all.length - 30)).forEach(x => fs.unlinkSync(path.join(backupDir, x)));
  } catch (e) { console.error('MBS backup warning:', e.message); }
}
function startServer() {
  fs.mkdirSync(backupDir, { recursive: true });
  db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  db.exec('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, c TEXT, i TEXT, row TEXT NOT NULL)');
  const qAll = db.prepare('SELECT row FROM docs');
  server = http.createServer((req, res) => {
    const host = (req.headers.host || '').toLowerCase();
    if (host !== `localhost:${PORT}` && host !== `127.0.0.1:${PORT}`) return send(res, 403, '{"error":"forbidden"}');
    const origin = req.headers.origin;
    if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) return send(res, 403, '{"error":"forbidden"}');
    const url = new URL(req.url, `http://localhost:${PORT}`);
    try {
      if (url.pathname === '/api/ping') return send(res, 200, '{"mbs":true,"store":"sqlite"}');
      if (url.pathname === '/api/all' && req.method === 'GET') return send(res, 200, '[' + qAll.all().map(r => r.row).join(',') + ']');
      if (url.pathname === '/api/batch' && req.method === 'POST') {
        const chunks = []; let size = 0;
        req.on('data', chunk => { size += chunk.length; if (size > 200e6) { send(res, 413, '{"error":"payload too large"}'); req.destroy(); } else chunks.push(chunk); });
        req.on('end', () => { if (res.writableEnded) return; try { batch(JSON.parse(Buffer.concat(chunks).toString('utf8'))); send(res, 200, '{"ok":true}'); } catch (e) { send(res, 500, JSON.stringify({ error: e.message })); } });
        return;
      }
      if (req.method === 'GET') {
        const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
        if (STATIC.has(name)) return send(res, 200, fs.readFileSync(path.join(ROOT, name)), MIME[path.extname(name)] || 'application/octet-stream');
      }
      return send(res, 404, '{"error":"not found"}');
    } catch (e) { return send(res, 500, JSON.stringify({ error: e.message })); }
  });
  server.on('error', e => console.error('MBS local server error:', e));
  return new Promise((resolve, reject) => server.listen(PORT, '127.0.0.1', () => { dailyBackup(); setInterval(dailyBackup, 6 * 3600 * 1000); resolve(); }).once('error', reject));
}
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 650,
    show: false,
    autoHideMenuBar: true,
    icon: path.join(ROOT, 'icon.ico'),
    backgroundColor: '#0b3d63',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(`http://localhost:${PORT}/`) && !url.startsWith(`http://127.0.0.1:${PORT}/`)) event.preventDefault(); });
  win.loadURL(`http://127.0.0.1:${PORT}/`);
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => { await startServer(); createWindow(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('before-quit', () => { try { server?.close(); } catch {} try { db?.close(); } catch {} });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

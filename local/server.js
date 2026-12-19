'use strict';
// Firemný portál – lokálna verzia. Beží na PC majiteľa, dáta a zálohy sú len na tomto PC.
// Bez externých knižníc: iba Node.js. Spustenie: node local/server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec } = require('child_process');

const VERSION = '1.0.0';
const WIN = process.platform === 'win32';
const HOME = os.homedir();
// Priečinok v profile používateľa (nie v Dokumentoch, ktoré môže OneDrive synchronizovať do cloudu).
const DATA_DIR = process.env.FP_DATA || path.join(HOME, 'Firemny portal');
const DB_FILE = path.join(DATA_DIR, 'portal-data.json');
const CFG_FILE = path.join(DATA_DIR, 'nastavenia.json');
const BK_DIR = path.join(DATA_DIR, 'Zalohy');
const ASSET_DIR = process.env.FP_ASSETS || path.join(__dirname, '..');

const COLS = ['users', 'invites', 'announcements', 'attendance', 'requests', 'projects', 'drawings', 'tasks', 'workorders', 'inventory', 'stockmoves', 'machines', 'timelogs', 'documents', 'contacts', 'rates', 'meta', 'companies', 'deals', 'activities', 'orders', 'agenda', 'goals', 'invoices', 'diary'];
const ROLES = ['majitel', 'manazer', 'architekt', 'dielna', 'zamestnanec'];

/* ================= Úložisko ================= */
fs.mkdirSync(BK_DIR, { recursive: true });
let cfg = { port: 8080, backupDir2: '' };
try { Object.assign(cfg, JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))); } catch (e) { }
function saveCfg() { writeAtomic(CFG_FILE, JSON.stringify(cfg, null, 1)); }

function emptyDb() { const c = {}; COLS.forEach(k => c[k] = {}); return { v: 1, cols: c, accounts: {}, sessions: {} }; }
function normalize(db) {
  if (!db || typeof db !== 'object' || !db.cols) throw new Error('Neplatný súbor dát');
  COLS.forEach(k => { if (!db.cols[k] || typeof db.cols[k] !== 'object') db.cols[k] = {}; });
  db.accounts = db.accounts || {}; db.sessions = db.sessions || {};
  return db;
}
function loadDb() {
  for (const f of [DB_FILE, DB_FILE + '.bak']) {
    try { return normalize(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { if (fs.existsSync(f)) console.error('Nedá sa načítať', f, e.message); }
  }
  if (fs.existsSync(DB_FILE)) { console.error('Súbor dát je poškodený a nedá sa načítať. Obnov ho zo zálohy v ' + BK_DIR); process.exit(1); }
  return emptyDb();
}
let db = loadDb();
let dirty = false, changedSinceBackup = false, writeTimer = null;

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w'); fs.writeSync(fd, text); fs.fsyncSync(fd); fs.closeSync(fd);
  fs.renameSync(tmp, file);
}
function persistNow() {
  if (!dirty) return; dirty = false; clearTimeout(writeTimer); writeTimer = null;
  try {
    if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, DB_FILE + '.bak');
    writeAtomic(DB_FILE, JSON.stringify(db));
  } catch (e) { console.error('Chyba pri ukladaní:', e.message); dirty = true; }
}
function persist() { dirty = true; changedSinceBackup = true; if (!writeTimer) writeTimer = setTimeout(persistNow, 200); }

/* ================= Zálohy ================= */
const pad = n => String(n).padStart(2, '0');
function stamp(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '-' + pad(d.getSeconds()); }
function backupNow(tag) {
  persistNow();
  const name = 'zaloha_' + stamp() + (tag ? '_' + tag : '') + '.json';
  const text = JSON.stringify(Object.assign({}, db, { sessions: {} }));
  writeAtomic(path.join(BK_DIR, name), text);
  let second = '';
  if (cfg.backupDir2) {
    try { fs.mkdirSync(cfg.backupDir2, { recursive: true }); writeAtomic(path.join(cfg.backupDir2, name), text); second = cfg.backupDir2; }
    catch (e) { console.error('Druhý priečinok záloh nie je dostupný:', cfg.backupDir2, e.message); }
  }
  changedSinceBackup = false;
  prune(BK_DIR); if (second) prune(second);
  return name;
}
// Ponechá: všetko z posledných 48 hodín, potom 1 za deň 60 dní, potom 1 za mesiac 24 mesiacov.
function prune(dir) {
  let files; try { files = fs.readdirSync(dir).filter(f => /^zaloha_\d{4}-\d\d-\d\d_\d\d-\d\d.*\.json$/.test(f)).sort().reverse(); } catch (e) { return; }
  const now = Date.now(), days = new Set(), months = new Set();
  for (const f of files) {
    const m = f.match(/^zaloha_(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)/);
    const t = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime(), age = (now - t) / 36e5;
    const day = m[1] + m[2] + m[3], mon = m[1] + m[2];
    let keep = age < 48;
    if (!keep && age < 24 * 60 && !days.has(day)) keep = true;
    if (!keep && age < 24 * 730 && !months.has(mon)) keep = true;
    days.add(day); months.add(mon);
    if (!keep) try { fs.unlinkSync(path.join(dir, f)); } catch (e) { }
  }
}
function listBackups() {
  try {
    return fs.readdirSync(BK_DIR).filter(f => /^zaloha_.*\.json$/.test(f))
      .map(f => { const s = fs.statSync(path.join(BK_DIR, f)); return { name: f, size: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
  } catch (e) { return []; }
}

/* ================= Prihlásenie ================= */
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
function setPassword(uid, pw) { const salt = crypto.randomBytes(16).toString('hex'); db.accounts[uid] = { salt, hash: hashPw(pw, salt) }; }
function checkPassword(uid, pw) {
  const a = db.accounts[uid]; if (!a) return false;
  const h = Buffer.from(hashPw(pw, a.salt), 'hex'), s = Buffer.from(a.hash, 'hex');
  return h.length === s.length && crypto.timingSafeEqual(h, s);
}
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const SESSION_DAYS = 30;
function newSession(uid) {
  const tok = crypto.randomBytes(32).toString('base64url');
  db.sessions[sha(tok)] = { uid, exp: Date.now() + SESSION_DAYS * 864e5 };
  persist(); return tok;
}
function cookieOf(req, name) { const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)')); return m ? m[1] : ''; }
function sessionUid(req) {
  const tok = cookieOf(req, 'fp_s'); if (!tok) return null;
  const s = db.sessions[sha(tok)]; if (!s) return null;
  if (s.exp < Date.now()) { delete db.sessions[sha(tok)]; persist(); return null; }
  return s.uid;
}
const sessCookie = (tok, age) => `fp_s=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}`;
const fails = new Map(); // ip -> {n, t}
function tooMany(ip) { const f = fails.get(ip); return f && f.n >= 8 && Date.now() - f.t < 15 * 60e3; }
function failed(ip) { const f = fails.get(ip); if (!f || Date.now() - f.t > 15 * 60e3) fails.set(ip, { n: 1, t: Date.now() }); else { f.n++; f.t = Date.now(); } }
const validEmail = e => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length < 200;
const validPw = p => typeof p === 'string' && p.length >= 8 && p.length < 200;
const findByEmail = e => Object.keys(db.cols.users).find(id => (db.cols.users[id].email || '').toLowerCase() === e);

/* ================= Oprávnenia (rovnaké ako firestore.rules) ================= */
function ctx(uid) {
  const u = uid && db.cols.users[uid];
  const active = !!u && u.active !== false && ROLES.includes(u.role);
  const has = l => active && l.includes(u.role);
  return {
    uid, u, active,
    owner: has(['majitel']), mgmt: has(['majitel', 'manazer']), proj: has(['majitel', 'manazer', 'architekt']),
    shop: has(['majitel', 'manazer', 'dielna']), crm: has(['majitel', 'manazer', 'architekt']),
    ordersR: has(['majitel', 'manazer', 'architekt', 'dielna']),
  };
}
const PUBLIC_READ = ['users', 'announcements', 'documents', 'contacts', 'projects', 'drawings', 'tasks', 'workorders', 'inventory', 'stockmoves', 'machines', 'companies', 'agenda', 'goals', 'diary'];
function canRead(x, c, id, d) {
  if (!x.active) return false;
  if (PUBLIC_READ.includes(c)) return true;
  switch (c) {
    case 'meta': return id === 'company';
    case 'invites': case 'invoices': return x.mgmt;
    case 'attendance': case 'timelogs': case 'requests': return x.mgmt || d.uid === x.uid;
    case 'deals': case 'activities': return x.crm;
    case 'orders': return x.ordersR;
    case 'rates': return x.owner;
  }
  return false;
}
const changed = (a, b) => { const k = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]); return [...k].filter(x => JSON.stringify((a || {})[x]) !== JSON.stringify((b || {})[x])); };
// o = starý dokument (null pri vytvorení), n = nový (null pri zmazaní)
function canWrite(x, c, id, o, n) {
  if (!x.active) return false;
  const create = !o, del = !n, upd = o && n;
  const mine = o && o.uid === x.uid, willMine = n && n.uid === x.uid;
  switch (c) {
    case 'meta': return id === 'company' && !del && x.owner;
    case 'users':
      if (create) return false;
      if (del) return x.owner && id !== x.uid;
      if (x.owner) return id !== x.uid || (n.role === 'majitel' && n.active !== false);
      return id === x.uid && !changed(o, n).some(k => ['role', 'active', 'email'].includes(k));
    case 'invites': return del ? x.mgmt : x.mgmt && (n.role !== 'majitel' || x.owner) && ROLES.includes(n.role);
    case 'announcements': case 'documents': return x.mgmt;
    case 'contacts': return x.proj;
    case 'projects': return del ? x.mgmt : x.proj;
    case 'drawings': return del ? x.proj : x.mgmt || (x.proj && n.status !== 'schvalene');
    case 'tasks': return del ? x.mgmt || o.createdBy === x.uid : true;
    case 'workorders': case 'inventory': case 'machines': case 'orders': return x.shop;
    case 'stockmoves': return create ? x.shop : x.mgmt;
    case 'attendance': case 'timelogs':
      if (x.mgmt) return true;
      return create ? willMine : del ? mine : mine && willMine;
    case 'requests':
      if (create) return willMine && n.status === 'caka';
      if (del) return x.mgmt || (mine && o.status === 'caka');
      return x.owner || (x.mgmt && !mine) || (mine && o.status === 'caka' && n.status === 'caka' && willMine);
    case 'companies': return del ? x.mgmt : x.crm || x.shop;
    case 'deals': return del ? x.mgmt : x.crm;
    case 'activities': return create ? x.crm && willMine : x.mgmt || (x.crm && mine);
    case 'agenda':
      if (create || del) return x.mgmt;
      return x.mgmt || (o.owner === x.uid && changed(o, n).every(k => ['due', 'lastDone', 'active'].includes(k)));
    case 'goals':
      if (create || del) return x.mgmt;
      return x.mgmt || (o.owner === x.uid && n.owner === x.uid);
    case 'diary':
      if (create) return willMine && (!Array.isArray(n.photos) || n.photos.length <= 3);
      return x.mgmt || mine;
    case 'invoices': return x.mgmt;
    case 'rates': return x.owner;
  }
  return false;
}
function readable(uid) {
  const x = ctx(uid), out = {};
  for (const c of COLS) { out[c] = {}; for (const [id, d] of Object.entries(db.cols[c])) if (canRead(x, c, id, d)) out[c][id] = c === 'invites' || c === 'users' ? strip(c, d) : d; }
  return out;
}
const strip = (c, d) => d; // miesto pre skrytie citlivých polí

/* ================= Živé zmeny (SSE) ================= */
const clients = new Set();
function broadcast(c, id, o, n) {
  for (const cl of clients) {
    const x = ctx(cl.uid);
    if (!x.active) { cl.res.write('data: {"reload":1}\n\n'); continue; }
    const see = n && canRead(x, c, id, n), saw = o && canRead(x, c, id, o);
    if (see) cl.res.write('data: ' + JSON.stringify({ c, id, o: n }) + '\n\n');
    else if (saw) cl.res.write('data: ' + JSON.stringify({ c, id, o: null }) + '\n\n');
  }
}
function reloadAll() { for (const cl of clients) cl.res.write('data: {"reload":1}\n\n'); }
setInterval(() => { for (const cl of clients) cl.res.write(': ping\n\n'); }, 25e3).unref();

/* ================= HTTP ================= */
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\/\\]/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
function send(res, code, obj, headers) { const b = JSON.stringify(obj); res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {})); res.end(b); }
function body(req) {
  return new Promise((ok, ko) => {
    let n = 0; const ch = [];
    req.on('data', d => { n += d.length; if (n > 8e6) { ko(new Error('Príliš veľa dát')); req.destroy(); } else ch.push(d); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(ch).toString('utf8') || '{}')); } catch (e) { ko(new Error('Neplatné dáta')); } });
    req.on('error', ko);
  });
}
function lanUrls(port) {
  const out = [];
  for (const l of Object.values(os.networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}/`);
  return out;
}
let PORT = 0;
function publicUser(uid) { const u = db.cols.users[uid]; return u ? Object.assign({ id: uid }, u) : null; }

const ASSETS = {
  '/manifest.json': ['manifest.json', 'application/manifest+json'],
  '/icon-192.png': ['icon-192.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'],
  '/local-client.js': ['local/client.js', 'text/javascript; charset=utf-8'],
};
function asset(rel) { if (global.FP_EMBED && FP_EMBED[rel]) return Buffer.from(FP_EMBED[rel], 'base64'); return fs.readFileSync(path.join(ASSET_DIR, rel)); }
function indexHtml() {
  let h = asset('index.html').toString('utf8');
  const inj = '<script>window.FP_LOCAL=1</script><script src="local-client.js"></script>\n<script>';
  const i = h.lastIndexOf('<script>\n/* ================= Konfigurácia');
  return i >= 0 ? h.slice(0, i) + inj + h.slice(i + 8) : h.replace('<script>', inj);
}
const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin' };

async function handle(req, res) {
  for (const [k, v] of Object.entries(SEC)) res.setHeader(k, v);
  const url = new URL(req.url, 'http://x'), p = url.pathname, ip = req.socket.remoteAddress || '';
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(indexHtml()); }
  if (req.method === 'GET' && ASSETS[p]) { res.writeHead(200, { 'Content-Type': ASSETS[p][1], 'Cache-Control': 'no-cache' }); return res.end(asset(ASSETS[p][0])); }
  if (req.method === 'GET' && p === '/sw.js') { res.writeHead(404); return res.end(); }
  if (!p.startsWith('/api/')) { res.writeHead(404); return res.end('Nenájdené'); }
  // Ochrana proti podvrhnutým požiadavkám z iných stránok (CSRF)
  if (req.method !== 'GET' && req.headers['x-fp'] !== '1') return send(res, 403, { error: 'Zakázané' });

  const uid = sessionUid(req), x = ctx(uid);
  const route = req.method + ' ' + p;
  try {
    switch (route) {
      case 'GET /api/me': {
        const urls = lanUrls(PORT);
        return send(res, 200, { setup: Object.keys(db.cols.users).length === 0, user: publicUser(uid), company: (db.cols.meta.company || {}).name || '', url: urls[0] || `http://localhost:${PORT}/`, urls, version: VERSION });
      }
      case 'POST /api/setup': {
        if (Object.keys(db.cols.users).length) return send(res, 409, { error: 'Portál už má majiteľa.' });
        const b = await body(req), email = String(b.email || '').trim().toLowerCase();
        if (!b.name || !b.company || !validEmail(email) || !validPw(b.password)) return send(res, 400, { error: 'Vyplň meno, firmu, e-mail a heslo (min. 8 znakov).' });
        const id = crypto.randomUUID();
        db.cols.users[id] = { name: String(b.name).trim(), email, role: 'majitel', active: true, at: Date.now() };
        db.cols.meta.company = { name: String(b.company).trim() };
        setPassword(id, b.password); persist(); backupNow('zalozenie');
        return send(res, 200, { user: publicUser(id) }, { 'Set-Cookie': sessCookie(newSession(id), SESSION_DAYS * 86400) });
      }
      case 'POST /api/login': {
        if (tooMany(ip)) return send(res, 429, { error: 'Veľa neúspešných pokusov. Skús o 15 minút.' });
        const b = await body(req), id = findByEmail(String(b.email || '').trim().toLowerCase());
        if (!id || !checkPassword(id, b.password)) { failed(ip); return send(res, 401, { error: 'Nesprávny e-mail alebo heslo.' }); }
        fails.delete(ip);
        return send(res, 200, { user: publicUser(id) }, { 'Set-Cookie': sessCookie(newSession(id), SESSION_DAYS * 86400) });
      }
      case 'POST /api/register': {
        if (tooMany(ip)) return send(res, 429, { error: 'Veľa neúspešných pokusov. Skús o 15 minút.' });
        const b = await body(req), email = String(b.email || '').trim().toLowerCase(), code = String(b.code || '').trim().toUpperCase();
        const inv = db.cols.invites[email];
        if (!inv || inv.used || !inv.code || !crypto.timingSafeEqual(Buffer.from(sha(inv.code)), Buffer.from(sha(code)))) { failed(ip); return send(res, 403, { error: 'Pozvánka pre tento e-mail s týmto kódom neexistuje alebo už bola použitá.' }); }
        if (findByEmail(email)) return send(res, 409, { error: 'Účet s týmto e-mailom už existuje – prihlás sa.' });
        if (!validPw(b.password)) return send(res, 400, { error: 'Heslo musí mať aspoň 8 znakov.' });
        const id = crypto.randomUUID(), oldInv = inv;
        db.cols.users[id] = { name: String(b.name || inv.name || email.split('@')[0]).trim(), email, role: inv.role, active: true, at: Date.now() };
        db.cols.invites[email] = Object.assign({}, inv, { used: true, usedBy: id });
        setPassword(id, b.password); persist();
        broadcast('users', id, null, db.cols.users[id]); broadcast('invites', email, oldInv, db.cols.invites[email]);
        return send(res, 200, { user: publicUser(id) }, { 'Set-Cookie': sessCookie(newSession(id), SESSION_DAYS * 86400) });
      }
      case 'POST /api/logout': {
        const tok = cookieOf(req, 'fp_s'); if (tok) { delete db.sessions[sha(tok)]; persist(); }
        return send(res, 200, { ok: 1 }, { 'Set-Cookie': sessCookie('', 0) });
      }
    }
    if (!uid) return send(res, 401, { error: 'Nie si prihlásený.' });
    switch (route) {
      case 'GET /api/data': return send(res, 200, { cols: readable(uid) });
      case 'GET /api/events': {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 3000\n\n');
        const cl = { uid, res }; clients.add(cl); req.on('close', () => clients.delete(cl)); return;
      }
      case 'POST /api/w': {
        const b = await body(req), { op, c, id } = b;
        if (!COLS.includes(c) || !validId(id) || !['set', 'upd', 'del'].includes(op)) return send(res, 400, { error: 'Neplatná požiadavka' });
        const o = Object.prototype.hasOwnProperty.call(db.cols[c], id) ? db.cols[c][id] : null;
        let n = null;
        if (op === 'set') { if (!isObj(b.o)) return send(res, 400, { error: 'Neplatné dáta' }); n = JSON.parse(JSON.stringify(b.o)); }
        if (op === 'upd') { if (!o) return send(res, 404, { error: 'Záznam neexistuje' }); if (!isObj(b.o)) return send(res, 400, { error: 'Neplatné dáta' }); n = Object.assign({}, o, JSON.parse(JSON.stringify(b.o))); }
        if (op === 'del' && !o) return send(res, 200, { o: null });
        if (c === 'invites' && n) { n.code = (o && o.code) || n.code || inviteCode(); }
        if (!canWrite(x, c, id, o, n)) return send(res, 403, { error: 'permission-denied' });
        if (n) db.cols[c][id] = n; else delete db.cols[c][id];
        if (c === 'users' && !n) { delete db.accounts[id]; for (const [k, s] of Object.entries(db.sessions)) if (s.uid === id) delete db.sessions[k]; }
        persist(); broadcast(c, id, o, n);
        return send(res, 200, { o: n });
      }
      case 'POST /api/password': {
        const b = await body(req);
        if (!checkPassword(uid, b.old)) return send(res, 403, { error: 'Pôvodné heslo nesedí.' });
        if (!validPw(b.password)) return send(res, 400, { error: 'Nové heslo musí mať aspoň 8 znakov.' });
        setPassword(uid, b.password);
        const cur = sha(cookieOf(req, 'fp_s')); for (const [k, s] of Object.entries(db.sessions)) if (s.uid === uid && k !== cur) delete db.sessions[k];
        persist(); return send(res, 200, { ok: 1 });
      }
    }
    // ---- Iba majiteľ ----
    if (!x.owner) return send(res, 403, { error: 'Iba majiteľ.' });
    switch (route) {
      case 'GET /api/admin/info': return send(res, 200, { dataDir: DATA_DIR, backupDir: BK_DIR, backupDir2: cfg.backupDir2 || '', backups: listBackups().slice(0, 100), urls: lanUrls(PORT), version: VERSION });
      case 'POST /api/admin/backup': return send(res, 200, { name: backupNow('rucne') });
      case 'POST /api/admin/backupdir': {
        const b = await body(req), d = String(b.dir || '').trim();
        if (d) { if (!path.isAbsolute(d)) return send(res, 400, { error: 'Zadaj celú cestu, napr. E:\\Zalohy portalu' }); try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); } catch (e) { return send(res, 400, { error: 'Do priečinka sa nedá zapisovať: ' + e.message }); } }
        cfg.backupDir2 = d; saveCfg(); if (d) backupNow('rucne');
        return send(res, 200, { ok: 1 });
      }
      case 'POST /api/admin/restore': {
        const b = await body(req), name = String(b.name || '');
        if (!/^zaloha_[\w-]+\.json$/.test(name)) return send(res, 400, { error: 'Neplatná záloha' });
        const restored = normalize(JSON.parse(fs.readFileSync(path.join(BK_DIR, name), 'utf8')));
        backupNow('pred-obnovou');
        restored.sessions = db.sessions; db = restored; dirty = true; persistNow(); reloadAll();
        return send(res, 200, { ok: 1 });
      }
      case 'POST /api/admin/resetpw': {
        const b = await body(req);
        if (!db.cols.users[b.uid]) return send(res, 404, { error: 'Používateľ neexistuje' });
        const pw = crypto.randomBytes(6).toString('base64url');
        setPassword(b.uid, pw); for (const [k, s] of Object.entries(db.sessions)) if (s.uid === b.uid) delete db.sessions[k];
        persist(); return send(res, 200, { password: pw });
      }
    }
    if (route === 'GET /api/admin/download') {
      persistNow();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="zaloha_${stamp()}.json"`, 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(Object.assign({}, db, { sessions: {} })));
    }
    return send(res, 404, { error: 'Nenájdené' });
  } catch (e) { console.error(e); return send(res, 500, { error: e.message }); }
}
function inviteCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (const b of crypto.randomBytes(8)) s += a[b % a.length]; return s.slice(0, 4) + '-' + s.slice(4); }

/* ================= Štart ================= */
function listen(port, tries) {
  const srv = http.createServer((q, r) => handle(q, r).catch(e => { console.error(e); try { send(r, 500, { error: 'Chyba servera' }); } catch (x) { } }));
  srv.on('error', e => { if (e.code === 'EADDRINUSE' && tries > 0) listen(port + 1, tries - 1); else { console.error('Server sa nespustil:', e.message); process.exit(1); } });
  srv.listen(port, '0.0.0.0', () => {
    PORT = port;
    const local = `http://localhost:${port}/`;
    console.log('\n  ==============================================');
    console.log('   FIREMNÝ PORTÁL ' + VERSION + ' beží');
    console.log('  ==============================================');
    console.log('   Na tomto PC:      ' + local);
    for (const u of lanUrls(port)) console.log('   Pre kolegov v sieti: ' + u);
    console.log('   Dáta:   ' + DATA_DIR);
    console.log('   Zálohy: ' + BK_DIR + (cfg.backupDir2 ? '  +  ' + cfg.backupDir2 : ''));
    console.log('\n   Toto okno nechaj otvorené, kým má portál fungovať.');
    console.log('   Zatvorením okna sa portál vypne (dáta sa uložia).\n');
    if (!process.env.FP_NO_BROWSER) {
      const cmd = WIN ? `start "" "${local}"` : process.platform === 'darwin' ? `open "${local}"` : `xdg-open "${local}"`;
      exec(cmd, () => { });
    }
  });
}
backupNow('spustenie');
setInterval(() => { if (changedSinceBackup) backupNow(); }, 60 * 60e3).unref();
setInterval(() => { const t = Date.now(); let ch = 0; for (const [k, s] of Object.entries(db.sessions)) if (s.exp < t) { delete db.sessions[k]; ch = 1; } if (ch) persist(); }, 6 * 36e5).unref();
function shutdown() { try { persistNow(); if (changedSinceBackup) backupNow(); } catch (e) { } process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown); process.on('SIGHUP', shutdown);
listen(Number(process.env.FP_PORT) || cfg.port || 8080, 10);

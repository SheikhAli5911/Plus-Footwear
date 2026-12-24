// Shoe factory hisaab — server
// Node.js (18+) built-in http server + PostgreSQL (DATABASE_URL).
// Agar DATABASE_URL na ho to data sirf memory mein rehta hai (sirf testing ke liye).

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const COLLS = ['production', 'material', 'invoice', 'party', 'payment', 'cheque', 'sreturn', 'parcha', 'supplier', 'spay', 'preturn', 'muse', 'stkadj', 'cash', 'sales', 'bijli', 'salary', 'employees', 'kharcha'];
const STAFF_READ = ['invoice', 'party', 'payment', 'cheque', 'sreturn', 'stkadj'], STAFF_WRITE = ['invoice']; const SESSION_DAYS = 1; let invLock = Promise.resolve();

// ---------- Password hashing ----------
function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function checkPass(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Storage ----------
let store;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  const q = (sql, p) => pool.query(sql, p);
  store = {
    kind: 'PostgreSQL',
    async init() {
      await q(`
        create table if not exists users(
          id serial primary key,
          username text unique not null,
          name text not null,
          role text not null default 'staff',
          pass text not null,
          created_at timestamptz default now());
        create table if not exists sessions(
          token text primary key,
          user_id int not null references users(id) on delete cascade,
          expires timestamptz not null);
        create table if not exists entries(
          coll text not null,
          id text not null,
          data jsonb not null,
          updated_by text,
          updated_at timestamptz default now(),
          primary key(coll, id)); create table if not exists audit(id bigserial primary key, at timestamptz default now(), by_user text, action text, coll text, eid text, before jsonb, after jsonb);`);
      await q('delete from sessions where expires < now()');
    },
    async countUsers() { return +(await q('select count(*) from users')).rows[0].count; },
    async userByName(u) { return (await q('select * from users where username=$1', [u])).rows[0]; },
    async users() { return (await q('select id,username,name,role from users order by id')).rows; },
    async addUser(u) {
      return (await q('insert into users(username,name,role,pass) values($1,$2,$3,$4) returning id,username,name,role',
        [u.username, u.name, u.role, u.pass])).rows[0];
    },
    async setPass(id, pass) { await q('update users set pass=$2 where id=$1', [id, pass]); },
    async delUser(id) { await q('delete from users where id=$1', [id]); },
    async newSession(token, uid, exp) { await q('insert into sessions(token,user_id,expires) values($1,$2,$3)', [token, uid, exp]); },
    async session(token) {
      return (await q(`select u.id,u.username,u.name,u.role,u.pass from sessions s join users u on u.id=s.user_id
                       where s.token=$1 and s.expires>now()`, [token])).rows[0];
    },
    async delSession(token) { await q('delete from sessions where token=$1', [token]); },
    async delSessionsOf(uid) { await q('delete from sessions where user_id=$1', [uid]); },
    async all() { return (await q('select coll,id,data from entries')).rows; },
    async put(c, id, data, by) {
      await q(`insert into entries(coll,id,data,updated_by,updated_at) values($1,$2,$3,$4,now())
               on conflict(coll,id) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now()`,
        [c, id, data, by]);
    },
    async del(c, id) { await q('delete from entries where coll=$1 and id=$2', [c, id]); }, async get(c, id) { const r = (await q('select data from entries where coll=$1 and id=$2', [c, id])).rows[0]; return r ? r.data : null; }, async log(a) { await q('insert into audit(by_user,action,coll,eid,before,after) values($1,$2,$3,$4,$5,$6)', [a.by, a.action, a.coll, a.eid, a.before, a.after]); }, async logs(f, t) { return (await q('select id,at,by_user,action,coll,eid,before,after from audit where at>=$1 and at<$2 order by id desc limit 2000', [f, t])).rows; }, async logGet(id) { return (await q('select * from audit where id=$1', [id])).rows[0]; },
  };
} else {
  const users = [], sessions = new Map(), entries = new Map(), audit = [];
  let nextId = 1;
  const pub = u => ({ id: u.id, username: u.username, name: u.name, role: u.role });
  store = {
    kind: 'memory (data save nahi hoga — DATABASE_URL lagayein)',
    async init() {},
    async countUsers() { return users.length; },
    async userByName(n) { return users.find(u => u.username === n); },
    async users() { return users.map(pub); },
    async addUser(u) {
      if (users.some(x => x.username === u.username)) { const e = new Error('dup'); e.code = '23505'; throw e; }
      const x = { ...u, id: nextId++ }; users.push(x); return pub(x);
    },
    async setPass(id, pass) { const u = users.find(x => x.id === id); if (u) u.pass = pass; },
    async delUser(id) { const i = users.findIndex(x => x.id === id); if (i >= 0) users.splice(i, 1); await this.delSessionsOf(id); },
    async newSession(t, uid, exp) { sessions.set(t, { uid, exp }); },
    async session(t) {
      const s = sessions.get(t); if (!s || s.exp < new Date()) return;
      return users.find(u => u.id === s.uid);
    },
    async delSession(t) { sessions.delete(t); },
    async delSessionsOf(uid) { for (const [t, s] of sessions) if (s.uid === uid) sessions.delete(t); },
    async all() { return [...entries.values()]; },
    async put(c, id, data) { entries.set(c + '/' + id, { coll: c, id, data }); },
    async del(c, id) { entries.delete(c + '/' + id); }, async get(c, id) { const e = entries.get(c + '/' + id); return e ? e.data : null; }, async log(a) { audit.push({ id: audit.length + 1, at: new Date(), by_user: a.by, action: a.action, coll: a.coll, eid: a.eid, before: a.before, after: a.after }); }, async logs(f, t) { return audit.filter(x => x.at >= f && x.at < t).reverse().slice(0, 2000); }, async logGet(id) { return audit.find(x => x.id === id); },
  };
}

// ---------- Helpers ----------
const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));const APPF={'/manifest.webmanifest':['application/manifest+json',JSON.stringify({"name":"PLUS FOOTWEAR","short_name":"Plus Footwear","start_url":"/","scope":"/","display":"standalone","background_color":"#1f4e9a","theme_color":"#1f4e9a","icons":[{"src":"/icon-192.png","sizes":"192x192","type":"image/png","purpose":"any maskable"}]})],'/sw.js':['text/javascript; charset=utf-8',`self.addEventListener('install',e=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<meta charset=utf-8><meta name=viewport content=width=device-width><body style=font-family:sans-serif;padding:40px;text-align:center><h2>Internet nahi hai</h2><p>Internet on kar ke app dobara kholein.</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})))});`],'/icon-192.png':['image/png',Buffer.from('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','base64')]};
async function audLog(me, action, c, id, before, after) { if (before && after && JSON.stringify(before) === JSON.stringify(after)) return; try { await store.log({ by: me.name + ' (' + me.username + ')', action, coll: c, eid: id, before: before || null, after: after || null }); } catch (e) { console.error('audit', e); } } const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};
function send(res, code, obj, extra = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...HEADERS, ...extra });
  res.end(JSON.stringify(obj));
}
function cookies(req) {
  const out = {};
  for (const p of String(req.headers.cookie || '').split(';')) {
    const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  }
  return out;
}
function isHttps(req) { return req.headers['x-forwarded-proto'] === 'https' || process.env.FORCE_SECURE_COOKIE === 'true'; }
function sidCookie(req, token, maxAge) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax` + (maxAge ? '' : '; Max-Age=0') + (isHttps(req) ? '; Secure' : '');
}
function readBody(req, limit = 100 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too big'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
const cleanUser = s => String(s || '').trim().toLowerCase();
const validUser = s => /^[a-z0-9._-]{3,30}$/.test(s);
const validId = s => /^[a-z0-9]{4,40}$/i.test(s);

// Login try limit: 10 ghalat koshishein 15 minute mein (har IP)
const fails = new Map();
function ipOf(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); }
function blocked(ip) {
  const f = fails.get(ip); if (!f) return false;
  if (Date.now() - f.first > 15 * 60e3) { fails.delete(ip); return false; }
  return f.n >= 10;
}
function addFail(ip) { const f = fails.get(ip); if (!f || Date.now() - f.first > 15 * 60e3) fails.set(ip, { n: 1, first: Date.now() }); else f.n++; }

// ---------- Routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...HEADERS });
    return res.end(INDEX);
  }
  if (req.method === 'GET' && APPF[p]) { res.writeHead(200, { 'Content-Type': APPF[p][0], 'Cache-Control': p === '/sw.js' ? 'no-cache' : 'public, max-age=86400', ...HEADERS }); return res.end(APPF[p][1]); }  if (p === '/health') return send(res, 200, { ok: true });
  if (!p.startsWith('/api/')) { res.writeHead(404, HEADERS); return res.end('Not found'); }

  // CSRF bachao: likhne wali requests JSON honi chahiyein aur isi site se aayein
  if (req.method !== 'GET') {
    if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { error: 'JSON required' });
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Invalid origin' });
  }

  if (p === '/api/login' && req.method === 'POST') {
    const ip = ipOf(req);
    if (blocked(ip)) return send(res, 429, { error: 'Too many failed attempts. Please try again in 15 minutes.' });
    const b = await readBody(req);
    const u = await store.userByName(cleanUser(b.username));
    if (!u || !checkPass(String(b.password || ''), u.pass)) { addFail(ip); return send(res, 401, { error: 'Incorrect username or password' }); }
    fails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    await store.newSession(token, u.id, new Date(Date.now() + SESSION_DAYS * 864e5));
    return send(res, 200, { user: { id: u.id, username: u.username, name: u.name, role: u.role } },
      { 'Set-Cookie': sidCookie(req, token, SESSION_DAYS * 86400) });
  }

  // Is ke baad sab ke liye login zaroori
  const token = cookies(req).sid;
  const me = token && await store.session(token);
  if (!me) return send(res, 401, { error: 'Please log in' });
  const owner = me.role === 'owner';
  const pubMe = { id: me.id, username: me.username, name: me.name, role: me.role };

  if (p === '/api/logout' && req.method === 'POST') {
    await store.delSession(token);
    return send(res, 200, { ok: true }, { 'Set-Cookie': sidCookie(req, '', 0) });
  }
  if (p === '/api/me' && req.method === 'GET') return send(res, 200, { user: pubMe });

  if (p === '/api/data' && req.method === 'GET') {
    const out = {}; for (const c of COLLS) out[c] = {};
    for (const r of await store.all()) if (out[r.coll] && (owner || STAFF_READ.includes(r.coll))) out[r.coll][r.id] = r.data;
    return send(res, 200, out);
  }

  let m = p.match(/^\/api\/e\/([a-z]+)\/([A-Za-z0-9]+)$/);
  if (m) {
    const [, c, id] = m;
    if (!COLLS.includes(c) || !validId(id)) return send(res, 400, { error: 'Invalid entry' }); if (!owner && !STAFF_WRITE.includes(c)) return send(res, 403, { error: 'Staff can only make bills' });
    if (req.method === 'PUT') {
      const b = await readBody(req, 20 * 1024); const before = await store.get(c, id);
      if (!b || typeof b !== 'object' || Array.isArray(b)) return send(res, 400, { error: 'Invalid data' });
      if (c === 'invoice') { const p = invLock.then(async () => { const rows = (await store.all()).filter(r => r.coll === 'invoice'); const ex = rows.find(r => r.id === id); const kd = b.kind === 'cash' ? 'cash' : ''; b.no = ex ? ex.data.no : rows.filter(r => ((r.data && r.data.kind) === 'cash' ? 'cash' : '') === kd).reduce((mx, r) => Math.max(mx, Number(r.data.no) || 0), 0) + 1; await store.put(c, id, b, me.name); await audLog(me, before ? 'edit' : 'add', c, id, before, b); }); invLock = p.catch(() => {}); await p; return send(res, 200, { ok: true, no: b.no }); } await store.put(c, id, b, me.name); await audLog(me, before ? 'edit' : 'add', c, id, before, b);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      if (!owner) return send(res, 403, { error: 'Only the owner can delete entries' });
      const before = await store.get(c, id); await store.del(c, id); if (before) await audLog(me, 'delete', c, id, before, null);
      return send(res, 200, { ok: true });
    }
  }

  if (p === '/api/password' && req.method === 'POST') {
    const b = await readBody(req);
    if (!checkPass(String(b.old || ''), me.pass)) return send(res, 400, { error: 'Current password is incorrect' });
    if (String(b.new || '').length < 6) return send(res, 400, { error: 'New password must be at least 6 characters' });
    await store.setPass(me.id, hashPass(String(b.new)));
    return send(res, 200, { ok: true });
  }

  // ----- Sirf owner -----
  if (p.startsWith('/api/users') || p.startsWith('/api/audit') || p === '/api/backup' || p === '/api/restore') {
    if (!owner) return send(res, 403, { error: 'Owner only' });
  }
  if (p === '/api/backup' && req.method === 'GET') {
    const rows = await store.all();
    return send(res, 200, { exported_at: new Date().toISOString(), entries: rows },
      { 'Content-Disposition': 'attachment; filename="factory-backup.json"' });
  }
  if (p === '/api/restore' && req.method === 'POST') { const b = await readBody(req, 5 * 1024 * 1024); const list = Array.isArray(b.entries) ? b.entries : []; let count = 0; for (const e of list) { if (!e || !COLLS.includes(e.coll) || !validId(String(e.id)) || !e.data || typeof e.data !== 'object' || Array.isArray(e.data)) continue; await store.put(e.coll, String(e.id), e.data, me.name); count++; } await audLog(me, 'backup-restore', '', '', null, { count }); return send(res, 200, { ok: true, count }); } if (p === '/api/audit' && req.method === 'GET') { const f = new Date((url.searchParams.get('from') || '2000-01-01') + 'T00:00:00+05:00'), t = new Date((url.searchParams.get('to') || '2999-01-01') + 'T00:00:00+05:00'); if (isNaN(f) || isNaN(t)) return send(res, 400, { error: 'Invalid date' }); t.setDate(t.getDate() + 1); return send(res, 200, { logs: await store.logs(f, t) }); } const aid = p.startsWith('/api/audit/') && p.endsWith('/undo') ? p.split('/')[3] : ''; if (aid && req.method === 'POST') { if (!/^[0-9]+$/.test(aid)) return send(res, 400, { error: 'Invalid' }); const a = await store.logGet(+aid); if (!a || !a.coll || !COLLS.includes(a.coll)) return send(res, 404, { error: 'Not found' }); const cur = await store.get(a.coll, a.eid); if (a.before) { await store.put(a.coll, a.eid, a.before, me.name); await audLog(me, 'restore', a.coll, a.eid, cur, a.before); } else if (cur) { await store.del(a.coll, a.eid); await audLog(me, 'restore', a.coll, a.eid, cur, null); } return send(res, 200, { ok: true }); } if (p === '/api/users' && req.method === 'GET') return send(res, 200, { users: await store.users() });
  if (p === '/api/users' && req.method === 'POST') {
    const b = await readBody(req);
    const username = cleanUser(b.username), name = String(b.name || '').trim().slice(0, 60);
    const role = b.role === 'owner' ? 'owner' : 'staff';
    if (!validUser(username)) return send(res, 400, { error: 'Username must be 3-30 characters: a-z, 0-9, . _ -' });
    if (!name) return send(res, 400, { error: 'Please enter a name' });
    if (String(b.password || '').length < 6) return send(res, 400, { error: 'Password must be at least 6 characters' });
    try {
      const u = await store.addUser({ username, name, role, pass: hashPass(String(b.password)) });
      return send(res, 200, { user: u });
    } catch (e) {
      if (e.code === '23505') return send(res, 400, { error: 'This username already exists' });
      throw e;
    }
  }
  m = p.match(/^\/api\/users\/(\d+)(\/password)?$/);
  if (m) {
    const id = +m[1];
    if (m[2] && req.method === 'POST') {
      const b = await readBody(req);
      if (String(b.password || '').length < 6) return send(res, 400, { error: 'Password must be at least 6 characters' });
      await store.setPass(id, hashPass(String(b.password)));
      await store.delSessionsOf(id);
      return send(res, 200, { ok: true });
    }
    if (!m[2] && req.method === 'DELETE') {
      if (id === me.id) return send(res, 400, { error: 'You cannot delete your own account' });
      await store.delUser(id);
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: 'Not found' });
}

// ---------- Start ----------
(async () => {
  await store.init();
  if (await store.countUsers() === 0) {
    const u = cleanUser(process.env.ADMIN_USER), pw = process.env.ADMIN_PASSWORD || '';
    if (validUser(u) && pw.length >= 6) {
      await store.addUser({ username: u, name: process.env.ADMIN_NAME || 'Owner', role: 'owner', pass: hashPass(pw) });
      console.log('Owner account bana diya:', u);
    } else {
      console.warn('Koi user nahi hai. ADMIN_USER aur ADMIN_PASSWORD (6+ harf) set karein, phir restart karein.');
    }
  }
  http.createServer((req, res) => {
    handle(req, res).catch(e => {
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
      if (!e.status) console.error(e);
    });
  }).listen(PORT, () => console.log(`Chal raha hai: port ${PORT}, storage: ${store.kind}`));
})().catch(e => { console.error('Start nahi ho saka:', e); process.exit(1); });

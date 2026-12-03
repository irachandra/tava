// HTTP layer: routing, sessions, sign-in links, same-origin protection, body and rate limits, cached static files.
import http from 'node:http';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, extname, dirname, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID, createHash} from 'node:crypto';
import {gzipSync, brotliCompressSync} from 'node:zlib';
import * as S from './services.mjs';
import {AppError, fail} from '../public/domain.mjs';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png'};
const MAX_BODY = 64 * 1024;
const COOKIE = 'tc_session';
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
};

// Static files are read once at startup, compressed and fingerprinted, so serving is a map lookup.
function loadStatic() {
  const files = new Map();
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const body = readFileSync(full), type = TYPES[extname(full)] || 'application/octet-stream';
      const text = /^(text|application\/(json|manifest)|image\/svg)/.test(type);
      files.set('/' + relative(PUBLIC, full).split(sep).join('/'), {body, type, etag: '"' + createHash('sha1').update(body).digest('base64url').slice(0, 16) + '"',
        br: text ? brotliCompressSync(body) : null, gz: text ? gzipSync(body) : null});
    }
  };
  walk(PUBLIC);
  return files;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0, tooBig = false; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { tooBig = true; chunks.length = 0; } else if (!tooBig) chunks.push(c); });
    req.on('end', () => {
      if (tooBig) return reject(new AppError('Request is too large.', 413));
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {}); }
      catch { reject(new AppError('Send valid JSON.', 400)); }
    });
    req.on('error', reject);
  });
}
const cookieOf = req => Object.fromEntries((req.headers.cookie || '').split(';').map(p => p.trim().split('=')).filter(p => p.length === 2))[COOKIE];
const hostOf = origin => { try { return new URL(origin).host; } catch { return null; } };

// Options: demo (fictional account picker + sign-in links returned in responses), mailer(to, subject, text),
// trustProxy (use X-Forwarded-For for client IPs), secureCookie, limitPerMinute, now.
export function createApp(db, {now = () => Date.now(), secureCookie = false, limitPerMinute = 120, demo = false, trustProxy = false,
  mailer = (to, subject, text) => console.log(`[mail to ${to}] ${subject}\n${text}`), baseUrl = 'http://localhost:8787'} = {}) {
  const STATIC = loadStatic();
  const cookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  const ipOf = req => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';
  const startSession = (res, s) => { res.setHeader('Set-Cookie', cookie(s.token, 1209600)); return s.user; };
  function sendLink(login) {
    if (!login) return null;
    const link = `${baseUrl}/#login/${login.token}`;
    mailer(login.user.email, 'Your Tidy Chef sign-in link', `Sign in to Tidy Chef: ${link}\nThis link works once and expires in ${S.LOGIN_MINUTES} minutes.`);
    return link;
  }

  async function api(req, res, url, user, token) {
    const m = req.method, parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean), [a, b, c] = parts;
    const q = Object.fromEntries(url.searchParams);
    const t = now();
    const body = m === 'GET' ? {} : await readBody(req);
    const route = `${m} /${parts.map((p, i) => i && /^[0-9a-f-]{20,}$/i.test(p) ? ':id' : p).join('/')}`;
    if (!user && m !== 'GET') S.hit(db, 'ip:' + ipOf(req), 30, 60000, t);
    switch (route) {
      case 'GET /bootstrap': return {...S.bootstrap(db, user, t), demo};
      case 'GET /feed': return S.feed(db, q);
      case 'GET /chefs/:id': return S.publicChef(db, b);
      case 'POST /auth/link': {
        S.hit(db, 'email:' + String(body.email || '').toLowerCase(), 5, 10 * 60000, t);
        const link = sendLink(S.requestLogin(db, body.email, t));
        return {ok: true, ...(demo && link ? {link} : {})};
      }
      case 'POST /auth/verify': { const u = startSession(res, S.verifyLogin(db, body.token, t)); if (token) S.signOut(db, token); return S.bootstrap(db, u, t); }
      case 'POST /accounts': {
        const u = S.createAccount(db, body, t);
        if (demo) return S.bootstrap(db, startSession(res, S.signIn(db, u.id, t)), t);
        sendLink(S.requestLogin(db, u.email, t));
        return {ok: true, check_email: true};
      }
      case 'DELETE /session': S.signOut(db, token); res.setHeader('Set-Cookie', cookie('', 0)); return {ok: true};
    }
    if (demo) switch (route) {
      case 'GET /accounts': return S.demoAccounts(db);
      case 'POST /session': { const u = startSession(res, S.signIn(db, body.user_id, t)); if (token) S.signOut(db, token); return S.bootstrap(db, u, t); }
    }
    if (!user) fail('Sign in to continue.', 401);
    if (m !== 'GET') S.hit(db, 'user:' + user.id, limitPerMinute, 60000, t);
    switch (route) {
      case 'GET /notifications': return S.notifications(db, user);
      case 'POST /notifications/read': return S.markNotificationsRead(db, user, t);
      case 'GET /household': return S.myHousehold(db, user);
      case 'PUT /household': return S.saveHousehold(db, user, body, t);
      case 'POST /playbook': return S.addPlaybookEntry(db, user, body, t);
      case 'DELETE /playbook/:id': return S.removePlaybookEntry(db, user, b, t);
      case 'GET /matches': return S.matches(db, user, q, t);
      case 'POST /quote': return S.quoteFor(db, user, body);
      case 'POST /trials': return S.bookTrial(db, user, body, t);
      case 'GET /plans': return S.myPlans(db, user, t);
      case 'POST /plans': return S.startPlan(db, user, body, t);
      case 'POST /plans/:id/backup': return S.setBackup(db, user, b, body, t);
      case 'POST /plans/:id/pause': case 'POST /plans/:id/resume': case 'POST /plans/:id/end': return S.changePlan(db, user, b, c, t);
      case 'GET /visits': return S.myVisits(db, user, t);
      case 'GET /visits/:id': return S.visitDetail(db, user, b, t);
      case 'POST /visits/:id/menu': return S.proposeMenu(db, user, b, body, t);
      case 'POST /visits/:id/menu-response': return S.respondMenu(db, user, b, body, t);
      case 'POST /visits/:id/advance': return S.advanceVisit(db, user, b, body, t);
      case 'POST /visits/:id/checklist': return S.saveChecklist(db, user, b, body, t);
      case 'POST /visits/:id/receipts': return S.addReceipt(db, user, b, body, t);
      case 'POST /visits/:id/groceries': return S.respondGroceries(db, user, b, body, t);
      case 'POST /visits/:id/cancel': return S.cancelVisit(db, user, b, body, t);
      case 'POST /visits/:id/call-out': return S.callOut(db, user, b, body, t);
      case 'POST /visits/:id/offer': return S.respondOffer(db, user, b, body, t);
      case 'POST /visits/:id/fallback': return S.chooseFallback(db, user, b, body, t);
      case 'POST /visits/:id/rate': return S.rateVisit(db, user, b, body, t);
      case 'POST /visits/:id/issues': return S.reportIssue(db, user, b, body, t);
      case 'GET /chef': return S.myChef(db, user);
      case 'PUT /chef': return S.saveChef(db, user, body, t);
      case 'POST /chef/submit': return S.submitChef(db, user);
      case 'POST /dishes': return S.addDish(db, user, body, t);
      case 'DELETE /dishes/:id': return S.removeDish(db, user, b);
      case 'GET /availability': return S.myAvailability(db, user, t);
      case 'POST /availability': return S.addAvailability(db, user, body, t);
      case 'DELETE /availability/:id': return S.removeAvailability(db, user, b, t);
      case 'POST /posts': return S.createPost(db, user, body, t);
      case 'GET /ops': return S.opsBoard(db, user, t);
      case 'POST /ops/chefs/:id': return S.vetChef(db, user, c ?? b, body, t);
      case 'GET /ops/visits/:id/eligible': return S.eligibleFor(db, user, c);
      case 'POST /ops/visits/:id/assign': return S.assignChef(db, user, c, body, t);
      case 'POST /ops/issues/:id/resolve': return S.resolveIssue(db, user, c, body, t);
      case 'POST /ops/scheduler': if (user.role !== 'ops') fail('Not allowed.', 403); return S.runScheduler(db, t);
    }
    fail('Not found.', 404);
  }

  function serveStatic(req, res, url) {
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400, {'Content-Type': 'text/plain', ...SECURITY}); return res.end('Bad request'); }
    if (path === '/') path = '/index.html';
    const f = STATIC.get(path);
    if (!f || path.includes('\0')) { res.writeHead(path.includes('..') ? 403 : 404, {'Content-Type': 'text/plain', ...SECURITY}); return res.end('Not found'); }
    const headers = {'Content-Type': f.type, 'Cache-Control': 'no-cache', ETag: f.etag, Vary: 'Accept-Encoding', ...SECURITY};
    if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
    const enc = String(req.headers['accept-encoding'] || '');
    let body = f.body;
    if (f.br && /\bbr\b/.test(enc)) { body = f.br; headers['Content-Encoding'] = 'br'; }
    else if (f.gz && /\bgzip\b/.test(enc)) { body = f.gz; headers['Content-Encoding'] = 'gzip'; }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return http.createServer(async (req, res) => {
    const requestId = randomUUID().slice(0, 8);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
      if (!['GET', 'HEAD'].includes(req.method)) {
        const origin = req.headers.origin, host = req.headers.host;
        if (origin && hostOf(origin) !== host) fail('Cross-site requests are not allowed.', 403);
        if (req.headers['sec-fetch-site'] === 'cross-site') fail('Cross-site requests are not allowed.', 403);
        if (!(req.headers['content-type'] || '').includes('application/json') && req.method !== 'DELETE') fail('Send JSON.', 415);
      }
      const token = cookieOf(req);
      const user = S.sessionUser(db, token, now());
      const value = await api(req, res, url, user, token);
      res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Request-ID': requestId, ...SECURITY});
      res.end(JSON.stringify(value ?? null));
    } catch (e) {
      const status = e instanceof AppError ? e.status : 500;
      if (status === 500) console.error(`[${requestId}]`, e);
      if (res.headersSent) return res.end();
      res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Request-ID': requestId, ...SECURITY});
      res.end(JSON.stringify({error: status === 500 ? 'Something went wrong on our side.' : e.message, requestId}));
    }
  });
}

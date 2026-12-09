// HTTP API as a plain Request -> Response function: routing, sessions, sign-in links, same-origin
// protection, body and rate limits. Runs unchanged on Cloudflare Workers and in Node tests.
import * as S from './services.mjs';
import {AppError, fail, BRAND} from '../domain.mjs';

const MAX_BODY = 64 * 1024;
export const COOKIE = 'tc_session';
const JSON_HEADERS = {'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'};

async function readBody(req) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) fail('Request is too large.', 413);
  const text = await req.text();
  if (text.length > MAX_BODY) fail('Request is too large.', 413);
  if (!text) return {};
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch { fail('Send valid JSON.', 400); }
}
const cookieOf = req => {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === COOKIE && v) return v;
  }
  return null;
};
const hostOf = origin => { try { return new URL(origin).host; } catch { return null; } };

// Demo sign-in links are returned in the API response. Production requires a configured sender.
export function resendMailer(env) {
  return async (to, subject, text, key) => {
    if (!env.RESEND_API_KEY && env.DEMO === 'true') return;
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM || env.EMAIL_FROM.includes('@example.com')) {
      console.error(JSON.stringify({event: 'email_config_missing'}));
      fail('Email is temporarily unavailable. Try again later.', 503);
    }
    const headers = {Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json'};
    if (key) headers['Idempotency-Key'] = key;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers, signal: AbortSignal.timeout(10000),
        body: JSON.stringify({from: env.EMAIL_FROM, to, subject, text}),
      });
      if (response.ok) return;
      console.error(JSON.stringify({event: 'email_failed', status: response.status}));
    } catch {
      console.error(JSON.stringify({event: 'email_failed', reason: 'network'}));
    }
    fail('Email is temporarily unavailable. Try again later.', 503);
  };
}

// Only known quiz fields and the selected chef may travel with a sign-in link.
function bookingDraft(body) {
  const draft = body.booking_draft;
  if (!draft || typeof draft !== 'object') return null;
  const chef = typeof draft.chef === 'string' && /^[0-9a-f-]{36}$/.test(draft.chef) ? draft.chef : '';
  const q = draft.quiz;
  const quiz = q && typeof q === 'object' ? {
    neighborhood: String(q.neighborhood || '').slice(0, 70), tier: String(q.tier || '').slice(0, 30), people: Number(q.people),
    grocery_mode: 'chef_shops', other_allergies: String(q.other_allergies || '').slice(0, 200),
    ...Object.fromEntries(['allergies', 'diets', 'goals'].map(k => [k, Array.isArray(q[k]) ? q[k].slice(0, 24).map(v => String(v).slice(0, 60)) : []])),
  } : null;
  return chef || quiz ? {chef, quiz} : null;
}

// opts: db, now(), demo, mailer(to, subject, text), secureCookie, ip, limitPerMinute
export async function handleApi(req, opts) {
  const {db, now = () => Date.now(), demo = false, secureCookie = true, ip = 'unknown', limitPerMinute = 120,
    mailer = () => { if (!demo) fail('Email is temporarily unavailable. Try again later.', 503); }} = opts;
  const requestId = crypto.randomUUID().slice(0, 8);
  const setCookies = [];
  const cookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
  const startSession = s => { setCookies.push(cookie(s.token, 1209600)); return s.user; };
  const respond = (status, value) => {
    const headers = new Headers({...JSON_HEADERS, 'X-Request-ID': requestId});
    for (const c of setCookies) headers.append('Set-Cookie', c);
    return new Response(JSON.stringify(value ?? null), {status, headers});
  };
  try {
    const url = new URL(req.url);
    const m = req.method;
    // Pictures: served as files (cacheable, public: they are shown on public profiles), uploaded as raw bytes.
    const photoGet = url.pathname.match(/^\/api\/photos\/([0-9a-f-]{36})$/);
    if (photoGet && (m === 'GET' || m === 'HEAD')) {
      const p = await S.getPhoto(db, photoGet[1]);
      return new Response(m === 'HEAD' ? null : p.bytes, {status: 200, headers: {'Content-Type': p.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff'}});
    }
    const isUpload = url.pathname === '/api/photos' && m === 'POST';
    if (!['GET', 'HEAD'].includes(m)) {
      const origin = req.headers.get('origin');
      if (origin && hostOf(origin) !== url.host) fail('Cross-site requests are not allowed.', 403);
      if (req.headers.get('sec-fetch-site') === 'cross-site') fail('Cross-site requests are not allowed.', 403);
      if (!isUpload && !(req.headers.get('content-type') || '').includes('application/json') && m !== 'DELETE') fail('Send JSON.', 415);
    }
    if (isUpload) {
      const u = await S.sessionUser(db, cookieOf(req), now());
      if (!u) fail('Sign in to continue.', 401);
      await S.hit(db, 'photo:' + u.id, 30, 60000, now());
      const len = Number(req.headers.get('content-length') || 0);
      if (len > S.PHOTO_MAX_BYTES) fail('That picture is too large. Try a smaller one.', 413);
      const bytes = new Uint8Array(await req.arrayBuffer());
      return respond(200, await S.savePhoto(db, u, (req.headers.get('content-type') || '').split(';')[0].trim(), bytes, now()));
    }
    const token = cookieOf(req);
    const t = now();
    const user = await S.sessionUser(db, token, t);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean), [, b, c] = parts;
    const q = Object.fromEntries(url.searchParams);
    const body = m === 'GET' || m === 'HEAD' ? {} : await readBody(req);
    const route = `${m === 'HEAD' ? 'GET' : m} /${parts.map((p, i) => i && /^[0-9a-f-]{20,}$/i.test(p) ? ':id' : p).join('/')}`;
    // Awaited rather than deferred: the email is the whole point of the request, and Resend answers in ~100ms.
    const sendLink = async login => {
      if (!login) return null;
      const link = `${url.origin}/login/${login.token}`;
      await mailer(login.user.email, `Your ${BRAND.name} sign-in link`, `Sign in to ${BRAND.name}: ${link}\nThis link works once and expires in ${S.LOGIN_MINUTES} minutes.`);
      return link;
    };
    // Analytics beacons have their own allowance, so they never use up the sign-in limit.
    const isTrack = url.pathname === '/api/track';
    if (!user && m !== 'GET' && m !== 'HEAD' && !isTrack) await S.hit(db, 'ip:' + ip, 30, 60000, t);

    const value = await (async () => {
      switch (route) {
        case 'GET /health': return {ok: true};
        case 'GET /bootstrap': return {...await S.bootstrap(db, user, t), demo};
        case 'GET /feed': return S.feed(db, q);
        case 'GET /chefs': return S.browseChefs(db, q);
        case 'GET /chefs/:id': return S.publicChef(db, b);
        case 'GET /guest/matches': return S.guestMatches(db, q, t);
        case 'POST /track': await S.hit(db, 'track:' + ip, 240, 60000, t); return S.track(db, user, body, t);
        case 'POST /auth/link': {
          await S.hit(db, 'email:' + String(body.email || '').toLowerCase(), 5, 10 * 60000, t);
          const link = await sendLink(await S.requestLogin(db, body.email, t, bookingDraft(body)));
          return {ok: true, ...(demo && link ? {link} : {})};
        }
        case 'POST /auth/verify': {
          const session = await S.verifyLogin(db, body.token, t);
          const u = startSession(session);
          if (token) await S.signOut(db, token);
          return {...await S.bootstrap(db, u, t), booking_draft: session.bookingDraft};
        }
        case 'POST /accounts': {
          const u = await S.createAccount(db, body, t);
          if (demo) return S.bootstrap(db, startSession(await S.signIn(db, u.id, t)), t);
          await sendLink(await S.requestLogin(db, u.email, t, bookingDraft(body)));
          return {ok: true, check_email: true};
        }
        case 'DELETE /session': await S.signOut(db, token); setCookies.push(cookie('', 0)); return {ok: true};
      }
      if (demo) switch (route) {
        case 'GET /accounts': return S.demoAccounts(db);
        case 'POST /session': {
          const u = startSession(await S.signIn(db, body.user_id, t));
          if (token) await S.signOut(db, token);
          return S.bootstrap(db, u, t);
        }
      }
      if (!user) fail('Sign in to continue.', 401);
      if (m !== 'GET' && m !== 'HEAD') await S.hit(db, 'user:' + user.id, limitPerMinute, 60000, t);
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
        case 'GET /plans/preview': return S.planPreview(db, user, q, t);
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
        case 'POST /dishes/:id/restore': return S.restoreDish(db, user, b);
        case 'POST /dishes/:id/photo': return S.setDishPhoto(db, user, b, body);
        case 'POST /chef/photo': return S.setChefPhoto(db, user, body, t);
        case 'GET /availability': return S.myAvailability(db, user, t);
        case 'POST /availability': return S.addAvailability(db, user, body, t);
        case 'POST /availability/week': return S.setUsualWeek(db, user, body, t);
        case 'POST /availability/clear': return S.clearDays(db, user, body, t);
        case 'POST /availability/confirm': return S.confirmCalendar(db, user, t);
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
    })();
    return respond(200, value);
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(JSON.stringify({event: 'api_error', requestId, message: String(e?.message || e), stack: e?.stack}));
    return respond(status, {error: status === 500 ? 'Something went wrong on our side.' : e.message, requestId});
  }
}

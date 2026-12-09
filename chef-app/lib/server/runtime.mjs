// Per-request database access on Cloudflare Workers.
// A Workers isolate may not reuse a socket opened by another request, so each request opens a small
// postgres.js client over Hyperdrive (which keeps the real connections pooled and warm near the database)
// and closes it when the response is done.
import {openPostgres} from './db.mjs';
import * as S from './services.mjs';
import {resendMailer} from './api.mjs';

export async function withDb(env, ctx, fn) {
  const url = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
  if (!url) throw new Error('No database configured: add a HYPERDRIVE binding or DATABASE_URL.');
  const db = await openPostgres(url, {max: 3, cacheKey: 'app'});
  try { return await fn(db); }
  finally { const done = db.close(); ctx?.waitUntil ? ctx.waitUntil(done) : await done; }
}

export async function runCron(env, cron, now = Date.now()) {
  try { return await cronOnce(env, cron, now); }
  catch (e) { console.error(JSON.stringify({event: 'cron_failed', cron, message: String(e?.message || e), stack: e?.stack})); throw e; }
}
async function cronOnce(env, cron, now) {
  return withDb(env, null, async db => {
    const swept = await S.sweepOffers(db, now);
    let scheduled = null;
    if (cron !== '* * * * *') scheduled = await S.runScheduler(db, now);
    const emailed = cron === '* * * * *' && !(env.DEMO === 'true' && !env.RESEND_API_KEY)
      ? await S.emailDigests(db, resendMailer(env), now, env.APP_URL || '') : 0;
    console.log(JSON.stringify({event: 'cron', cron, swept, scheduled, emailed}));
    return {swept, scheduled, emailed};
  });
}

import {env as cfEnv} from 'cloudflare:workers';

const env = cfEnv as unknown as Env;
import {withDb} from '../../../lib/server/runtime.mjs';
import {handleApi, resendMailer} from '../../../lib/server/api.mjs';

export const dynamic = 'force-dynamic';

async function handle(req: Request) {
  return withDb(env, null, (db: unknown) => handleApi(req, {
    db,
    demo: env.DEMO === 'true',
    secureCookie: new URL(req.url).protocol === 'https:',
    ip: req.headers.get('cf-connecting-ip') || 'unknown',
    mailer: resendMailer(env),
  }));
}
export {handle as GET, handle as HEAD, handle as POST, handle as PUT, handle as DELETE};

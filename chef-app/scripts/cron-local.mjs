// Runs the cron jobs once against a database: `npm run cron` (local PGlite) or DATABASE_URL=... npm run cron.
// (Wrangler's local `--test-scheduled` endpoint fails for Workers with static assets, so cron logic is exercised here.)
import {runCron} from '../lib/server/runtime.mjs';
const env = {DATABASE_URL: process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:54329/postgres', RESEND_API_KEY: process.env.RESEND_API_KEY, EMAIL_FROM: process.env.EMAIL_FROM};
await runCron(env, process.argv[2] || '7 * * * *');

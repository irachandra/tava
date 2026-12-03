import vinext from 'vinext';
import {defineConfig} from 'vite';
import {cloudflare} from '@cloudflare/vite-plugin';

// Local dev: the Hyperdrive binding points at the PGlite server from `npm run db`.
// Production: wrangler.jsonc's Hyperdrive id points at Supabase.
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE ||= process.env.LOCAL_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:54329/postgres';

export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {name: 'rsc', childEnvironments: ['ssr']},
      inspectorPort: false,
    }),
  ],
});

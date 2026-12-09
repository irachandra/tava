import {migrate, openPostgres} from '../lib/server/db.mjs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the database you intend to migrate.');
const db = await openPostgres(url, {max: 1});
try {
  await migrate(db);
  console.log('Tava database migrations are up to date.');
} finally {
  await db.close();
}

import postgres from 'postgres';
const sql = postgres({host: '127.0.0.1', port: 54329, username: 'postgres', database: 'postgres', max: 1});
const q = process.argv[2];
const r = await sql.unsafe(q);
console.log(JSON.stringify(r));
await sql.end();

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import * as domain from '../lib/domain.mjs';
import * as httpPolicy from '../lib/tidy/http-policy.mjs';
import * as notificationPolicy from '../lib/tidy/notification-policy.mjs';

// Execute the actual job/operations modules and SQL. Inject only the scheduled
// notification processor, clock, Cloudflare storage, and privacy-safe logger.
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 const clock={now:Date.parse('2026-10-22T00:00:00Z')},logs=[],controls={calls:0,async process(){return {reminders:0,claimed:0,accepted:0,delivered:0,failed:0,disabled:0};}};
 class ClockDate extends Date{constructor(...args){super(...(args.length?args:[clock.now]));}static now(){return clock.now;}}
 const binding={prepare(query){return {bind(...args){return statement(query,args);}};},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>s.runSync());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 function statement(query,args){return {async first(){return db.prepare(query).get(...args)||null;},async all(){return {results:db.prepare(query).all(...args)};},async run(){return this.runSync();},runSync(){const r=db.prepare(query).run(...args);return {meta:{changes:Number(r.changes)}};}};}
 function load(file,dependencies){const out={};const code=ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;new Function('exports','require','Date','console',code)(out,name=>{assert.ok(name in dependencies,'Unexpected dependency '+name);return dependencies[name];},ClockDate,{error:message=>logs.push(message)});return out;}
 const env={DB:binding,BUCKET:{async head(){return null;}}};
 const store=load('../lib/tidy/store.ts',{'cloudflare:workers':{env},'../domain.mjs':domain,'./http-policy.mjs':httpPolicy});
 const operations=load('../lib/tidy/operations.ts',{'cloudflare:workers':{env},'./http-policy.mjs':httpPolicy,'./notification-policy.mjs':notificationPolicy,'./store':store});
 const jobs=load('../lib/tidy/jobs.ts',{'./store':store,'./operations':operations,'./notifications':{async runNotificationMaintenance(){controls.calls++;return controls.process();}}});
 const user=id=>({userId:id,displayName:'Fixture User',email:id+'@example.test'});
 const row=()=>db.prepare("SELECT * FROM worker_jobs WHERE id='notifications'").get();
 return {db,clock,logs,controls,env,user,row,...operations,...jobs};
}

test('simultaneous request/scheduled jobs acquire one durable lease and prune expired diagnostics',async()=>{
 const f=fixture();try{
  let release;const gate=new Promise(resolve=>{release=resolve;});f.controls.process=async()=>{await gate;return {reminders:2,accepted:1};};
  f.db.prepare("INSERT INTO request_limits(key,count,expires_at) VALUES('expired',1,'2020-01-01')").run();f.db.prepare("INSERT INTO request_failures(id,user_id,route,method,status,category,created_at) VALUES('expired','person','/api/tidy/bookings/:id','POST',500,'backend_failure','2020-01-01')").run();
  const work=Promise.all([f.runBackgroundJobs('request'),f.runBackgroundJobs('scheduled')]);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.controls.calls,1);assert.equal(f.row().status,'running');assert.equal(f.row().lease_until,new Date(f.clock.now+120000).toISOString());release();await work;
  assert.equal(f.row().status,'succeeded');assert.deepEqual(JSON.parse(f.row().summary),{reminders:2,accepted:1});assert.equal(f.row().lease_until,new Date(f.clock.now).toISOString());assert.equal(f.db.prepare('SELECT count(*) AS n FROM request_limits').get().n,0);assert.equal(f.db.prepare('SELECT count(*) AS n FROM request_failures').get().n,0);
  await f.runBackgroundJobs('request');assert.equal(f.controls.calls,1,'minimum interval prevents repeated work on every page request');f.clock.now+=60000;await f.runBackgroundJobs('scheduled');assert.equal(f.controls.calls,2);
 }finally{f.db.close();}
});

test('a failed processor releases the lease, records failure safely, and recovers after the interval',async()=>{
 const f=fixture();try{
  f.controls.process=async()=>{throw new Error('secret recipient@example.test 123 Private Lane');};
  await f.runBackgroundJobs('scheduled');const failed=f.row();assert.equal(failed.status,'failed');assert.equal(failed.lease_until,new Date(f.clock.now).toISOString());assert.ok(failed.finished_at);assert.equal(failed.summary,'Processing failed; inspect worker logs.');assert.equal(f.logs.length,1);assert.equal(JSON.parse(f.logs[0]).event,'tidy_background_failed');assert.doesNotMatch(f.logs.join(''),/secret|recipient|Private/);
  await f.runBackgroundJobs('request');assert.equal(f.controls.calls,1);f.clock.now+=60000;f.controls.process=async()=>({reminders:0,accepted:0});await f.runBackgroundJobs('scheduled');assert.equal(f.row().status,'succeeded');assert.equal(f.controls.calls,2);
 }finally{f.db.close();}
});

test('an expired abandoned lease can be reclaimed but a live lease cannot',async()=>{
 const f=fixture();try{
  f.db.prepare("INSERT INTO worker_jobs(id,source,status,started_at,lease_until,next_run_at) VALUES('notifications','scheduled','running',?,?,?)").run(new Date(f.clock.now-180000).toISOString(),new Date(f.clock.now+1).toISOString(),new Date(f.clock.now-60000).toISOString());
  await f.runBackgroundJobs('request');assert.equal(f.controls.calls,0);f.clock.now+=2;await f.runBackgroundJobs('request');assert.equal(f.controls.calls,1);assert.equal(f.row().status,'succeeded');
 }finally{f.db.close();}
});

test('rate windows return 429 with retry timing and isolate users and operation groups',async()=>{
 const f=fixture();try{
  for(let i=0;i<5;i++)await f.enforceLimit(f.user('first'),'bookings/secret-booking/help');
  await assert.rejects(f.enforceLimit(f.user('first'),'support/review'),e=>e.status===429&&e.retryAfter===600);
  await f.enforceLimit(f.user('second'),'support/review');await f.enforceLimit(f.user('first'),'bookings');await f.enforceLimit(f.user('first'),'profile');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM request_limits').get().n,4);
  f.clock.now+=599000;await assert.rejects(f.enforceLimit(f.user('first'),'support/review'),e=>e.status===429&&e.retryAfter===1);f.clock.now+=1000;await f.enforceLimit(f.user('first'),'support/review');
  assert.equal(f.db.prepare("SELECT count FROM request_limits WHERE key LIKE 'second:issue:%'").get().count,1);
 }finally{f.db.close();}
});

test('operations diagnostics omit bodies/identities and are scoped to the requesting account',async()=>{
 const f=fixture();try{
  await f.recordFailure('first-error',f.user('first'),'bookings/private-visit-id/photos','POST',503);await f.recordFailure('other-error',f.user('second'),'support/private-issue-id/update','POST',500);await f.recordFailure('guest-error',null,'unknown/private-address@example.test','POST',500);
  const response=await f.operationsRoute(new Request('https://example.test/api/tidy/operations'),['operations'],f.user('first'));const result=await response.json();assert.equal(result.database,'available');assert.equal(result.photos,'available');assert.equal(result.externalDelivery,'disabled');assert.equal(result.recentErrors.length,1);assert.equal(result.recentErrors[0].id,'first-error');assert.equal(result.recentErrors[0].route,'/api/tidy/bookings/:id/photos');assert.equal(result.recentErrors[0].category,'service_unavailable');assert.equal(result.recentErrors[0].user_id,undefined);assert.doesNotMatch(JSON.stringify(result),/private-visit|private-issue|private-address|example\.test|other-error|guest-error/);
  f.env.BUCKET.head=async()=>{throw new Error('secret storage failure');};const unavailable=await f.operationsRoute(new Request('https://example.test/api/tidy/operations'),['operations'],f.user('second'));assert.equal((await unavailable.json()).photos,'unavailable');assert.equal(await f.operationsRoute(new Request('https://example.test/api/tidy/operations',{method:'POST'}),['operations'],f.user('first')),null);
 }finally{f.db.close();}
});

test('failure recording tolerates database loss without exposing original error details',async()=>{
 const f=fixture();try{
  f.db.exec('DROP TABLE request_failures');await assert.doesNotReject(f.recordFailure('diagnostic-id',f.user('first'),'bookings/hidden-id/help','POST',500));assert.equal(f.logs.length,0);
 }finally{f.db.close();}
});

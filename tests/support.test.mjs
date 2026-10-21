import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import * as domain from '../lib/domain.mjs';
import * as rules from '../public/rules.mjs';
import * as httpPolicy from '../lib/tidy/http-policy.mjs';

// Run the production handlers and store SQL against SQLite with real migrated
// tables, foreign keys, and triggers; only the Cloudflare binding is adapted.
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 const binding={prepare(query){return {bind(...args){return statement(query,args);}};},async batch(statements){db.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.runSync());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 function statement(query,args){return {async first(){return db.prepare(query).get(...args)||null;},async all(){return {results:db.prepare(query).all(...args)};},async run(){return this.runSync();},runSync(){const r=db.prepare(query).run(...args);return {meta:{changes:Number(r.changes)}};}};}
 function load(file,dependencies){const out={};const code=ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;new Function('exports','require',code)(out,name=>{assert.ok(name in dependencies,'Unexpected dependency '+name);return dependencies[name];});return out;}
 const objects=new Map(),bucket={async put(key,value){objects.set(key,value);},async delete(key){objects.delete(key);},async get(key){return objects.has(key)?{body:objects.get(key)}:null;}},env={DB:binding,BUCKET:bucket};
 const store=load('../lib/tidy/store.ts',{'cloudflare:workers':{env},'../domain.mjs':domain,'./http-policy.mjs':httpPolicy});
 const support=load('../lib/tidy/support.ts',{'../domain.mjs':domain,'../../public/rules.mjs':rules,'./store':store});
 const visits=load('../lib/tidy/visits.ts',{'cloudflare:workers':{env},'../domain.mjs':domain,'./availability':{freeSlots:async()=>[]},'./store':store,'./support':support,'./http-policy.mjs':httpPolicy});
 const run=(query,...args)=>db.prepare(query).run(...args);
 for(const [id,owner] of [['company','provider'],['other-company','stranger']])run("INSERT INTO companies(id,owner_id,name,market,kind,rate,description,services,published,created_at) VALUES(?,?,?,'nova','company',4500,'Fixture','[]',1,'2026-01-01')",id,owner,id);
 run("INSERT INTO team(id,company_id,name,role,active) VALUES('cleaner','company','Test Cleaner','Cleaner',1)");
 run("INSERT INTO slots(id,company_id,team_id,date,start,end,active) VALUES('slot','company','cleaner','2020-01-01',600,1080,1)");
 run("INSERT INTO bookings(id,customer_id,company_id,slot_id,status,snapshot,checklist,cleaning,extras,fee,total,minutes,request_key,created_at,updated_at) VALUES('booking','customer','company','slot','confirmed','{\"market\":\"nova\",\"service\":\"standard\"}','[]',10000,0,1000,11000,120,'fixture','2026-01-01','2026-01-01')");
 const users={provider:{userId:'provider',displayName:'Provider Owner',email:'provider@example.test'},customer:{userId:'customer',displayName:'Customer',email:'customer@example.test'},stranger:{userId:'stranger',displayName:'Other Owner',email:'stranger@example.test'}};
 const issue=(id='issue',kind='service')=>run("INSERT INTO incidents(id,booking_id,company_id,reason,status,kind,created_at) VALUES(?,'booking','company','Please review this service','open',?,'2026-01-01')",id,kind);
 const get=id=>db.prepare('SELECT * FROM incidents WHERE id=?').get(id);
 async function route(path,method='GET',data,user=users.provider){const req=new Request('http://localhost/api/tidy/'+path,{method,...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const response=await support.supportRoute(req,path.split('/'),user);return {status:response.status,body:await response.json()};}
 async function visit(path,method='GET',data,user=users.provider){const multipart=data instanceof FormData;const req=new Request('http://localhost/api/tidy/'+path,{method,...(data?{headers:multipart?{}:{'Content-Type':'application/json'},body:multipart?data:JSON.stringify(data)}:{})});const response=await visits.visitRoute(req,path.split('/'),user);return {status:response.status,body:await response.json()};}
 return {db,run,users,issue,get,route,visit,objects,...support};
}

test('support issue access enforces separate customer/provider/stranger roles',async()=>{
 const f=fixture();try{
  f.issue();
  const customer=await f.route('support/issue','GET',undefined,f.users.customer);assert.equal(customer.body.canManage,false);assert.equal(customer.body.issue.owner_id,undefined);
  await assert.rejects(f.route('support/issue/update','POST',{action:'claim',version:0},f.users.customer),e=>e.status===403);
  await assert.rejects(f.route('support/issue','GET',undefined,f.users.stranger),e=>e.status===403);
  assert.equal((await f.route('support','GET',undefined,f.users.stranger)).body.issues.length,0);
  await assert.rejects(f.transitionSupport(f.get('issue'),f.users.stranger,{action:'claim',version:0}),e=>e.status===403);
 }finally{f.db.close();}
});

test('support requires ownership, records review/resolution/correction, and keeps customer-visible history',async()=>{
 const f=fixture();try{
  f.issue();
  await assert.rejects(f.route('support/issue/update','POST',{action:'resolve',version:0,note:'We reviewed and fixed the concern.'}),e=>e.status===409);
  assert.equal((await f.route('support/issue/update','POST',{action:'claim',version:0,owner_id:'stranger'})).status,200);assert.equal(f.get('issue').owner_id,'provider');
  await f.route('support/issue/update','POST',{action:'review',version:1});assert.equal(f.get('issue').support_state,'in_review');
  await f.route('support/issue/update','POST',{action:'priority',version:2,priority:'urgent'});
  await assert.rejects(f.route('support/issue/update','POST',{action:'resolve',version:3,note:'done'}),e=>e.status===400);assert.equal(f.get('issue').version,3);
  await f.route('support/issue/update','POST',{action:'resolve',version:3,note:'We returned and completed the missed bathroom tasks.'});assert.equal(f.get('issue').status,'resolved');
  await f.route('support/issue/update','POST',{action:'note',version:4,note:'Correction: the follow-up visit is tomorrow morning.'});
  const customer=(await f.route('support/issue','GET',undefined,f.users.customer)).body;assert.equal(customer.issue.support_state,'resolved');assert.equal(customer.updates.length,5);assert.match(customer.updates.at(-1).message,/Correction/);
  await f.route('support/issue/update','POST',{action:'reopen',version:5,note:'Customer reports the bathroom still needs attention.'});assert.equal(f.get('issue').status,'open');assert.equal(f.get('issue').resolved_at,null);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM events').get().n,6);
 }finally{f.db.close();}
});

test('concurrent support writes have one winner and one durable audit/notification event',async()=>{
 const f=fixture();try{
  f.issue();const original=f.get('issue');
  const results=await Promise.allSettled([f.transitionSupport(original,f.users.provider,{action:'claim',version:0}),f.transitionSupport(original,f.users.provider,{action:'claim',version:0})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  assert.equal(f.get('issue').version,1);assert.equal(f.db.prepare('SELECT count(*) AS n FROM incident_updates').get().n,1);assert.equal(f.db.prepare('SELECT count(*) AS n FROM events').get().n,1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM notifications').get().n,2);
 }finally{f.db.close();}
});

test('legacy resolution compatibility claims the current provider and leaves coverage separate',async()=>{
 const f=fixture();try{
  f.issue();f.issue('coverage','coverage');
  await f.transitionSupport(f.get('issue'),f.users.provider,{action:'resolve',version:0,claim:true,note:'We checked and corrected the service concern.'});
  assert.equal(f.get('issue').owner_id,'provider');assert.equal(f.get('coverage').status,'open');
  await f.transitionSupport(f.get('coverage'),f.users.provider,{action:'claim',version:0});
  await assert.rejects(f.transitionSupport(f.get('coverage'),f.users.provider,{action:'resolve',version:1,note:'Please just close this replacement issue.'}),e=>e.status===409);
  f.run("UPDATE incidents SET status='closed' WHERE id='coverage'");assert.equal(f.incidentDetail(f.get('coverage')).support_state,'resolved');
 }finally{f.db.close();}
});

test('schedule review escalates uncertainty and concurrent requests cannot create duplicate open complaints',async()=>{
 const f=fixture();try{
  const results=await Promise.allSettled([f.route('support/review','POST',{bookingId:'booking',reason:'Please confirm whether this visit took place.'}),f.route('support/review','POST',{bookingId:'booking',reason:'Another request to review the visit.'})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  const i=f.db.prepare('SELECT * FROM incidents').get();assert.match(i.reason,/not proof of a missed visit/);assert.equal(i.owner_id,'provider');assert.equal(i.support_state,'in_review');assert.equal(f.db.prepare('SELECT status FROM bookings').get().status,'confirmed');
  await assert.rejects(f.route('support/review','POST',{bookingId:'booking',reason:'Trying from another provider account.'},f.users.stranger),e=>e.status===403);
 }finally{f.db.close();}
});

test('a failure writing audit history rolls the support mutation back',async()=>{
 const f=fixture();try{
  f.issue();f.db.exec("CREATE TRIGGER reject_history BEFORE INSERT ON incident_updates BEGIN SELECT RAISE(ABORT,'fixture_history_failure'); END;");
  await assert.rejects(f.route('support/issue/update','POST',{action:'claim',version:0}),/fixture_history_failure/);
  assert.equal(f.get('issue').version,0);assert.equal(f.get('issue').owner_id,null);assert.equal(f.db.prepare('SELECT count(*) AS n FROM events').get().n,0);assert.equal(f.db.prepare('SELECT count(*) AS n FROM notifications').get().n,0);
 }finally{f.db.close();}
});

test('concurrent reopening of separate historical complaints permits one active service issue',async()=>{
 const f=fixture();try{
  f.issue('first');f.issue('second');f.run("UPDATE incidents SET status='resolved',support_state='resolved'");
  const results=await Promise.allSettled(['first','second'].map(id=>f.transitionSupport(f.get(id),f.users.provider,{action:'reopen',version:0,note:'Customer requests another review of this service.'})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);assert.equal(f.db.prepare("SELECT count(*) AS n FROM incidents WHERE status='open'").get().n,1);assert.equal(f.db.prepare('SELECT count(*) AS n FROM incident_updates').get().n,1);
 }finally{f.db.close();}
});

test('a stale support action cannot overwrite coverage closed through visit assignment',async()=>{
 const f=fixture();try{
  f.issue('coverage','coverage');const stale=f.get('coverage');f.run("UPDATE incidents SET status='resolved' WHERE id='coverage'");
  await assert.rejects(f.transitionSupport(stale,f.users.provider,{action:'claim',version:0}),e=>e.status===409);assert.equal(f.get('coverage').owner_id,null);assert.equal(f.db.prepare('SELECT count(*) AS n FROM incident_updates').get().n,0);
 }finally{f.db.close();}
});

test('concurrent customer help creates one issue and one activity with rich customer-visible state',async()=>{
 const f=fixture();try{
  const results=await Promise.allSettled([f.visit('bookings/booking/help','POST',{reason:'Please review the bathroom cleaning.'},f.users.customer),f.visit('bookings/booking/help','POST',{reason:'A duplicate service concern.'},f.users.customer)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);assert.equal(f.db.prepare('SELECT count(*) AS n FROM incidents').get().n,1);assert.equal(f.db.prepare('SELECT count(*) AS n FROM events').get().n,1);
  const issue=f.db.prepare('SELECT * FROM incidents').get();await f.transitionSupport(issue,f.users.provider,{action:'resolve',version:0,claim:true,note:'Question reviewed in local test.'});
  const detail=(await f.visit('bookings/booking','GET',undefined,f.users.customer)).body;assert.equal(detail.issues[0].support_state,'resolved');assert.equal(detail.issues[0].owner_name,'Provider Owner');assert.equal(detail.issues[0].owner_id,undefined);assert.equal(detail.issues[0].resolution_note,'Question reviewed in local test.');
 }finally{f.db.close();}
});

test('simultaneous final photo uploads enforce the ten-photo cap and remove the losing R2 object',async()=>{
 const f=fixture();try{
  await assert.rejects(f.visit('bookings/booking/photos','POST',{}),e=>e.status===415);assert.equal(f.objects.size,0);
  for(let i=0;i<9;i++)f.run("INSERT INTO photos(id,booking_id,object_key,content_type,created_at) VALUES(?,'booking',?,'image/png','2026-01-01')",'seed-'+i,'seed/'+i);
  const photo=()=>{const form=new FormData();form.append('photo',new Blob([readFileSync(new URL('../public/icon-192.png',import.meta.url))],{type:'image/png'}),'fixture.png');return form;};
  const results=await Promise.allSettled([f.visit('bookings/booking/photos','POST',photo()),f.visit('bookings/booking/photos','POST',photo())]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);assert.equal(f.db.prepare('SELECT count(*) AS n FROM photos').get().n,10);assert.equal(f.objects.size,1);assert.equal(f.db.prepare("SELECT count(*) AS n FROM events WHERE kind='photo'").get().n,1);
 }finally{f.db.close();}
});

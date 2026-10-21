import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {today} from '../lib/domain.mjs';
import {addDays} from '../public/rules.mjs';
const base='http://127.0.0.1:5173';
const login=await fetch(base+'/signin-with-chatgpt?return_to=%2Findex.html',{redirect:'manual'});
const cookie=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
assert.ok(cookie,'These integration tests run only against the local development sign-in.');
async function api(path,method='GET',data){
 const headers={Cookie:cookie,Origin:base};if(!(data instanceof FormData))headers['Content-Type']='application/json';
 const r=await fetch(base+'/api/tidy/'+path,{method,headers,body:data===undefined?undefined:data instanceof FormData?data:JSON.stringify(data)});
 return {status:r.status,body:await r.json()};
}
const initial=await api('bootstrap');assert.equal(initial.status,200);
const company=initial.body.workspace;assert.ok(company,'Create a local demo workspace before running this suite.');
const day=n=>addDays(today(company.market),n),created=[],teamIds=[],slots=new Map();
const spec=date=>({companyId:company.id,date,service:'standard',beds:1,baths:1,frequency:'once',addons:[],name:'API Test',email:'qa@example.com',address:'123 Test Street, Arlington, VA',notes:'Disposable local test',requestKey:crypto.randomUUID()});
for(const tag of ['A','B']){
 const name='QA '+tag+' '+crypto.randomUUID().slice(0,8);assert.equal((await api('team','POST',{name,role:'Local test fixture'})).status,201);
 const data=await api('bootstrap'),member=data.body.team.find(t=>t.name===name);teamIds.push(member.id);
 for(const n of [4,5,6,8,60,67,74,81]){
  if(tag==='A'&&n===74)continue;
  assert.equal((await api('slots','POST',{teamId:member.id,date:day(n),start:'11:00',end:'18:00'})).status,201);
 }
}
for(const s of (await api('bootstrap')).body.capacity.filter(s=>teamIds.includes(s.team_id)))slots.set(s.team_id+':'+s.date,s.id);
const slot=(index,offset)=>slots.get(teamIds[index]+':'+day(offset));
async function reserve(offset,extra={}){
 const d={...spec(day(offset)),...extra},av=await api('availability','POST',d);assert.equal(av.status,200);
 d.slotId=slot(0,offset);assert.ok(av.body.slots.some(s=>s.id===d.slotId));d.quotedTotal=av.body.quote.total;
 const result=await api('bookings','POST',d);assert.equal(result.status,201,JSON.stringify(result.body));created.push(...result.body.ids);return {id:result.body.id,d,av,result};
}
after(async()=>{
 for(const id of created){const detail=await api('bookings/'+id);if(detail.status!==200)continue;const b=detail.body.booking;if(['confirmed','en_route','needs_cover'].includes(b.status))await api('bookings/'+id+'/cancel','POST',{});if(b.status==='in_progress')await api('bookings/'+id+'/status','POST',{status:'completed',done:b.checklist.map(()=>true)});}
 for(const id of teamIds)assert.equal((await api('team/'+id,'DELETE')).status,200);
});

test('guest discovery works while account records and cross-origin writes stay protected',async()=>{
 assert.equal((await fetch(base+'/api/tidy/bootstrap')).status,401);
 const catalog=await (await fetch(base+'/api/tidy/catalog')).json();assert.ok(catalog.companies);assert.equal(catalog.properties,undefined);assert.equal(catalog.jobs,undefined);
 const search=await fetch(base+'/api/tidy/search',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({...spec(day(60)),market:company.market,postalCode:company.market==='nova'?'22201':'94103'})});assert.equal(search.status,200);assert.ok((await search.json()).results.find(p=>p.id===company.id).quote.total>0);
 assert.equal((await api('search','POST',{...spec(day(60)),market:company.market,postalCode:'10001'})).status,400);
 const foreign=await fetch(base+'/api/tidy/team',{method:'POST',headers:{Cookie:cookie,Origin:'https://unrelated.example','Content-Type':'application/json'},body:'{}'});assert.equal(foreign.status,403);
});

test('D1 races, idempotency, R2 photos, and atomic checklist completion',async()=>{
 const d=spec(day(4)),av=await api('availability','POST',d);d.slotId=slot(0,4);d.quotedTotal=av.body.quote.total;
 const otherKey=crypto.randomUUID(),results=await Promise.all([api('bookings','POST',d),api('bookings','POST',{...d,requestKey:otherKey})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);const winner=results.find(r=>r.status===201);created.push(winner.body.id);
 const replay=await api('bookings','POST',{...d,requestKey:results[0].status===201?d.requestKey:otherKey});assert.equal(replay.status,200);assert.equal(replay.body.id,winner.body.id);
 const id=winner.body.id,detail=await api('bookings/'+id);assert.equal(detail.body.booking.total,d.quotedTotal);
 assert.equal((await api('bookings/'+id+'/status','POST',{status:'in_progress'})).status,200);
 assert.equal((await api('bookings/'+id+'/status','POST',{status:'completed'})).status,409);
 const photo=new FormData();photo.append('photo',new Blob([readFileSync(new URL('../public/icon-192.png',import.meta.url))],{type:'image/png'}),'test.png');assert.equal((await api('bookings/'+id+'/photos','POST',photo)).status,201);
 const withPhoto=await api('bookings/'+id);const image=await fetch(base+withPhoto.body.photos[0].url,{headers:{Cookie:cookie}});assert.equal(image.status,200);assert.equal((await fetch(base+withPhoto.body.photos[0].url)).status,401);
 assert.equal((await api('bookings/'+id+'/status','POST',{status:'completed',done:detail.body.booking.checklist.map(()=>true)})).status,200);
 assert.ok((await api('bookings/'+id)).body.booking.checklist.every(t=>t.done));assert.equal((await api('bookings/'+id+'/cancel','POST',{})).status,409);
});

test('staffing recovery does not silently resolve a separate customer issue',async()=>{
 const {id,d}=await reserve(5);
 const races=await Promise.all([api('bookings/'+id+'/callout','POST',{reason:'Local staffing test'}),api('bookings/'+id+'/callout','POST',{reason:'Duplicate'})]);assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
 assert.equal((await api('bookings/'+id+'/help','POST',{reason:'Test service question'})).status,201);
 let detail=await api('bookings/'+id);assert.equal(detail.body.booking.status,'needs_cover');assert.ok(detail.body.candidates.length);
 assert.equal((await api('bookings/'+id+'/assign','POST',{slotId:slot(1,5)})).status,200);
 detail=await api('bookings/'+id);assert.equal(detail.body.issues.find(i=>i.kind==='coverage').status,'resolved');assert.equal(detail.body.issues.find(i=>i.kind==='service').status,'open');
 const issue=detail.body.issues.find(i=>i.kind==='service');assert.equal((await api('bookings/'+id+'/resolve-issue','POST',{issueId:issue.id,note:'Question reviewed in local test.'})).status,200);
 detail=await api('bookings/'+id);assert.equal(detail.body.issues.find(i=>i.id===issue.id).status,'resolved');assert.ok(detail.body.timeline.some(e=>e.kind==='issue_resolved'));
});

test('overlapping published availability is rejected',async()=>{
 assert.equal((await api('slots','POST',{teamId:teamIds[0],date:day(6),start:'12:00',end:'15:00'})).status,409);
});

test('stale displayed quotes are rejected before reserving a visit',async()=>{
 const d=spec(day(8));d.slotId=slot(0,8);d.quotedTotal=1;const result=await api('bookings','POST',d);assert.equal(result.status,409);assert.match(result.body.error,/Pricing changed/);
});

test('full recurring availability is checked early, including a different eligible cleaner',async()=>{
 const {id,d,av,result}=await reserve(60,{frequency:'weekly'});assert.equal(result.body.count,4);assert.equal(av.body.slots.find(s=>s.id===d.slotId).plan.length,4);
 const visits=await Promise.all(result.body.ids.map(id=>api('bookings/'+id)));assert.equal(visits[2].body.booking.slot_id,slot(1,74));
 for(const id of result.body.ids)assert.equal((await api('bookings/'+id+'/cancel','POST',{})).status,200);
 assert.equal((await api('slots/'+slot(1,74),'DELETE')).status,200);
 const noPlan=await api('availability','POST',{...d,slotId:undefined});assert.equal(noPlan.body.slots.length,0);
 assert.ok((await api('availability','POST',{...d,frequency:'once'})).body.slots.length);
});

test('saved properties persist, update, and reject missing or unauthenticated ownership',async()=>{
 const d={name:'QA Rental',market:company.market,address:'123 Test Street, Arlington, VA',beds:2,baths:1,kind:'rental',notes:'Fictional linen instructions',checkout:'11:00',checkin:'18:00'};
 const create=await api('properties','POST',d);assert.equal(create.status,201);const id=create.body.id;
 try{assert.ok((await api('bootstrap')).body.properties.find(p=>p.id===id));assert.equal((await api('properties/'+id,'PATCH',{...d,name:'QA Updated'})).status,200);assert.equal((await fetch(base+'/api/tidy/properties/'+id,{method:'DELETE'})).status,401);assert.equal((await api('properties/missing-id','PATCH',d)).status,404);}
 finally{assert.equal((await api('properties/'+id,'DELETE')).status,200);}
});

test('rescheduling preserves the booked price and respects original scope',async()=>{
 const {id}=await reserve(8,{addons:['linen']});
 const before=(await api('bookings/'+id)).body.booking;
 const options=await api('availability','POST',{...before.snapshot,companyId:company.id,date:day(6),ignoreId:id});
 assert.equal(options.status,200);assert.ok(options.body.slots.some(s=>s.id===slot(0,6)));
 assert.equal((await api('bookings/'+id+'/reschedule','POST',{slotId:slot(0,6)})).status,200);
 const after=(await api('bookings/'+id)).body.booking;
 assert.equal(after.date,day(6));assert.equal(after.total,before.total);assert.equal(after.minutes,before.minutes);
 assert.equal((await api('availability','POST',{...spec(day(6)),ignoreId:'another-visit'})).status,404);
});

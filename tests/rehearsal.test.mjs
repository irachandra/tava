import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {today} from '../lib/domain.mjs';
import {addDays} from '../public/rules.mjs';

const base=process.env.TIDY_REHEARSAL_BASE;
assert.ok(base&&/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&process.env.TIDY_REHEARSAL_STATE,'Use npm run test:rehearsal; never run this suite against shared or hosted data.');
const users={},days=n=>addDays(today('nova'),n);
let company,team,capacity,series,propertyId;
const recoveryFile=path.join(process.env.TIDY_REHEARSAL_STATE,'rehearsal-recovery.json');
async function api(who,path,method='GET',data,extra={}){
 const headers={Origin:base,...(users[who]?{Cookie:users[who]}:{}),...extra};
 if(data!==undefined&&!(data instanceof FormData))headers['Content-Type']='application/json';
 const response=await fetch(base+'/api/tidy/'+path,{method,headers,body:data===undefined?undefined:data instanceof FormData?data:JSON.stringify(data)});
 let body;try{body=await response.json();}catch{body=null;}
 return {status:response.status,body,headers:response.headers};
}
const spec=(offset,extra={})=>({companyId:company.id,date:days(offset),service:'standard',beds:1,baths:1,frequency:'once',addons:[],name:'Fictional Rehearsal Customer',email:'customer@rehearsal.invalid',address:'123 Fictional Rehearsal Lane, Arlington VA',notes:'Automated isolated rehearsal. Never dispatch.',requestKey:crypto.randomUUID(),...extra});
const slot=(member,offset)=>capacity.find(s=>s.team_id===team[member].id&&s.date===days(offset)).id;
async function booking(offset,extra={}){
 const request=spec(offset,extra),available=await api('customer','availability','POST',request);assert.equal(available.status,200,JSON.stringify(available.body));
 request.slotId=slot(0,offset);assert.ok(available.body.slots.some(s=>s.id===request.slotId));request.quotedTotal=available.body.quote.total;
 const response=await api('customer','bookings','POST',request);assert.equal(response.status,201,JSON.stringify(response.body));return {request,...response.body};
}

async function login(){
 for(const persona of ['provider','customer','stranger']){
  const response=await fetch(base+`/signin-with-chatgpt?persona=rehearsal-${persona}&return_to=%2Findex.html`,{redirect:'manual'});
  assert.equal(response.status,302);users[persona]=response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');assert.ok(users[persona]);
 }
}
if(process.env.TIDY_REHEARSAL_RECOVERY==='1'){
 test('restored local D1 and R2 retain bookings, support history, notification reads, and protected photo bytes',async()=>{
  await login();const fixture=JSON.parse(readFileSync(recoveryFile,'utf8'));
  const visit=await api('customer','bookings/'+fixture.bookingId);assert.equal(visit.status,200);assert.equal(visit.body.booking.status,'completed');assert.ok(visit.body.booking.checklist.every(t=>t.done));
  const support=await api('customer','support/'+fixture.issueId);assert.equal(support.status,200);assert.equal(support.body.issue.support_state,'open');assert.ok(support.body.updates.some(u=>u.kind==='issue_reopened'));
  const notifications=await api('customer','notifications');assert.equal(notifications.body.unread,0);assert.ok(notifications.body.items.some(n=>n.booking_id===fixture.bookingId));
  const photo=await fetch(base+fixture.photoUrl,{headers:{Cookie:users.customer}});assert.equal(photo.status,200);assert.deepEqual(Buffer.from(await photo.arrayBuffer()),readFileSync(new URL('../public/icon-192.png',import.meta.url)));
  assert.equal((await fetch(base+fixture.photoUrl,{headers:{Cookie:users.stranger}})).status,403);
  assert.ok((await api('provider','bootstrap')).body.jobs.some(b=>b.id===fixture.bookingId));
 });
}else{
before(async()=>{
 await login();
 assert.equal((await api('provider','bootstrap')).body.workspace,null,'Rehearsal must start in isolated empty state.');
 const created=await api('provider','workspace','POST',{name:'Fictional Rehearsal Cleaning',market:'nova',type:'company',rate:48,description:'Automated rehearsal fixture; never a real provider.'});assert.equal(created.status,201);company=created.body.company;
 for(const name of ['Fixture Cleaner A','Fixture Cleaner B'])assert.equal((await api('provider','team','POST',{name,role:'Fictional rehearsal cleaner'})).status,201);
 team=(await api('provider','bootstrap')).body.team;
 for(const member of team)for(const offset of [2,3,4,5,10,17,24,31])assert.equal((await api('provider','slots','POST',{teamId:member.id,date:days(offset),start:'11:00',end:'18:00'})).status,201);
 assert.equal((await api('provider','profile','PATCH',{name:company.name,description:company.description,rate:48,services:['standard','deep','turnover'],published:true})).status,200);
 capacity=(await api('provider','bootstrap')).body.capacity;
});

test('local personas are distinct and client-supplied identity headers cannot authenticate',async()=>{
 const provider=(await api('provider','bootstrap')).body,customer=(await api('customer','bootstrap')).body,stranger=(await api('stranger','bootstrap')).body;
 assert.equal(provider.user.email,'provider@rehearsal.invalid');assert.equal(customer.user.email,'customer@rehearsal.invalid');assert.equal(stranger.user.email,'stranger@rehearsal.invalid');
 assert.equal(customer.workspace,null);assert.equal(stranger.workspace,null);assert.equal(customer.jobs.length,0);
 assert.equal((await api(null,'bootstrap','GET',undefined,{'oai-authenticated-user-id':'local_rehearsal_provider'})).status,401);
 assert.equal((await fetch(base+'/signin-with-chatgpt?persona=unknown',{redirect:'manual'})).status,400);
 assert.equal((await api(null,'bootstrap','GET',undefined,{Cookie:'__sites_local_auth=__proto__'})).status,401);
 assert.equal((await api('customer','team','POST',{name:'Unauthorized',role:'No access'})).status,404);
 assert.equal((await api('provider','team','POST',{name:'Foreign origin',role:'No access'},{Origin:'https://unrelated.invalid'})).status,403);
});

test('customers own their saved addresses and strangers cannot edit them',async()=>{
 const payload={name:'Fictional rehearsal home',market:'nova',address:'123 Fictional Rehearsal Lane, Arlington VA',beds:1,baths:1,kind:'home',notes:'Private access notes',checkout:'11:00',checkin:'18:00'};
 const created=await api('customer','properties','POST',payload);assert.equal(created.status,201);propertyId=created.body.id;
 assert.equal((await api('stranger','properties/'+propertyId,'PATCH',payload)).status,404);
 assert.equal((await api('provider','properties/'+propertyId,'DELETE')).status,404);
 assert.equal((await api('stranger','bootstrap')).body.properties.length,0);
});

test('two separate customers compete for one reservation and only the winner can read it',async()=>{
 const request=spec(2),available=await api('customer','availability','POST',request);request.slotId=slot(0,2);request.quotedTotal=available.body.quote.total;
 const requests=[{...request},{...request,requestKey:crypto.randomUUID()}],roles=['customer','stranger'];
 const results=await Promise.all(roles.map((role,i)=>api(role,'bookings','POST',requests[i])));assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 const winner=results.findIndex(r=>r.status===201),loser=1-winner,id=results[winner].body.id;
 assert.equal((await api(roles[loser],'bookings/'+id)).status,403);assert.equal((await api('provider','bookings/'+id)).status,200);
 const replay=await api(roles[winner],'bookings','POST',requests[winner]);assert.equal(replay.status,200);assert.equal(replay.body.id,id);
 assert.equal((await api(roles[winner],'bookings/'+id+'/cancel','POST',{})).status,200);
});

test('four-visit recurrence keeps private snapshots and customer controls separate from dispatch',async()=>{
 series=await booking(10,{frequency:'weekly',propertyId});assert.equal(series.count,4);assert.equal(new Set(series.ids).size,4);
 const customer=await api('customer','bookings/'+series.id),provider=await api('provider','bookings/'+series.id);
 assert.equal(customer.body.owner,false);assert.equal(customer.body.candidates.length,0);assert.equal(provider.body.owner,true);assert.equal(customer.body.booking.snapshot.propertyName,'Fictional rehearsal home');
 assert.equal((await api('stranger','bookings/'+series.id)).status,403);
 assert.equal((await api('customer','bookings/'+series.id+'/callout','POST',{reason:'Unauthorized dispatch'})).status,403);
 assert.equal((await api('customer','bookings/'+series.id+'/status','POST',{status:'in_progress'})).status,403);
 assert.equal((await api('stranger','availability','POST',{...series.request,ignoreId:series.id})).status,404);
});

test('callout and reassignment resolve coverage while preserving the separate customer complaint',async()=>{
 const id=series.id;
 const races=await Promise.all([api('provider',`bookings/${id}/callout`,'POST',{reason:'Fictional fixture absence'}),api('provider',`bookings/${id}/callout`,'POST',{reason:'Duplicate absence'})]);assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
 assert.equal((await api('customer',`bookings/${id}/help`,'POST',{reason:'Fictional customer asks about cleaning supplies.'})).status,201);
 let detail=(await api('provider','bookings/'+id)).body;assert.equal(detail.booking.status,'needs_cover');assert.ok(detail.candidates.some(s=>s.id===slot(1,10)));
 assert.equal((await api('provider',`bookings/${id}/assign`,'POST',{slotId:slot(1,10)})).status,200);
 detail=(await api('customer','bookings/'+id)).body;assert.equal(detail.booking.status,'confirmed');assert.equal(detail.issues.find(i=>i.kind==='coverage').status,'resolved');assert.equal(detail.issues.find(i=>i.kind==='service').status,'open');
});

test('one-visit changes preserve booked scope and leave the rest of the series intact',async()=>{
 const before=(await api('customer','bookings/'+series.ids[1])).body.booking;
 assert.equal((await api('customer',`bookings/${series.ids[1]}/reschedule`,'POST',{slotId:slot(0,4)})).status,200);
 assert.equal((await api('customer',`bookings/${series.ids[2]}/cancel`,'POST',{})).status,200);
 const moved=(await api('customer','bookings/'+series.ids[1])).body.booking,untouched=(await api('customer','bookings/'+series.ids[3])).body.booking;
 assert.equal(moved.date,days(4));assert.equal(moved.total,before.total);assert.equal(moved.minutes,before.minutes);assert.equal(untouched.date,days(31));assert.equal(untouched.status,'confirmed');
});

test('photos and completion reports are accessible only to the booking customer and provider',async()=>{
 const id=series.id,detail=(await api('provider','bookings/'+id)).body;
 assert.equal((await api('provider',`bookings/${id}/status`,'POST',{status:'in_progress'})).status,200);
 assert.equal((await api('provider',`bookings/${id}/status`,'POST',{status:'completed'})).status,409);
 const photo=new FormData();photo.append('photo',new Blob([readFileSync(new URL('../public/icon-192.png',import.meta.url))],{type:'image/png'}),'fixture.png');
 assert.equal((await api('provider',`bookings/${id}/photos`,'POST',photo)).status,201);
 const pictures=(await api('customer','bookings/'+id)).body.photos;assert.equal(pictures.length,1);
 for(const who of ['customer','provider']){const response=await fetch(base+pictures[0].url,{headers:{Cookie:users[who]}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);}
 assert.equal((await fetch(base+pictures[0].url)).status,401);assert.equal((await fetch(base+pictures[0].url,{headers:{Cookie:users.stranger}})).status,403);
 assert.equal((await api('stranger',`bookings/${id}/photos`,'POST',photo)).status,403);
 assert.equal((await api('provider',`bookings/${id}/status`,'POST',{status:'completed',done:detail.booking.checklist.map(()=>true)})).status,200);
 const completed=(await api('customer','bookings/'+id)).body;assert.equal(completed.booking.status,'completed');assert.ok(completed.booking.checklist.every(t=>t.done));assert.ok(completed.timeline.some(e=>e.kind==='completed'));
});

test('support ownership, stale updates, resolution notes, and reopening are enforced across accounts',async()=>{
 const visit=(await api('provider','bookings/'+series.id)).body,issueId=visit.issues.find(i=>i.kind==='service').id;
 assert.equal((await api('stranger','support/'+issueId)).status,403);
 const customerView=await api('customer','support/'+issueId);assert.equal(customerView.status,200);assert.equal(customerView.body.canManage,false);assert.equal(customerView.body.issue.owner_id,undefined);
 assert.equal((await api('customer',`support/${issueId}/update`,'POST',{version:0,action:'claim'})).status,403);
 let detail=(await api('provider','support/'+issueId)).body;
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:detail.issue.version,action:'resolve',note:'Confirmed the supplies with the customer.'})).status,409);
 const oldVersion=detail.issue.version;
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:oldVersion,action:'claim'})).status,200);
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:oldVersion,action:'review'})).status,409);
 detail=(await api('provider','support/'+issueId)).body;assert.equal(detail.ownsIssue,true);
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:detail.issue.version,action:'resolve',note:'Done'})).status,400);
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:detail.issue.version,action:'resolve',note:'Confirmed the supplies with the customer.'})).status,200);
 detail=(await api('customer','support/'+issueId)).body;assert.equal(detail.issue.support_state,'resolved');assert.ok(detail.updates.some(u=>u.kind==='issue_resolved'));
 assert.equal((await api('provider',`support/${issueId}/update`,'POST',{version:detail.issue.version,action:'reopen',note:'Customer requested a second supplies review.'})).status,200);
 detail=(await api('customer','support/'+issueId)).body;assert.equal(detail.issue.support_state,'open');assert.ok(detail.updates.some(u=>u.kind==='issue_reopened'));
 assert.ok((await api('provider','support')).body.issues.some(i=>i.id===issueId));assert.equal((await api('customer','support')).status,404);
});

test('notifications stay account scoped and disabled services never pretend to send',async()=>{
 const customer=await api('customer','notifications'),provider=await api('provider','notifications'),stranger=await api('stranger','notifications');
 assert.equal(customer.status,200);assert.equal(provider.status,200);assert.equal(stranger.status,200);
 assert.equal(customer.body.channels.email,false);assert.equal(customer.body.channels.sms,false);assert.ok(customer.body.items.some(n=>n.booking_id===series.id));
 const own=customer.body.items.find(n=>n.booking_id===series.id),providerIds=new Set(provider.body.items.map(n=>n.id));assert.ok(!providerIds.has(own.id));assert.ok(!stranger.body.items.some(n=>n.booking_id===series.id));
 assert.equal((await api('stranger',`notifications/${own.id}/read`,'POST',{})).status,404);
 assert.equal((await api('customer',`notifications/${own.id}/read`,'POST',{})).status,200);
 assert.equal((await api('customer','notifications/preferences','POST',{emailEnabled:true})).status,409);
 assert.equal((await api('customer',`notifications/${own.id}/retry`,'POST',{})).status,409);
 assert.equal((await api('customer','notifications/process','POST',{})).status,200);
 const after=(await api('customer','notifications')).body;assert.ok(after.items.every(n=>n.delivery_status!=='sent'));assert.ok(after.items.every(n=>!n.can_retry));
 assert.equal((await api('customer','notifications/read-all','POST',{})).status,200);assert.equal((await api('customer','notifications')).body.unread,0);
 assert.ok((await api('provider','notifications')).body.unread>0,'Customer reads must not clear provider notifications.');
 const detail=(await api('customer','bookings/'+series.id)).body;
 writeFileSync(recoveryFile,JSON.stringify({bookingId:series.id,issueId:detail.issues.find(i=>i.kind==='service').id,photoUrl:detail.photos[0].url}));
});

test('request limits and byte validation reject abuse without exposing another account',async()=>{
 const oversized=await api('customer','saved','POST',{providerId:'x'.repeat(21000),saved:true});assert.equal(oversized.status,413);
 const malformed=await fetch(base+'/api/tidy/saved',{method:'POST',headers:{Cookie:users.customer,Origin:base,'Content-Type':'application/json'},body:new Uint8Array([123,34,120,34,58,34,0xc3,0x28,34,125])});assert.equal(malformed.status,400);
 const wrongType=await fetch(base+'/api/tidy/saved',{method:'POST',headers:{Cookie:users.customer,Origin:base,'Content-Type':'text/plain'},body:'{}'});assert.equal(wrongType.status,415);
 const statuses=[];let limited;
 for(let n=0;n<31;n++){const result=await api('stranger','bookings','POST',{});statuses.push(result.status);if(result.status===429)limited=result;}
 assert.ok(statuses.includes(400));assert.ok(statuses.includes(429));assert.ok(Number(limited.headers.get('retry-after'))>0);assert.doesNotMatch(JSON.stringify(limited.body),/customer@|Private access|Fictional Rehearsal Lane/);
 assert.equal((await api('customer','bookings','POST',{})).status,400,'One account reaching its booking limit must not block another account.');
 const operations=await api('provider','operations');assert.equal(operations.status,200);assert.equal(operations.body.database,'available');assert.equal(operations.body.photos,'available');assert.ok(operations.body.recentErrors.every(error=>!Object.hasOwn(error,'user_id')));
});
}

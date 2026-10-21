import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createResendTransport,enqueueDueReminders,localArrivalUtc,processDeliveryQueue,retryAllowed} from '../lib/tidy/notification-policy.mjs';

const NOW=Date.parse('2026-10-21T12:00:00Z'),at=ms=>new Date(ms).toISOString();
function fixture({sameAccount=false,optin=true}={}){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
 const folder=new URL('../drizzle/',import.meta.url);
 for(const file of readdirSync(folder).filter(f=>/^\d+.*\.sql$/.test(f)).sort())sqlite.exec(readFileSync(new URL(file,folder),'utf8'));
 sqlite.prepare('INSERT INTO companies VALUES(?,?,?,?,?,?,?,?,?,?)').run('c',sameAccount?'customer':'owner','Demo','nova','company',4800,'Description','["standard"]',1,at(NOW));
 sqlite.exec("INSERT INTO team(id,company_id,name,role,active) VALUES('t','c','Cleaner','Cleaner',1); INSERT INTO slots VALUES('s','c','t','2026-10-22',660,1080,1); INSERT INTO slots VALUES('s2','c','t','2026-10-23',660,1080,1);");
 for(const account of ['customer','owner'])sqlite.prepare('INSERT INTO notification_preferences VALUES(?,?,?,?)').run(account,account+'@example.test',optin?1:0,at(NOW));
 sqlite.prepare('INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('b','customer','c','s','confirmed','{"service":"standard"}','[]',10000,0,1000,11000,180,'request',at(NOW),at(NOW));
 const event=(id='event',kind='booked')=>sqlite.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?)').run(id,'b','owner','Provider',kind,'An intentionally private message with an address',at(NOW));
 const db={prepare(query){let args=[];return {bind(...values){args=values;return this;},async all(){return {results:sqlite.prepare(query).all(...args)};},async first(){return sqlite.prepare(query).get(...args)||null;},async run(){const result=sqlite.prepare(query).run(...args);return {meta:{changes:Number(result.changes)}};}};}};
 const delivery=userId=>sqlite.prepare('SELECT d.* FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=? ORDER BY n.id LIMIT 1').get(userId);
 return {sqlite,db,event,delivery};
}

test('event fanout commits inbox and queue together, deduplicates same account, and excludes private event text',()=>{
 const f=fixture({sameAccount:true});f.event();
 const n=f.sqlite.prepare('SELECT * FROM notifications').all();assert.equal(n.length,1);assert.equal(n[0].user_id,'customer');assert.equal(n[0].body.includes('private'),false);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM notification_deliveries').get().n,1);
 f.sqlite.exec('BEGIN');f.event('rolled-back','assigned');f.sqlite.exec('ROLLBACK');assert.equal(f.sqlite.prepare('SELECT count(*) n FROM notifications').get().n,1);
 f.event('noise','checklist');assert.equal(f.sqlite.prepare('SELECT count(*) n FROM notifications').get().n,1);f.sqlite.close();
});
test('disabled live service never reports delivery and does not invoke a transport',async()=>{
 const f=fixture();f.event();const result=await processDeliveryQueue(f.db,null,NOW,'customer');
 assert.equal(result.disabled,1);assert.equal(f.delivery('customer').status,'disabled');assert.equal(f.delivery('customer').attempts,0);assert.equal(f.delivery('owner').status,'pending');assert.equal(f.delivery('customer').sent_at,null);f.sqlite.close();
});
test('failed delivery backs off, preserves idempotency key, accepts once, and waits for actual provider delivery',async()=>{
 const f=fixture();f.event();const keys=[];let failures=1;
 const transport={async send(item){keys.push(item.id);if(failures--){throw new Error('A raw secret and email must never be logged or stored');}return 'provider-id';},async status(){return 'delivered';}};
 await processDeliveryQueue(f.db,transport,NOW,'customer');let d=f.delivery('customer');assert.equal(d.status,'retry');assert.equal(d.attempts,1);assert.equal(d.last_error,'transport_unavailable');assert.equal(d.next_attempt_at,at(NOW+60000));
 await processDeliveryQueue(f.db,transport,NOW+30000,'customer');assert.equal(keys.length,1);
 await processDeliveryQueue(f.db,transport,NOW+60000,'customer');d=f.delivery('customer');assert.equal(d.status,'accepted');assert.equal(d.attempts,2);assert.equal(d.provider_id,'provider-id');assert.equal(new Set(keys).size,1);
 await processDeliveryQueue(f.db,transport,NOW+6*60000,'customer');assert.equal(f.delivery('customer').status,'delivered');assert.equal(f.delivery('owner').status,'pending');f.sqlite.close();
});
test('concurrent drainers claim a delivery once and a crashed lease can be recovered safely',async()=>{
 const f=fixture();f.event();let sends=0;
 const transport={async send(){sends++;await Promise.resolve();return 'provider-id';},async status(){return 'accepted';}};
 await Promise.all([processDeliveryQueue(f.db,transport,NOW,'customer'),processDeliveryQueue(f.db,transport,NOW,'customer')]);assert.equal(sends,1);
 f.sqlite.prepare("UPDATE notification_deliveries SET status='sending',lease_token='crashed',lease_until=?,next_attempt_at=? WHERE id=?").run(at(NOW+60000),at(NOW),f.delivery('owner').id);
 await processDeliveryQueue(f.db,transport,NOW,'owner');assert.equal(sends,1);
 await processDeliveryQueue(f.db,transport,NOW+60001,'owner');assert.equal(sends,2);assert.equal(f.delivery('owner').status,'accepted');f.sqlite.close();
});
test('stale reminders, expired retries and opted-out accounts cannot trigger outbound mail',async()=>{
 const f=fixture();let sends=0;const transport={async send(){sends++;return 'id';},async status(){return 'accepted';}};
 f.sqlite.prepare('INSERT INTO notifications(id,user_id,booking_id,slot_id,source_key,kind,title,body,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run('reminder','customer','b','s2','reminder:b:s2:2h','reminder','Reminder','Open Tidy',at(NOW));
 await processDeliveryQueue(f.db,transport,NOW,'customer');assert.equal(f.delivery('customer').last_error,'visit_changed');assert.equal(sends,0);
 f.event();f.sqlite.exec("UPDATE notification_preferences SET email_enabled=0 WHERE user_id='owner'");await processDeliveryQueue(f.db,transport,NOW,'owner');assert.equal(f.delivery('owner').last_error,'email_opted_out');
 await processDeliveryQueue(f.db,transport,NOW+21*3600000,'customer');assert.equal(sends,0);assert.equal(f.sqlite.prepare("SELECT last_error FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id='customer' AND n.kind='booked'").get().last_error,'expired');f.sqlite.close();
});
test('permanent failure and retry ceilings stop repeat sends',async()=>{
 const f=fixture();f.event();let sends=0;
 const transport={async send(){sends++;const error=new Error('email_service_422');error.permanent=true;throw error;},async status(){return 'accepted';}};
 await processDeliveryQueue(f.db,transport,NOW,'customer');assert.equal(f.delivery('customer').status,'failed');
 assert.equal(retryAllowed({...f.delivery('customer'),attempts:6},at(NOW),NOW),false);assert.equal(retryAllowed(f.delivery('customer'),at(NOW),NOW+21*3600000),false);
 await processDeliveryQueue(f.db,transport,NOW+3600000,'customer');assert.equal(sends,1);f.sqlite.close();
});
test('background budget stops before the next network call and leaves remaining deliveries durable',async()=>{
 const f=fixture();f.event();let elapsed=0,sends=0;
 const transport={async send(){sends++;elapsed+=15000;return 'provider-id';},async status(){throw new Error('No budget for status checks');}};
 await processDeliveryQueue(f.db,transport,NOW,null,{clock:()=>elapsed,deadline:20000});assert.equal(sends,1);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM notification_deliveries WHERE status='pending'").get().n,1);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM notification_deliveries WHERE status='sending'").get().n,0);f.sqlite.close();
});
test('reminder windows are account-scoped, idempotent, and retire with changed or cancelled visits',async()=>{
 const f=fixture();const markets={nova:{zone:'America/New_York'}};
 const dayBefore=Date.parse('2026-10-21T16:00:00Z');
 assert.equal(await enqueueDueReminders(f.db,markets,dayBefore,'customer'),1);assert.equal(await enqueueDueReminders(f.db,markets,dayBefore,'customer'),0);
 let reminders=f.sqlite.prepare('SELECT * FROM notifications').all();assert.equal(reminders.length,1);assert.equal(reminders[0].source_key,'reminder:b:s:24h');assert.equal(reminders[0].user_id,'customer');
 assert.equal(await enqueueDueReminders(f.db,markets,Date.parse('2026-10-22T13:30:00Z')),2);
 reminders=f.sqlite.prepare('SELECT * FROM notifications').all();assert.equal(reminders.length,3);assert.equal(await enqueueDueReminders(f.db,markets,Date.parse('2026-10-22T13:30:00Z')),0);
 f.sqlite.exec("UPDATE bookings SET status='cancelled' WHERE id='b'");assert.equal(await enqueueDueReminders(f.db,markets,dayBefore),0);f.sqlite.close();
});
test('reminder generation respects the background deadline without discarding future work',async()=>{
 const f=fixture();const now=Date.parse('2026-10-21T16:00:00Z'),markets={nova:{zone:'America/New_York'}};
 assert.equal(await enqueueDueReminders(f.db,markets,now,null,{clock:()=>19000,deadline:20000}),0);
 assert.equal(await enqueueDueReminders(f.db,markets,now,null,{clock:()=>0,deadline:20000}),2);f.sqlite.close();
});
test('bounded reminder batches advance past already-notified visits on the next tick',async()=>{
 const f=fixture(),now=Date.parse('2026-10-21T16:00:00Z'),markets={nova:{zone:'America/New_York'}};
 for(let i=0;i<25;i++){
  f.sqlite.prepare('INSERT INTO team(id,company_id,name,role,active) VALUES(?,?,?,?,1)').run('team-'+i,'c','Cleaner '+i,'Cleaner');
  f.sqlite.prepare('INSERT INTO slots VALUES(?,?,?,?,?,?,1)').run('slot-'+i,'c','team-'+i,'2026-10-22',660,1080);
  f.sqlite.prepare('INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('booking-'+i,'customer','c','slot-'+i,'confirmed','{"service":"standard"}','[]',10000,0,1000,11000,180,'request-'+i,at(NOW),at(NOW));
 }
 assert.equal(await enqueueDueReminders(f.db,markets,now),40);assert.equal(await enqueueDueReminders(f.db,markets,now),12);assert.equal(await enqueueDueReminders(f.db,markets,now),0);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM notifications').get().n,52);f.sqlite.close();
});
test('local arrival conversion handles both market offsets and daylight-saving dates',()=>{
 assert.equal(at(localArrivalUtc('2026-10-22',660,'America/New_York')),'2026-10-22T15:00:00.000Z');
 assert.equal(at(localArrivalUtc('2026-11-02',660,'America/New_York')),'2026-11-02T16:00:00.000Z');
 assert.equal(at(localArrivalUtc('2026-11-02',660,'America/Los_Angeles')),'2026-11-02T19:00:00.000Z');
});
test('Resend adapter stays disabled by default and distinguishes accepted from delivery without exposing credentials',async()=>{
 const config={RESEND_API_KEY:'private-key',TIDY_EMAIL_FROM:'Tidy <clean@example.test>',TIDY_APP_URL:'https://tidy.example.test'};
 assert.equal(createResendTransport(config),null);assert.equal(createResendTransport({...config,TIDY_NOTIFICATIONS_ENABLED:'true',TIDY_APP_URL:'http://localhost'}),null);
 const requests=[];
 const transport=createResendTransport({...config,TIDY_NOTIFICATIONS_ENABLED:'true'},async(url,options)=>{requests.push({url,options});return Response.json(options.method==='POST'?{id:'email-id'}:{last_event:'delivered'});});
 assert.equal(await transport.send({id:'delivery-id',email:'customer@example.test',title:'Visit confirmed',body:'Open your visit.',booking_id:'visit-id'}),'email-id');assert.equal(requests[0].options.headers['Idempotency-Key'],'tidy-notification-delivery-id');assert.equal(await transport.status('email-id'),'delivered');
 const payload=JSON.parse(requests[0].options.body);assert.match(payload.text,/https:\/\/tidy.example.test\/index.html#visit=visit-id/);assert.equal(payload.text.includes('private-key'),false);
});

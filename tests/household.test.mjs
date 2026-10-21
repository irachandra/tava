import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {requestInput,serviceSkills} from '../public/household.mjs';
import {quote,fits} from '../public/domain.mjs';
import {planSeries,seriesDates} from '../public/rules.mjs';

const input={name:'Fictional household',email:'household@example.invalid',address:'123 Fictional Lane',service:'meal_prep',durationMinutes:150,date:'2026-11-01',frequency:'weekly',tasks:['Prepare agreed dishes','Label and store meals'],notes:'Agreed ingredients only.'};
test('household scopes require bounded time, explicit tasks and valid contact information',()=>{
 assert.equal(requestInput(input).durationMinutes,150);
 for(const changes of [{durationMinutes:61},{durationMinutes:0},{tasks:[]},{tasks:['same','same']},{tasks:Array(13).fill('task')},{tasks:['x'.repeat(161)]},{service:'__proto__'},{service:'turnover'},{email:'invalid'},{frequency:'forever'}])assert.throws(()=>requestInput({...input,...changes}));
 assert.deepEqual(serviceSkills(['meal_prep','meal_prep','laundry']),['meal_prep','laundry']);assert.throws(()=>serviceSkills([]));assert.throws(()=>serviceSkills(['unverified']));
});
test('time-based household quotes have no invented recurring discount or cleaning add-ons',()=>{
 const q=quote({...input,beds:2,baths:1,addons:[]},4800,['meal_prep']);
 assert.equal(q.minutes,150);assert.equal(q.cleaning,12000);assert.equal(q.discount,0);assert.equal(q.total,13200);
 assert.throws(()=>quote({...input,beds:2,baths:1,addons:['oven']},4800,['meal_prep']));
});
test('all recurring visits and replacements require the declared service capability',()=>{
 const rows=seriesDates(input.date,'weekly').map((date,i)=>({id:'slot'+i,date,start:660,end:1080,active:1,team_id:'cook',services:'["meal_prep"]'}));
 assert.equal(planSeries(rows[0],rows,input,{minutes:150},'nova',new Date('2026-10-21')).length,4);
 assert.equal(planSeries(rows[0],rows.map((s,i)=>i===2?{...s,services:'["standard"]'}:s),input,{minutes:150},'nova',new Date('2026-10-21')),null);
 assert.equal(fits({...rows[0],services:'not-json'},{minutes:150},input),false);
 assert.equal(fits({...rows[0],services:'[]'},{minutes:150},input),false);
});
test('migration preserves legacy cleaning capability and guards assignment and capability removal in SQLite',()=>{
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('../drizzle',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 db.exec(`INSERT INTO companies VALUES('company','owner','Fixture','nova','company',4800,'Fixture','["standard","meal_prep"]',0,'now'); INSERT INTO team(id,company_id,name,role,active) VALUES('helper','company','Fixture','Helper',1); INSERT INTO slots VALUES('slot','company','helper','2026-11-01',660,1080,1);`);
 assert.deepEqual(JSON.parse(db.prepare('SELECT services FROM team').get().services),['standard','deep','turnover']);
 const insert=db.prepare('INSERT INTO bookings VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
 const reserve=()=>insert.run('booking','managed:request','company','slot','confirmed','{"service":"meal_prep"}','[]',12000,0,0,12000,150,'managed:request:0','now','now');
 assert.throws(reserve,/skill_unavailable/);
 db.exec(`UPDATE team SET services='["meal_prep"]' WHERE id='helper'`);reserve();
 db.exec(`INSERT INTO events VALUES('event','booking','owner','Owner','booked','Fixture reservation','now')`);
 assert.deepEqual(db.prepare('SELECT user_id FROM notifications').all().map(r=>r.user_id),['owner'],'Managed contacts must not get phantom inboxes or email queues.');
 assert.throws(()=>db.exec(`UPDATE team SET services='["standard"]' WHERE id='helper'`),/skill_unavailable/);
 assert.throws(reserve,/UNIQUE/);
 db.exec(`UPDATE bookings SET status='cancelled' WHERE id='booking'; UPDATE team SET services='["standard"]' WHERE id='helper'`);
 assert.throws(()=>db.exec(`UPDATE bookings SET status='confirmed' WHERE id='booking'`),/skill_unavailable/);
 db.close();
});

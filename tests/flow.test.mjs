import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quote,fits} from '../public/domain.mjs';
import {planSeries,seriesDates,marketForPostalCode,customerActions,operatorNextAction,visitRisk} from '../public/rules.mjs';

const input={service:'standard',beds:1,baths:1,addons:[],frequency:'weekly'},q=quote(input,4800,['standard']);
const now=new Date('2026-10-21T18:00:00Z');
const rows=seriesDates('2026-11-01','weekly').flatMap((date,i)=>[{id:'a'+i,team_id:'a',date,start:660,end:1080,active:1},...(i?[{id:'b'+i,team_id:'b',date,start:660,end:1080,active:1}]:[])]);

test('recurring planning changes cleaner when continuity is unavailable',()=>{
 const capacity=rows.filter(s=>s.id!=='a2');
 const plan=planSeries(capacity[0],capacity,input,q,'nova',now);
 assert.equal(plan.length,4);assert.equal(plan[2].id,'b2');assert.equal(plan[1].id,'a1');
});
test('a missing later visit removes an arrival before confirmation',()=>{
 const capacity=rows.filter(s=>s.date!=='2026-11-15');
 assert.equal(planSeries(capacity[0],capacity,input,q,'nova',now),null);
 assert.equal(planSeries(capacity[0],capacity,{...input,frequency:'once'},q,'nova',now).length,1);
});
test('addon time must fit before guest arrival',()=>{
 const spec={...input,service:'turnover',frequency:'once',checkout:'11:00',checkin:'14:30'};
 const slot={active:1,start:660,end:1080};
 assert.equal(fits(slot,quote(spec,4800,['turnover']),spec),true);
 assert.equal(fits(slot,quote({...spec,addons:['linen']},4800,['turnover']),spec),false);
});
test('customer actions never include dispatch controls',()=>{
 assert.deepEqual(customerActions('confirmed'),{reschedule:true,cancel:true,rebook:false});
 assert.deepEqual(customerActions('completed'),{reschedule:false,cancel:false,rebook:true});
 assert.equal(operatorNextAction('confirmed').status,'en_route');assert.equal(operatorNextAction('en_route').status,'in_progress');assert.equal(operatorNextAction('completed'),null);
});
test('ZIP selection rejects unsupported service areas',()=>{
 assert.equal(marketForPostalCode('94103'),'sf');assert.equal(marketForPostalCode('22201'),'nova');assert.equal(marketForPostalCode('22301'),'nova');assert.throws(()=>marketForPostalCode('10001'));assert.throws(()=>marketForPostalCode('22'));
});
test('operator warnings respect the property timezone and closed status',()=>{
 const b={date:'2026-10-21',start:660,minutes:180,status:'confirmed'};
 assert.equal(visitRisk(b,'nova',new Date('2026-10-21T15:30:00Z')).label,'Arrival time passed');
 assert.equal(visitRisk(b,'sf',new Date('2026-10-21T15:30:00Z')),null);
 assert.equal(visitRisk({...b,status:'completed'},'nova',now),null);
 assert.equal(visitRisk({...b,status:'needs_cover'},'nova',now).level,'urgent');
});

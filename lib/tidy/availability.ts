import {quote, fits, futureSlot, validDate, MARKETS} from '../domain.mjs';
import {addDays,planSeries} from '../../public/rules.mjs';
import {all,activeStates,type Row} from './store';

export async function freeSlots(c:Row,date:string,end=date,ignore=''){
 return all(`SELECT s.*,t.name AS team_name,t.services FROM slots s JOIN team t ON t.id=s.team_id AND t.company_id=s.company_id WHERE s.company_id=? AND s.date>=? AND s.date<=? AND s.active=1 AND t.active=1 AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.slot_id=s.id AND b.status IN ${activeStates} AND b.id!=?) ORDER BY s.date,s.start,s.team_id`,c.id,date,end,ignore);
}

export async function availability(c:Row,input:Row,ignore='',lookAhead=0){
 validDate(input.date,c.market);
 const q=quote(input,c.rate,JSON.parse(c.services));
 const span=(input.frequency==='once'?0:input.frequency==='weekly'?21:42)+lookAhead;
 const rows=await freeSlots(c,input.date,addDays(input.date,span),ignore);
 const onDate=rows.filter(s=>s.date===input.date&&fits(s,q,input)&&futureSlot(s,c.market));
 const slots:(Row&{plan:Row[]})[]=onDate.flatMap(slot=>{
  const plan=planSeries(slot,c.kind==='independent'?rows.filter(s=>s.team_id===slot.team_id):rows,input,q,c.market);
  return plan?[{...slot,plan}]:[];
 });
 const next=lookAhead?rows.find(s=>s.date>input.date&&s.date<=addDays(input.date,lookAhead)&&planSeries(s,c.kind==='independent'?rows.filter(row=>row.team_id===s.team_id):rows,input,q,c.market)):null;
 return {quote:q,slots,nextDate:next?.date||null,zone:MARKETS[c.market].zone};
}

export function publicAvailability(result:Awaited<ReturnType<typeof availability>>){
 return {...result,slots:result.slots.map(s=>({id:s.id,date:s.date,start:s.start,end:s.end,plan:s.plan.map(p=>({date:p.date,start:p.start}))}))};
}

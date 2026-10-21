import {fail,fits,futureSlot,MARKETS,number,validDate} from '../domain.mjs';
import {requestInput} from '../../public/household.mjs';
import {addDays,planSeries} from '../../public/rules.mjs';
import {freeSlots} from './availability';
import {all,body,eventInsert,first,id,json,ownCompany,sql,stamp,stmt,type Row,type User} from './store';

function estimate(c:Row,input:Row){const subtotal=Math.round(c.rate*input.durationMinutes/60);return {cleaning:subtotal,extras:0,fee:0,total:subtotal,minutes:input.durationMinutes};}
async function plans(c:Row,input:Row):Promise<(Row&{plan:Row[]})[]>{
 const span=input.frequency==='weekly'?21:input.frequency==='biweekly'?42:0;
 const rows=await freeSlots(c,input.date,addDays(input.date,span));
 const duration={minutes:input.durationMinutes};
 return rows.filter(s=>s.date===input.date&&fits(s,duration,input)&&futureSlot(s,c.market)).flatMap(s=>{
  const plan=planSeries(s,c.kind==='independent'?rows.filter(row=>row.team_id===s.team_id):rows,input,duration,c.market);
  return plan?[{...s,plan}]:[];
 });
}

export async function requestRoute(req:Request,parts:string[],user:User){
 if(parts[0]!=='requests')return null;
 if(parts.length>3)fail('Request action not found.',404);
 const c=await ownCompany(user),recordId=parts[1],action=parts[2];
 if(!recordId&&req.method==='GET')return json({requests:(await all('SELECT * FROM service_requests WHERE company_id=? ORDER BY created_at DESC LIMIT 200',c.id)).map(r=>({...r,payload:JSON.parse(r.payload)}))});
 if(!recordId&&req.method==='POST'){
  const d=await body(req),input=requestInput(d);validDate(input.date,c.market);
  if(!JSON.parse(c.services).includes(input.service))fail('Enable this service in your workspace first.');
  const requestId=id();await stmt('INSERT INTO service_requests(id,company_id,payload,status,version,created_at,updated_at) VALUES(?,?,?,\'open\',0,?,?)',requestId,c.id,JSON.stringify(input),stamp(),stamp()).run();
  return json({id:requestId},201);
 }
 const request=await first('SELECT * FROM service_requests WHERE id=? AND company_id=?',recordId,c.id);
 if(!request)fail('Request not found.',404);
 const input=JSON.parse(request!.payload);
 if(req.method==='GET'&&action==='options'){
  if(request!.status!=='open')fail('This request is no longer open.',409);
  validDate(input.date,c.market);
  const options=await plans(c,input),q=estimate(c,input);
  return json({request:{...request,payload:input},quote:q,zone:MARKETS[c.market].zone,options:options.map(s=>({id:s.id,teamName:s.team_name,start:s.start,end:s.end,plan:s.plan.map(p=>({date:p.date,start:p.start,teamName:p.team_name})),reason:'Operator-declared service capability and reserved time match. Travel, screening and household suitability need review.'}))});
 }
 if(req.method==='POST'&&action==='close'){
  const d=await body(req),result=await stmt('UPDATE service_requests SET status=\'closed\',version=version+1,updated_at=? WHERE id=? AND company_id=? AND status=\'open\' AND version=?',stamp(),recordId,c.id,number(d.version,0,1000000,'request version')).run();
  if(!result.meta.changes)fail('This request changed. Refresh before closing it.',409);
  return json({ok:true});
 }
 if(req.method==='POST'&&action==='schedule'){
  const d=await body(req);
  if(request!.status==='scheduled')return json({id:request!.booking_id,replayed:true});
  if(request!.status!=='open')fail('This request is closed.',409);
  const version=number(d.version,0,1000000,'request version');
  if(d.customerApproved!==true)fail('Confirm household approval of the scope, assignment and estimate before reserving.');
  if(!JSON.parse(c.services).includes(input.service))fail('This service is no longer enabled.');
  validDate(input.date,c.market);
  const selected=(await plans(c,input)).find(s=>s.id===d.slotId),q=estimate(c,input);
  if(!selected)fail('That helper or time no longer fits. Review the available options.',409);
  if(d.quotedTotal!==q.total)fail('The estimate changed. Review it before reserving.',409);
  const bookingIds=selected.plan.map(()=>id()),firstId=bookingIds[0],seriesId=id();
  // Claim with a transaction-local marker first. Link the booking only after it
  // exists, preserving immediate foreign keys and conditional/idempotent writes.
  const commands=[stmt('UPDATE service_requests SET status=\'scheduled\',version=version+1,updated_at=? WHERE id=? AND company_id=? AND status=\'open\' AND version=?',firstId,recordId,c.id,version)];
  for(const [i,slot] of selected.plan.entries()){
   validDate(slot.date,c.market);
   const snapshot={...input,beds:0,baths:1,addons:[],providerName:c.name,providerKind:c.kind,market:c.market,source:'operator',requestId:recordId,customerApprovalRecordedAt:stamp(),seriesId,visitIndex:i+1,visitCount:selected.plan.length,date:slot.date,start:slot.start,propertyName:input.name};
   const checklist=input.tasks.map((label:string)=>({label,done:false}));
   commands.push(stmt('INSERT INTO bookings(id,customer_id,company_id,slot_id,status,snapshot,checklist,cleaning,extras,fee,total,minutes,request_key,created_at,updated_at) SELECT ?,?,?,?,\'confirmed\',?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM service_requests WHERE id=? AND company_id=? AND updated_at=?)',bookingIds[i],'managed:'+recordId,c.id,slot.id,JSON.stringify(snapshot),JSON.stringify(checklist),q.cleaning,0,0,q.total,q.minutes,'managed:'+recordId+':'+i,stamp(),stamp(),recordId,c.id,firstId),eventInsert(bookingIds[i],user,'booked',`Operator recorded household approval and reserved visit ${i+1} of ${selected.plan.length}. Estimate only; no charge or external message.`,true));
  }
  commands.push(stmt('UPDATE service_requests SET booking_id=?,updated_at=? WHERE id=? AND company_id=? AND updated_at=?',firstId,stamp(),recordId,c.id,firstId));
  const results=await sql().batch(commands);
  if(!results[0].meta.changes)fail('This request changed. Refresh before reserving.',409);
  return json({id:firstId,ids:bookingIds,count:bookingIds.length},201);
 }
 if(req.method==='PATCH'&&!action){
  const d=await body(req),input=requestInput(d);validDate(input.date,c.market);
  if(!JSON.parse(c.services).includes(input.service))fail('Enable this service in your workspace first.');
  const result=await stmt('UPDATE service_requests SET payload=?,version=version+1,updated_at=? WHERE id=? AND company_id=? AND status=\'open\' AND version=?',JSON.stringify(input),stamp(),recordId,c.id,number(d.version,0,1000000,'request version')).run();
  if(!result.meta.changes)fail('Only an unchanged open request can be edited.',409);
  return json({ok:true});
 }
 fail('Request action not found.',404);
}

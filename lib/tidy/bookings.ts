import {ADDONS,CHECKLISTS,MARKETS,fail,fits,futureSlot,quote,text,timeLabel,validDate} from '../domain.mjs';
import {availability,publicAvailability,freeSlots} from './availability';
import {body,company,eventInsert,first,id,json,sql,stamp,stmt,type User} from './store';

export async function bookingRoute(req:Request,parts:string[],user:User|null){
 if(parts[0]==='availability'&&req.method==='POST'){
  const d=await body(req),c=await company(d.companyId);
  if(!c.published)fail('This provider is not accepting new bookings.',409);
  // Only an authorized visit can be omitted when rescheduling.
  if(d.ignoreId){
   if(!user)fail('Sign in to manage a visit.',401);
   const own=await first('SELECT * FROM bookings WHERE id=? AND company_id=? AND (customer_id=? OR ?=?)',d.ignoreId,c.id,user!.userId,user!.userId,c.owner_id);
   if(!own)fail('Visit not found.',404);
   validDate(d.date,c.market);
   const snapshot=JSON.parse(own!.snapshot),rows=await freeSlots(c,d.date,d.date,own!.id);
   return json({slots:rows.filter(s=>fits(s,{minutes:own!.minutes},snapshot)&&futureSlot(s,c.market)).map(s=>({id:s.id,date:s.date,start:s.start,end:s.end})),zone:MARKETS[c.market].zone});
  }
  return json(publicAvailability(await availability(c,d,d.ignoreId||'')));
 }
 if(parts[0]!=='bookings'||parts.length!==1||req.method!=='POST')return null;
 if(!user)fail('Sign in to book a clean.',401);
 const d=await body(req);
 if(typeof d.requestKey!=='string'||! /^[a-zA-Z0-9-]{10,80}$/.test(d.requestKey))fail('Invalid booking request.');
 const prefix=user!.userId+':'+d.requestKey;
 const prior=await first('SELECT id,snapshot FROM bookings WHERE request_key=?',prefix+':0');
 if(prior)return json({id:prior.id,count:JSON.parse(prior.snapshot).visitCount,replayed:true});
 const c=await company(d.companyId);if(!c.published)fail('This provider is no longer accepting bookings.',409);
 const s=await first('SELECT * FROM slots WHERE id=? AND company_id=? AND active=1',d.slotId,c.id);
 if(!s)fail('That time is no longer available.',409);
 validDate(s!.date,c.market);if(s!.date!==d.date||!futureSlot(s,c.market))fail('That arrival is no longer available. Choose another time.',409);
 const q=quote(d,c.rate,JSON.parse(c.services));
 if(d.quotedTotal!==q.total)fail('Pricing changed. Go back to scheduling to review the updated price.',409);
 if(!fits(s,q,d))fail('That arrival does not allow enough time for this clean.',409);
 const a=await availability(c,d),plan=a.slots.find(slot=>slot.id===s!.id)?.plan;
 if(!plan)fail('One or more visits are no longer available. Review the dates and choose another arrival.',409);
 for(const slot of plan)validDate(slot.date,c.market);
 const customerName=text(d.name,'name',80),email=text(d.email,'email',150),address=text(d.address,'address',180);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid email.');
 const notes=typeof d.notes==='string'?d.notes.trim().slice(0,1200):'';
 let propertyName='';
 if(d.propertyId){const property=await first('SELECT * FROM properties WHERE id=? AND user_id=?',d.propertyId,user!.userId);if(!property||property.market!==c.market)fail('Choose one of your properties in this area.');propertyName=property!.name;}
 const count=plan.length,commands:D1PreparedStatement[]=[],seriesId=id(),bookingIds:string[]=[];
 for(const [i,slot] of plan.entries()){
  const bid=id(),snapshot={service:d.service,durationMinutes:q.minutes,beds:Number(d.beds),baths:Number(d.baths),frequency:d.frequency,addons:d.addons,checkout:d.service==='turnover'?d.checkout:null,checkin:d.service==='turnover'?d.checkin:null,name:customerName,email,address,notes,providerName:c.name,providerKind:c.kind,market:c.market,seriesId,visitIndex:i+1,visitCount:count,date:slot.date,start:slot.start,propertyName,propertyId:d.propertyId||null};
  const checklist=[...CHECKLISTS[d.service as keyof typeof CHECKLISTS],...ADDONS.filter(a=>d.addons.includes(a.id)).map(a=>a.name)].map(label=>({label,done:false}));
  commands.push(stmt('INSERT INTO bookings(id,customer_id,company_id,slot_id,status,snapshot,checklist,cleaning,extras,fee,total,minutes,request_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',bid,user!.userId,c.id,slot.id,'confirmed',JSON.stringify(snapshot),JSON.stringify(checklist),q.cleaning,q.extras,q.fee,q.total,q.minutes,prefix+':'+i,stamp(),stamp()),eventInsert(bid,user!,'booked',`Visit ${i+1} of ${count} reserved for ${slot.date} at ${timeLabel(slot.start)}. No charge or external notification.`));
  bookingIds.push(bid);
 }
 await sql().batch(commands);return json({id:bookingIds[0],ids:bookingIds,count,zone:MARKETS[c.market].zone},201);
}

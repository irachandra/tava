import {env} from 'cloudflare:workers';
import {fail,fits,futureSlot,requireOwner,requireTransition,text,timeLabel,validDate} from '../domain.mjs';
import {freeSlots} from './availability';
import {all,authorizedBooking,body,decode,eventInsert,first,id,json,mutate,sql,stamp,stmt,type User} from './store';
import {incidentDetail,transitionSupport} from './support';
import {limitedBytes} from './http-policy.mjs';

function checkedList(list:any[],done:unknown){
 if(!Array.isArray(done)||done.length!==list.length||done.some(v=>typeof v!=='boolean'))fail('Invalid checklist.');
 return list.map((task,i)=>({...task,done:(done as boolean[])[i]}));
}

export async function visitRoute(req:Request,parts:string[],user:User){
 if(parts[0]==='photos'&&parts[1]&&req.method==='GET'){
  const p=await first('SELECT * FROM photos WHERE id=?',parts[1]);if(!p)fail('Photo not found.',404);
  await authorizedBooking(p!.booking_id,user);if(!env.BUCKET)fail('Photo storage is unavailable.',503);
  const object=await env.BUCKET!.get(p!.object_key);if(!object)fail('Photo not found.',404);
  return new Response(object!.body,{headers:{'Content-Type':p!.content_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"}});
 }
 if(parts[0]!=='bookings'||!parts[1])return null;
 const {b,c,snapshot}=await authorizedBooking(parts[1],user),action=parts[2];
 if(parts.length===2&&req.method==='GET'){
  const timeline=await all('SELECT id,actor_name,kind,message,created_at FROM events WHERE booking_id=? ORDER BY created_at,rowid',b.id);
  const pictures=await all('SELECT id,content_type,created_at FROM photos WHERE booking_id=? ORDER BY created_at',b.id);
  const owner=c.owner_id===user.userId,slot=(await first('SELECT s.*,t.name AS team_name FROM slots s JOIN team t ON t.id=s.team_id WHERE s.id=?',b.slot_id))!;
  const candidates=owner&&['confirmed','needs_cover'].includes(b.status)?(await freeSlots(c,slot.date,slot.date,b.id)).filter(s=>s.id!==slot.id&&s.start===slot.start&&fits(s,{minutes:b.minutes},snapshot)):[];
  const members=owner?await all('SELECT id,name FROM team WHERE company_id=?',c.id):[];
  const issues=(await all('SELECT * FROM incidents WHERE booking_id=? ORDER BY created_at',b.id)).map(i=>{const issue=incidentDetail(i);if(!owner)delete issue.owner_id;return issue;});
  return json({booking:decode({...b,date:slot.date,start:slot.start,team_name:slot.team_name}),timeline,issues,photos:pictures.map(p=>({...p,url:'/api/tidy/photos/'+p.id})),owner,candidates:candidates.map(s=>({id:s.id,start:s.start,end:s.end,teamName:members.find(t=>t.id===s.team_id)?.name||'Available cleaner',reason:'Declared service capability and sufficient capacity at the same arrival. Review household suitability and travel.'}))});
 }
 if(req.method!=='POST')return null;
 if(action==='cancel'){
  requireTransition(b.status,'cancelled');
  await mutate(b,user,'cancelled','Visit cancelled. Reserved availability released.',{status:'cancelled'},eventId=>[stmt("UPDATE incidents SET status='closed',resolved_at=? WHERE booking_id=? AND kind='coverage' AND status='open' AND EXISTS(SELECT 1 FROM events WHERE id=?)",stamp(),b.id,eventId)]);return json({ok:true});
 }
 if(action==='reschedule'){
  if(b.status!=='confirmed')fail('Only confirmed visits can be rescheduled.',409);
  const d=await body(req),s=await first('SELECT * FROM slots WHERE id=? AND company_id=? AND active=1',d.slotId,c.id);
  if(!s)fail('That arrival is unavailable.',409);validDate(s!.date,c.market);
  if(!futureSlot(s,c.market))fail('Choose a future arrival.',409);
  if(!fits(s,{minutes:b.minutes},snapshot))fail('That arrival does not fit your clean.',409);
  await mutate(b,user,'rescheduled',`Visit moved to ${s!.date} at ${timeLabel(s!.start)}. Other visits are unchanged.`,{slot_id:s!.id,snapshot:JSON.stringify({...snapshot,date:s!.date,start:s!.start})});return json({ok:true});
 }
 if(action==='help'){
  const d=await body(req),reason=text(d.reason,'issue description',700);
  if(await first("SELECT id FROM incidents WHERE booking_id=? AND kind='service' AND status='open'",b.id))fail('An issue is already open for this visit. Its status is shown in the visit details.',409);
  const issueId=id();
  const result=await sql().batch([stmt("INSERT INTO incidents(id,booking_id,company_id,reason,status,kind,created_at,updated_at) SELECT ?,?,?,?,'open','service',?,? WHERE NOT EXISTS(SELECT 1 FROM incidents WHERE booking_id=? AND kind='service' AND status='open')",issueId,b.id,c.id,reason,stamp(),stamp(),b.id),eventInsert(b.id,user,'issue_opened',`Service review requested: ${reason}. Visible to the provider in Tidy.`,true)]);
  if(!result[0].meta.changes)fail('An issue is already open for this visit. Its status is shown in the visit details.',409);
  return json({id:issueId},201);
 }
 requireOwner(user.userId,c);
 if(action==='resolve-issue'){
  const d=await body(req),note=text(d.note,'resolution note',700);
  const issue=await first("SELECT * FROM incidents WHERE id=? AND booking_id=? AND kind='service' AND status='open'",d.issueId,b.id);if(!issue)fail('That issue is already closed or unavailable.',409);
  await transitionSupport(issue!,user,{action:'resolve',version:issue!.version,note,claim:true});return json({ok:true});
 }
 if(action==='callout'){
  requireTransition(b.status,'needs_cover');const d=await body(req),reason=text(d.reason,'call-out reason',300),incidentId=id();
  await mutate(b,user,'callout',`Replacement needed: ${reason}`,{status:'needs_cover'},eventId=>[stmt('UPDATE slots SET active=0 WHERE id=? AND EXISTS(SELECT 1 FROM events WHERE id=?)',b.slot_id,eventId),stmt("INSERT INTO incidents(id,booking_id,company_id,reason,status,kind,created_at) SELECT ?,?,?,?,'open','coverage',? WHERE EXISTS(SELECT 1 FROM events WHERE id=?)",incidentId,b.id,c.id,reason,stamp(),eventId)]);return json({ok:true});
 }
 if(action==='assign'){
  if(!['confirmed','needs_cover'].includes(b.status))fail('This visit cannot be reassigned.',409);
  const d=await body(req),old=(await first('SELECT * FROM slots WHERE id=?',b.slot_id))!;
  const rows=await freeSlots(c,old.date,old.date,b.id),s=rows.find(s=>s.id===d.slotId&&s.start===old.start&&s.id!==old.id&&fits(s,{minutes:b.minutes},snapshot));
  if(!s)fail('Choose an available replacement at the same arrival.',409);
  const member=(await first('SELECT name FROM team WHERE id=?',s!.team_id))!;
  await mutate(b,user,'assigned',`${member.name} assigned. Arrival time is unchanged. Assignment is visible in Tidy; no external notification sent.`,{slot_id:s!.id,status:'confirmed'},eventId=>[stmt("UPDATE incidents SET status='resolved',resolved_at=? WHERE booking_id=? AND kind='coverage' AND status='open' AND EXISTS(SELECT 1 FROM events WHERE id=?)",stamp(),b.id,eventId)]);return json({ok:true});
 }
 if(action==='checklist'){
  if(['completed','cancelled'].includes(b.status))fail('This visit is closed.',409);
  const d=await body(req),list=checkedList(JSON.parse(b.checklist),d.done);
  await mutate(b,user,'checklist',`${list.filter(t=>t.done).length} of ${list.length} cleaning tasks complete.`,{checklist:JSON.stringify(list)});return json({ok:true});
 }
 if(action==='status'){
  const d=await body(req);if(!['en_route','in_progress','completed'].includes(d.status))fail('Choose a valid status.');requireTransition(b.status,d.status);
  const list=d.done!==undefined?checkedList(JSON.parse(b.checklist),d.done):JSON.parse(b.checklist);
  if(d.status==='completed'&&list.some((t:any)=>!t.done))fail('Finish every checklist task before completing the visit.',409);
  const message=({en_route:'Cleaner marked on the way.',in_progress:'Cleaning started.',completed:'Cleaning completed. Checklist finished and completion report available.'} as Record<string,string>)[d.status];
  await mutate(b,user,d.status,message,{status:d.status,...(d.status==='completed'?{checklist:JSON.stringify(list)}:{})},eventId=>d.status==='completed'?[stmt('UPDATE slots SET active=0 WHERE id=? AND EXISTS(SELECT 1 FROM events WHERE id=?)',b.slot_id,eventId)]:[]);return json({ok:true});
 }
 if(action==='note'){const d=await body(req);await eventInsert(b.id,user,'note',text(d.message,'note',1000)).run();return json({ok:true});}
 if(action==='photos'){
  if(!env.BUCKET)fail('Photo storage is unavailable.',503);if(b.status==='cancelled')fail('This visit is cancelled.',409);
  if((await first('SELECT count(*) AS n FROM photos WHERE booking_id=?',b.id))!.n>=10)fail('A visit supports up to 10 photos.');
  if(Number(req.headers.get('content-length')||0)>5_300_000)fail('Photo must be under 5 MB.',413);
  const uploadType=req.headers.get('content-type')||'';
  if(!/^multipart\/form-data\s*;/i.test(uploadType))fail('Upload a photo as multipart form data.',415);
  const upload=await limitedBytes(req,5_300_000);let form:FormData;
  try{form=await new Response(upload,{headers:{'Content-Type':uploadType}}).formData();}catch{fail('The photo upload was incomplete. Choose the image and try again.');}
  const file=form!.get('photo');if(!(file instanceof File)||file.size>5_000_000||file.size<12)fail('Choose an image under 5 MB.');
  const bytes=new Uint8Array(await (file as File).arrayBuffer());let contentType='';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)contentType='image/jpeg';
  if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)contentType='image/png';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')contentType='image/webp';
  if(!contentType)fail('Upload a JPEG, PNG, or WebP image.');
  const pid=id(),key=`photos/${c.id}/${b.id}/${pid}`;await env.BUCKET!.put(key,bytes,{httpMetadata:{contentType}});
  try{
   const result=await sql().batch([stmt("INSERT INTO photos(id,booking_id,object_key,content_type,created_at) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM photos WHERE booking_id=?)<10 AND EXISTS(SELECT 1 FROM bookings WHERE id=? AND status<>'cancelled')",pid,b.id,key,contentType,stamp(),b.id,b.id),eventInsert(b.id,user,'photo','Completion photo added.',true)]);
   if(!result[0].meta.changes)fail('This visit was cancelled or reached its 10-photo limit. Refresh before uploading again.',409);
  }catch(error){await env.BUCKET!.delete(key);throw error;}
  return json({ok:true},201);
 }
 return null;
}

import {fail,text} from '../domain.mjs';
import {visitRisk} from '../../public/rules.mjs';
import {all,authorizedBooking,body,eventInsert,first,id,json,ownCompany,sql,stamp,stmt,type Row,type User} from './store';

const priorities=['normal','high','urgent'];
const active=(issue:Row)=>issue.status==='open';
export function incidentDetail(issue:Row):Row{
 return {...issue,support_state:active(issue)?issue.support_state||'open':'resolved',priority:issue.priority||'normal',version:Number(issue.version||0),updated_at:issue.updated_at||issue.created_at};
}
function meaningful(value:unknown,label:string){
 const note=text(value,label,700);
 if(note.length<12||note.split(/\s+/).length<3)fail(`Add a specific ${label} of at least 12 characters and three words.`);
 return note;
}
// Preserve insertion order when multiple updates share a millisecond.
async function history(incidentId:string){return all('SELECT id,actor_name,kind,message,created_at FROM incident_updates WHERE incident_id=? ORDER BY created_at,rowid',incidentId);}

// The incident version, history, and booking activity commit together. A stale
// request produces neither a misleading update nor a customer notification.
export async function transitionSupport(raw:Row,user:User,d:Row){
 const c=await ownCompany(user),issue=incidentDetail(raw);
 if(c.id!==issue.company_id)fail('You cannot manage this support issue.',403);
 if(!Number.isSafeInteger(d.version)||d.version!==issue.version)fail('This issue changed. Refresh it before saving.',409);
 const action=d.action,fields:Row={updated_at:stamp()},eventId=id(),updateId=id();let message='',kind='';
 const owned=issue.owner_id===user.userId;
 if(!['claim','reopen'].includes(action)&&!owned&&!d.claim)fail('Take ownership before updating this issue.',409);
 if(action==='claim'||d.claim){fields.owner_id=user.userId;fields.owner_name=user.displayName;}
 if(action==='claim'){
  if(!active(issue))fail('Reopen the service issue before taking ownership.',409);
  message=`${user.displayName} took ownership of this issue.`;kind='support_claimed';
 }else if(action==='review'){
  if(!active(issue))fail('This issue is already resolved.',409);
  if(issue.support_state==='in_review')fail('This issue is already under review.',409);
  fields.support_state='in_review';message='The provider owner started reviewing this issue.';kind='support_review';
 }else if(action==='priority'){
  if(!priorities.includes(d.priority))fail('Choose a valid support priority.');
  if(d.priority===issue.priority)fail('This priority is already set.',409);
  fields.priority=d.priority;message=`Provider set priority to ${d.priority}.`;kind='support_priority';
 }else if(action==='resolve'){
  if(issue.kind==='coverage')fail('Coverage closes when the visit is reassigned or cancelled. Use the visit actions.',409);
  if(!active(issue))fail('This issue is already resolved.',409);
  const note=meaningful(d.note,'resolution note');fields.status='resolved';fields.support_state='resolved';fields.resolved_at=stamp();fields.resolution_note=note;
  message=`Provider resolved the service issue: ${note}`;kind='issue_resolved';
 }else if(action==='reopen'){
  if(issue.kind==='coverage')fail('Use a visit call-out to request replacement coverage.',409);
  if(active(issue))fail('This issue is already open.',409);
  if(await first("SELECT id FROM incidents WHERE booking_id=? AND kind='service' AND status='open' AND id<>?",issue.booking_id,issue.id))fail('Another service issue is open for this visit. Update that issue first.',409);
  const note=meaningful(d.note,'reopening reason');fields.status='open';fields.support_state='open';fields.resolved_at=null;fields.owner_id=user.userId;fields.owner_name=user.displayName;
  message=`Provider reopened the service issue: ${note}`;kind='issue_reopened';
 }else if(action==='note'){
  message=`Provider update: ${meaningful(d.note,'customer-visible update')}`;kind='support_note';
 }else fail('Choose a valid support action.');
 const names=Object.keys(fields);
 const result=await sql().batch([
  stmt(`UPDATE incidents SET ${names.map(n=>n+'=?').join(',')},version=version+1 WHERE id=? AND company_id=? AND version=? AND status=? ${action==='reopen'?"AND NOT EXISTS(SELECT 1 FROM incidents other WHERE other.booking_id=incidents.booking_id AND other.id<>incidents.id AND other.kind='service' AND other.status='open')":''}`,...names.map(n=>fields[n]),issue.id,c.id,issue.version,issue.status),
  stmt('INSERT INTO incident_updates(id,incident_id,booking_id,actor_id,actor_name,kind,message,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()>0',updateId,issue.id,issue.booking_id,user.userId,user.displayName,kind,message,stamp()),
  eventInsert(issue.booking_id,user,kind,message,true,eventId),
 ]);
 if(!result[0].meta.changes)fail('This issue changed. Refresh it before saving.',409);
 return {ok:true,version:issue.version+1};
}

export async function supportRoute(req:Request,parts:string[],user:User){
 if(parts[0]!=='support')return null;
 const issueId=parts[1];
 if(!issueId&&req.method==='GET'){
  const c=await ownCompany(user);
  const issues=(await all('SELECT i.*,b.status AS booking_status,b.snapshot,s.date,s.start,t.name AS team_name FROM incidents i JOIN bookings b ON b.id=i.booking_id JOIN slots s ON s.id=b.slot_id JOIN team t ON t.id=s.team_id WHERE i.company_id=? ORDER BY CASE i.status WHEN \'open\' THEN 0 ELSE 1 END,CASE i.priority WHEN \'urgent\' THEN 0 WHEN \'high\' THEN 1 ELSE 2 END,i.created_at DESC LIMIT 250',c.id)).map((i):Row=>({...incidentDetail(i),snapshot:JSON.parse(i.snapshot)}));
  const jobs=await all("SELECT b.*,s.date,s.start,t.name AS team_name FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN team t ON t.id=s.team_id WHERE b.company_id=? AND b.status NOT IN ('completed','cancelled') ORDER BY s.date,s.start",c.id);
  const reviews=jobs.map((b):Row=>({...b,snapshot:JSON.parse(b.snapshot),risk:visitRisk(b,c.market)})).filter(b=>b.risk&&!issues.some(i=>i.booking_id===b.id&&i.status==='open'));
  return json({issues,reviews});
 }
 if(issueId==='review'&&parts.length===2&&req.method==='POST'){
  const c=await ownCompany(user),d=await body(req),{b,c:bookingCompany}=await authorizedBooking(text(d.bookingId,'visit',100),user);
  if(bookingCompany.id!==c.id)fail('You cannot manage this visit.',403);
  const slot=await first('SELECT date,start FROM slots WHERE id=?',b.slot_id);
  if(!slot||!visitRisk({...b,...slot},c.market))fail('This visit does not currently need a schedule review.',409);
  const reason='Schedule review requested: '+meaningful(d.reason,'review description')+'. Scheduled times are a prompt to verify what happened, not proof of a missed visit.';
  const incidentId=id(),eventId=id();
  const result=await sql().batch([
   stmt("INSERT INTO incidents(id,booking_id,company_id,reason,status,kind,created_at,owner_id,owner_name,support_state,updated_at) SELECT ?,?,?,?,'open','service',?,?,?,'in_review',? WHERE NOT EXISTS(SELECT 1 FROM incidents WHERE booking_id=? AND kind='service' AND status='open')",incidentId,b.id,c.id,reason,stamp(),user.userId,user.displayName,stamp(),b.id),
   stmt("INSERT INTO incident_updates(id,incident_id,booking_id,actor_id,actor_name,kind,message,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()>0",id(),incidentId,b.id,user.userId,user.displayName,'issue_opened',reason,stamp()),
   eventInsert(b.id,user,'issue_opened',reason,true,eventId),
  ]);
  if(!result[0].meta.changes)fail('A service issue is already open for this visit. Review that issue.',409);
  return json({id:incidentId},201);
 }
 if(!issueId)return null;
 const issue=await first('SELECT * FROM incidents WHERE id=?',issueId);if(!issue)fail('Support issue not found.',404);
 const {c}=await authorizedBooking(issue!.booking_id,user),canManage=c.owner_id===user.userId;
 if(parts.length===2&&req.method==='GET'){
  const safe=incidentDetail(issue!);if(!canManage)delete safe.owner_id;
  return json({issue:safe,updates:await history(issueId),canManage,ownsIssue:canManage&&issue!.owner_id===user.userId});
 }
 if(parts[2]==='update'&&parts.length===3&&req.method==='POST'){
  if(!canManage)fail('Only the provider owner can manage this issue.',403);
  const d=await body(req);delete d.claim;
  return json(await transitionSupport(issue!,user,d));
 }
 return null;
}

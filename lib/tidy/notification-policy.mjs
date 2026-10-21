// The same durable queue is used by scheduled Workers and the SQLite rehearsal.
const MAX_ATTEMPTS=6,RETRY_WINDOW=20*60*60*1000;
const iso=ms=>new Date(ms).toISOString();
const prepare=(db,query,...args)=>db.prepare(query).bind(...args);
const rows=async(db,query,...args)=>(await prepare(db,query,...args).all()).results;
export function retryAllowed(delivery,createdAt,now=Date.now()){
 return ['disabled','retry','failed'].includes(delivery.status)&&delivery.attempts<MAX_ATTEMPTS&&now-Date.parse(createdAt)<RETRY_WINDOW&&!String(delivery.last_error||'').startsWith('provider_')&&!['visit_changed','expired','recipient_changed'].includes(delivery.last_error);
}
export function localArrivalUtc(date,minutes,zone){
 const [year,month,day]=date.split('-').map(Number),wall=Date.UTC(year,month-1,day,Math.floor(minutes/60),minutes%60);
 const formatter=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 let guess=wall;
 for(let i=0;i<3;i++){
  const parts=Object.fromEntries(formatter.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
  const shown=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute));
  guess+=wall-shown;
 }
 return guess;
}
export function createResendTransport(config,fetcher=fetch){
 let origin='';try{const url=new URL(config.TIDY_APP_URL);if(url.protocol==='https:'&&!url.username&&!url.password)origin=url.origin;}catch{}
 if(config.TIDY_NOTIFICATIONS_ENABLED!=='true'||!config.RESEND_API_KEY||!config.TIDY_EMAIL_FROM||!origin)return null;
 const request=async(path,options={})=>{
  const response=await fetcher('https://api.resend.com'+path,{...options,headers:{Authorization:'Bearer '+config.RESEND_API_KEY,'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(5000)});
  if(!response.ok){const error=new Error('email_service_'+response.status);error.permanent=response.status>=400&&response.status<500&&![408,409,429].includes(response.status);throw error;}
  return response.json();
 };
 return {
  async send(item){
   const result=await request('/emails',{method:'POST',headers:{'Idempotency-Key':'tidy-notification-'+item.id},body:JSON.stringify({from:config.TIDY_EMAIL_FROM,to:[item.email],subject:'Tidy: '+item.title,text:item.body+'\n\nOpen your visit: '+origin+'/index.html#visit='+encodeURIComponent(item.booking_id)+'\n\nManage email preferences in your Tidy notification inbox.'})});
   if(typeof result.id!=='string'||result.id.length>200)throw new Error('email_service_invalid_response');return result.id;
  },
  async status(providerId){const result=await request('/emails/'+encodeURIComponent(providerId));return ({delivered:'delivered',opened:'delivered',clicked:'delivered',bounced:'bounced',complained:'complained',failed:'failed'})[result.last_event]||'accepted';},
 };
}
/** @param {string|null} userId */
export async function processDeliveryQueue(db,transport,now=Date.now(),userId=null,options={}){
 const clock=options.clock||(()=>performance.now()),deadline=Math.min(options.deadline??Infinity,clock()+20000),hasTime=()=>clock()+5500<=deadline;
 const summary={claimed:0,accepted:0,delivered:0,failed:0,disabled:0};
 const scope=userId?' AND notification_id IN(SELECT id FROM notifications WHERE user_id=?)':'';
 const due=await rows(db,`SELECT d.id FROM notification_deliveries d WHERE ((d.status IN ('pending','retry') AND d.next_attempt_at<=?) OR (d.status='sending' AND d.lease_until<=?))${scope} ORDER BY d.next_attempt_at,d.id LIMIT 20`,iso(now),iso(now),...(userId?[userId]:[]));
 for(const candidate of due){
  if(!hasTime())break;
  const token=crypto.randomUUID();
  const claim=await prepare(db,`UPDATE notification_deliveries SET status='sending',lease_token=?,lease_until=?,updated_at=? WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=?) OR (status='sending' AND lease_until<=?)) RETURNING *`,token,iso(now+120000),iso(now),candidate.id,iso(now),iso(now)).first();
  if(!claim)continue;summary.claimed++;
  const item=await prepare(db,`SELECT d.*,n.title,n.body,n.booking_id,n.slot_id,n.kind,n.created_at,p.email,p.email_enabled,b.status AS booking_status,b.slot_id AS current_slot FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id LEFT JOIN notification_preferences p ON p.user_id=n.user_id JOIN bookings b ON b.id=n.booking_id WHERE d.id=?`,candidate.id).first();
  const finish=(status,error=null,providerId=null,next=iso(now))=>prepare(db,`UPDATE notification_deliveries SET status=?,last_error=?,provider_id=COALESCE(?,provider_id),sent_at=CASE WHEN ?='accepted' THEN ? ELSE sent_at END,next_attempt_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=?`,status,error,providerId,status,iso(now),next,iso(now),candidate.id,token).run();
  if(!item){await finish('failed','record_unavailable');summary.failed++;continue;}
  if(item.slot_id&&(!['confirmed','en_route'].includes(item.booking_status)||item.slot_id!==item.current_slot)){await finish('disabled','visit_changed');summary.disabled++;continue;}
  if(now-Date.parse(item.created_at)>=RETRY_WINDOW||claim.attempts>=MAX_ATTEMPTS){await finish('failed','expired');summary.failed++;continue;}
  if(!transport||!item.email_enabled||!item.email){await finish('disabled',transport?'email_opted_out':'service_disabled');summary.disabled++;continue;}
  const attempt=claim.attempts+1;await prepare(db,'UPDATE notification_deliveries SET attempts=? WHERE id=? AND lease_token=?',attempt,candidate.id,token).run();
  try{const providerId=await transport.send(item);await finish('accepted',null,providerId,iso(now+5*60000));summary.accepted++;}
  catch(error){
   const terminal=error?.permanent||attempt>=MAX_ATTEMPTS;
   const safeError=/^email_service_\d{3}$/.test(error?.message||'')?error.message:'transport_unavailable';
   await finish(terminal?'failed':'retry',safeError,null,iso(now+Math.min(30*60000,60000*2**(attempt-1))));if(terminal)summary.failed++;
  }
 }
 // Acceptance is not delivery: provider acknowledgement is reconciled separately.
 if(transport&&hasTime()){
  const accepted=await rows(db,`SELECT id,provider_id FROM notification_deliveries WHERE status='accepted' AND next_attempt_at<=?${scope} ORDER BY next_attempt_at LIMIT 10`,iso(now),...(userId?[userId]:[]));
  for(const item of accepted){
   if(!hasTime())break;
   try{
    const status=await transport.status(item.provider_id);
    await prepare(db,`UPDATE notification_deliveries SET status=?,last_error=?,next_attempt_at=?,updated_at=? WHERE id=? AND status='accepted'`,status,['bounced','complained','failed'].includes(status)?'provider_'+status:null,iso(now+15*60000),iso(now),item.id).run();
    if(status==='delivered')summary.delivered++;if(['bounced','complained','failed'].includes(status))summary.failed++;
   }catch{await prepare(db,`UPDATE notification_deliveries SET last_error='status_check_unavailable',next_attempt_at=?,updated_at=? WHERE id=? AND status='accepted'`,iso(now+15*60000),iso(now),item.id).run();}
  }
 }
 return summary;
}

function wallKey(timestamp,zone){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(timestamp).map(p=>[p.type,p.value]));
 return `${parts.year}-${parts.month}-${parts.day}`+String(Number(parts.hour)*60+Number(parts.minute)).padStart(4,'0');
}
/** @param {string|null} userId */
export async function enqueueDueReminders(db,markets,now=Date.now(),userId=null,options={}){
 const clock=options.clock||(()=>performance.now()),deadline=Math.min(options.deadline??Infinity,clock()+14000);
 let inserted=0;
 // Query unsent windows rather than repeatedly scanning the earliest booked visits.
 for(const [window,start,end] of [['2h',0,7200000],['24h',7200000,86400000]]){
  for(const [market,details] of Object.entries(markets)){
   if(clock()+5500>deadline||inserted>=40)return inserted;
   const missing=userId?`NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=? AND n.source_key='reminder:'||b.id||':'||b.slot_id||':'||?)`:`(NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=b.customer_id AND n.source_key='reminder:'||b.id||':'||b.slot_id||':'||?) OR NOT EXISTS(SELECT 1 FROM notifications n WHERE n.user_id=c.owner_id AND n.source_key='reminder:'||b.id||':'||b.slot_id||':'||?))`;
   const visits=await rows(db,`SELECT b.id,b.customer_id,b.slot_id,c.owner_id,s.date,s.start FROM bookings b JOIN companies c ON c.id=b.company_id JOIN slots s ON s.id=b.slot_id WHERE b.status='confirmed' AND c.market=? AND(s.date||printf('%04d',s.start))>? AND(s.date||printf('%04d',s.start))<=?${userId?' AND(b.customer_id=? OR c.owner_id=?)':''} AND ${missing} ORDER BY s.date,s.start,b.id LIMIT 40`,market,wallKey(now+start,details.zone),wallKey(now+end,details.zone),...(userId?[userId,userId,userId,window]:[window,window]));
   for(const visit of visits){
    const lead=localArrivalUtc(visit.date,visit.start,details.zone)-now;
    if(lead<=start||lead>end)continue;
    for(const recipient of new Set([visit.customer_id,visit.owner_id])){
     if(userId&&recipient!==userId)continue;
     if(clock()+5500>deadline||inserted>=40)return inserted;
     const result=await prepare(db,`INSERT OR IGNORE INTO notifications(id,user_id,booking_id,event_id,slot_id,source_key,kind,title,body,created_at) SELECT ?,?,?,NULL,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM bookings WHERE id=? AND status='confirmed' AND slot_id=?)`,crypto.randomUUID(),recipient,visit.id,visit.slot_id,`reminder:${visit.id}:${visit.slot_id}:${window}`,'reminder',window==='24h'?'Your visit is within 24 hours':'Your visit is within 2 hours','Check the arrival time and latest assignment in Tidy.',iso(now),visit.id,visit.slot_id).run();inserted+=result.meta.changes;
    }
   }
  }
 }
 return inserted;
}

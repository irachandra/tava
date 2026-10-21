import {env} from 'cloudflare:workers';
import {fail,MARKETS} from '../domain.mjs';
import {all,body,first,json,sql,stamp,stmt,type User} from './store';
import {createResendTransport,enqueueDueReminders,processDeliveryQueue,retryAllowed} from './notification-policy.mjs';

export async function syncNotificationAccount(user:User){
 await stmt(`INSERT INTO notification_preferences(user_id,email,email_enabled,updated_at) VALUES(?,?,0,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,email_enabled=CASE WHEN notification_preferences.email=excluded.email THEN notification_preferences.email_enabled ELSE 0 END,updated_at=excluded.updated_at`,user.userId,user.email,stamp()).run();
}
async function notificationUnread(user:User){return (await first('SELECT count(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL',user.userId))!.n;}

export async function notificationRoute(req:Request,parts:string[],user:User){
 if(parts[0]!=='notifications')return null;
 await syncNotificationAccount(user);
 const configured=!!createResendTransport(env);
 if(req.method==='GET'&&parts.length===1){
  const before=new URL(req.url).searchParams.get('before'),cursor=before&&/^\d{4}-\d{2}-\d{2}T[^|]+\|[a-zA-Z0-9-]+$/.test(before)?before.split('|'):null;
  const items=await all(`SELECT n.*,c.owner_id=? AS provider_recipient,c.name AS provider_name,c.market,s.date AS visit_date,s.start AS visit_start,CASE WHEN json_valid(b.snapshot) THEN json_extract(b.snapshot,'$.service') END AS service,d.id AS delivery_id,d.status AS delivery_status,d.attempts,d.next_attempt_at,d.last_error,d.sent_at FROM notifications n JOIN bookings b ON b.id=n.booking_id JOIN companies c ON c.id=b.company_id JOIN slots s ON s.id=b.slot_id LEFT JOIN notification_deliveries d ON d.notification_id=n.id AND d.channel='email' WHERE n.user_id=? ${cursor?'AND (n.created_at<? OR(n.created_at=? AND n.id<?))':''} ORDER BY n.created_at DESC,n.id DESC LIMIT 51`,user.userId,user.userId,...(cursor?[cursor[0],cursor[0],cursor[1]]:[]));
  const hasMore=items.length>50;items.splice(50);
  const last=items.at(-1);
  return json({items:items.map(n=>({...n,can_retry:configured&&retryAllowed({status:n.delivery_status,attempts:n.attempts,last_error:n.last_error},n.created_at)})),unread:await notificationUnread(user),hasMore,nextCursor:hasMore?last!.created_at+'|'+last!.id:null,preferences:await first('SELECT email,email_enabled FROM notification_preferences WHERE user_id=?',user.userId),channels:{email:configured,sms:false}});
 }
 if(req.method!=='POST')return null;
 if(parts[1]==='process'&&parts.length===2){return json(await runNotificationMaintenance(user.userId));}
 if(parts[1]==='preferences'&&parts.length===2){
  const d=await body(req);if(typeof d.emailEnabled!=='boolean')fail('Choose whether to receive visit emails.');
  if(d.emailEnabled&&!configured)fail('Email delivery is disabled until the pilot operator connects a verified sending service.',409);
  await sql().batch([stmt('UPDATE notification_preferences SET email_enabled=?,updated_at=? WHERE user_id=?',d.emailEnabled?1:0,stamp(),user.userId),...(!d.emailEnabled?[stmt(`UPDATE notification_deliveries SET status='disabled',last_error='email_opted_out',updated_at=? WHERE notification_id IN(SELECT id FROM notifications WHERE user_id=?) AND status IN('pending','retry')`,stamp(),user.userId)]:[])]);
  return json({ok:true});
 }
 if(parts[1]==='read-all'&&parts.length===2){await stmt('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL',stamp(),user.userId).run();return json({ok:true});}
 if(parts.length!==3||!['read','retry'].includes(parts[2]))return null;
 const notification=await first('SELECT * FROM notifications WHERE id=? AND user_id=?',parts[1],user.userId);if(!notification)fail('Notification not found.',404);
 if(parts[2]==='read'&&parts.length===3){await stmt('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?',stamp(),notification!.id,user.userId).run();return json({ok:true});}
 if(parts[2]==='retry'&&parts.length===3){
  if(!configured)fail('Email delivery is disabled until the operator connects the sending service.',409);
  const preference=await first('SELECT email_enabled FROM notification_preferences WHERE user_id=?',user.userId);if(!preference?.email_enabled)fail('Enable visit emails before retrying.',409);
  const d=await first("SELECT * FROM notification_deliveries WHERE notification_id=? AND channel='email'",notification!.id);
  if(!d||!retryAllowed(d,notification!.created_at))fail('This email cannot be retried. Its current status is shown in your inbox.',409);
  const updated=await stmt(`UPDATE notification_deliveries SET status='pending',next_attempt_at=?,last_error=NULL,updated_at=? WHERE id=? AND status=? AND attempts=?`,stamp(),stamp(),d!.id,d!.status,d!.attempts).run();if(!updated.meta.changes)fail('This delivery changed. Refresh your inbox.',409);
  return json({ok:true});
 }
 return null;
}

async function enqueueReminders(now=Date.now(),userId:string|null=null,deadline=performance.now()+14000){
 return enqueueDueReminders(sql(),MARKETS,now,userId,{deadline});
}
export async function runNotificationMaintenance(userId:string|null=null){
 const deadline=performance.now()+20000,now=Date.now();
 const reminders=await enqueueReminders(now,userId,deadline);const deliveries=await processDeliveryQueue(sql(),createResendTransport(env),now,userId,{deadline});return {reminders,...deliveries};
}

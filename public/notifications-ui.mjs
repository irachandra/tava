import {state} from './state.mjs';
import {SERVICE_NAMES} from './domain.mjs';
import {$,api,post,button,clock,dateLabel,empty,esc,openDialog,toast,zone} from './ui.mjs';

let inbox=null,expanded=false;
const labels={disabled:'Email disabled',pending:'Email queued',sending:'Email sending',retry:'Email retry scheduled',accepted:'Accepted by email service',delivered:'Email delivered',bounced:'Email bounced',complained:'Email reported as spam',failed:'Email failed'};
const when=value=>new Date(value).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'});
const visitContext=n=>`${n.provider_name} · ${SERVICE_NAMES[n.service]||'Cleaning visit'} · ${dateLabel(n.visit_date)} at ${clock(n.visit_start)} · ${zone(n.market)}`;
function draw(){
 const items=inbox.items.map(n=>({...n,body:visitContext(n)+'. '+n.body}));
 openDialog('Your notifications.',`<p class="fine-print">Visit updates stay in this inbox. Email delivery is tracked separately; accepting an email does not confirm delivery.</p><div class="visit-actions">${button('Refresh','notifications-refresh')}${button('Check deliveries','notifications-process')}${inbox.unread?button('Mark all read','notifications-read-all','text-button'):''}${button(expanded?'Hide email preferences':'Email preferences','notifications-preferences','text-button')}</div>${expanded?`<form id="notification-settings" data-submit="notification-settings" class="notice"><p><strong>Email</strong> · ${esc(inbox.preferences.email)}</p><label class="task-row"><input name="emailEnabled" type="checkbox" ${inbox.preferences.email_enabled?'checked':''} ${inbox.channels.email?'':'disabled'}><span>Send visit updates and reminders to my signed-in email.</span></label><p class="fine-print">${inbox.channels.email?'Changes apply to new updates. Old disabled emails are only sent when you explicitly retry.':'The pilot operator must connect a verified sending service before email can be enabled.'} SMS is not connected.</p><button type="submit" class="outline-button" ${inbox.channels.email?'':'disabled'}>Save preferences</button></form>`:''}<div class="notification-list">${items.length?items.map(n=>`<article class="notification-item ${n.read_at?'':'unread'}"><div><span class="section-label">${n.read_at?'Visit update':'Unread update'}</span><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><time class="fine-print" datetime="${esc(n.created_at)}">${esc(when(n.created_at))}</time><p class="fine-print" role="status">${labels[n.delivery_status]||'Email not connected'}${n.attempts?' · '+n.attempts+' '+(n.attempts===1?'attempt':'attempts'):''}${n.delivery_status==='retry'?' · Next attempt '+esc(when(n.next_attempt_at)):''}${n.last_error==='expired'?' · Retry window ended; contact your provider in the visit.':''}</p></div><div class="visit-actions"><button class="outline-button" data-notification-visit="${esc(n.id)}" data-visit="${esc(n.booking_id)}" data-role="${state.view==='business'&&n.provider_recipient?'provider':'customer'}">View visit ↗</button>${!n.read_at?`<button class="text-button" data-notification-read="${esc(n.id)}">Mark read</button>`:''}${n.can_retry?`<button class="text-button" data-notification-retry="${esc(n.id)}">Retry email</button>`:''}</div></article>`).join(''):empty('You’re all caught up.','Booking, assignment, service issues, and completion updates will appear here.')} ${inbox.hasMore?button('Load earlier updates','notifications-more'):''}</div>`,button('Close','close','primary'),{kind:'notifications',preserveFocus:state.modal==='notifications'});
}
async function openNotifications(){inbox=await api('notifications');draw();updateBadge(inbox.unread);}
function updateBadge(count){const badge=$('#notification-count');if(badge){badge.textContent=count?String(count):'';badge.hidden=!count;}}
export async function refreshNotificationCount(){if(!state.data?.user)return;const data=await api('notifications');updateBadge(data.unread);}
export async function notificationAction(b){
 if(b.dataset.notificationVisit){await post('notifications/'+b.dataset.notificationVisit+'/read');updateBadge(Math.max(0,inbox.unread-1));return false;}
 if(b.dataset.notificationRead){await post('notifications/'+b.dataset.notificationRead+'/read');await openNotifications();return true;}
 if(b.dataset.notificationRetry){await post('notifications/'+b.dataset.notificationRetry+'/retry');await openNotifications();toast('Email queued. Delivery status will update after processing.');return true;}
 const action=b.dataset.action;
 if(action==='notifications'||action==='notifications-refresh'){await openNotifications();return true;}
 if(action==='notifications-process'){await post('notifications/process');await openNotifications();toast('Your delivery queue was checked.');return true;}
 if(action==='notifications-read-all'){await post('notifications/read-all');await openNotifications();return true;}
 if(action==='notifications-preferences'){expanded=!expanded;draw();return true;}
 if(action==='notifications-more'){
  const data=await api('notifications?before='+encodeURIComponent(inbox.nextCursor));inbox={...data,items:[...inbox.items,...data.items]};draw();return true;
 }
 return false;
}
export async function submitNotificationSettings(form){await post('notifications/preferences',{emailEnabled:new FormData(form).get('emailEnabled')==='on'});await openNotifications();toast('Email preferences saved.','success');}

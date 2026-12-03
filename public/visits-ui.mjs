import {state} from './state.mjs';
import {SERVICE_NAMES,today} from './domain.mjs';
import {customerActions,operatorNextAction} from './rules.mjs';
import {$,esc,money,clock,dateLabel,dateTime,duration,zone,api,post,button,empty,status,openDialog,formDialog,field,closeDialog,toast,signIn} from './ui.mjs';

let checklistSave=Promise.resolve(),rescheduleVersion=0;
const noteDrafts=new Map();
export function visitCard(b,role='customer'){
 const s=b.snapshot,operator=role==='provider';
 return `<article class="booking-item"><div class="booking-date"><span>${new Date(b.date+'T12:00:00').toLocaleDateString('en-US',{month:'short'})}</span><strong>${Number(b.date.slice(8))}</strong></div><div class="booking-details"><h3>${esc(operator?s.propertyName||s.name:s.providerName)}</h3><p>${SERVICE_NAMES[s.service]} · ${clock(b.start)} · ${zone(s.market)}<br>${esc(s.address)}<br>${esc(b.team_name)}${s.visitCount>1?' · Visit '+s.visitIndex+' of '+s.visitCount:''}</p></div><div class="booking-actions">${status(b)}<strong>${money(b.total)} <small>${s.source==='operator'?'estimated per visit':'per visit'}</small></strong><button class="outline-button" data-visit="${b.id}" data-role="${role}">${b.status==='completed'?'View completion report':'View visit'} ↗</button></div></article>`;
}

export function renderBookings(){
 const data=state.data,upcoming=data.bookings.filter(b=>!['completed','cancelled'].includes(b.status)),past=data.bookings.filter(b=>['completed','cancelled'].includes(b.status));
 const list=state.bookingTab==='upcoming'?upcoming:past;
 $('#app').innerHTML=`<div class="container page-content"><div class="page-heading"><div><div class="eyebrow">More time for what matters</div><h1 tabindex="-1">Your visits, in one place.</h1><p>Arrivals, updates, and a clear record of every visit.</p></div><button class="primary" data-view="browse">Book a visit →</button></div><p class="notice">Customer view · Pilot reservations only. No charge, real dispatch, or external notifications.</p><div class="segmented booking-tabs" aria-label="Booking list"><button data-booking-tab="upcoming" class="${state.bookingTab==='upcoming'?'active':''}" aria-pressed="${state.bookingTab==='upcoming'}">Upcoming (${upcoming.length})</button><button data-booking-tab="past" class="${state.bookingTab==='past'?'active':''}" aria-pressed="${state.bookingTab==='past'}">Past visits (${past.length})</button></div><div class="booking-list">${list.length?list.map(b=>visitCard(b)).join(''):empty(state.bookingTab==='upcoming'?'Make room for your next visit.':'Your completed visits will live here.',state.bookingTab==='upcoming'?'Book once or plan four regular visits.':'Come back after a visit for its report and a quick way to rebook.',data.user?'<button class="primary" data-view="browse">Find a helper</button>':signIn())}</div></div>`;
}

async function visitModal(id,role='customer'){
 await checklistSave;
 state.detail=await api('bookings/'+id);state.visitRole=role==='provider'&&state.detail.owner?'provider':'customer';
 drawVisit();
}

function timeline(events,market){
 const groups=[];
 for(const e of events){const previous=groups.at(-1);if(previous&&['checklist','photo'].includes(e.kind)&&previous[0].kind===e.kind&&previous[0].actor_name===e.actor_name)previous.push(e);else groups.push([e]);}
 return `<div class="timeline">${groups.map(group=>{const e=group[0],content=`<strong>${esc(e.actor_name)}</strong><time>${dateTime(e.created_at,market)}</time><p>${esc(e.message)}</p>`;return `<article class="timeline-event ${esc(e.kind)}"><span class="timeline-dot" aria-hidden="true"></span>${group.length>1?`<details><summary>${esc(e.actor_name)} · ${group.length} ${e.kind==='photo'?'photo updates':'checklist updates'}</summary>${group.map(item=>`<div class="timeline-group-item"><time>${dateTime(item.created_at,market)}</time><p>${esc(item.message)}</p></div>`).join('')}</details>`:`<div>${content}</div>`}</article>`;}).join('')}</div>`;
}

function drawVisit(){
 const d=state.detail,b=d.booking,s=b.snapshot,operator=state.visitRole==='provider'&&d.owner,actions=customerActions(b.status),next=operatorNextAction(b.status),closed=['completed','cancelled'].includes(b.status);
 const openIssues=d.issues.filter(i=>i.status==='open');
 const completedAt=d.timeline.findLast(e=>e.kind==='completed')?.created_at;
 const body=`${s.source==='operator'?'<p class="notice">Operator-managed visit. Household approval was recorded by the operator. This contact has no client account; no customer message, charge or dispatch was sent.</p>':''}<div class="visit-heading"><div><span class="eyebrow">${operator?'Provider view':'Customer view'} · ${SERVICE_NAMES[s.service]}</span><h3>${esc(operator?s.propertyName||s.name:s.providerName)}</h3><p>${dateLabel(b.date)} · ${clock(b.start)} · ${zone(s.market)}</p></div>${status(b)}</div>${b.status==='completed'?`<div class="completion-banner"><strong>✓ ${s.service==='turnover'?'Guest-ready checklist completed':'Your visit is complete'}</strong><p>${b.checklist.filter(t=>t.done).length} of ${b.checklist.length} tasks complete · ${d.photos.length} photos${completedAt?'<br>Reported '+dateTime(completedAt,s.market):''}</p></div>`:''}<p class="profile-copy">${esc(s.address)}<br>Assigned helper: <strong>${esc(b.team_name)}</strong><br>${money(b.total)} ${s.source==='operator'?'estimated per visit':'per visit'} · ${duration(b.minutes)} estimated${s.visitCount>1?'<br>Visit '+s.visitIndex+' of '+s.visitCount+' in your four-visit plan.':''}</p>${!operator&&b.status==='needs_cover'?'<p class="notice warning-notice"><strong>Your provider is arranging a replacement.</strong> The visit needs a new assignment. Check this page for updates; no external notification is sent in the pilot.</p>':''}${operator&&next?`<div class="next-action"><div><span class="section-label">Next step</span><p>${b.status==='in_progress'?'Finish the checklist, then complete the visit.':b.status==='confirmed'?'Mark the helper on the way when travel begins.':'Start the visit when work begins.'}</p></div><button class="primary" data-next-status="${next.status}">${next.label}</button></div><p class="fine-print">Pilot status actions can be exercised in advance for testing.</p>`:''}<div class="visit-actions">${actions.reschedule?button('Reschedule this visit','reschedule','outline-button'):''}${actions.cancel?button('Cancel this visit','cancel-visit','text-button'):''}${actions.rebook&&!operator?button('Book again','rebook','primary'):''}${!operator?button('Get help / report an issue','visit-help','outline-button'):''}</div>${operator&&['confirmed','needs_cover'].includes(b.status)?`<${b.status==='needs_cover'?'section':'details'} class="replacement-box">${b.status==='needs_cover'?'<h3>Find the right replacement.</h3>':'<summary>Change assigned helper</summary>'}<p>Available at the same arrival with sufficient time. Declared service capability and duration are checked. Review travel, screening and household suitability before assigning.</p>${d.candidates.length?d.candidates.map(c=>`<div class="candidate"><div><strong>${esc(c.teamName)}</strong><p>${clock(c.start)} · ${esc(c.reason)}</p></div><button class="outline-button" data-assign-slot="${c.id}">Assign helper</button></div>`).join(''):'<p class="notice">No eligible replacement. Publish matching availability for another helper, or arrange a different time with the customer.</p>'}</${b.status==='needs_cover'?'section':'details'}>`:''}${operator&&!closed&&b.status!=='needs_cover'?`<details class="secondary-actions"><summary>Report a staffing problem</summary><p>Report a call-out to block the current helper’s availability and open a replacement issue.</p>${button('Report call-out','callout','outline-button')}</details>`:''}${openIssues.length?`<section class="issue-summary"><h3>${openIssues.length} open ${openIssues.length===1?'issue':'issues'}</h3>${openIssues.map(i=>`<article><strong>${i.kind==='coverage'?'Replacement needed':'Service review requested'}</strong><p>${esc(i.reason)}</p><small>${i.owner_name?'Owner: '+esc(i.owner_name):'Awaiting provider ownership'} · ${i.support_state==='in_review'?'In review':'Open'}</small><button class="text-button" data-support-issue="${i.id}">View issue history</button>${operator&&i.kind==='service'?`<button class="outline-button" data-resolve-issue="${i.id}">Add resolution</button>`:''}</article>`).join('')}</section>`:''}<h3 class="detail-section-title">${b.status==='completed'?'Completion checklist':'Visit checklist'}</h3>${operator&&!closed?'<p class="fine-print" id="checklist-save-status" role="status">Changes save automatically. Finishing also saves the checklist.</p>':''}<div id="visit-checklist">${b.checklist.map((task,i)=>`<label class="task-row"><input type="checkbox" data-task="${i}" ${task.done?'checked':''} ${!operator||closed?'disabled':''}><span>${esc(task.label)}</span></label>`).join('')}</div><h3 class="detail-section-title">${b.status==='completed'?'Completion photos':'Photos'}</h3><div class="photo-grid">${d.photos.length?d.photos.map(p=>`<a href="${p.url}" target="_blank" rel="noopener"><img src="${p.url}" alt="Completion photo for this visit" loading="lazy"></a>`).join(''):'<p class="fine-print">No photos added. Photos are optional in this pilot.</p>'}</div>${operator&&b.status!=='cancelled'?'<label class="upload-button">+ Add photo<input id="photo-upload" type="file" accept="image/jpeg,image/png,image/webp"><span>JPEG, PNG, WebP · 5 MB max</span></label>':''}<details class="visit-instructions" ${b.status==='completed'?'':'open'}><summary>Property preferences & instructions</summary><p class="property-notes">${esc(s.notes||'No additional instructions.')}</p></details><h3 class="detail-section-title">Visit activity · ${zone(s.market)}</h3>${timeline(d.timeline,s.market)}${operator?`<form id="visit-note-form"><label for="visit-note">Visit update · stored in the visit record</label><textarea id="visit-note" name="message" required maxlength="1000" placeholder="Share progress or explain a change…">${esc(noteDrafts.get(b.id)||'')}</textarea><button class="outline-button" type="submit">Add update</button></form>`:''}<p class="fine-print">Updates are visible in Tidy. Payments, customer messaging, and external notifications are not connected.</p>`;
 const resolved=d.issues.filter(i=>i.status!=='open');
 const history=resolved.length?`<details class="visit-instructions"><summary>${resolved.length} resolved or closed ${resolved.length===1?'issue':'issues'}</summary>${resolved.map(i=>`<article><strong>${i.kind==='coverage'?'Coverage':'Service review'} · Resolved</strong><p>${esc(i.resolution_note||i.reason)}</p><button class="text-button" data-support-issue="${esc(i.id)}">View issue history</button></article>`).join('')}</details>`:'';
 openDialog(b.status==='completed'?'Your completion report.':'Your visit, at a glance.',body+history,'',{kind:'visit'});
}

async function refreshVisit(){const id=state.detail.booking.id,role=state.visitRole;await state.reload();state.render();await visitModal(id,role);}

export function saveChecklist(){
 const detail=state.detail,id=detail.booking.id,done=[...document.querySelectorAll('[data-task]')].map(t=>t.checked);
 const label=$('#checklist-save-status');if(label)label.textContent='Saving checklist…';
 // Preserve a failed local selection for the final atomic completion request.
 detail.booking.checklist=detail.booking.checklist.map((task,i)=>({...task,done:done[i]}));
 checklistSave=checklistSave.catch(()=>{}).then(()=>post('bookings/'+id+'/checklist',{done})).then(()=>{if(state.detail===detail&&$('#checklist-save-status'))$('#checklist-save-status').textContent='Checklist saved.';}).catch(error=>{if(state.detail===detail&&$('#checklist-save-status'))$('#checklist-save-status').textContent='Not saved. Retry by changing a task, or finish to save all tasks.';toast(error.message,'error');});
 return checklistSave;
}

export async function visitAction(b){
 if(b.dataset.visit){await visitModal(b.dataset.visit,b.dataset.role||'customer');return true;}
 if(b.dataset.bookingTab){state.bookingTab=b.dataset.bookingTab;renderBookings();return true;}
 if(b.dataset.nextStatus){
  await checklistSave;const done=[...document.querySelectorAll('[data-task]')].map(t=>t.checked);
  await post('bookings/'+state.detail.booking.id+'/status',{status:b.dataset.nextStatus,...(b.dataset.nextStatus==='completed'?{done}:{})});await refreshVisit();return true;
 }
 if(b.dataset.assignSlot){await post('bookings/'+state.detail.booking.id+'/assign',{slotId:b.dataset.assignSlot});await refreshVisit();toast('Assignment updated in Tidy.','success');return true;}
 if(b.dataset.resolveIssue){formDialog('Close the service issue.',`<input type="hidden" name="issueId" value="${b.dataset.resolveIssue}"><div class="field"><label for="resolution-note">Resolution visible to the customer</label><textarea id="resolution-note" name="note" required maxlength="700"></textarea></div><p class="fine-print">Closing records your resolution. It does not issue a refund or send an external message.</p>`,'resolve-issue','Save resolution');return true;}
 const action=b.dataset.action;
 if(action==='rebook'){const booking=state.detail.booking,s={...booking.snapshot};closeDialog();state.book(booking.company_id,s);return true;}
 if(action==='cancel-visit'){openDialog('Cancel this visit?',`<p>${dateLabel(state.detail.booking.date)} · ${clock(state.detail.booking.start)}</p><p>Only this visit is cancelled. Other visits in your plan stay booked. No fee is charged in the pilot.</p>`,button('Keep visit','back-to-visit','outline-button')+button('Cancel this visit','confirm-cancel','danger-button'),{kind:'cancel-visit'});return true;}
 if(action==='confirm-cancel'){await post('bookings/'+state.detail.booking.id+'/cancel');await refreshVisit();return true;}
 if(action==='back-to-visit'){drawVisit();return true;}
 if(action==='callout'){formDialog('Who needs coverage?',`<p>The current helper’s availability will be blocked. The issue stays open until reassigned or cancelled.</p><div class="field"><label for="callout-reason">Reason visible in visit activity</label><textarea id="callout-reason" name="reason" required maxlength="300"></textarea></div>`,'save-callout','Report call-out');return true;}
 if(action==='visit-help'){formDialog('Let’s keep this visit on track.',`<p>Record an issue for your provider to review in Tidy. This private pilot has no live support desk or external notifications.</p><p>For a date change, use Reschedule on the visit. To stop one visit, use Cancel.</p><div class="field"><label for="help-reason">What needs attention?</label><textarea id="help-reason" name="reason" required maxlength="700" placeholder="Describe the scheduling or service issue. Use fictional details in this pilot."></textarea></div>`,'save-help','Record issue');return true;}
 if(action==='reschedule'){
  formDialog('Find a better arrival.',`${field('New visit date','date',state.detail.booking.date,'date',`min="${today(state.detail.booking.snapshot.market)}"`)}<fieldset><legend>Available arrivals</legend><div id="reschedule-options" class="time-options" aria-live="polite"></div></fieldset><p class="fine-print">Only this visit changes. The original duration, price, and any guest window remain in effect.</p>`,'save-reschedule','Save new arrival');await refreshReschedule();return true;
 }
 return false;
}

export async function refreshReschedule(){
 const version=++rescheduleVersion,b=state.detail.booking,date=$('#field-date').value;
 $('#reschedule-options').innerHTML='<p role="status">Checking arrivals…</p>';
 const result=await post('availability',{...b.snapshot,frequency:'once',companyId:b.company_id,date,ignoreId:b.id});
 if(version!==rescheduleVersion||state.modal!=='save-reschedule'||$('#field-date').value!==date)return;
 // Availability uses current pricing for discovery; a reschedule must fit the
 // original booked duration even when the provider's pricing rules changed.
 const slots=result.slots.filter(s=>s.end-s.start>=b.minutes&&(!b.snapshot.checkin||s.start+b.minutes<=Number(b.snapshot.checkin.slice(0,2))*60+Number(b.snapshot.checkin.slice(3))));
 const starts=[...new Set(slots.map(s=>s.start))];
 $('#reschedule-options').innerHTML=starts.length?starts.map(start=>`<label class="time-option"><input type="radio" name="newSlot" value="${slots.find(s=>s.start===start).id}" required> ${clock(start)}</label>`).join(''):'<p class="notice">No arrival fits. Try another date.</p>';
}

export async function submitVisit(form,action){
 const data=Object.fromEntries(new FormData(form)),id=state.detail.booking.id;
 const path=({'save-callout':'callout','save-help':'help','resolve-issue':'resolve-issue','save-reschedule':'reschedule'})[action];
 if(action==='save-reschedule'){if(!data.newSlot){toast('Choose an available arrival.','error');return;}data.slotId=data.newSlot;}
 await post('bookings/'+id+'/'+path,data);await refreshVisit();toast(action==='save-help'?'Issue recorded. The provider can review it in Tidy.':'Visit updated.','success');
}

export async function submitNote(form){
 const id=state.detail.booking.id;await post('bookings/'+id+'/note',Object.fromEntries(new FormData(form)));noteDrafts.delete(id);await refreshVisit();toast('Update saved.','success');
}
export function preserveNote(target){if(target.id==='visit-note'&&state.detail)noteDrafts.set(state.detail.booking.id,target.value);}
export async function uploadPhoto(target){
 const file=target.files?.[0];if(!file)return;if(file.size>5_000_000){toast('Choose a photo under 5 MB.','error');return;}
 const id=state.detail.booking.id,form=new FormData();form.append('photo',file);toast('Uploading photo…');await api('bookings/'+id+'/photos',{method:'POST',body:form});if(state.detail?.booking.id===id&&state.modal==='visit')await refreshVisit();toast('Photo added.','success');
}

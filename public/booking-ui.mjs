import {state} from './state.mjs';
import {ADDONS,SERVICE_NAMES,TIMED_SERVICES,quote,today} from './domain.mjs';
import {addDays,SERVICE_SCOPE} from './rules.mjs';
import {$,esc,money,clock,dateLabel,zone,duration,post,provider,avatar,button,openDialog,closeDialog,toast} from './ui.mjs';

let availabilityVersion=0;
export function startBooking(id,snapshot=null){
 const p=provider(id);if(!p||p.sample){toast('That provider is not currently listed. Search for another available cleaner.');state.navigate('browse');return;}
 const existing=state.draft;
 if(!snapshot&&existing?.companyId===id){renderBooking();if(existing.step===2)refreshTimes();return;}
 const s=snapshot||state.search,property=state.data.properties.find(p=>p.id===s.propertyId);
 state.draft={companyId:id,service:p.services.includes(s.service)?s.service:p.services[0],durationMinutes:s.durationMinutes||180,beds:Number(s.beds),baths:Number(s.baths),frequency:s.frequency||'once',addons:[...(s.addons||[])],date:snapshot?addDays(today(p.market),1):s.date,checkout:s.checkout||'11:00',checkin:s.checkin||'18:00',name:state.data.user?.name||'',email:state.data.user?.email||'',address:property?.address||snapshot?.address||'',notes:property?.notes||snapshot?.notes||'',propertyId:property?.id||'',requestKey:crypto.randomUUID(),step:1,slots:[],slotId:'',quote:null,loading:false,error:''};
 if(state.draft.date<today(p.market))state.draft.date=addDays(today(p.market),1);
 renderBooking();
}

function estimate(){const p=provider(state.draft.companyId);return state.draft.quote||quote(state.draft,p.rate*100,p.services);}
export function captureBooking(){
 const form=$('#booking-form');if(!form||!state.draft)return;
 const values=Object.fromEntries(new FormData(form));
 Object.assign(state.draft,values);
 if(values.beds!==undefined)state.draft.beds=Number(values.beds);
 if(values.baths!==undefined)state.draft.baths=Number(values.baths);
}

function pricePanel(q){
 const d=state.draft;
 return `<aside class="booking-summary" aria-label="Price summary"><span class="eyebrow">Your price, all in</span><h3>${money(q.total)} <small>per visit</small></h3><div class="summary-row"><span>Cleaning${q.discount?' · '+Math.round(q.discount*100)+'% off':''}</span><span>${money(q.cleaning)}</span></div>${q.extras?`<div class="summary-row"><span>Add-ons</span><span>${money(q.extras)}</span></div>`:''}<div class="summary-row"><span>Tidy fee · 10%</span><span>${money(q.fee)}</span></div><p>${duration(q.minutes)} estimated · one cleaner${q.addonMinutes?`<br>Includes ${q.addonMinutes} minutes for add-ons`:''}</p>${d.frequency!=='once'?`<div class="plan-total">${money(q.total*4)} for all four visits<p>A four-visit plan, not an ongoing subscription.</p></div>`:''}<p class="fine-print">No charge or dispatch in this pilot. The selected scope sets the price.</p></aside>`;
}

function scopeStep(p){
 const d=state.draft,properties=state.data.properties.filter(item=>item.market===p.market),scope=SERVICE_SCOPE[d.service];
 return `<form id="booking-form"><div class="field"><label for="booking-property">Use a saved property</label><select id="booking-property" name="propertyId"><option value="">New property</option>${properties.map(item=>`<option value="${item.id}" ${d.propertyId===item.id?'selected':''}>${esc(item.name)}</option>`).join('')}</select></div><fieldset><legend>What kind of clean?</legend><div class="choice-grid">${p.services.map(id=>`<label class="choice"><input type="radio" name="service" value="${id}" data-book-setting="service" data-focus="service-${id}" ${d.service===id?'checked':''}><span><strong>${SERVICE_NAMES[id]}</strong><small>${({standard:'Your regular refresh',deep:'A detailed reset',turnover:'Ready for the next guest',meal_prep:'An agreed menu in your kitchen',laundry:'An agreed laundry time block',household:'Your prioritized household tasks'})[id]}</small></span></label>`).join('')}</div></fieldset>${TIMED_SERVICES.includes(d.service)?`<div class="field"><label for="booking-duration">Reserved time</label><select id="booking-duration" name="durationMinutes" data-book-setting="durationMinutes">${Array.from({length:15},(_,i)=>60+i*30).map(n=>`<option value="${n}" ${Number(d.durationMinutes)===n?'selected':''}>${n/60} hours</option>`).join('')}</select></div>`:''}<div class="form-grid"><div class="field"><label for="booking-beds">Bedrooms</label><select id="booking-beds" name="beds" data-book-setting="beds">${[0,1,2,3,4,5].map(n=>`<option value="${n}" ${d.beds===n?'selected':''}>${n||'Studio'}</option>`).join('')}</select></div><div class="field"><label for="booking-baths">Bathrooms</label><select id="booking-baths" name="baths" data-book-setting="baths">${[1,2,3,4].map(n=>`<option ${d.baths===n?'selected':''}>${n}</option>`).join('')}</select></div></div><fieldset><legend>Make it a routine</legend><div class="choice-grid">${[['once','One time','One visit'],['weekly','Weekly','4 visits · cleaning discount where applicable'],['biweekly','Every 2 weeks','4 visits · cleaning discount where applicable']].map(([id,label,note])=>`<label class="choice"><input type="radio" name="frequency" value="${id}" data-book-setting="frequency" data-focus="frequency-${id}" ${d.frequency===id?'checked':''}><span><strong>${label}</strong><small>${note}</small></span></label>`).join('')}</div></fieldset><fieldset><legend>A little extra care</legend>${(TIMED_SERVICES.includes(d.service)?[]:ADDONS).map(a=>`<label class="addon"><input type="checkbox" data-addon="${a.id}" data-focus="addon-${a.id}" ${d.addons.includes(a.id)?'checked':''}><span>${a.name}<small>+${a.minutes} min reserved</small></span><strong>+${money(a.price)}</strong></label>`).join('')}</fieldset><details class="scope-panel"><summary>What’s included in ${SERVICE_NAMES[d.service].toLowerCase()}?</summary><ul>${scope.included.map(item=>`<li>${esc(item)}</li>`).join('')}</ul><strong>Not included</strong><ul>${scope.excluded.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></details><p class="fine-print">Supplies are not confirmed for this pilot. Extra-heavy cleaning and larger properties need a scope review before any real service.</p></form>`;
}

function scheduleStep(p){
 const d=state.draft;
 if(!state.data.user)return `<div class="notice">You can compare providers without signing in. Sign in to reserve an arrival and save your visit.</div><a class="primary" href="/signin-with-chatgpt?return_to=%2Findex.html" target="_top" data-book-signin="${p.id}">Sign in to reserve</a>`;
 return `<form id="booking-form"><p class="notice">Practice booking: use fictional property details. No payment, real dispatch, or external message.</p><div class="field"><label for="booking-date">${d.frequency==='once'?'Cleaning date':'First cleaning date'} · ${zone(p.market)}</label><input id="booking-date" name="date" type="date" value="${d.date}" min="${today(p.market)}" required></div>${d.service==='turnover'?`<div class="form-grid"><div class="field"><label for="booking-checkout">Guest checkout</label><input id="booking-checkout" name="checkout" type="time" value="${d.checkout}" required></div><div class="field"><label for="booking-checkin">Next guest check-in</label><input id="booking-checkin" name="checkin" type="time" value="${d.checkin}" required></div></div>`:''}<fieldset><legend>Choose an arrival</legend><div id="time-options" class="time-options" aria-live="polite"></div></fieldset><div id="plan-dates" aria-live="polite"></div><p class="fine-print">${p.type==='company'?'The company assigns one available cleaner for each visit. We prefer the same person when available.':'You are booking this independent cleaner directly.'} One availability block accepts one clean.</p><div class="field"><label for="booking-address">Property address</label><input id="booking-address" name="address" value="${esc(d.address)}" required maxlength="180" autocomplete="street-address"></div><div class="form-grid"><div class="field"><label for="booking-name">Your name</label><input id="booking-name" name="name" value="${esc(d.name)}" required maxlength="80" autocomplete="name"></div><div class="field"><label for="booking-email">Email</label><input id="booking-email" name="email" type="email" value="${esc(d.email)}" required maxlength="150" autocomplete="email"></div></div><div class="field"><label for="booking-notes">Preferences & instructions <span class="muted">Optional</span></label><textarea id="booking-notes" name="notes" maxlength="1200" placeholder="Request a preferred cleaner, mention pets or linen locations. No entry codes.">${esc(d.notes)}</textarea></div></form>`;
}

function reviewStep(p,q){
 const d=state.draft,slot=d.slots.find(s=>s.id===d.slotId);
 return `<div class="profile-top">${avatar(p)}<div><h3>${esc(p.name)}</h3><p>${p.type==='company'?'Company-managed assignment':'Independent cleaner'}</p></div></div><h3 class="detail-section-title">Your clean</h3><p>${SERVICE_NAMES[d.service]} · ${d.beds||'Studio'} bedrooms · ${d.baths} bathrooms<br>${esc(d.address)}<br>${duration(q.minutes)} estimated per visit</p>${d.addons.length?`<p>Add-ons: ${ADDONS.filter(a=>d.addons.includes(a.id)).map(a=>a.name).join(', ')}</p>`:''}<h3 class="detail-section-title">${d.frequency==='once'?'Your arrival':'All four visits'} · ${zone(p.market)}</h3><ol class="plan-dates">${slot.plan.map(s=>`<li><strong>${dateLabel(s.date)}</strong><span>${clock(s.start)} – about ${clock(s.start+q.minutes)}</span></li>`).join('')}</ol><h3 class="detail-section-title">Contact & preferences</h3><p>${esc(d.name)} · ${esc(d.email)}</p><p class="property-notes">${esc(d.notes||'No additional preferences.')}</p><p class="notice">${p.type==='company'?'The company may assign different available cleaners across the plan.':'This booking is with the selected independent cleaner.'} All visits are reserved together. If any date becomes unavailable, none will be created.</p><p class="fine-print">Pilot cancellations: no fee before cleaning starts. Reschedule or cancel a single visit from My bookings. Payment, refunds, and external notifications are not active.</p>`;
}

function renderBooking(preserveFocus=false){
 const d=state.draft,p=provider(d.companyId),q=estimate();
 const steps=`<ol class="steps" aria-label="Booking progress">${['Your clean','Arrival & details','Review'].map((label,i)=>`<li class="${i+1<=d.step?'active':''}" ${i+1===d.step?'aria-current="step"':''}><span>${i+1}</span>${label}</li>`).join('')}</ol>`;
 const body=d.step===1?scopeStep(p):d.step===2?scheduleStep(p):reviewStep(p,q);
 const footer=`<div class="footer-left">${d.step>1?button('← Back','booking-back','back-button'):''}<div id="compact-price" class="compact-price"><strong>${money(q.total)}</strong><small>per visit · fee included</small></div></div>${d.step===2&&!state.data.user?'':`<button id="booking-next" class="primary" data-action="booking-next" ${d.step===2&&(d.loading||!d.slotId)?'disabled':''}>${d.step===3?'Confirm pilot booking':'Continue'} <span aria-hidden="true">→</span></button>`}`;
 openDialog(d.step===3?'One last look.':'Let’s make room for clean.',steps+`<div class="booking-layout"><div>${body}</div><div id="price-panel">${pricePanel(q)}</div></div>`,footer,{kind:'booking',wide:true,preserveFocus});
 if(d.step===2&&state.data.user)drawTimes();
}

function drawTimes(){
 const d=state.draft;if(!$('#time-options')||!d)return;
 const starts=[...new Set(d.slots.map(s=>s.start))];
 $('#time-options').innerHTML=d.loading?'<p role="status">Checking every visit in your plan…</p>':d.error?`<p class="notice error-notice">${esc(d.error)}</p>${button('Check again','retry-times','outline-button')}`:starts.length?starts.map(start=>{const slots=d.slots.filter(s=>s.start===start),selected=slots.some(s=>s.id===d.slotId);return `<button class="time-option ${selected?'selected':''}" type="button" data-slot="${slots[0].id}" aria-pressed="${selected}"><strong>${clock(start)}</strong><small>${d.frequency==='once'?slots.length+' '+(slots.length===1?'cleaner':'cleaners')+' available':'All 4 visits available'}</small></button>`;}).join(''):`<div class="notice">No arrival fits ${d.frequency==='once'?'this clean':'all four visits'}. Try another date${d.frequency==='once'?'':' or choose a one-time clean'}.${d.service==='turnover'?' Add-ons also need time before guest check-in.':''}</div>`;
 const selected=d.slots.find(s=>s.id===d.slotId);
 $('#plan-dates').innerHTML=selected?`<p class="section-label">${d.frequency==='once'?'Estimated finish':'Your four-visit plan'} · ${zone(provider(d.companyId).market)}</p><ol class="plan-dates">${selected.plan.map(s=>`<li><strong>${dateLabel(s.date)}</strong><span>${clock(s.start)} – about ${clock(s.start+estimate().minutes)}</span></li>`).join('')}</ol>`:'';
 const next=$('#booking-next');if(next)next.disabled=d.loading||!d.slotId;
}

async function refreshTimes(){
 captureBooking();const d=state.draft;if(!d||!state.data.user)return;
 const version=++availabilityVersion,previous=d.slotId;d.loading=true;d.error='';drawTimes();
 try{const result=await post('availability',d);if(state.draft!==d||version!==availabilityVersion)return;
  d.slots=result.slots;d.quote=result.quote;d.slotId=d.slots.some(s=>s.id===previous)?previous:'';
  if(previous&&!d.slotId)toast('Your previous arrival no longer fits. Choose an available time.');
 }catch(error){if(state.draft!==d||version!==availabilityVersion)return;d.error=error.message;d.slotId='';d.slots=[];}
 finally{if(state.draft===d&&version===availabilityVersion){d.loading=false;if(state.modal==='booking'&&d.step===2){drawTimes();$('#price-panel').innerHTML=pricePanel(estimate());$('#compact-price').innerHTML=`<strong>${money(estimate().total)}</strong><small>per visit · fee included</small>`;}}}
}

export async function nextBooking(){
 const d=state.draft,form=$('#booking-form');if(form&&!form.reportValidity())return;
 captureBooking();
 if(d.step===2&&(!d.slotId||d.loading)){toast('Choose an available arrival.','error');return;}
 if(d.step<3){d.step++;renderBooking();if(d.step===2)await refreshTimes();return;}
 const result=await post('bookings',{...d,quotedTotal:estimate().total});
 const dates=d.slots.find(s=>s.id===d.slotId).plan,p=provider(d.companyId);state.draft=null;
 await state.reload();
 openDialog('All set. More time for you.',`<div class="success"><span class="success-icon" aria-hidden="true">✓</span><h3>${result.count} pilot ${result.count===1?'visit':'visits'} reserved.</h3><p>${esc(p.name)} · ${zone(p.market)}</p><ol class="plan-dates">${dates.map(s=>`<li><strong>${dateLabel(s.date)}</strong><span>${clock(s.start)}</span></li>`).join('')}</ol><p>No charge, real dispatch, or external message. Assignment and updates will appear in your booking.</p></div>`,button('See my bookings','show-bookings','primary'),{kind:'booking-success'});
 state.render();
}

export async function bookingAction(b){
 if(b.dataset.book){startBooking(b.dataset.book);return true;}
 if(b.dataset.slot){state.draft.slotId=b.dataset.slot;drawTimes();return true;}
 if(b.dataset.action==='booking-next'){await nextBooking();return true;}
 if(b.dataset.action==='booking-back'){captureBooking();state.draft.step--;renderBooking();if(state.draft.step===2)await refreshTimes();return true;}
 if(b.dataset.action==='retry-times'){await refreshTimes();return true;}
 if(b.dataset.action==='show-bookings'){closeDialog();state.bookingTab='upcoming';state.navigate('bookings');return true;}
 return false;
}

export async function bookingChange(target){
 const d=state.draft;if(state.modal!=='booking'||!d)return false;
 if(target.dataset.bookSetting||target.dataset.addon){
  captureBooking();if(target.dataset.addon)d.addons=target.checked?[...d.addons,target.dataset.addon]:d.addons.filter(id=>id!==target.dataset.addon);
  if(TIMED_SERVICES.includes(d.service))d.addons=[];d.quote=null;d.slots=[];d.slotId='';renderBooking(true);return true;
 }
 if(target.id==='booking-property'){
  captureBooking();const p=state.data.properties.find(p=>p.id===target.value);
  if(p)Object.assign(d,{propertyId:p.id,address:p.address,beds:p.beds,baths:p.baths,notes:p.notes,checkout:p.checkout,checkin:p.checkin});
  if(TIMED_SERVICES.includes(d.service))d.addons=[];d.quote=null;d.slots=[];d.slotId='';renderBooking(true);return true;
 }
 if(['booking-date','booking-checkout','booking-checkin'].includes(target.id)){await refreshTimes();return true;}
 return false;
}

import {state} from './state.mjs';
import {SERVICE_NAMES,today} from './domain.mjs';
import {SERVICE_SCOPE,addDays} from './rules.mjs';
import {esc,money,clock,dateLabel,zone,api,post,button,empty,field,select,formDialog,openDialog,closeDialog,toast} from './ui.mjs';

let review=null;
const requestById=id=>(state.data.requests||[]).find(r=>r.id===id);

export function requestsPanel(){
 const requests=state.data.requests||[],open=requests.filter(r=>r.status==='open'),history=requests.filter(r=>r.status!=='open');
 const card=r=>`<article class="request-card"><div><span class="eyebrow">${esc(r.status)} · ${SERVICE_NAMES[r.payload.service]}</span><h3>${esc(r.payload.name)}</h3><p>${dateLabel(r.payload.date)} · ${r.payload.durationMinutes/60}h per visit · ${r.payload.frequency==='once'?'One visit':'Four '+(r.payload.frequency==='weekly'?'weekly':'biweekly')+' visits'}</p><ol>${r.payload.tasks.map(task=>`<li>${esc(task)}</li>`).join('')}</ol></div><div class="request-actions">${r.status==='open'?`<button class="primary" data-review-request="${r.id}">Review helper options →</button><button class="outline-button" data-edit-request="${r.id}">Edit scope</button><button class="text-button" data-close-request="${r.id}">Close request</button>`:r.booking_id?`<button class="outline-button" data-visit="${r.booking_id}" data-role="provider">Open reserved visit</button>`:''}</div></article>`;
 return `<section class="panel"><div class="panel-head"><div><h2>Household requests</h2><p>Record the scope, review eligible helpers, then approve a reservation.</p></div>${button('+ New request','new-request','primary')}</div><p class="notice">Operator-managed records for existing clients. Contacts are not customer accounts, and no invitation or message is sent. Use fictional details in this private pilot.</p><div class="request-list">${open.length?open.map(card).join(''):empty('No requests waiting.','Record a client request to plan cooking, laundry, cleaning or a household reset.',button('Record a household request','new-request','outline-button'))}</div>${history.length?`<details class="request-history"><summary>${history.length} scheduled or closed requests</summary><p class="fine-print">Scheduled means capacity was reserved. Check the visit for its current status. Reschedule or cancel visits there.</p><div class="request-list">${history.map(card).join('')}</div></details>`:''}<p class="fine-print">Showing the latest 200 requests. Eligibility uses declared capabilities and reserved capacity. Operators still review travel, suitability and household approval.</p></section>`;
}

function requestForm(id=''){
 const firstDate=today(state.data.workspace.market);
 const r=requestById(id),p=r?.payload||{name:'',email:'',address:'',service:'household',durationMinutes:180,frequency:'once',date:state.scheduleDate>firstDate?state.scheduleDate:addDays(firstDate,1),tasks:[],notes:''};
 const services=Object.entries(SERVICE_NAMES).filter(([key])=>key!=='turnover'&&state.data.workspace.services.includes(key));
 if(!services.length){toast('Enable a household service in workspace settings first.');return;}
 formDialog(r?'Edit household request':'Record a household request',`<input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="version" value="${r?.version||0}">${field('Household or client name','name',p.name,'text','maxlength="80"')}${field('Contact email · no message sent','email',p.email,'email','maxlength="150"')}${field('Fictional service address','address',p.address,'text','maxlength="180"')}<div class="form-grid">${select('Service','service',services,p.service)}${select('Reserved time per visit','durationMinutes',Array.from({length:15},(_,i)=>[60+i*30,(1+i*.5)+' hours']),p.durationMinutes)}${field('First date · '+zone(state.data.workspace.market),'date',p.date,'date',`min="${today(state.data.workspace.market)}"`)}${select('Frequency','frequency',[['once','One visit'],['weekly','Four weekly visits'],['biweekly','Four biweekly visits']],p.frequency)}</div><div class="field"><label for="request-tasks">Agreed tasks in priority order · one per line</label><textarea id="request-tasks" name="tasks" required maxlength="1931" placeholder="Prepare two agreed dishes&#10;Label and store meals&#10;Clean the kitchen">${esc(p.tasks.join('\n'))}</textarea><small>1–12 tasks, up to 160 characters each. The time budget is fixed; review feasibility with the helper.</small></div><div class="field"><label for="request-notes">Service instructions</label><textarea id="request-notes" name="notes" maxlength="1200" placeholder="Menu and ingredient arrangements, dietary requirements, laundry instructions, supplies. Fictional details; no entry codes.">${esc(p.notes)}</textarea></div><p class="fine-print">This records a request. It does not reserve capacity, confirm a price, verify skills or contact the household.</p>`,'save-request',r?'Save request':'Save request for review');
}

async function reviewRequest(id){
 review=await api('requests/'+id+'/options');const {request,quote,options}=review,p=request.payload;
 openDialog('Review helper options',`<span class="eyebrow">${SERVICE_NAMES[p.service]}</span><h3>${esc(p.name)}</h3><p>${esc(p.address)} · ${p.durationMinutes/60}h per visit</p><ol>${p.tasks.map(t=>`<li>${esc(t)}</li>`).join('')}</ol><p><strong>${money(quote.total)} estimated per visit</strong> · ${money(quote.total*(p.frequency==='once'?1:4))} for this plan · no platform booking fee on operator-managed visits. No money is collected.</p><p class="notice">Capabilities are declared by the operator, not verified credentials. Review travel, suitability, instructions and household agreement before reserving.</p><details class="scope-panel"><summary>Service boundaries</summary><ul>${SERVICE_SCOPE[p.service].excluded.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></details><div class="request-list">${options.length?options.map(o=>`<article class="candidate"><div><strong>${esc(o.teamName)} · ${clock(o.start)}</strong><p>${esc(o.reason)}</p><ol class="plan-dates">${o.plan.map(v=>`<li><strong>${dateLabel(v.date)} · ${clock(v.start)}</strong><span>${esc(v.teamName)}</span></li>`).join('')}</ol></div><button class="primary" data-choose-request-slot="${o.id}">Review assignment</button></article>`).join(''):empty('No eligible helper for the full plan.','Review helper capabilities, publish matching availability, or edit the date and scope. No reservation has been made.')} </div>`,button('Close review','close','outline-button'),{kind:'request-review',wide:true});
}

export async function requestAction(b){
 if(b.dataset.action==='new-request'){requestForm();return true;}
 if(b.dataset.editRequest){requestForm(b.dataset.editRequest);return true;}
 if(b.dataset.reviewRequest){await reviewRequest(b.dataset.reviewRequest);return true;}
 if(b.dataset.chooseRequestSlot){
  const selected=review?.options.find(o=>o.id===b.dataset.chooseRequestSlot);if(!selected)return true;
  const {request,quote}=review;
  formDialog('Approve this assignment',`<input type="hidden" name="id" value="${request.id}"><input type="hidden" name="version" value="${request.version}"><input type="hidden" name="slotId" value="${selected.id}"><input type="hidden" name="quotedTotal" value="${quote.total}"><h3>${esc(request.payload.name)}</h3><p>${SERVICE_NAMES[request.payload.service]} · ${request.payload.durationMinutes/60}h per visit · ${money(quote.total)} estimated per visit</p><ol class="plan-dates">${selected.plan.map(v=>`<li><strong>${dateLabel(v.date)} · ${clock(v.start)}</strong><span>${esc(v.teamName)}</span></li>`).join('')}</ol><label class="check-label"><input type="checkbox" name="customerApproved" required>I have confirmed the household agrees to this scope, estimate and assignment, and reviewed helper suitability and travel.</label><p class="notice">All dates are rechecked and reserved together. This records your approval; it does not send a customer confirmation, take payment or dispatch a worker.</p>`,'approve-request','Approve & reserve');return true;
 }
 if(b.dataset.closeRequest){const r=requestById(b.dataset.closeRequest);openDialog('Close this request?',`<p>Close the request for ${esc(r.payload.name)}. No visit will be created.</p>`,button('Keep request','close','outline-button')+`<button class="primary" data-confirm-close-request="${r.id}" data-version="${r.version}">Close request</button>`,{kind:'close-request'});return true;}
 if(b.dataset.confirmCloseRequest){await post('requests/'+b.dataset.confirmCloseRequest+'/close',{version:Number(b.dataset.version)});closeDialog();await state.reload();toast('Request closed.');return true;}
 return false;
}

export async function submitRequest(form,action){
 const d=Object.fromEntries(new FormData(form)),id=d.id;delete d.id;d.version=Number(d.version);
 if(action==='save-request'){
  d.tasks=d.tasks.split('\n').map(t=>t.trim()).filter(Boolean);d.durationMinutes=Number(d.durationMinutes);
  await api('requests'+(id?'/'+id:''),{method:id?'PATCH':'POST',body:JSON.stringify(d)});
 }else{
  d.quotedTotal=Number(d.quotedTotal);d.customerApproved=d.customerApproved==='on';
  await post('requests/'+id+'/schedule',d);
 }
 closeDialog();state.workspaceTab='requests';await state.reload();toast(action==='save-request'?'Request saved for operator review.':'Capacity reserved. No charge or external message.','success');
}

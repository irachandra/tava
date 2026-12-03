import {state} from './state.mjs';
import {$,esc,api,button,openDialog,closeDialog,toast,signIn} from './ui.mjs';
import {renderBrowse,runSearch,captureSearch,renderResults,catalogAction,invalidateSearch} from './catalog-ui.mjs';
import {startBooking,bookingAction,bookingChange,captureBooking,nextBooking} from './booking-ui.mjs';
import {renderBookings,visitAction,saveChecklist,refreshReschedule,submitVisit,submitNote,preserveNote,uploadPhoto} from './visits-ui.mjs';
import {renderBusiness,workspaceAction,submitWorkspace} from './workspace-ui.mjs';
import {renderProperties,propertyAction,submitProperty,applyProperty} from './properties-ui.mjs';
import {notificationAction,submitNotificationSettings,refreshNotificationCount} from './notifications-ui.mjs';
import {supportAction,submitSupport} from './support-ui.mjs';
import {operationsAction} from './operations-ui.mjs';
import {requestAction,submitRequest} from './requests-ui.mjs';

async function load(){
 try{state.data=await api('bootstrap');}
 catch(error){if(error.status!==401)throw error;state.data={...await api('catalog'),user:null,workspace:null,bookings:[],jobs:[],team:[],capacity:[],incidents:[],properties:[],saved:[],requests:[]};}
 if(state.data.user)await refreshNotificationCount().catch(()=>{});
}
function header(){
 const customer=state.view!=='business';
 document.querySelectorAll('[data-view]').forEach(b=>{if(b.closest('.header')){b.classList.toggle('active',b.dataset.view===state.view);if(b.dataset.view===state.view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}});
 $('#booking-count').textContent=state.data.bookings.filter(b=>!['completed','cancelled'].includes(b.status)).length;
 $('#account-action').innerHTML=state.data.user?`<span class="account-initial" aria-hidden="true">${esc(state.data.user.name.slice(0,1).toUpperCase())}</span><button class="text-button" data-action="account">Account</button>`:signIn('Sign in');
 $('#role-label').textContent=customer?'Client portal':'Operations';
 $('#notifications-action').hidden=!state.data.user;
}
function render(){
 if(!state.data)return;header();
 ({browse:renderBrowse,bookings:renderBookings,business:renderBusiness,properties:renderProperties})[state.view]();
}
async function navigate(view){
 if(!['browse','bookings','business','properties'].includes(view))return;
 if($('#modal').open){captureBooking();closeDialog();}
 state.view=view;history.pushState(null,'','#'+view);render();window.scrollTo({top:0,behavior:'instant'});$('#app h1')?.focus({preventScroll:true});
 if(view==='browse')await runSearch();
}
state.render=render;state.navigate=navigate;state.book=startBooking;
state.reload=async()=>{await load();state.results=null;render();if(state.view==='browse')await runSearch();};

function help(kind='general'){
 openDialog(kind==='operations'?'Coordinate household visits.':'Household operations pilot.',kind==='operations'?`<p><strong>Requests:</strong> record an existing household’s tasks, review helper options and record household approval before reserving capacity. Contacts are not customer accounts. No customer invitation is sent.</p><p><strong>Coverage:</strong> report a call-out from the visit, then choose an eligible replacement. Without a replacement, arrange a new time or cancel the visit.</p><p><strong>Service issues:</strong> open the issue, review the customer’s description, and add a resolution visible in visit activity.</p><p>Arrival warnings compare scheduled times with recorded status. They are prompts to review, not proof a cleaner is absent. No automatic outreach, travel routing, or AI is active.</p>`:`<p><strong>Client portal:</strong> enter a supported ZIP, service, property size, and date. Prices include the Tidy fee; add-ons change both price and estimated duration.</p><p><strong>Booking:</strong> reserve one visit or four weekly/biweekly visits. All four dates are checked before confirmation. Companies assign their cleaners; independent bookings are with the selected cleaner.</p><p><strong>Manage:</strong> open My bookings to see assignment, updates, and a completion report. Reschedule or cancel a single visit before cleaning starts. Use Get help in a visit to record an issue for the provider.</p><p><strong>Private pilot:</strong> fictional details only. There are no real payments, dispatch, external notifications, provider verification, service guarantees, or live support desk.</p>`,button('Got it','close','primary'),{kind:'help'});
}
async function action(b){
 if(b.dataset.view){await navigate(b.dataset.view);return;}
 if(b.dataset.action==='close'){captureBooking();closeDialog();return;}
 if(b.dataset.action==='help-overview'){help();return;}
 if(b.dataset.action==='help-operations'){help('operations');return;}
 if(b.dataset.action==='account'){openDialog('Your Tidy account.',`<p>${esc(state.data.user.email)}</p><p>Customer records belong to your account. Provider access is checked on the server. Cleaner records are not separate logins in this pilot.</p>`,`<a class="outline-button" target="_top" href="/signout-with-chatgpt?return_to=%2F">Sign out</a>`+button('Close','close','primary'),{kind:'account'});return;}
 if(await requestAction(b))return;
 if(await bookingAction(b))return;
 if(await catalogAction(b))return;
 if(await notificationAction(b))return;
 if(await supportAction(b))return;
 if(await operationsAction(b))return;
 if(await visitAction(b))return;
 if(await workspaceAction(b))return;
 await propertyAction(b);
}

document.addEventListener('click',async event=>{
 const link=event.target.closest('[data-book-signin]');if(link){try{sessionStorage.setItem('tidy-book-provider',link.dataset.bookSignin);}catch{}return;}
 const b=event.target.closest('button');if(!b||(b.type==='submit'&&b.form)||state.busy)return;
 const lock=!!(b.dataset.confirmCloseRequest||b.dataset.nextStatus||b.dataset.assignSlot||b.dataset.confirmPropertyRemove||b.dataset.removeRecord||b.dataset.supportCommand||b.dataset.notificationRetry||['confirm-cancel','demo','notifications-process','notifications-read-all'].includes(b.dataset.action)||(b.dataset.action==='booking-next'&&state.draft?.step===3));
 if(lock)state.busy=true;b.disabled=true;
 try{await action(b);}catch(error){toast(error.message,'error');}
 finally{if(lock)state.busy=false;if(b.isConnected)b.disabled=false;}
});
document.addEventListener('submit',async event=>{
 event.preventDefault();const form=event.target;if(!form.reportValidity()||state.busy)return;
 const lock=form.dataset.submit!=='search';if(lock)state.busy=true;const submit=form.querySelector('[type=submit]')||document.querySelector(`[form="${form.id}"]`);if(submit)submit.disabled=true;
 try{
  const action=form.dataset.submit;
  if(action==='search')await runSearch(true);
  else if(form.id==='booking-form')await nextBooking();
  else if(['save-request','approve-request'].includes(action))await submitRequest(form,action);
  else if(action==='save-property')await submitProperty(form);
  else if(['create-workspace','save-profile','save-team','save-capacity','save-skills'].includes(action))await submitWorkspace(form,action);
  else if(['support-update','support-review'].includes(action))await submitSupport(form,action);
  else if(action==='notification-settings')await submitNotificationSettings(form);
  else if(['save-callout','save-help','resolve-issue','save-reschedule'].includes(action))await submitVisit(form,action);
  else if(form.id==='visit-note-form')await submitNote(form);
 }catch(error){toast(error.message,'error');}
 finally{if(lock)state.busy=false;if(submit?.isConnected)submit.disabled=false;}
});
document.addEventListener('change',async event=>{
 const target=event.target;
 try{
  if(await bookingChange(target))return;
  if(target.id==='search-property'){captureSearch();applyProperty(target.value);renderBrowse();await runSearch();return;}
  if(target.id==='search-service'){captureSearch();state.audience=target.value==='turnover'?'rental':'home';renderBrowse();await runSearch();return;}
  if(target.id==='sort'){state.filters.sort=target.value;renderResults();}
  if(target.id==='available-only'){state.filters.available=target.checked;renderResults();}
  if(target.id==='saved-only'){state.filters.saved=target.checked;renderResults();}
  if(target.id==='total-budget'&&target.reportValidity()){state.filters.max=Number(target.value);renderResults();}
  if(target.id==='schedule-date'){if(target.value){state.scheduleDate=target.value;renderBusiness();}}
  if(target.id==='field-date'&&state.modal==='save-reschedule')await refreshReschedule();
  if(target.dataset.task!==undefined)saveChecklist();
  if(target.id==='photo-upload')await uploadPhoto(target);
 }catch(error){toast(error.message,'error');}
});
document.addEventListener('input',event=>{
 preserveNote(event.target);
 if(event.target.closest('#search-form')&&event.target.id!=='search-property'){
  invalidateSearch();
 }
});
document.addEventListener('keydown',event=>{
 const tab=event.target.closest('[role=tab]');if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();const tabs=[...tab.closest('[role=tablist]').querySelectorAll('[role=tab]')],index=tabs.indexOf(tab);
 const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
 tabs[next].click();
});
$('#modal').addEventListener('cancel',event=>{event.preventDefault();if(!state.busy){captureBooking();closeDialog();}});
$('#modal').addEventListener('click',event=>{if(event.target!==$('#modal')||state.busy)return;const rect=$('#modal').getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom){captureBooking();closeDialog();}});
window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);if(['browse','bookings','business','properties'].includes(view)&&view!==state.view){state.view=view;render();if(view==='browse')runSearch();}});

$('#app').innerHTML='<div class="loading-state" role="status">Opening your Tidy…</div>';
load().then(async()=>{
 render();if(state.view==='browse')await runSearch();
 if(location.hash.startsWith('#visit=')){const id=location.hash.slice(7);if(/^[a-zA-Z0-9-]{1,100}$/.test(id))await visitAction({dataset:{visit:id,role:'customer'}});}
 try{const intent=sessionStorage.getItem('tidy-book-provider');if(intent&&state.data.user){sessionStorage.removeItem('tidy-book-provider');startBooking(intent);}}catch{}
}).catch(error=>{$('#app').innerHTML=`<div class="container page-content"><h1>We couldn’t open Tidy.</h1><p>${esc(error.message)}</p><button class="primary" data-action="reload-page">Try again</button></div>`;document.querySelector('[data-action=reload-page]').onclick=()=>location.reload();});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});

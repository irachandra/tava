import {state,persistSearch} from './state.mjs';
import {MARKETS} from './domain.mjs';
import {$,esc,api,button,empty,field,select,formDialog,openDialog,closeDialog,toast,signIn} from './ui.mjs';

export function applyProperty(id){
 const p=state.data.properties.find(p=>p.id===id);
 if(!p){state.search.propertyId='';return;}
 const zip=p.address.match(/\b(941\d{2}|222\d{2}|223\d{2})\b/)?.[1]||(p.market==='sf'?'94103':'22201');
 Object.assign(state.search,{propertyId:p.id,market:p.market,postalCode:zip,beds:p.beds,baths:p.baths,service:p.kind==='rental'?'turnover':'standard',checkout:p.checkout,checkin:p.checkin});
 state.audience=p.kind;persistSearch();
}

export function renderProperties(){
 $('#app').innerHTML=`<div class="container page-content"><div class="page-heading"><div><div class="eyebrow">Familiar spaces. Fewer repeated details.</div><h1 tabindex="-1">Your properties.</h1><p>Save the scope and preferences you want to reuse.</p></div>${state.data.user?button('+ Add property','add-property','primary'):signIn()}</div><p class="notice">Private pilot: use fictional details. Do not save door codes or other access credentials. Property records are private to your account.</p><div class="property-grid">${state.data.properties.length?state.data.properties.map(p=>`<article class="panel property-card"><span class="eyebrow">${p.kind==='rental'?'Rental property':'Home'}</span><h2>${esc(p.name)}</h2><p>${esc(p.address)}</p><p>${p.beds||'Studio'} bedrooms · ${p.baths} bathrooms · ${MARKETS[p.market].name}</p>${p.kind==='rental'?`<p>Checkout ${p.checkout} · Check-in ${p.checkin}</p>`:''}<p class="property-notes">${esc(p.notes||'No saved preferences.')}</p><div class="card-bottom"><button class="primary" data-clean-property="${p.id}">Book a clean</button><button class="outline-button" data-edit-property="${p.id}">Edit</button><button class="text-button" data-remove-property="${p.id}">Remove</button></div></article>`).join(''):empty('A little less to fill in next time.','Add your home or rental to reuse its size, address, guest window, and cleaning preferences.',state.data.user?button('Add your first property','add-property','primary'):signIn())}</div></div>`;
}

function propertyForm(id=''){
 const p=state.data.properties.find(p=>p.id===id)||{name:'',market:state.search.market,address:'',beds:2,baths:1,kind:state.audience,checkout:'11:00',checkin:'18:00',notes:''};
 formDialog(id?'Edit property':'A familiar place.',`<input type="hidden" name="id" value="${esc(id)}">${field('Property name','name',p.name,'text','maxlength="70" placeholder="e.g. Arlington apartment"')}<div class="form-grid">${select('Property type','kind',[['home','My home'],['rental','Rental property']],p.kind)}${select('Service area','market',Object.entries(MARKETS).map(([k,v])=>[k,v.name]),p.market)}</div>${field('Fictional property address','address',p.address,'text','maxlength="180"')}<div class="form-grid">${select('Bedrooms','beds',[0,1,2,3,4,5].map(n=>[n,n||'Studio']),p.beds)}${select('Bathrooms','baths',[1,2,3,4].map(n=>[n,n]),p.baths)}</div><p class="section-label">Default guest window · used for rental turnovers</p><div class="form-grid">${field('Guest checkout','checkout',p.checkout,'time')}${field('Next guest check-in','checkin',p.checkin,'time')}</div><div class="field"><label for="property-notes">Cleaning preferences & instructions</label><textarea id="property-notes" name="notes" maxlength="1200" placeholder="Pets, linen location, priorities. No entry codes.">${esc(p.notes)}</textarea></div><p class="fine-print">Changes apply to future drafts. Existing visits keep the instructions you booked with.</p>`,'save-property','Save property');
}

export async function propertyAction(b){
 if(b.dataset.editProperty){propertyForm(b.dataset.editProperty);return true;}
 if(b.dataset.cleanProperty){applyProperty(b.dataset.cleanProperty);state.results=null;state.navigate('browse');return true;}
 if(b.dataset.removeProperty){const p=state.data.properties.find(p=>p.id===b.dataset.removeProperty);openDialog('Remove this saved property?',`<p>${esc(p.name)} will be removed from your saved properties. Existing bookings keep their original address and instructions.</p>`,button('Keep property','close','outline-button')+`<button class="danger-button" data-confirm-property-remove="${p.id}">Remove property</button>`,{kind:'remove-property'});return true;}
 if(b.dataset.confirmPropertyRemove){await api('properties/'+b.dataset.confirmPropertyRemove,{method:'DELETE'});if(state.search.propertyId===b.dataset.confirmPropertyRemove)state.search.propertyId='';await state.reload();closeDialog();toast('Saved property removed.');return true;}
 if(b.dataset.action==='add-property'){propertyForm();return true;}
 return false;
}

export async function submitProperty(form){
 const d=Object.fromEntries(new FormData(form)),id=d.id;delete d.id;
 await api('properties'+(id?'/'+id:''),{method:id?'PATCH':'POST',body:JSON.stringify(d)});await state.reload();closeDialog();toast('Property saved.','success');
}

import {state} from './state.mjs';
import {MARKETS} from './domain.mjs';

export const $=(selector,root=document)=>root.querySelector(selector);
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(value/100);
export const clock=value=>new Date(2000,0,1,Math.floor(value/60),value%60).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
export const dateLabel=value=>new Date(value+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
export const duration=minutes=>`${Math.floor(minutes/60)?Math.floor(minutes/60)+'h':''}${minutes%60?' '+minutes%60+'m':''}`.trim();
export const zone=market=>market==='nova'?'Eastern time':'Pacific time';
export const dateTime=(value,market)=>new Date(value).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:MARKETS[market].zone});
let focusBack=null;

export function toast(message,kind='info'){
 const target=$('#toast');target.textContent=message;target.dataset.kind=kind;target.classList.add('visible');
 clearTimeout(toast.timer);toast.timer=setTimeout(()=>target.classList.remove('visible'),6000);
 if(kind==='error'&&$('#modal').open){const feedback=$('#dialog-feedback');if(feedback){feedback.textContent=message;feedback.hidden=false;feedback.scrollIntoView({block:'nearest'});}}
}

export async function api(path,options={}){
 const r=await fetch('/api/tidy/'+path,{...options,headers:{...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}),...options.headers}});
 const value=await r.json().catch(()=>({error:'Unexpected response. Please try again.'}));
 if(!r.ok){const reference=value.requestId||r.headers.get('X-Tidy-Request-ID');const suffix=r.status>=500&&reference?' Reference: '+reference:'';const e=new Error((value.error||'Please try again.')+suffix);e.status=r.status;throw e;}
 return value;
}
export const post=(path,data={})=>api(path,{method:'POST',body:JSON.stringify(data)});
export const provider=id=>[...(state.data?.companies||[]),...(state.data?.samples||[]),...(state.results?.results||[])].find(p=>p.id===id);
export const avatar=p=>p.avatar?`<img class="provider-avatar" src="${esc(p.avatar)}" alt="">`:`<span class="provider-avatar company-avatar" aria-hidden="true">✳</span>`;
export const empty=(title,description,action='')=>`<div class="empty"><span class="empty-symbol" aria-hidden="true">✳</span><h3>${esc(title)}</h3><p>${esc(description)}</p>${action}</div>`;
export const button=(label,action,kind='outline-button',extra='')=>`<button class="${kind}" data-action="${action}" ${extra}>${label}</button>`;
export function status(b){return `<span class="status ${esc(b.status)}">${({confirmed:'Confirmed · pilot',needs_cover:'Replacement needed',en_route:'On the way',in_progress:'In progress',completed:'Completed',cancelled:'Cancelled'})[b.status]||esc(b.status)}</span>`;}

export function openDialog(title,body,footer='',options={}){
 const modal=$('#modal'),wasOpen=modal.open,current=document.activeElement;
 const focusKey=current?.id||(current?.dataset.focus||'');
 const scroll=$('.modal-body',modal)?.scrollTop||0;
 if(!wasOpen)focusBack=current;
 modal.classList.toggle('wide-dialog',!!options.wide);
 $('#modal-content').innerHTML=`<div class="modal-top"><h2 id="modal-title" tabindex="-1">${esc(title)}</h2><button class="close" data-action="close" aria-label="Close dialog">×</button></div><div class="modal-body"><div id="dialog-feedback" role="alert" class="notice error-notice" hidden></div>${body}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}`;
 state.modal=options.kind||'form';
 if(!wasOpen)modal.showModal();
 if(options.preserveFocus){
  const next=focusKey?document.getElementById(focusKey)||[...modal.querySelectorAll('[data-focus]')].find(e=>e.dataset.focus===focusKey):null;
  next?.focus({preventScroll:true});$('.modal-body',modal).scrollTop=scroll;
 }else{$('.modal-body',modal).scrollTop=0;$('#modal-title').focus({preventScroll:true});}
}
export function closeDialog(){
 const draft=state.modal==='booking'&&state.draft;
 $('#modal').close();state.modal=null;
 if(focusBack?.isConnected)focusBack.focus({preventScroll:true});else $('#app h1')?.focus({preventScroll:true});
 if(draft)toast('Your booking draft is kept while this page stays open.');
}
export function formDialog(title,body,action,label='Save',options={}){
 openDialog(title,`<form id="generic-form" data-submit="${action}">${body}</form>`,button('Cancel','close','back-button')+`<button class="primary" type="submit" form="generic-form">${label}</button>`,{kind:action,...options});
}
export const field=(label,name,value='',type='text',extra='')=>`<div class="field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" value="${esc(value)}" required ${extra}></div>`;
export const select=(label,name,options,value)=>`<div class="field"><label for="field-${name}">${label}</label><select id="field-${name}" name="${name}">${options.map(([id,name])=>`<option value="${esc(id)}" ${String(value)===String(id)?'selected':''}>${esc(name)}</option>`).join('')}</select></div>`;
export const signIn=label=>`<a class="primary" target="_top" href="/signin-with-chatgpt?return_to=%2Findex.html">${label||'Sign in to continue'}</a>`;

/** @type {Record<string,{name:string,zone:string,area:string}>} */
export const MARKETS = {sf:{name:'San Francisco',zone:'America/Los_Angeles',area:'San Francisco, CA'},nova:{name:'Northern Virginia',zone:'America/New_York',area:'Arlington & Alexandria, VA'}};
export const SERVICE_NAMES={standard:'Standard cleaning',deep:'Deep cleaning',turnover:'Rental turnover',meal_prep:'In-home meal preparation',laundry:'Laundry & linen care',household:'Household reset'};
export const TIMED_SERVICES=['meal_prep','laundry','household'];
export const ADDONS=[{id:'oven',name:'Inside oven',price:2500,minutes:30},{id:'fridge',name:'Inside fridge',price:2000,minutes:30},{id:'linen',name:'Linen change & laundry',price:3000,minutes:60},{id:'restock',name:'Restock guest supplies',price:1500,minutes:15}];
export const CHECKLISTS={standard:['Kitchen surfaces cleaned','Bathrooms refreshed','Floors vacuumed & mopped','Dusting & final walkthrough'],deep:['Kitchen surfaces & cabinet fronts','Bathroom buildup & fixtures','Floors, edges & baseboards','High-touch surfaces & detailed dusting','Final walkthrough'],turnover:['Kitchen & bathrooms guest-ready','Floors & surfaces cleaned','Beds and linens checked','Guest supplies checked','Damage or maintenance issues noted','Final guest-ready walkthrough'],meal_prep:['Confirm agreed menu, ingredients and dietary instructions','Prepare the agreed dishes','Store and label food as agreed','Clean kitchen and report any exceptions'],laundry:['Confirm care labels and agreed items','Wash and dry using agreed instructions','Fold and put away agreed items','Report unfinished or special-care items'],household:['Confirm task priorities and time budget','Complete agreed household tasks','Record unfinished work and exceptions','Final household walkthrough']};
export class AppError extends Error{constructor(message,status=400){super(message);this.status=status;}}
/** @returns {never} */
export const fail=(message,status=400)=>{throw new AppError(message,status);};
export const text=(v,label,max=500)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail(`Enter a valid ${label}.`);return v.trim();};
export const number=(v,min,max,label)=>{const n=Number(v);if(!Number.isInteger(n)||n<min||n>max)fail(`Invalid ${label}.`);return n;};
export const today=(market,now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:MARKETS[market]?.zone||MARKETS.sf.zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export function validDate(v,market){const parsed=new Date(v+'T12:00:00Z');if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==v||v<today(market)||v>new Date(Date.now()+180*86400000).toISOString().slice(0,10))fail('Choose a valid date in the next 180 days.');return v;}
export function futureSlot(slot,market,now=new Date()){if(slot.date>today(market,now))return true;if(slot.date<today(market,now))return false;const parts=new Intl.DateTimeFormat('en-GB',{timeZone:MARKETS[market].zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now),get=k=>Number(parts.find(p=>p.type===k)?.value||0);return slot.start>=get('hour')*60+get('minute')+30;}
export function minutes(v){if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))fail('Enter a valid time.');return Number(v.slice(0,2))*60+Number(v.slice(3));}
export const timeLabel=n=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export function quote(input,rate,services){
 if(!Object.hasOwn(SERVICE_NAMES,input.service)||!services.includes(input.service))fail('This service is not offered.');
 const beds=number(input.beds,0,5,'bedroom count'),baths=number(input.baths,1,4,'bathroom count');
 if(!['once','weekly','biweekly'].includes(input.frequency))fail('Choose a cleaning frequency.');
 if(!Array.isArray(input.addons)||new Set(input.addons).size!==input.addons.length||input.addons.some(id=>!ADDONS.some(a=>a.id===id)))fail('Invalid add-ons.');
 const timed=TIMED_SERVICES.includes(input.service);
 const reserved=timed?number(input.durationMinutes??180,60,480,'reserved minutes'):0;
 if(timed&&reserved%30)fail('Reserve household services in 30-minute increments.');
 if(timed&&input.addons.length)fail('Include household tasks in the agreed time budget rather than cleaning add-ons.');
 const baseHours=timed?reserved/60:Math.ceil((1+beds*.65+baths*.45)*({standard:1,deep:1.65,turnover:1.2}[input.service])*2)/2;
 const selected=ADDONS.filter(a=>input.addons.includes(a.id));
 const addonMinutes=selected.reduce((sum,a)=>sum+a.minutes,0),duration=baseHours*60+addonMinutes;
 const discount=timed?0:input.frequency==='weekly'?.15:input.frequency==='biweekly'?.1:0;
 const cleaning=Math.round(baseHours*rate*(1-discount)),extras=selected.reduce((sum,a)=>sum+a.price,0),fee=Math.round((cleaning+extras)*.1);
 return {hours:duration/60,baseHours,addonMinutes,minutes:duration,discount,cleaning,extras,fee,total:cleaning+extras+fee};
}
export function fits(slot,q,input){if(!slot.active||slot.end-slot.start<q.minutes)return false;if(slot.services!==undefined){let services;try{services=typeof slot.services==='string'?JSON.parse(slot.services):slot.services;}catch{return false;}if(!Array.isArray(services)||!services.includes(input.service))return false;}if(input.service==='turnover'){const checkout=minutes(input.checkout),checkin=minutes(input.checkin);if(slot.start<checkout||slot.start+q.minutes>checkin)return false;}return true;}
export function canReadBooking(userId,booking,company){return booking.customer_id===userId||company.owner_id===userId;}
export function requireOwner(userId,company){if(!company||company.owner_id!==userId)fail('You do not manage this company.',403);}
export function requireTransition(status,next){const transitions={confirmed:['en_route','in_progress','cancelled','needs_cover'],en_route:['in_progress','needs_cover','cancelled'],in_progress:['completed','needs_cover'],needs_cover:['confirmed','cancelled'],completed:[],cancelled:[]};if(!transitions[status]?.includes(next))fail('This booking changed. Refresh and try again.',409);}

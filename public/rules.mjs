import {fits, futureSlot, MARKETS, today} from './domain.mjs';

export function addDays(date, count) {
 const value=new Date(date+'T12:00:00Z');
 value.setUTCDate(value.getUTCDate()+count);
 return value.toISOString().slice(0,10);
}

export function seriesDates(date, frequency) {
 return Array.from({length:frequency==='once'?1:4},(_,i)=>addDays(date,i*(frequency==='weekly'?7:14)));
}

// Rows must already exclude reserved capacity. Prefer continuity, but allow a
// company to assign a different available person rather than reject the plan.
export function planSeries(first, rows, input, duration, market, now=new Date()) {
 const plan=[];
 for(const date of seriesDates(first.date,input.frequency)) {
  const candidates=rows.filter(s=>s.date===date&&s.start===first.start&&fits(s,duration,input)&&futureSlot(s,market,now));
  const chosen=date===first.date?candidates.find(s=>s.id===first.id):candidates.find(s=>s.team_id===first.team_id)||candidates[0];
  if(!chosen)return null;
  plan.push(chosen);
 }
 return plan;
}

export function marketForPostalCode(value) {
 const code=String(value||'').trim();
 if(!/^\d{5}$/.test(code))throw new Error('Enter a five-digit ZIP code.');
 if(code.startsWith('941'))return 'sf';
 if(code.startsWith('222')||code.startsWith('223'))return 'nova';
 throw new Error('This pilot covers San Francisco (941xx), Arlington (222xx), and Alexandria (223xx).');
}

function localMinute(market, now=new Date()) {
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:MARKETS[market].zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 return Number(parts.find(p=>p.type==='hour').value)*60+Number(parts.find(p=>p.type==='minute').value);
}

export function visitRisk(booking, market, now=new Date()) {
 if(['completed','cancelled'].includes(booking.status))return null;
 if(booking.status==='needs_cover')return {label:'Replacement needed',action:'Find replacement',level:'urgent'};
 const date=today(market,now),minute=localMinute(market,now);
 if(booking.date<date)return {label:'Past visit needs review',action:'Review visit',level:'urgent'};
 if(booking.date===date&&booking.status==='in_progress'&&minute>booking.start+booking.minutes)return {label:'Past estimated finish',action:'Review progress',level:'warning'};
 if(booking.date===date&&['confirmed','en_route'].includes(booking.status)&&minute>booking.start)return {label:'Arrival time passed',action:'Review arrival',level:'warning'};
 return null;
}

export function customerActions(status) {
 return {reschedule:status==='confirmed',cancel:['confirmed','en_route','needs_cover'].includes(status),rebook:['completed','cancelled'].includes(status)};
}

export function operatorNextAction(status) {
 return {confirmed:{status:'en_route',label:'Mark on the way'},en_route:{status:'in_progress',label:'Start visit'},in_progress:{status:'completed',label:'Finish & save report'}}[status]||null;
}

export const SERVICE_SCOPE={
 standard:{included:['Kitchen surfaces and appliance exteriors','Bathrooms, dusting, vacuuming and mopping','Final walkthrough'],excluded:['Inside appliances unless added','Laundry and guest supplies unless added','Hazardous waste, mold, exterior windows or repairs']},
 deep:{included:['Standard cleaning tasks','Cabinet fronts, fixtures, edges and baseboards','Detailed dusting and buildup removal'],excluded:['Inside appliances unless added','Moving heavy furniture or restoration work','Hazardous waste, mold, exterior windows or repairs']},
 turnover:{included:['Kitchen, bathrooms, floors and surfaces','Check beds, supplies and visible maintenance issues','Guest-ready walkthrough'],excluded:['Linen washing and supply restocking unless added','Cost of replacement guest supplies','Repairs, hazardous waste or damage remediation']},
 meal_prep:{included:['Agreed dishes prepared in the household kitchen','Agreed food storage, labeling and kitchen cleanup','Work limited to reserved time and approved instructions'],excluded:['Groceries and shopping unless separately arranged','Medical dietary advice or unapproved ingredient substitutions','Off-site food production or delivery']},
 laundry:{included:['Agreed washing, drying, folding and linen tasks','Follow care labels and household instructions','Record unfinished work when reserved time ends'],excluded:['Dry cleaning, repairs or stain-removal guarantees','Unapproved delicate or special-care items','Unlimited loads within a fixed time block']},
 household:{included:['An agreed priority list of everyday household tasks','Tidying, dishes, linen changes and light household upkeep','Completion report including unfinished tasks'],excluded:['Childcare, personal or medical care','Repairs, hazardous cleaning or heavy lifting','Cooking unless separately assigned to an approved meal-prep helper']}
};

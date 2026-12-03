import {ADDONS,MARKETS,SERVICE_NAMES,quote,fail} from '../domain.mjs';
import {sampleProviders} from '../catalog.mjs';
import {marketForPostalCode} from '../../public/rules.mjs';
import {availability} from './availability';
import {all,first,decode,activeStates,type Row,type User} from './store';

export function profile(c:Row){return {id:c.id,name:c.name,type:c.kind,rate:c.rate/100,market:c.market,description:c.description,about:c.description,services:JSON.parse(c.services),photo:sampleProviders[1].photo,sample:false,reviews:0,rating:null,published:!!c.published};}
export async function catalog(){return {companies:(await all('SELECT * FROM companies WHERE published=1 ORDER BY created_at LIMIT 100')).map(profile),samples:sampleProviders.map(p=>({...p,sample:true})),services:SERVICE_NAMES,addons:ADDONS,markets:MARKETS};}
export async function bootstrap(user:User){
 const own=await first('SELECT * FROM companies WHERE owner_id=?',user.userId);
 const mine=await all('SELECT b.*,s.date,s.start,s.end,t.name AS team_name FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN team t ON t.id=s.team_id WHERE b.customer_id=? ORDER BY s.date,s.start',user.userId);
 const jobs=own?await all('SELECT b.*,s.date,s.start,s.end,t.name AS team_name FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN team t ON t.id=s.team_id WHERE b.company_id=? ORDER BY s.date,s.start',own.id):[];
 const members=own?await all('SELECT * FROM team WHERE company_id=? AND active=1',own.id):[];
 const capacity=own?await all(`SELECT s.*,t.name AS team_name,b.id AS booking_id FROM slots s JOIN team t ON t.id=s.team_id LEFT JOIN bookings b ON b.slot_id=s.id AND b.status IN ${activeStates} WHERE s.company_id=? ORDER BY s.date,s.start`,own.id):[];
 return {...await catalog(),user:{name:user.displayName,email:user.email},workspace:own?profile(own):null,bookings:mine.map(decode),jobs:jobs.map(decode),team:members,capacity,requests:own?(await all('SELECT * FROM service_requests WHERE company_id=? ORDER BY created_at DESC LIMIT 200',own.id)).map(r=>({...r,payload:JSON.parse(r.payload)})):[],incidents:own?await all('SELECT * FROM incidents WHERE company_id=? ORDER BY created_at DESC',own.id):[],properties:await all('SELECT * FROM properties WHERE user_id=? ORDER BY name',user.userId),saved:(await all('SELECT provider_id FROM saved_providers WHERE user_id=?',user.userId)).map(r=>r.provider_id),mode:'private-pilot'};
}

export async function search(input:Row){
 if(!Object.hasOwn(MARKETS,input.market))fail('Choose a supported area.');
 if(input.postalCode&&marketForPostalCode(input.postalCode)!==input.market)fail('ZIP code and area do not match.');
 const companies=await all('SELECT * FROM companies WHERE market=? AND published=1 ORDER BY created_at LIMIT 100',input.market);
 const results=[];
 for(const c of companies){
  if(!JSON.parse(c.services).includes(input.service))continue;
  const a=await availability(c,input,'',7);
  const starts=[...new Set(a.slots.map(s=>s.start))];
  results.push({...profile(c),quote:a.quote,arrivals:starts,nextDate:a.nextDate});
 }
 // Samples are always explicitly previews; their availability is never invented.
 const samples=sampleProviders.filter(p=>p.services.includes(input.service)).map(p=>({...p,sample:true,quote:quote(input,p.rate*100,p.services)}));
 return {results,samples,date:input.date,market:input.market};
}

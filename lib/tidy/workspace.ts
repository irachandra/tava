import {MARKETS,SERVICE_NAMES,fail,text,number,minutes,today,validDate} from '../domain.mjs';
import {addDays} from '../../public/rules.mjs';
import {profile} from './catalog';
import {serviceSkills} from '../../public/household.mjs';
import {all,activeStates,body,company,first,id,json,ownCompany,sql,stamp,stmt,type User} from './store';

export async function workspaceRoute(req:Request,parts:string[],user:User){
 const [path,recordId]=parts;
 if(path==='workspace'&&req.method==='POST'){
  const existing=await first('SELECT * FROM companies WHERE owner_id=?',user.userId);if(existing)return json({company:profile(existing)});
  const d=await body(req),demo=d.demo===true,market=d.market||'nova';
  if(!Object.hasOwn(MARKETS,market))fail('Choose a supported area.');
  const c={id:id(),name:demo?'Evergreen Demo Co.':text(d.name,'display name',70),kind:demo?'company':d.type,rate:demo?4800:number(d.rate,20,200,'hourly rate')*100,description:demo?'A practice company for trying bookings, assignment, and service recovery. No real dispatch.':text(d.description,'description',500)};
  if(!['company','independent'].includes(c.kind))fail('Choose a provider type.');
  const commands=[stmt('INSERT INTO companies(id,owner_id,name,market,kind,rate,description,services,published,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',c.id,user.userId,c.name,market,c.kind,c.rate,c.description,JSON.stringify(Object.keys(SERVICE_NAMES)),demo?1:0,stamp())];
  if(!demo&&c.kind==='independent')commands.push(stmt('INSERT INTO team(id,company_id,name,role,active) VALUES(?,?,?,?,1)',id(),c.id,c.name,'Independent cleaner'));
  if(demo){for(const name of ['Maya Chen','Daniel Rivera','Emma Wilson']){const member=id();commands.push(stmt('INSERT INTO team(id,company_id,name,role,active) VALUES(?,?,?,?,1)',member,c.id,name,'Household helper'));commands.push(stmt('UPDATE team SET services=? WHERE id=?',JSON.stringify(Object.keys(SERVICE_NAMES)),member));for(let n=1;n<=56;n++)commands.push(stmt('INSERT INTO slots(id,company_id,team_id,date,start,end,active) VALUES(?,?,?,?,?,?,1)',id(),c.id,member,addDays(today(market),n),660,1080));}}
  try{await sql().batch(commands);}catch(error){const raced=await first('SELECT * FROM companies WHERE owner_id=?',user.userId);if(raced)return json({company:profile(raced)});throw error;}
  return json({company:profile(await company(c.id))},201);
 }
 if(path==='profile'&&req.method==='PATCH'){
  const c=await ownCompany(user),d=await body(req);
  if(!Array.isArray(d.services)||!d.services.length||d.services.some((s:string)=>!Object.hasOwn(SERVICE_NAMES,s)))fail('Select valid services.');
  if(d.published!==false&&!await first('SELECT id FROM slots WHERE company_id=? AND active=1 AND date>=? LIMIT 1',c.id,today(c.market)))fail('Add yourself or a team member and publish availability before listing your service.');
  await stmt('UPDATE companies SET name=?,description=?,rate=?,services=?,published=? WHERE id=? AND owner_id=?',text(d.name,'display name',70),text(d.description,'description',500),number(d.rate,20,200,'hourly rate')*100,JSON.stringify([...new Set(d.services)]),d.published===false?0:1,c.id,user.userId).run();return json({ok:true});
 }
 if(path==='team'&&req.method==='POST'){
  const c=await ownCompany(user),d=await body(req);
  if((await first('SELECT count(*) AS n FROM team WHERE company_id=? AND active=1',c.id))!.n>=30)fail('This pilot supports up to 30 team members.');
  if(c.kind==='independent'&&await first('SELECT id FROM team WHERE company_id=? AND active=1 LIMIT 1',c.id))fail('Independent profiles have one cleaner record.');
  const services=serviceSkills(d.services??['standard','deep','turnover']);
  await stmt('INSERT INTO team(id,company_id,name,role,active,services) VALUES(?,?,?,?,1,?)',id(),c.id,text(d.name,'name',70),text(d.role,'role',70),JSON.stringify(services)).run();return json({ok:true},201);
 }
 if(path==='team'&&recordId&&req.method==='PATCH'){
  const c=await ownCompany(user),d=await body(req),services=serviceSkills(d.services);
  const member=await first('SELECT id FROM team WHERE id=? AND company_id=? AND active=1',recordId,c.id);if(!member)fail('Helper not found.',404);
  const jobs=await all(`SELECT b.snapshot FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE s.team_id=? AND b.status IN ${activeStates}`,recordId);
  if(jobs.some(b=>!services.includes(JSON.parse(b.snapshot).service)))fail('Reassign active visits before removing a required capability.',409);
  await stmt('UPDATE team SET services=? WHERE id=? AND company_id=?',JSON.stringify(services),recordId,c.id).run();return json({ok:true});
 }
 if(path==='team'&&recordId&&req.method==='DELETE'){
  const c=await ownCompany(user),t=await first('SELECT * FROM team WHERE id=? AND company_id=?',recordId,c.id);if(!t)fail('Team member not found.',404);
  if(await first(`SELECT b.id FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE s.team_id=? AND b.status IN ${activeStates} LIMIT 1`,recordId))fail('Reassign active visits before removing this person.',409);
  await sql().batch([stmt('UPDATE team SET active=0 WHERE id=?',recordId),stmt('UPDATE slots SET active=0 WHERE team_id=?',recordId)]);return json({ok:true});
 }
 if(path==='slots'&&req.method==='POST'){
  const c=await ownCompany(user),d=await body(req);validDate(d.date,c.market);
  if(!await first('SELECT id FROM team WHERE id=? AND company_id=? AND active=1',d.teamId,c.id))fail('Choose someone on your team.');
  const start=minutes(d.start),end=minutes(d.end);if(end-start<60||end-start>720)fail('Availability must be between 1 and 12 hours.');
  const count=d.repeatWeekly===true?8:d.repeat===true?7:1,interval=d.repeatWeekly===true?7:1;validDate(addDays(d.date,(count-1)*interval),c.market);
  await sql().batch(Array.from({length:count},(_,n)=>stmt('INSERT INTO slots(id,company_id,team_id,date,start,end,active) VALUES(?,?,?,?,?,?,1)',id(),c.id,d.teamId,addDays(d.date,n*interval),start,end)));return json({ok:true},201);
 }
 if(path==='slots'&&recordId&&req.method==='DELETE'){
  const c=await ownCompany(user),s=await first('SELECT id FROM slots WHERE id=? AND company_id=?',recordId,c.id);if(!s)fail('Availability not found.',404);
  if(await first(`SELECT id FROM bookings WHERE slot_id=? AND status IN ${activeStates}`,recordId))fail('Reassign or cancel the visit first.',409);
  await stmt('UPDATE slots SET active=0 WHERE id=?',recordId).run();return json({ok:true});
 }
 if(path==='saved'&&req.method==='POST'){
  const d=await body(req),providerId=text(d.providerId,'provider',100);
  if(d.saved)await stmt('INSERT OR IGNORE INTO saved_providers(id,user_id,provider_id) VALUES(?,?,?)',id(),user.userId,providerId).run();
  else await stmt('DELETE FROM saved_providers WHERE user_id=? AND provider_id=?',user.userId,providerId).run();
  return json({ok:true});
 }
 return null;
}

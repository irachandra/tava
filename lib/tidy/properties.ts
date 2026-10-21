import {MARKETS,text,number,minutes,fail} from '../domain.mjs';
import {all,body,first,id,json,stamp,stmt,type User} from './store';

export async function propertyRoute(req:Request,parts:string[],user:User){
 if(parts[0]!=='properties')return null;
 if(req.method==='GET')return json({properties:await all('SELECT * FROM properties WHERE user_id=? ORDER BY name',user.userId)});
 const propertyId=parts[1];
 if(propertyId&&!await first('SELECT id FROM properties WHERE id=? AND user_id=?',propertyId,user.userId))fail('Property not found.',404);
 if(req.method==='DELETE'&&propertyId){await stmt('DELETE FROM properties WHERE id=? AND user_id=?',propertyId,user.userId).run();return json({ok:true});}
 if(!['POST','PATCH'].includes(req.method))return null;
 const d=await body(req);if(!Object.hasOwn(MARKETS,d.market))fail('Choose a supported area.');
 if(!['home','rental'].includes(d.kind))fail('Choose home or rental.');
 minutes(d.checkout);minutes(d.checkin);if(d.checkout>=d.checkin)fail('Guest check-in must be after checkout.');
 const notes=typeof d.notes==='string'?d.notes.trim().slice(0,1200):'';
 const values=[text(d.name,'property name',70),d.market,text(d.address,'address',180),number(d.beds,0,5,'bedrooms'),number(d.baths,1,4,'bathrooms'),d.kind,notes,d.checkout,d.checkin,stamp()];
 if(propertyId){await stmt('UPDATE properties SET name=?,market=?,address=?,beds=?,baths=?,kind=?,notes=?,checkout=?,checkin=?,updated_at=? WHERE id=? AND user_id=?',...values,propertyId,user.userId).run();return json({id:propertyId});}
 if((await first('SELECT count(*) AS n FROM properties WHERE user_id=?',user.userId))!.n>=30)fail('This pilot supports up to 30 properties.');
 const pid=id();await stmt('INSERT INTO properties(name,market,address,beds,baths,kind,notes,checkout,checkin,updated_at,id,user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',...values,pid,user.userId).run();return json({id:pid},201);
}

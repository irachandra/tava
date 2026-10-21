import {env} from 'cloudflare:workers';
import type {ChatGPTUser} from '../../app/chatgpt-auth';
import {canReadBooking,fail} from '../domain.mjs';

export type User=ChatGPTUser;
export type Row=Record<string,any>;
export const id=()=>crypto.randomUUID();
export const stamp=()=>new Date().toISOString();
export const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export function sql(){if(!env.DB)fail('The booking database is unavailable. Please try again.',503);return env.DB!;}
export const stmt=(query:string,...args:any[])=>sql().prepare(query).bind(...args);
export const first=async(query:string,...args:any[])=>stmt(query,...args).first<Row>();
export const all=async(query:string,...args:any[])=>(await stmt(query,...args).all<Row>()).results;
export const activeStates="('confirmed','en_route','in_progress')";
export async function body(req:Request):Promise<Row>{
 if(Number(req.headers.get('content-length')||0)>20000)fail('Request too large.',413);
 const raw=await req.text();if(raw.length>20000)fail('Request too large.',413);
 try{const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))fail('Invalid request.');return value;}catch{fail('Invalid request.');}
}
export const decode=(row:Row)=>({...row,snapshot:JSON.parse(row.snapshot),checklist:JSON.parse(row.checklist)});
export async function company(companyId:string){const c=await first('SELECT * FROM companies WHERE id=?',companyId);if(!c)fail('Provider not found.',404);return c!;}
export async function ownCompany(user:User){const c=await first('SELECT * FROM companies WHERE owner_id=?',user.userId);if(!c)fail('Create a workspace first.',404);return c!;}
export async function authorizedBooking(bookingId:string,user:User){
 const b=await first('SELECT * FROM bookings WHERE id=?',bookingId);if(!b)fail('Visit not found.',404);
 const c=await company(b!.company_id);
 if(!canReadBooking(user.userId,b,c))fail('You cannot access this visit.',403);
 return {b:b!,c,snapshot:JSON.parse(b!.snapshot)};
}
export function eventInsert(bookingId:string,user:User,kind:string,message:string,conditional=false,eventId=id()){
 return stmt(`INSERT INTO events(id,booking_id,actor_id,actor_name,kind,message,created_at) SELECT ?,?,?,?,?,?,? ${conditional?'WHERE changes()>0':''}`,eventId,bookingId,user.userId,user.displayName,kind,message,stamp());
}
export async function mutate(b:Row,user:User,kind:string,message:string,updates:Row,extras:(eventId:string)=>D1PreparedStatement[]=()=>[]){
 const fields=Object.keys(updates),marker=stamp()+'|'+id(),eventId=id();
 const result=await sql().batch([stmt(`UPDATE bookings SET ${fields.map(f=>f+'=?,').join('')}updated_at=? WHERE id=? AND updated_at=?`,...fields.map(f=>updates[f]),marker,b.id,b.updated_at),eventInsert(b.id,user,kind,message,true,eventId),...extras(eventId)]);
 if(!result[0].meta.changes)fail('Someone updated this visit. Refresh and try again.',409);
}

import {env} from 'cloudflare:workers';
import {limitPolicy,routeLabel} from './http-policy.mjs';
import {createResendTransport} from './notification-policy.mjs';
import {all,first,json,stamp,stmt,type User} from './store';

export async function enforceLimit(user:User,path:string){
 const policy=limitPolicy(path);if(!policy)return;
 const now=Date.now(),window=Math.floor(now/(policy.seconds*1000)),expiry=(window+1)*policy.seconds*1000,key=user.userId+':'+policy.group+':'+window;
 const record=await first('INSERT INTO request_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count',key,new Date(expiry).toISOString());
 if(record!.count>policy.maximum){const error=Object.assign(new Error('Too many changes. Wait a little, then try again.'),{status:429,retryAfter:Math.max(1,Math.ceil((expiry-now)/1000))});throw error;}
}
export async function recordFailure(requestId:string,user:User|null,path:string,method:string,status:number){
 try{await stmt('INSERT INTO request_failures(id,user_id,route,method,status,category,created_at) VALUES(?,?,?,?,?,?,?)',requestId,user?.userId||null,routeLabel(path),method,status,status===503?'service_unavailable':'backend_failure',stamp()).run();}catch{/* Console diagnostics remain available if storage failed. */}
}
export async function pruneOperations(){
 await stmt('DELETE FROM request_limits WHERE expires_at<?',stamp()).run();
 await stmt('DELETE FROM request_failures WHERE created_at<?',new Date(Date.now()-30*86400000).toISOString()).run();
}
export async function operationsRoute(req:Request,parts:string[],user:User){
 if(parts[0]!=='operations'||parts.length!==1||req.method!=='GET')return null;
 const database=!!await first('SELECT 1 AS ok');let photos='unavailable';
 if(env.BUCKET){try{await env.BUCKET.head('__tidy_healthcheck__');photos='available';}catch{photos='unavailable';}}
 return json({worker:await first('SELECT source,status,started_at,finished_at FROM worker_jobs WHERE id=?','notifications'),checkedAt:stamp(),database:database?'available':'unavailable',photos,externalDelivery:createResendTransport(env)?'ready':env.TIDY_NOTIFICATIONS_ENABLED==='true'?'configuration_required':'disabled',recentErrors:await all('SELECT id,route,method,status,category,created_at FROM request_failures WHERE user_id=? AND created_at>=? ORDER BY created_at DESC LIMIT 20',user.userId,new Date(Date.now()-86400000).toISOString()),limits:{changesPerMinute:120,bookingsPerMinute:30,issuesPerTenMinutes:5,photosPerTenMinutes:12}});
}

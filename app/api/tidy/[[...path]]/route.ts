import {getChatGPTUser} from '../../../chatgpt-auth';
import {AppError,fail} from '../../../../lib/domain.mjs';
import {body,json} from '../../../../lib/tidy/store';
import {bootstrap,catalog,search} from '../../../../lib/tidy/catalog';
import {bookingRoute} from '../../../../lib/tidy/bookings';
import {workspaceRoute} from '../../../../lib/tidy/workspace';
import {requestRoute} from '../../../../lib/tidy/requests';
import {propertyRoute} from '../../../../lib/tidy/properties';
import {visitRoute} from '../../../../lib/tidy/visits';
import {notificationRoute,syncNotificationAccount} from '../../../../lib/tidy/notifications';
import {supportRoute} from '../../../../lib/tidy/support';
import {enforceLimit,operationsRoute,recordFailure} from '../../../../lib/tidy/operations';
import {routeLabel} from '../../../../lib/tidy/http-policy.mjs';
import type {User} from '../../../../lib/tidy/store';

export const dynamic='force-dynamic';

async function handle(req:Request,user:User|null){
 const url=new URL(req.url),path=url.pathname.replace('/api/tidy/','').replace(/\/$/,''),parts=path.split('/');
 if(!['GET','HEAD'].includes(req.method)){
  const origin=req.headers.get('origin');
  if(origin&&origin!==url.origin)fail('This request must come from Tidy.',403);
  if(req.headers.get('sec-fetch-site')==='cross-site')fail('Cross-site changes are not allowed.',403);
 }
 if(path==='catalog'&&req.method==='GET')return json(await catalog());
 if(path==='search'&&req.method==='POST')return json(await search(await body(req)));
 if(user&&!['GET','HEAD'].includes(req.method))await enforceLimit(user,path);
 const bookingResponse=await bookingRoute(req,parts,user);if(bookingResponse)return bookingResponse;
 if(!user)return json({error:'Sign in to save properties, book, or manage visits.',signIn:'/signin-with-chatgpt?return_to=%2Findex.html'},401);
 if(path==='bootstrap'&&req.method==='GET'){await syncNotificationAccount(user);return json(await bootstrap(user));}
 const response=await requestRoute(req,parts,user)||await notificationRoute(req,parts,user)||await supportRoute(req,parts,user)||await operationsRoute(req,parts,user)||await propertyRoute(req,parts,user)||await workspaceRoute(req,parts,user)||await visitRoute(req,parts,user);
 if(response)return response;
 fail('Not found.',404);
}

async function route(req:Request){
 const requestId=crypto.randomUUID(),started=Date.now(),path=new URL(req.url).pathname.replace('/api/tidy/','');let user:User|null=null;
 try{user=await getChatGPTUser();const response=await handle(req,user);response.headers.set('X-Tidy-Request-ID',requestId);return response;}catch(error:unknown){
  let response:Response;
  if(error instanceof AppError)response=json({error:error.message,requestId},error.status);
  else if(error instanceof Error&&'status' in error&&error.status===429)response=json({error:error.message,requestId},429);
  else{
  const message=error instanceof Error?error.message:'';
  if(/skill_unavailable/i.test(message))response=json({error:'This helper no longer has the required service capability. Review assignments before continuing.',code:'skill_conflict',requestId},409);
  else if(/bookings.slot_id|slot_unavailable|slot_overlap|invalid_slot/i.test(message))response=json({error:'That time was just booked or overlaps another visit. Review availability and try again.',code:'availability_conflict',requestId},409);
  else if(/UNIQUE/i.test(message))response=json({error:'This record already exists or changed. Refresh and try again.',requestId},409);
  else if(/ZIP|pilot covers/.test(message))response=json({error:message,requestId},400);
  else response=json({error:'Your change could not be confirmed. Refresh and check the visit before trying again.',requestId},500);
  }
  if(response.status>=500){console.error(JSON.stringify({event:'tidy_request_failed',requestId,method:req.method,route:routeLabel(path),status:response.status,durationMs:Date.now()-started}));await recordFailure(requestId,user,path,req.method,response.status);}
  if(response.status===429)response.headers.set('Retry-After',String((error as {retryAfter?:number}).retryAfter||60));
  response.headers.set('X-Tidy-Request-ID',requestId);return response;
 }
}
export const GET=route;export const POST=route;export const PATCH=route;export const DELETE=route;

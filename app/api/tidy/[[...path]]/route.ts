import {getChatGPTUser} from '../../../chatgpt-auth';
import {AppError,fail} from '../../../../lib/domain.mjs';
import {body,json} from '../../../../lib/tidy/store';
import {bootstrap,catalog,search} from '../../../../lib/tidy/catalog';
import {bookingRoute} from '../../../../lib/tidy/bookings';
import {workspaceRoute} from '../../../../lib/tidy/workspace';
import {propertyRoute} from '../../../../lib/tidy/properties';
import {visitRoute} from '../../../../lib/tidy/visits';

export const dynamic='force-dynamic';

async function handle(req:Request){
 const url=new URL(req.url),path=url.pathname.replace('/api/tidy/','').replace(/\/$/,''),parts=path.split('/');
 if(!['GET','HEAD'].includes(req.method)){
  const origin=req.headers.get('origin');
  if(origin&&origin!==url.origin)fail('This request must come from Tidy.',403);
  if(req.headers.get('sec-fetch-site')==='cross-site')fail('Cross-site changes are not allowed.',403);
 }
 if(path==='catalog'&&req.method==='GET')return json(await catalog());
 if(path==='search'&&req.method==='POST')return json(await search(await body(req)));
 const user=await getChatGPTUser();
 const bookingResponse=await bookingRoute(req,parts,user);if(bookingResponse)return bookingResponse;
 if(!user)return json({error:'Sign in to save properties, book, or manage visits.',signIn:'/signin-with-chatgpt?return_to=%2Findex.html'},401);
 if(path==='bootstrap'&&req.method==='GET')return json(await bootstrap(user));
 const response=await propertyRoute(req,parts,user)||await workspaceRoute(req,parts,user)||await visitRoute(req,parts,user);
 if(response)return response;
 fail('Not found.',404);
}

async function route(req:Request){
 try{return await handle(req);}catch(error:unknown){
  if(error instanceof AppError)return json({error:error.message},error.status);
  const message=error instanceof Error?error.message:'';
  if(/UNIQUE|slot_unavailable|slot_overlap|invalid_slot/i.test(message))return json({error:'That time was just booked or overlaps another visit. Review availability and try again.',code:'availability_conflict'},409);
  if(/ZIP|pilot covers/.test(message))return json({error:message},400);
  console.error('Tidy request failed',req.method,new URL(req.url).pathname,message.slice(0,180));
  return json({error:'Your change could not be confirmed. Refresh and try again.'},500);
 }
}
export const GET=route;export const POST=route;export const PATCH=route;export const DELETE=route;

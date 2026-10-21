import handler from 'vinext/server/fetch-handler';
import {runBackgroundJobs} from '../lib/tidy/jobs';

// Sites injects identity and storage bindings before this application handler.
export default {
 ...handler,
 async fetch(request:Request,env:Cloudflare.Env,ctx:ExecutionContext){
  const response=await handler.fetch(request,env,ctx);
  if(new URL(request.url).pathname.startsWith('/api/tidy/')&&response.status<500)ctx.waitUntil(runBackgroundJobs('request').catch(()=>{console.error(JSON.stringify({event:'tidy_background_unavailable'}));}));
  return response;
 },
 async scheduled(_controller:ScheduledController,_env:Cloudflare.Env,ctx:ExecutionContext){
  ctx.waitUntil(runBackgroundJobs('scheduled'));
 },
};

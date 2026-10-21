import {spawn} from 'node:child_process';
import {cp,mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {configureToolEnvironment} from './tool-environment.mjs';

// Each run owns a separate local D1/R2 tree; never point this at the demo or a
// remote binding. The server must exit before this temporary state is removed.
const root=fileURLToPath(new URL('../',import.meta.url));
configureToolEnvironment(root);
const allowed=path.resolve(root,'.wrangler','rehearsal');
await mkdir(allowed,{recursive:true});
const state=await mkdtemp(path.join(allowed,'run-'));
const relative=path.relative(allowed,state);
if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Unsafe rehearsal state directory.');
const config=path.join(state,'wrangler.json');
await writeFile(config,JSON.stringify({name:'tidy-rehearsal',compatibility_date:'2026-05-15',d1_databases:[{binding:'DB',database_name:'site-creator-d1',database_id:'00000000-0000-4000-8000-000000000000',migrations_dir:path.join(root,'drizzle')}]}));
function run(args,options={}){
 return new Promise((resolve,reject)=>{const child=spawn(process.execPath,args,{cwd:root,env:process.env,stdio:'inherit',...options});child.on('error',reject);child.on('exit',(code,signal)=>code===0?resolve():reject(new Error(`Rehearsal command exited ${code??signal}.`)));});
}
let server,stopped=true,restored;
async function stop(){
 if(server&&server.exitCode===null&&server.signalCode===null){
  const closed=new Promise(resolve=>server.once('exit',()=>{stopped=true;resolve();}));
  server.kill();
  await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,8000))]);
  if(!stopped){server.kill('SIGKILL');await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,3000))]);}
 }else stopped=true;
 if(!stopped)throw new Error('Server shutdown could not be verified; isolated state was preserved.');
}
async function start(directory){
 const port=await new Promise((resolve,reject)=>{const probe=createServer();probe.on('error',reject);probe.listen(0,'127.0.0.1',()=>{const address=probe.address();probe.close(()=>resolve(address.port));});});
 const base=`http://127.0.0.1:${port}`;
 // Vite loads the same Vinext/Cloudflare configuration without the Vinext CLI's
 // single-checkout dev lock, so the user's normal preview can stay running.
 server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:root,env:{...process.env,TIDY_REHEARSAL_STATE:directory},stdio:['ignore','pipe','pipe']});
 stopped=false;
 let output='';
 server.stdout.on('data',chunk=>{output=(output+chunk).slice(-12000);});
 server.stderr.on('data',chunk=>{output=(output+chunk).slice(-12000);});
 let ready=false;
 for(let attempt=0;attempt<120;attempt++){
  if(server.exitCode!==null)throw new Error(`Rehearsal server stopped early.\n${output}`);
  try{const response=await fetch(base+'/api/tidy/catalog',{signal:AbortSignal.timeout(3000)});if(response.ok){ready=true;break;}}catch{}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 if(!ready)throw new Error(`Rehearsal server did not become ready.\n${output}`);
 return base;
}
try{
 await run(['node_modules/wrangler/bin/wrangler.js','d1','migrations','apply','DB','--local','--persist-to',state,'--config',config]);
 const base=await start(state);
 console.log(`Running isolated multi-account rehearsal at ${base}`);
 await run(['--test','tests/rehearsal.test.mjs'],{env:{...process.env,TIDY_REHEARSAL_BASE:base,TIDY_REHEARSAL_STATE:state}});
 await stop();
 // Copy both D1 metadata and R2 objects only after the worker closes. Restore
 // into a new empty directory rather than replacing any existing environment.
 restored=await mkdtemp(path.join(allowed,'restore-'));
 const restoreState=path.join(restored,'snapshot');
 await cp(state,restoreState,{recursive:true,errorOnExist:true,force:false});
 const restoredBase=await start(restoreState);
 console.log(`Verifying restored local D1/R2 snapshot at ${restoredBase}`);
 await run(['--test','tests/rehearsal.test.mjs'],{env:{...process.env,TIDY_REHEARSAL_BASE:restoredBase,TIDY_REHEARSAL_STATE:restoreState,TIDY_REHEARSAL_RECOVERY:'1'}});
}catch(error){
 console.error(error.message);process.exitCode=1;
}finally{
 try{await stop();}catch(error){console.error(error.message);}
 if(stopped){for(const directory of [state,restored].filter(Boolean)){
  const relative=path.relative(allowed,directory);
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Unsafe rehearsal cleanup directory.');
  await rm(directory,{recursive:true,force:true,maxRetries:8,retryDelay:250});
 }}
 else{console.error('Server shutdown could not be verified; preserved isolated state at '+state);process.exitCode=1;}
}

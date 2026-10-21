import {AppError} from '../domain.mjs';

// Read by bytes and stop the stream before buffering an unbounded request.
export async function limitedBytes(req,limit){
 const declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw new AppError('Request too large.',413);
 if(!req.body)return new Uint8Array();
 const reader=req.body.getReader(),chunks=[];let size=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});throw new AppError('Request too large.',413);}chunks.push(value);}
 }finally{reader.releaseLock();}
 const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}return result;
}
export async function jsonBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))throw new AppError('Send this request as JSON.',415);
 const bytes=await limitedBytes(req,20000);let value;
 try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new AppError('Invalid request.',400);}
 if(!value||typeof value!=='object'||Array.isArray(value))throw new AppError('Invalid request.',400);return value;
}
export function routeLabel(path){
 const parts=path.split('/').filter(Boolean),known=new Set(['catalog','search','availability','bootstrap','workspace','profile','team','slots','saved','properties','bookings','photos','notifications','support','operations','requests']);
 if(!known.has(parts[0]))return '/api/tidy/unknown';
 const action=parts[2],actions=new Set(['cancel','reschedule','help','resolve-issue','callout','assign','checklist','status','note','photos','update','read','retry','options','schedule','close']);
 return '/api/tidy/'+parts[0]+(parts[1]?'/'+(new Set(['read-all','preferences','review','health','run']).has(parts[1])?parts[1]:':id'):'')+(action&&actions.has(action)?'/'+action:'');
}
export function limitPolicy(path){
 if(path==='search'||path==='availability')return null;
 if(path==='bookings'||/^requests\/[^/]+\/schedule$/.test(path))return {group:'booking',maximum:30,seconds:60};
 if(/^bookings\/[^/]+\/help$/.test(path)||path==='support/review')return {group:'issue',maximum:5,seconds:600};
 if(/^bookings\/[^/]+\/photos$/.test(path))return {group:'photo',maximum:12,seconds:600};
 return {group:'changes',maximum:120,seconds:60};
}

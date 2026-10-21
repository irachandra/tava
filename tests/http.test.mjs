import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jsonBody,limitedBytes,routeLabel,limitPolicy} from '../lib/tidy/http-policy.mjs';
const req=(body,headers={'content-type':'application/json'})=>new Request('http://localhost/api/tidy/search',{method:'POST',headers,body});
test('JSON request limits apply to UTF8 bytes, declared lengths, and streamed bodies',async()=>{
 assert.deepEqual(await jsonBody(req('{"value":"fine"}')),{value:'fine'});
 await assert.rejects(jsonBody(req(JSON.stringify({value:'é'.repeat(11000)}))),e=>e.status===413);
 await assert.rejects(jsonBody(req('{}',{'content-type':'application/json','content-length':'20001'})),e=>e.status===413);
 let cancelled=false;const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(11000));},cancel(){cancelled=true;}});
 await assert.rejects(limitedBytes(new Request('http://localhost',{method:'POST',body:stream,duplex:'half'}),20000),e=>e.status===413);assert.equal(cancelled,true);
});
test('JSON parsing rejects unsupported types, invalid UTF8, malformed data and non-record values',async()=>{
 for(const value of ['[]','null','false','{broken'])await assert.rejects(jsonBody(req(value)),e=>e.status===400);
 await assert.rejects(jsonBody(req('{}',{'content-type':'text/plain'})),e=>e.status===415);
 await assert.rejects(jsonBody(req(new Uint8Array([0xff]))),e=>e.status===400);
 assert.deepEqual(await jsonBody(req('{}',{'content-type':'application/json; charset=utf-8'})),{});
});
test('diagnostic labels never contain identifiers or arbitrary input',()=>{
 assert.equal(routeLabel('bookings/customer-secret/status'),'/api/tidy/bookings/:id/status');
 assert.equal(routeLabel('secret@example.com/private'),'/api/tidy/unknown');
 assert.equal(routeLabel('bookings/id/secret@example.com'),'/api/tidy/bookings/:id');
 assert.equal(limitPolicy('search'),null);assert.equal(limitPolicy('bookings/x/help').maximum,5);assert.equal(limitPolicy('bookings').maximum,30);
});

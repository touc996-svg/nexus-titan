import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';
import {readHealth,validHealth,checkService,ensureService,warmModel} from '../scripts/local-live-mac.mjs';
test('actual loopback checks require expected PostgreSQL and speech health; redirected or incorrect service denied',async()=>{
 const server=createServer((req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{location:'/ok'});return res.end()}res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/ok'?{status:'ok',schema:5,database:'postgresql'}:{status:'ok',schema:5,database:'sqlite'}))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const u=`http://127.0.0.1:${server.address().port}`;assert.equal(await checkService({name:'titan',url:u+'/ok'}),true);assert.equal(await checkService({name:'titan',url:u+'/wrong'}),false);assert.equal(await checkService({name:'titan',url:u+'/redirect'}),false);assert.equal(validHealth('whisper',{status:'configured',model:'whisper-local'}),true);assert.equal(validHealth('whisper',{status:'configured',model:'foreign'}),false)}finally{await new Promise(r=>server.close(r))}
});
test('launcher reuses healthy process and refuses occupied unrecognized port without spawn',async()=>{
 const s={name:'titan',port:8083};let launches=0;const launch=async()=>{launches++};assert.equal((await ensureService(s,{probe:async()=>true,launch})).state,'already-running');await assert.rejects(ensureService(s,{probe:async()=>false,occupied:async()=>true,launch}),/occupied/);assert.equal(launches,0);
});
test('launcher waits for new actual health, fails on premature exit or timeout',async()=>{
 const s={name:'titan',port:8083};let probes=0;const child={pid:123,exitCode:null,signalCode:null};const base={occupied:async()=>false,launch:async()=>child,wait:async()=>{},attempts:3};assert.equal((await ensureService(s,{...base,probe:async()=>++probes===3})).state,'started');await assert.rejects(ensureService(s,{...base,probe:async()=>false}),/did not become healthy/);await assert.rejects(ensureService(s,{...base,probe:async()=>false,launch:async()=>({...child,exitCode:1})}),/exited/);
});
test('warmup only loads installed explicit model, no download; reuses resident model; rejects wrong identity',async()=>{
 const model='qwen3-vl:2b-instruct',calls=[];const read=async(url,opts)=>{calls.push({url,opts});if(url.endsWith('/tags'))return {models:[{name:model}]};if(url.endsWith('/ps'))return {models:[]};return {model,done:true,done_reason:'load'}};
 assert.equal((await warmModel(model,read)).loadedByLauncher,true);assert.equal(calls[2].opts.body.keep_alive,'15m');assert.equal((await warmModel(model,async()=>({models:[{name:model}]}))).loadedByLauncher,false);await assert.rejects(warmModel(model,async()=>({models:[]})),/not installed/);await assert.rejects(warmModel(model,async(u)=>u.endsWith('/tags')?{models:[{name:model}]}:u.endsWith('/ps')?{models:[]}:{model:'other',done:true,done_reason:'load'}),/warmup/);
});

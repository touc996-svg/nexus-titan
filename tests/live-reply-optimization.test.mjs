import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {generateLocal,visionAnalyze} from '../src/local-intelligence.mjs'
import {readLocalReply,serveReplyEvents} from '../src/reply-stream.mjs'
import {requireAccess} from '../src/errors.mjs'
import {readReplyEvents,sentenceQueue,waitForFreshFrame,frameTooDark} from '../public/reply-stream-client.js'
const model='fixture-local',digest='a'.repeat(64),user={tenant:'live-optimize-fixture',id:'fixture'}
const ndjson=frames=>new Response(frames.map(f=>JSON.stringify(f)).join('\n')+'\n',{headers:{'content-type':'application/x-ndjson'}})
const piece=(response,done=false,extra={})=>({model,response,done,...extra})
test('actual loopback model stream: first text arrives before peer completion; legacy JSON and model identity preserved',async()=>{
 let mode='ok',ended=false,requested=[],tagCalls=0,releaseFirst=null
 const srv=createServer(async(req,res)=>{
  if(req.url==='/api/tags'){tagCalls++;res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({models:[{name:model,digest:mode==='changed'&&tagCalls%2===0?'b'.repeat(64):digest}]}))}
  let body='';for await(const chunk of req)body+=chunk
  const parsed=JSON.parse(body);requested.push(parsed)
  if(!parsed.stream){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(piece('Legacy.',true,{eval_count:2})))}
  res.writeHead(200,{'content-type':'application/x-ndjson'})
  res.write(JSON.stringify(piece('First sentence. '))+'\n')
  if(requested.length===1)await new Promise(resolve=>{releaseFirst=resolve;const fallback=setTimeout(resolve,3000);fallback.unref()});else await delay(15)
  if(mode==='incomplete'){ended=true;return res.end()}
  if(mode==='wrong-model'){ended=true;return res.end(JSON.stringify(piece('Fake.',true,{model:'wrong',eval_count:3}))+'\n')}
  ended=true
  res.end(JSON.stringify(piece('Next sentence.',true,{eval_count:6,done_reason:'stop'}))+'\n')
 })
 srv.listen(0,'127.0.0.1');await once(srv,'listening')
 const vars={TITAN_OLLAMA_URL:'http://127.0.0.1:'+srv.address().port,TITAN_OLLAMA_MODEL:model,TITAN_OLLAMA_VISION_MODEL:model,TITAN_OLLAMA_LOCAL_ONLY:'YES'}
 const prior=Object.fromEntries(Object.keys(vars).map(k=>[k,process.env[k]]));Object.assign(process.env,vars)
 try{
  const seen=[]
  const result=await generateLocal(user,{prompt:'Fixture question',maxTokens:20,onDelta:async delta=>{seen.push(delta);if(seen.length===1){assert.equal(ended,false);releaseFirst?.()}}})
  assert.equal(result.text,'First sentence. Next sentence.');assert.equal(result.streamed,true);assert.equal(result.modelDigest,digest)
  assert.equal(result.outputDigest,createHash('sha256').update(result.text).digest('hex'))
  assert.ok(result.phasesMs.firstChunkMs<result.latencyMs);assert.equal(requested[0].keep_alive,'10m')
  const legacy=await generateLocal(user,{prompt:'Fixture legacy'});assert.equal(legacy.text,'Legacy.');assert.equal(requested[1].stream,false);assert.equal(legacy.streamed,undefined)
  mode='changed';tagCalls=0;await assert.rejects(generateLocal(user,{prompt:'Changed',onDelta:()=>{}}),/local_model_changed/)
  mode='incomplete';await assert.rejects(generateLocal(user,{prompt:'Incomplete',onDelta:()=>{}}),/local_stream_incomplete/)
  mode='wrong-model';await assert.rejects(generateLocal(user,{prompt:'Wrong model',onDelta:()=>{}}),/local_stream_frame_invalid/)
  // An authorized visual turn creates its receipt only after completion.
  mode='ok';const png=execFileSync(process.env.TITAN_PYTHON||'python3',['-c','from PIL import Image; import sys; Image.new("RGB",(128,96),(240,30,20)).save(sys.stdout.buffer,format="PNG")'])
  const audits=[],s={enterpriseV5:false,audit:(...a)=>audits.push(a)},input={confirm:true,source:'file',frameId:randomUUID(),capturedAt:Date.now(),image:png.toString('base64'),prompt:'Describe fixture'}
  const before=requested.length;await assert.rejects(visionAnalyze(s,user,{...input,confirm:false},undefined,()=>{}),/frame_consent_required/);assert.equal(requested.length,before)
  const receipt=await visionAnalyze(s,user,input,undefined,()=>assert.equal(audits.length,0))
  assert.equal(receipt.frameId,input.frameId);assert.equal(receipt.width,128);assert.equal(receipt.mediaPersisted,false);assert.equal(audits.length,1);assert.equal(requested.at(-1).images.length,1)
  mode='incomplete';await assert.rejects(visionAnalyze(s,user,{...input,frameId:randomUUID(),capturedAt:Date.now()},undefined,()=>{}),/local_stream_incomplete/);assert.equal(audits.length,1)
 }finally{for(const [k,v] of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v}srv.closeAllConnections();await new Promise(r=>srv.close(r))}
})
test('parser rejects incomplete, malformed, invalid token count, oversized output, model substitution and late data',async()=>{
 const options={model,maxTokens:8,onDelta:()=>{}}
 for(const frames of [
  [piece('Hello.')],
  [piece('Hello.',true,{eval_count:9})],
  [piece('Hello.',true,{eval_count:2,model:'bad'})],
  [piece('x'.repeat(32001),true,{eval_count:2})],
  [piece('Hello.',true,{eval_count:2}),piece('Late')]
 ])await assert.rejects(readLocalReply(ndjson(frames),options))
 await assert.rejects(readLocalReply(new Response('{bad json}\n',{headers:{'content-type':'application/x-ndjson'}}),options),/local_stream_invalid_json/)
 const aborter=new AbortController();await assert.rejects(readLocalReply(ndjson([piece('Hi. '),piece('Later.',true,{eval_count:3})]),{...options,signal:aborter.signal,onDelta:()=>aborter.abort()}))
})
test('browser accepts only a matching completed reply; incomplete, error and cancelled turns are rejected',async()=>{
 const deltas=[{type:'delta',delta:'One. ',provisional:true},{type:'delta',delta:'Two.',provisional:true}]
 const completed={type:'complete',result:{streamed:true,text:'One. Two.'}}
 const seen=[]
 assert.equal((await readReplyEvents(ndjson([...deltas,completed]),{onDelta:d=>seen.push(d)})).text,'One. Two.')
 assert.deepEqual(seen,['One. ','Two.'])
 await assert.rejects(readReplyEvents(ndjson(deltas),{onDelta:()=>{}}),/incomplete/)
 await assert.rejects(readReplyEvents(ndjson([...deltas,{type:'complete',result:{streamed:true,text:'Changed'}}]),{onDelta:()=>{}}),/Invalid reply/)
 await assert.rejects(readReplyEvents(ndjson([...deltas,{type:'error',error:'local_model_changed'}]),{onDelta:()=>{}}),/local_model_changed/)
 const a=new AbortController();await assert.rejects(readReplyEvents(ndjson([...deltas,completed]),{signal:a.signal,onDelta:()=>a.abort()}))
})
test('sentence buffering does not repeat previously spoken text and flushes only the verified remainder',()=>{
 const spoken=[],q=sentenceQueue(x=>spoken.push(x))
 q.push('A first sentence');assert.equal(spoken.length,0);q.push('. A second');assert.deepEqual(spoken,['A first sentence.'])
 q.push(' sentence! Last fragment');assert.deepEqual(spoken,['A first sentence.','A second sentence!']);q.finish();assert.deepEqual(spoken,['A first sentence.','A second sentence!','Last fragment'])
})
test('fresh frame wait, source-change cancellation, unavailable frame, and near-black quality check',async()=>{
 const video={readyState:2,paused:false,ended:false,requestVideoFrameCallback(cb){this.cb=cb;return 1},cancelVideoFrameCallback(){this.cancelled=true}}
 const a=new AbortController(),p=waitForFreshFrame(video,a.signal);video.cb();assert.equal(await p,true)
 const b=new AbortController(),pending=waitForFreshFrame(video,b.signal);b.abort();await assert.rejects(pending,/Capture cancelled/);assert.equal(video.cancelled,true)
 await assert.rejects(waitForFreshFrame({...video,readyState:1},new AbortController().signal),/not presenting/)
 await assert.rejects(waitForFreshFrame(video,new AbortController().signal,5),/No fresh frame/)
 assert.equal(frameTooDark(new Uint8Array([0,0,0,255,1,2,1,255])),true);assert.equal(frameTooDark(new Uint8Array([220,0,0,255,0,220,0,255])),false)
})

test('actual HTTP stream sends deltas, guards late revocation and aborts on client disconnect',async()=>{
 let allowed=true,mode='ok',aborted=false,allowFinish
 const server=createServer(async(req,res)=>{
  const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded){aborted=true;controller.abort()}})
  try{
   await serveReplyEvents({res,headers:{'Cache-Control':'no-store'},signal:controller.signal,authorize:()=>requireAccess(allowed,'authentication_required',401),run:async send=>{
    await send('First. ')
    if(mode==='revoke'){allowed=false;await send('Private late data')}
    if(mode==='abort')await new Promise(resolve=>{allowFinish=resolve;controller.signal.addEventListener('abort',resolve,{once:true})})
    controller.signal.throwIfAborted()
    await send('Second.');return {streamed:true,text:'First. Second.'}
   }})
  }catch(e){if(!res.headersSent){res.writeHead(e.status||500,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message}))}}
 })
 server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+server.address().port
 try{
  const seen=[];const r=await readReplyEvents(await fetch(url),{onDelta:d=>seen.push(d)})
  assert.equal(r.text,'First. Second.');assert.deepEqual(seen,['First. ','Second.'])
  allowed=false;assert.equal((await fetch(url)).status,401)
  allowed=true;mode='revoke';const partial=[];await assert.rejects(readReplyEvents(await fetch(url),{onDelta:d=>partial.push(d)}),/authentication_required/)
  assert.deepEqual(partial,['First. '])
  allowed=true;mode='abort';const controller=new AbortController()
  await assert.rejects(readReplyEvents(await fetch(url,{signal:controller.signal}),{signal:controller.signal,onDelta:()=>controller.abort()}))
  for(let i=0;i<50&&!aborted;i++)await delay(10)
  assert.equal(aborted,true)
 }finally{allowFinish?.();server.closeAllConnections();await new Promise(r=>server.close(r))}
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {streamingSpeech,streamingStatus} from '../src/streaming-speech.mjs'
test('Streaming ASR protocol enforces consent, actor/tenant, ordered PCM, cancellation and limits; transport fixture only',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),p='Synthetic stream fixture password',a={tenant:'alpha',role:'manager',id:createUser(s,{tenant:'alpha',username:'manager',password:p})},b={tenant:'beta',role:'manager',id:createUser(s,{tenant:'beta',username:'manager',password:p})}
 const calls=[]
 const peer=createServer(async(req,res)=>{let v='';for await(const c of req)v+=c;const j=JSON.parse(v);calls.push({path:req.url,sequence:j.sequence,bytes:j.audio?Buffer.from(j.audio,'base64').length:0});res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url.endsWith('start')?{id:j.id,model:j.model}:req.url.endsWith('cancel')?{cancelled:true}:{id:j.id,sequence:j.sequence,text:'transport fixture',final:req.url.endsWith('finish')}))})
 peer.listen(0,'127.0.0.1');await once(peer,'listening')
 const keys=['TITAN_STREAM_ASR_ENABLE','TITAN_STREAM_ASR_URL','TITAN_STREAM_ASR_MODEL'],saved=keys.map(k=>process.env[k])
 try{
  process.env.TITAN_STREAM_ASR_ENABLE='YES_LOCAL_VOSK';process.env.TITAN_STREAM_ASR_URL='http://127.0.0.1:'+peer.address().port;process.env.TITAN_STREAM_ASR_MODEL='fixture'
  assert.equal(streamingStatus().configured,true);const run=(op,p,u=a,t='session-a')=>streamingSpeech(s,u,t,op,p)
  await assert.rejects(run('start',{language:'auto'}),/consent/);assert.equal(calls.length,0)
  const {id}=await run('start',{confirm:true,language:'auto'})
  await assert.rejects(run('chunk',{id,sequence:0,audio:'abcd'},b),/stream_not_found/)
  await assert.rejects(run('chunk',{id,sequence:0,audio:'abcd'},a,'different-session'),/stream_not_found/)
  await assert.rejects(run('chunk',{id,sequence:1,audio:'abcd'}),/stream_sequence/)
  await assert.rejects(run('chunk',{id,sequence:0,audio:'abcd'}),/stream_audio_format/)
  const audio=Buffer.alloc(32000).toString('base64')
  const partial=await run('chunk',{id,sequence:0,audio});assert.equal(partial.final,false);assert.equal(partial.durationMs,1000)
  await assert.rejects(run('chunk',{id,sequence:0,audio}),/stream_sequence/)
  const final=await run('finish',{id,sequence:1});assert.equal(final.final,true)
  await assert.rejects(run('finish',{id,sequence:2}),/stream_not_found/)
  const other=await run('start',{confirm:true,language:'auto'});await run('cancel',{id:other.id});await assert.rejects(run('chunk',{id:other.id,sequence:0,audio}),/stream_not_found/)
  assert.equal(s.verifyAudit('alpha').invalid,0)
  console.log(JSON.stringify({scope:'Real HTTP transport fixture; no streaming recognizer or speech accuracy validated',partial:partial.final,final:final.final,bytes:calls.find(x=>x.bytes).bytes,tenantDenied:true,replayDenied:true}))
 }finally{keys.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]);peer.closeAllConnections();await new Promise(r=>peer.close(r));s.close()}
})

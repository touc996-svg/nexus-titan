import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workAgentOnce} from '../src/agents.mjs'
const image=readFileSync(new URL('../datasets/multimodal-demo/shapes.png',import.meta.url))
const names={vision:'moondream:latest',text:'qwen2.5:3b',embedding:'nomic-embed-text:latest'}
const digest={vision:'a'.repeat(64),text:'b'.repeat(64),embedding:'c'.repeat(64)}
let peer,server,s,base,a,eng,b,employee,mode='',calls=[],docs=[],index,refreshed
const envKeys=['TITAN_OLLAMA_URL','TITAN_OLLAMA_MODEL','TITAN_OLLAMA_LOCAL_ONLY','TITAN_OLLAMA_VISION_MODEL','TITAN_OLLAMA_EMBED_MODEL','TITAN_ASR_URL','TITAN_ASR_MODEL','TITAN_ASR_LOCAL_ONLY']
const old=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]))
const hash=v=>createHash('sha256').update(v).digest('hex')
function wav(){const v=Buffer.alloc(16044);v.write('RIFF');v.writeUInt32LE(v.length-8,4);v.write('WAVEfmt ',8);v.writeUInt32LE(16,16);v.writeUInt16LE(1,20);v.writeUInt16LE(1,22);v.writeUInt32LE(16000,24);v.writeUInt32LE(32000,28);v.writeUInt16LE(2,32);v.writeUInt16LE(16,34);v.write('data',36);v.writeUInt32LE(v.length-44,40);for(let i=44;i<v.length;i+=2)v.writeInt16LE(Math.round(Math.sin(i/20)*300),i);return v}
async function req(path,body,token,status=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();assert.equal(r.status,status,JSON.stringify(d).slice(0,400));return d}
before(async()=>{
 peer=createServer(async(req,res)=>{
 const data=[];for await(const c of req)data.push(c);const body=Buffer.concat(data)
 res.setHeader('content-type','application/json')
 if(req.url==='/api/tags'){calls.push({path:req.url});return res.end(JSON.stringify({models:Object.entries(names).map(([k,name])=>({name,model:name,digest:digest[k]}))}))}
 if(req.url==='/v1/audio/transcriptions'){calls.push({path:req.url,body:body.toString('latin1')});return res.end(JSON.stringify({text:'fixture transcript'}))}
 const j=JSON.parse(body);calls.push({path:req.url,body:j})
 if(req.url==='/api/embed'){const vectors=j.input.map(x=>{const v=Array(mode==='wrong_dims'?767:768).fill(0);v[/garden|flower|soil/.test(x)?1:/finance|ledger/.test(x)?2:0]=1;return v});return res.end(JSON.stringify({model:j.model,embeddings:vectors}))}
 if(req.url==='/api/generate'){if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,700));if(mode==='redirect'){res.writeHead(302,{location:'http://127.0.0.1:1/'});return res.end()}
 const response=j.images?'fixture vision reply':j.prompt.includes('ONLY JSON')?JSON.stringify({answer:'fixture answer based on provided text',citations:[{ref:mode==='bad_cite'?'X9':'E1',quote:mode==='bad_quote'?'invented quote':'road engine'}]}):'fixture chat reply';return res.end(JSON.stringify({model:j.model,done:true,response,eval_count:8}))}
 res.writeHead(404);res.end('{}')
 });peer.listen(0,'127.0.0.1');await once(peer,'listening')
 const url='http://127.0.0.1:'+peer.address().port
 Object.assign(process.env,{TITAN_OLLAMA_URL:url,TITAN_OLLAMA_MODEL:names.text,TITAN_OLLAMA_LOCAL_ONLY:'YES',TITAN_OLLAMA_VISION_MODEL:names.vision,TITAN_OLLAMA_EMBED_MODEL:names.embedding,TITAN_ASR_URL:url,TITAN_ASR_MODEL:'whisper-fixture',TITAN_ASR_LOCAL_ONLY:'YES'})
 s=openStore(':memory:',randomBytes(32).toString('hex'));const password='Local fixture strong password!'
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 const login=async(tenant,username)=>(await req('login',{tenant,username,password})).token
 a=await login('alpha','manager');eng=await login('alpha','engineer');employee=await login('alpha','employee');b=await login('beta','manager')
})
after(async()=>{for(const k of envKeys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];for(const x of [server,peer])if(x){x.close();await once(x,'close')}s?.close()})
const frame=()=>({confirm:true,source:'camera',frameId:randomUUID(),capturedAt:Date.now(),image:image.toString('base64'),prompt:'Describe shapes',maxTokens:32})
test('TITAN-0155 real PNG decoding, JPEG normalization and invalid image rejected before peer',async()=>{
 const malformed=frame();malformed.image=Buffer.from('not image').toString('base64');const count=calls.length;await req('live/vision',malformed,a,400);assert.equal(calls.length,count)
 const r=await req('live/vision',frame(),a);const upstream=calls.findLast(c=>c.path==='/api/generate');assert.equal(upstream.body.model,names.vision);const normalized=Buffer.from(upstream.body.images[0],'base64');assert.equal(normalized.readUInt16BE(0),0xffd8);assert.ok(!normalized.includes('synthetic metadata'));assert.equal(r.frameDigest,hash(normalized));assert.equal(r.inputDigest,hash(image));assert.deepEqual([r.width,r.height],[128,96]);assert.equal(r.mediaPersisted,false)
 console.log(JSON.stringify({capabilityId:'TITAN-0155',scope:'Real image decode, re-encode and HTTP fixture; no actual Moondream output claim',frameDigest:r.frameDigest,width:r.width,height:r.height}))
})
test('TITAN-0153 explicit current-frame consent, stale frame refusal and employee/no-session denial',async()=>{
 const initial=calls.length,v=frame();await req('live/vision',{...v,confirm:false},a,403);await req('live/vision',{...v,capturedAt:Date.now()-60000},a,409);await req('live/vision',v,employee,403);await req('live/vision',v,undefined,401);assert.equal(calls.length,initial)
 const r=await req('live/vision',v,eng);assert.equal(r.frameId,v.frameId);assert.equal(r.source,'camera');assert.equal(r.capturedAt,v.capturedAt);assert.equal(r.model,names.vision);assert.ok(r.latencyMs>=0)
 assert.ok(s.get("SELECT id FROM audit WHERE tenant='alpha' AND event='vision.current_frame'"));assert.equal(s.get("SELECT id FROM audit WHERE tenant='beta' AND event='vision.current_frame'"),undefined)
})
test('Local voice WAV validation, genuine multipart HTTP contract and no silent cloud fallback',async()=>{
 const audio=wav(),input={confirm:true,language:'ht',audio:audio.toString('base64')},count=calls.length
 await req('live/transcribe',{...input,confirm:false},eng,403);await req('live/transcribe',{...input,audio:Buffer.from('bad').toString('base64')},eng,400);await req('live/transcribe',input,employee,403);assert.equal(calls.length,count)
 const r=await req('live/transcribe',input,eng);assert.equal(r.text,'fixture transcript');assert.equal(r.audioDigest,hash(audio));assert.equal(r.durationMs,500);assert.ok(r.latencyMs>=0);assert.equal(r.mediaPersisted,false)
 const c=calls.findLast(c=>c.path==='/v1/audio/transcriptions');assert.match(c.body,/name="file"; filename="turn.wav"/);assert.match(c.body,/name="language"\r\n\r\nht/);assert.match(c.body,/RIFF/)
 const status=await req('live/status',undefined,eng);assert.equal(status.speech.configured,true);assert.equal(status.speech.verified,false)
 delete process.env.TITAN_ASR_LOCAL_ONLY;await req('live/transcribe',input,eng,409);process.env.TITAN_ASR_LOCAL_ONLY='YES'
})
test('Local Qwen text adapter fixed peer, role, consent and redirect refusal',async()=>{
 const v={confirm:true,prompt:'hello',maxTokens:32};await req('live/chat',{...v,confirm:false},eng,403);await req('live/chat',v,employee,403)
 const r=await req('live/chat',v,eng);assert.equal(r.model,names.text);assert.equal(r.modelDigest,digest.text);assert.equal(r.text,'fixture chat reply');mode='redirect';await req('live/chat',v,eng,502);mode=''
})
test('Nomic 768-dimensional index, learned-vector HTTP contract fixture and tenant isolation',async()=>{
 const add=(title,text,token=a,previous)=>req('knowledge/documents',{title,text,license:'CC0',source:'synthetic fixture',authorized:true,...(previous?{previous}:{})},token,201)
 docs=[await add('automobile','road engine driver vehicle'),await add('garden','garden flower soil'),await add('finance','finance ledger expenses')]
 await add('private','private secret foreign',b)
 await req('knowledge/link',{source:docs[0].id,target:docs[1].id,relation:'related'},a,201);await req('knowledge/link',{source:docs[1].id,target:docs[2].id,relation:'dependency'},a,201)
 await req('nomic/indexes',{confirm:false},a,403);await req('nomic/indexes',{confirm:true},eng,403)
 mode='wrong_dims';await req('nomic/indexes',{confirm:true},a,502);mode=''
 index=await req('nomic/indexes',{confirm:true},a,201);assert.equal(index.dimensions,768);assert.equal(index.embeddedChunks,3);assert.equal(index.modelDigest,digest.embedding)
 assert.deepEqual(await req('nomic/indexes',undefined,b),[]);assert.deepEqual(await req('semantic/indexes',undefined,a),[]);await req('semantic/indexes/'+index.id,undefined,a,409)
 const query={confirm:true,indexId:index.id,query:'car',topK:1,depth:2}
 const r=await req('nomic/search',query,eng);assert.equal(r.results[0].id,docs[0].id);assert.equal(r.results[0].lexical,0);assert.equal(r.related.find(x=>x.id===docs[2].id).path.length,2);assert.equal(r.related.find(x=>x.id===docs[2].id).digest,docs[2].digest)
 await req('nomic/search',query,b,404);await req('nomic/search',{...query,confirm:false},a,403);await req('nomic/search',{...query,depth:4},a,400)
 digest.embedding='d'.repeat(64);await req('nomic/search',query,a,409);digest.embedding='c'.repeat(64)
 console.log(JSON.stringify({scope:'Controlled vector HTTP fixture, not real learned model inference',dimensions:r.dimensions,lexical:r.results[0].lexical,similarity:r.results[0].similarity,graphDepth:2}))
})
test('TITAN-0452 incremental embedding refresh only changed chunks, stale index denial and preserved previous revision',async()=>{
 const oldIndex=index.id;await req('knowledge/documents',{previous:docs[1].id,title:'garden',text:'garden flower soil updated',license:'CC0',source:'synthetic fixture',authorized:true},a,201)
 await req('nomic/search',{confirm:true,indexId:oldIndex,query:'car',topK:1,depth:0},a,409)
 refreshed=await req('nomic/indexes',{confirm:true,previous:oldIndex},a,201);assert.equal(refreshed.embeddedChunks,1);assert.equal(refreshed.reusedChunks,2);assert.notEqual(refreshed.artifactDigest,index.artifactDigest)
 const last=calls.findLast(c=>c.path==='/api/embed');assert.equal(last.body.input.length,1);assert.match(last.body.input[0],/updated/);assert.equal((await req('nomic/indexes',undefined,a)).length,2)
 await req('nomic/indexes',{confirm:true,previous:refreshed.id},a,409);await req('nomic/indexes',{confirm:true,previous:refreshed.id},b,404)
 console.log(JSON.stringify({capabilityId:'TITAN-0452',reused:refreshed.reusedChunks,embedded:refreshed.embeddedChunks,previous:oldIndex,artifactDigest:refreshed.artifactDigest}))
})
test('Graph-grounded answer verifies exact citation quotes and rejects invented references',async()=>{
 const query={confirm:true,indexId:refreshed.id,query:'car',topK:1,depth:0};const r=await req('nomic/answer',query,eng);assert.equal(r.citations[0].id,docs[0].id);assert.equal(r.citations[0].quote,'road engine');assert.match(r.citationStatus,/entailment not verified/)
 mode='bad_cite';await req('nomic/answer',query,eng,502);mode='bad_quote';await req('nomic/answer',query,eng,502);mode=''
})
test('Governed agent performs local GraphRAG handoff, requires per-run consent, persists receipt',async()=>{
 const config={toolGrants:['grounded','synthesis'],maxCalls:2,timeoutMs:20000,nodes:[{id:'answer',tool:'grounded',args:{confirm:true,indexId:refreshed.id,query:'car',topK:1,depth:0},dependsOn:[]},{id:'report',tool:'synthesis',args:{},dependsOn:['answer']}]}
 await req('agents',{name:'Foreign index',config},b,404);const d=await req('agents',{name:'Grounded research',config},eng,201);await req('agents/'+d.id+'/publish',{},a,200)
 await req('agents/'+d.id+'/run',{requestId:randomUUID(),input:{}},eng,403)
 const j=await req('agents/'+d.id+'/run',{requestId:randomUUID(),input:{localInferenceConsent:true}},eng,202);assert.equal(await workAgentOnce(s),true)
 const r=await req('agent-runs/'+j.id,undefined,eng);assert.equal(r.status,'completed',JSON.stringify(r));assert.equal(r.steps[0].result.citations[0].id,docs[0].id);assert.equal(r.report.final.dependencies[0].output.answer,r.steps[0].result.answer);await req('agent-runs/'+j.id,undefined,b,404)
})

test('Grounded agent cancellation interrupts in-flight local request and discards late output',async()=>{
 const config={toolGrants:['grounded'],maxCalls:1,timeoutMs:20000,nodes:[{id:'answer',tool:'grounded',args:{confirm:true,indexId:refreshed.id,query:'car',topK:1,depth:0},dependsOn:[]}]}
 const d=await req('agents',{name:'Cancellation research',config},eng,201);await req('agents/'+d.id+'/publish',{},a)
 const j=await req('agents/'+d.id+'/run',{requestId:randomUUID(),input:{localInferenceConsent:true}},eng,202)
 mode='slow';const count=calls.filter(c=>c.path==='/api/generate').length,work=workAgentOnce(s);for(let i=0;i<40&&calls.filter(c=>c.path==='/api/generate').length===count;i++)await new Promise(r=>setTimeout(r,10))
 assert.ok(calls.filter(c=>c.path==='/api/generate').length>count);await req('agent-runs/'+j.id+'/cancel',{},eng);await work;mode=''
 const r=await req('agent-runs/'+j.id,undefined,eng);assert.equal(r.status,'cancelled');assert.equal(r.steps.length,0);assert.equal(r.report,null)
})

async function isolatedBudgetTenant(tenant){
 const password='Additional synthetic agent budget fixture password';createUser(s,{tenant,username:'manager',password,role:'manager'});const token=(await req('login',{tenant,username:'manager',password})).token
 await req('knowledge/documents',{title:'automobile',text:'road engine driver vehicle',license:'CC0',source:'synthetic fixture',authorized:true},token,201)
 const idx=await req('nomic/indexes',{confirm:true},token,201);return {token,indexId:idx.id}
}
test('TITAN-0090 actual local model token budget reservations cap two grounded calls, exhaustion denies next dispatch',async()=>{
 const {token,indexId}=await isolatedBudgetTenant('gamma');const config={toolGrants:['grounded'],maxCalls:2,maxGeneratedTokens:16,timeoutMs:20000,nodes:[{id:'first',tool:'grounded',args:{confirm:true,indexId,query:'car',topK:1,depth:0,maxTokens:8},dependsOn:[]},{id:'second',tool:'grounded',args:{confirm:true,indexId,query:'car',topK:1,depth:0,maxTokens:8},dependsOn:['first']}]}
 await req('agents',{name:'Bad budget',config:{...config,maxGeneratedTokens:0}},token,400)
 const make=async(c)=>{const d=await req('agents',{name:'Token budget',config:c},token,201);await req('agents/'+d.id+'/publish',{},token);return req('agents/'+d.id+'/run',{requestId:randomUUID(),input:{localInferenceConsent:true}},token,202)}
 let j=await make(config),before=calls.filter(c=>c.path==='/api/generate').length;await workAgentOnce(s);let r=await req('agent-runs/'+j.id,undefined,token);assert.equal(r.status,'completed',JSON.stringify(r));assert.equal(r.steps.reduce((n,x)=>n+x.result.generated.generatedTokens,0),16);assert.deepEqual(calls.filter(c=>c.path==='/api/generate').slice(before).map(c=>c.body.options.num_predict),[8,8])
 j=await make({...config,maxGeneratedTokens:8});before=calls.filter(c=>c.path==='/api/generate').length;await workAgentOnce(s);r=await req('agent-runs/'+j.id,undefined,token);assert.equal(r.error,'agent_token_quota');assert.equal(calls.filter(c=>c.path==='/api/generate').length-before,1)
 console.log(JSON.stringify({capabilityId:'TITAN-0090',output:{reservedCap:16,observedGeneratedTokens:16,exhaustedSecondDispatchDenied:true,scope:'Actual local HTTP contract fixture; conservative persistent output-token reservation, not provider billing or prompt-token quota.'}}))
})
test('TITAN-0089 actual in-flight grounded agent deadline prevents late step commit',async()=>{
 const {token,indexId}=await isolatedBudgetTenant('delta');const config={toolGrants:['grounded'],maxCalls:1,timeoutMs:200,nodes:[{id:'answer',tool:'grounded',args:{confirm:true,indexId,query:'car',topK:1,depth:0},dependsOn:[]}]}
 const d=await req('agents',{name:'Timeout research',config},token,201);await req('agents/'+d.id+'/publish',{},token)
 const j=await req('agents/'+d.id+'/run',{requestId:randomUUID(),input:{localInferenceConsent:true}},token,202)
 mode='slow';try{await workAgentOnce(s)}finally{mode=''}
 const r=await req('agent-runs/'+j.id,undefined,token);assert.equal(r.status,'failed');assert.equal(r.error,'agent_timeout');assert.equal(r.steps.length,0)
 console.log(JSON.stringify({capabilityId:'TITAN-0089',output:{timeoutMs:200,error:r.error,lateStepCommitted:false,scope:'Bounded local HTTP fixture, not independent provider latency.'}}))
})

let finalMediaToken,finalVision,finalSpeech
async function finalMediaUser(){
 if(finalMediaToken)return finalMediaToken
 createUser(s,{tenant:'media-final',username:'engineer',password:'Media final synthetic password',role:'engineer'})
 finalMediaToken=(await req('login',{tenant:'media-final',username:'engineer',password:'Media final synthetic password'})).token
 return finalMediaToken
}
const cap=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
test('TITAN-0154 actual vision request validates normalized frame and rejects unconfirmed frame before local HTTP peer',async()=>{
 const token=await finalMediaUser(),start=calls.length
 await req('live/vision',{...frame(),confirm:false},token,403);assert.equal(calls.length,start)
 finalVision=await req('live/vision',frame(),token)
 assert.equal(finalVision.text,'fixture vision reply');assert.equal(finalVision.model,names.vision)
 const p=calls.findLast(c=>c.path==='/api/generate')
 assert.equal(finalVision.frameDigest,hash(Buffer.from(p.body.images[0],'base64')))
 cap('0154',{frameDigest:finalVision.frameDigest,resultDigest:finalVision.outputDigest,consentDenied:true,scope:'Real JPEG decode and loopback protocol fixture, not independent vision model accuracy.'})
})
test('TITAN-0157 multimodal evidence receipt verifies current frame and output digest, denies other actor and tenant',async()=>{
 const token=await finalMediaUser(),r=await req('live/trace?id='+finalVision.traceId,undefined,token)
 assert.equal(r.traceDigest,finalVision.traceDigest);assert.equal(r.trace.frameDigest,finalVision.frameDigest);assert.equal(r.trace.outputDigest,hash(Buffer.from(finalVision.text)))
 await req('live/trace?id='+finalVision.traceId,undefined,a,404)
 createUser(s,{tenant:'media-final',username:'another',password:'Other synthetic media password',role:'manager'})
 const other=(await req('login',{tenant:'media-final',username:'another',password:'Other synthetic media password'})).token
 await req('live/trace?id='+finalVision.traceId,undefined,other,404)
 cap('0157',{traceDigest:r.traceDigest,frameDigest:r.trace.frameDigest,crossActorAndTenantDenied:true})
})
test('TITAN-0159 measured frame decode and total vision latency are distinct and nonnegative',async()=>{
 const r=await req('live/trace?id='+finalVision.traceId,undefined,await finalMediaUser())
 const t=r.trace;assert.ok(t.decodeMs>0&&t.providerMs>=0&&t.totalLatencyMs>=t.decodeMs+t.providerMs)
 await req('live/trace?id=bad',undefined,finalMediaToken,400)
 cap('0159',{decodeMs:t.decodeMs,providerMs:t.providerMs,totalMs:t.totalLatencyMs,invalidIdDenied:true})
})
test('TITAN-0778 actual local HTTP identity, generation and revalidation timing phases reconcile',async()=>{
 const r=await req('live/trace?id='+finalVision.traceId,undefined,await finalMediaUser()),p=r.trace.phasesMs
 assert.ok(Object.values(p).every(x=>Number.isFinite(x)&&x>=0))
 assert.ok(Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-r.trace.providerMs)<.001)
 await req('live/trace?id='+finalVision.traceId,undefined,employee,403)
 cap('0778',{phasesMs:p,providerMs:r.trace.providerMs,employeeDenied:403,scope:'Measured network contract fixture, not actual model compute or distributed tracing.'})
})
test('TITAN-0144 single completed speech response finalized only after valid HTTP transcription, malformed audio denied',async()=>{
 const token=await finalMediaUser(),audio=wav().toString('base64')
 await req('live/transcribe',{confirm:true,language:'ht',audio:'xxxx'},token,400)
 finalSpeech=await req('live/transcribe',{confirm:true,language:'ht',audio},token)
 assert.equal(finalSpeech.final,true);assert.equal(finalSpeech.text,'fixture transcript')
 assert.equal(finalSpeech.outputDigest,hash(Buffer.from(finalSpeech.text)))
 cap('0144',{final:true,outputDigest:finalSpeech.outputDigest,invalidAudioDenied:true,scope:'Final turn-based provider text; not streaming ASR.'})
})
test('TITAN-0160 speech latency receipt records actual provider roundtrip distinct from audio length',async()=>{
 const r=await req('live/trace?id='+finalSpeech.traceId,undefined,await finalMediaUser())
 assert.equal(r.trace.providerMs,finalSpeech.latencyMs);assert.equal(r.trace.durationMs,500);assert.ok(r.trace.providerMs>0)
 await req('live/trace?id='+finalSpeech.traceId,undefined,a,404)
 cap('0160',{providerMs:r.trace.providerMs,audioDurationMs:r.trace.durationMs,foreignDenied:true})
})
test('TITAN-0210 verify scoped nonretention property: stored media trace excludes raw audio, frame, prompt, and output text',async()=>{
 const {read}=await import('../src/enterprise-records.mjs')
 for(const r of [finalVision,finalSpeech]){
  const row=read(s,'media-final','media_trace',r.traceId),text=JSON.stringify(row.data)
  assert.equal(row.data.trace.mediaPersisted,false);assert.ok(!text.includes('fixture vision reply')&&!text.includes('fixture transcript')&&!text.includes('Describe shapes'))
  assert.ok(!text.includes(image.toString('base64'))&&!text.includes(wav().toString('base64')))
  assert.ok(!Object.hasOwn(row.data.trace,'text')&&!Object.hasOwn(row.data.trace,'image')&&!Object.hasOwn(row.data.trace,'audio'))
 }
 cap('0210',{rawContentExcluded:true,scope:'Only TITAN trace record nonretention property; peer, logging, process memory and backup behavior are not certified.'})
})

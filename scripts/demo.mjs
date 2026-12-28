// Runs actual HTTP server and a separate persistent worker process in a temporary isolated database.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {fixture} from '../src/fixture.mjs'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'titan-demo-')),db=join(dir,'demo.sqlite'),key=randomBytes(32).toString('hex'),pw=randomBytes(20).toString('hex'),port=0
const s=openStore(db,key);createUser(s,{tenant:'demo',username:'manager',password:pw});s.close()
const env={...process.env,TITAN_DB:db,TITAN_KEY:key,TITAN_HOST:'127.0.0.1',PORT:String(port),TITAN_INLINE_WORKER:'0'}
const server=spawn(process.execPath,['src/server.mjs'],{env,stdio:['ignore','pipe','pipe']}),worker=spawn(process.execPath,['src/worker.mjs'],{env,stdio:['ignore','pipe','pipe']})
const events=[],started=Date.now()
let token
const wait=ms=>new Promise(r=>setTimeout(r,ms))
try{
 const base=await new Promise((resolve,reject)=>{let text='';const t=setTimeout(()=>reject(Error('startup timeout')),5000);server.stdout.on('data',d=>{text+=d;const m=text.match(/TITAN listening on (\d+)/);if(m){clearTimeout(t);resolve('http://127.0.0.1:'+m[1])}});server.once('exit',()=>{clearTimeout(t);reject(Error('server exited'))})})
 const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value}
 const record=(stage,details)=>events.push({stage,elapsedMs:Date.now()-started,...details})
 record('local HTTP startup',await api('/health'));token=(await api('/api/login',{tenant:'demo',username:'manager',password:pw})).token
 const q=await api('/api/models',{name:'TITAN synthetic flagship',input:fixture()});record('dataset + architecture queued',q)
 const poll=async id=>{for(let i=0;i<100;i++){const j=await api('/api/jobs/'+id);if(j.status==='completed')return j;if(['failed','cancelled'].includes(j.status))throw Error(JSON.stringify(j));await wait(100)}throw Error('job timeout')}
 await poll(q.jobId);const m=await api('/api/models/'+q.modelId);const model=m.result
 record('actual training + holdout + quantization',{artifactSha256:model.artifactSha256,checkpoint:model.manifest.checkpoint,metrics:model.manifest.results})
 await api('/api/models/'+q.modelId+'/review',{});await api('/api/models/'+q.modelId+'/publish',{});record('reviewed model publication',{modelId:q.modelId})
 record('deployed HTTP inference',await api('/api/models/'+q.modelId+'/predict',{features:[1,.1]}))
 const mission=await api('/api/models/'+q.modelId+'/mission',{features:[1,.1],requestId:randomUUID()})
 const done=await poll(mission.jobId);record('persistent multi-agent execution',{jobId:mission.jobId,steps:done.steps,report:done.result,review:done.review})
 record('manager internal transaction',await api('/api/reviews/'+done.review.id+'/approve',{}))
 record('audit events',{events:(await api('/api/audit')).map(x=>x.event)})
 mkdirSync('evidence',{recursive:true})
 writeFileSync('evidence/trained-synthetic-model.json',JSON.stringify(model,null,2)+'\n')
 writeFileSync('evidence/flagship-run.json',JSON.stringify({scope:'Local two-process HTTP execution, synthetic dataset; no external or production validation',events,totalElapsedMs:Date.now()-started},null,2)+'\n')
 console.log(JSON.stringify({stages:events.map(e=>e.stage),holdoutAccuracy:model.manifest.results.holdout.accuracy,baselineAccuracy:model.manifest.results.baselineAccuracy,quantizedAccuracy:model.manifest.results.quantizedHoldout.accuracy,totalElapsedMs:Date.now()-started},null,2))
}finally{server.kill();worker.kill();await Promise.all([once(server,'exit').catch(()=>{}),once(worker,'exit').catch(()=>{})]);rmSync(dir,{recursive:true,force:true})}

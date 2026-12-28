import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {openStore,createUser} from '../src/store.mjs'
const dir=mkdtempSync(join(tmpdir(),'titan-v21-demo-')),key=randomBytes(32).toString('hex'),password=randomBytes(20).toString('hex'),db=join(dir,'titan.sqlite')
const store=openStore(db,key);createUser(store,{tenant:'demo',username:'manager',password});store.close()
const env={...process.env,TITAN_DB:db,TITAN_KEY:key,TITAN_HOST:'127.0.0.1',PORT:'0',TITAN_INLINE_WORKER:'0'}
const server=spawn(process.execPath,['src/server.mjs'],{env,stdio:['ignore','pipe','pipe']}),worker=spawn(process.execPath,['src/worker.mjs'],{env,stdio:['ignore','pipe','pipe']})
const wait=ms=>new Promise(r=>setTimeout(r,ms)),start=Date.now(),events=[]
function record(stage,value){events.push({stage,elapsedMs:Date.now()-start,value})}
mkdirSync('evidence/v21',{recursive:true});let token
try{
 const base=await new Promise((resolve,reject)=>{let text='';const t=setTimeout(()=>reject(Error('server startup timeout')),5000);server.stdout.on('data',b=>{text+=b;const m=text.match(/TITAN listening on (\d+)/);if(m){clearTimeout(t);resolve('http://127.0.0.1:'+m[1])}});server.once('exit',()=>{clearTimeout(t);reject(Error('server exited'))})})
 const api=async(path,body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.ok(r.ok,JSON.stringify(result).slice(0,200));return result}
 const poll=async id=>{for(let i=0;i<180;i++){const j=await api('/api/jobs/'+id);if(j.status==='completed')return j;if(['failed','cancelled'].includes(j.status))throw Error(JSON.stringify(j));await wait(100)}throw Error('job timeout')}
 record('HTTP startup',await api('/health'));token=(await api('/api/login',{tenant:'demo',username:'manager',password})).token
 const config=await api('/api/fixture?kind=iris'),dataset=await api('/api/datasets',{name:'Licensed Iris',config})
 const q=await api('/api/models',{name:'TITAN original Iris',input:config}),job=await poll(q.jobId),model=await api('/api/models/'+q.modelId)
 record('dataset and architecture',{dataset,architecture:config.architecture});record('training and holdout',{job,manifest:model.result.manifest})
 writeFileSync('evidence/v21/iris-model.json',JSON.stringify(model.result,null,2)+'\n')
 await api('/api/models/'+q.modelId+'/review',{});record('published original',await api('/api/models/'+q.modelId+'/publish',{}))
 const input=config.dataset.holdout[0].x;record('quantized inference',await api('/api/models/'+q.modelId+'/predict',{features:input,quantized:true}))
 const mission=await api('/api/models/'+q.modelId+'/mission',{features:input,requestId:randomUUID()}),done=await poll(mission.jobId);record('multi-agent local mission',done);record('authorized internal review',await api('/api/reviews/'+done.review.id+'/approve',{}))
 const state=await api('/api/twin'),scenario={baseRevision:state.revision,units:20,priceCents:2500,restock:10,unitCostCents:500,staffHours:4,wageCents:2000}
 const preview=await api('/api/twin/scenario',scenario);assert.equal(preview.profitCents,37000);record('independent integer arithmetic check',{previewProfit:preview.profitCents,reference:20*2500-10*500-4*2000,scope:'Arithmetic reference in demonstration, not independent evaluation organization'})
 const proposal=await api('/api/twin/scenario',{...scenario,submit:true});record('approved synthetic state transition',await api('/api/twin/proposals/'+proposal.id+'/approve',{}));record('recorded business state',await api('/api/twin'));record('audit integrity',await api('/api/audit/verify'))
 record('command-center metrics',await api('/api/overview'));record('recorded timeline',await api('/api/timeline'))
 writeFileSync('evidence/v21/flagship-run.json',JSON.stringify({scope:'Local HTTP + separate worker process; non-synthetic Iris classification; separate synthetic business scenario, not model-driven; internal mission only',events,totalElapsedMs:Date.now()-start},null,2)+'\n')
 console.log(JSON.stringify({stages:events.map(e=>e.stage),totalElapsedMs:Date.now()-start},null,2))
}finally{
 const finish=p=>p.exitCode===null?new Promise(r=>{p.once('exit',r);p.kill()}):Promise.resolve()
 await Promise.all([finish(server),finish(worker)]);rmSync(dir,{recursive:true,force:true})
}

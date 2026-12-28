// Executed within network-isolated disposable local container, no external calls.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base='http://127.0.0.1:8080/api/',password=process.env.TITAN_ROLLOVER_PASSWORD
assert.ok(password&&process.env.TITAN_ROLLOVER_MODE)
const call=async(path,body,token,expected=200)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,expected);return r.json()}
const token=(await call('login',{tenant:'rollover',username:'manager',password})).token
let model
if(process.env.TITAN_ROLLOVER_MODE==='seed'){
 const input=await call('fixture?kind=dense',undefined,token)
 const q=await call('models',{name:'Rollback acceptance model',input},token,202)
 for(let i=0;i<120;i++){const j=await call('jobs/'+q.jobId,undefined,token);if(j.status==='completed')break;assert.ok(['queued','running'].includes(j.status));await new Promise(r=>setTimeout(r,250))}
 assert.equal((await call('jobs/'+q.jobId,undefined,token)).status,'completed')
 await call('models/'+q.modelId+'/review',{},token);await call('models/'+q.modelId+'/publish',{},token)
 model=q.modelId
}else{
 const candidates=(await call('models',undefined,token)).filter(m=>m.name==='Rollback acceptance model'&&m.status==='published')
 assert.equal(candidates.length,1);model=candidates[0].id
}
const r=await call('models/'+model+'/predict',{features:[2,.1]},token)
assert.equal(r.class,1)
const audit=await call('audit/verify',undefined,token);assert.equal(audit.invalid,0)
const info=await call('models/'+model,undefined,token)
console.log(JSON.stringify({phase:process.env.TITAN_ROLLOVER_MODE,artifact:info.result.artifactSha256,classification:r.class,auditInvalid:audit.invalid}))

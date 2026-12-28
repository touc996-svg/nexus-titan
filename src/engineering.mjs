import {providerStatus} from './providers.mjs'
import {performance} from 'node:perf_hooks'
import {sha,uuid} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {validateAny,predictAny} from './advanced-model.mjs'
import {modelResult} from './runtime.mjs'
export function saveDataset(s,u,{name,config,previous=null}){
 requireAccess(typeof name==='string'&&name.trim().length>0&&name.length<=100,'dataset_name')
 requireAccess(config?.engine==='titan.numpy.v2','advanced_dataset_required')
 validateAny(config)
 const id=uuid(),digest=sha(config.dataset)
 return s.tx(()=>{const parent=previous?s.get('SELECT * FROM dataset_versions WHERE tenant=? AND id=?',u.tenant,previous):null
  requireAccess(!previous||parent,'dataset_parent_missing',404)
  requireAccess(s.get('SELECT count(*) n FROM dataset_versions WHERE tenant=?',u.tenant).n<100,'dataset_quota',429)
  s.run('INSERT INTO dataset_versions VALUES(?,?,?,?,?,?,?,?,?)',id,u.tenant,name.trim(),previous,parent?parent.revision+1:1,u.id,s.seal(u.tenant+':'+id+':dataset',config),digest,Date.now())
  s.audit(u.tenant,u.id,'dataset.version_saved',id);return {id,digest,revision:parent?parent.revision+1:1}})
}
export function readDataset(s,u,id){
 const d=s.get('SELECT * FROM dataset_versions WHERE tenant=? AND id=?',u.tenant,id);requireAccess(d,'not_found',404)
 const config=s.open(u.tenant+':'+id+':dataset',d.data_box);requireAccess(sha(config.dataset)===d.digest,'dataset_integrity',409)
 return {id,name:d.name,revision:d.revision,digest:d.digest,config}
}
export function measuredPredict(s,u,row,input,quantized=false){
 requireAccess(row?.tenant===u.tenant&&row.status==='published','published_model_required',409)
 const start=performance.now();let success=0
 try{const result=predictAny(modelResult(s,row),input,quantized);success=1;s.audit(u.tenant,u.id,'model.predicted',row.id);return result}
 finally{s.run('INSERT INTO inference_events VALUES(?,?,?,?,?,?,?,?,?)',uuid(),u.tenant,row.id,u.id,'local',performance.now()-start,success,0,Date.now())}
}
export function gatewayInfer(s,u,body){
 requireAccess(body&&['mlp','cnn','transformer','dense','logistic','random-forest'].includes(body.kind)&&['quality','latency'].includes(body.preference),'gateway_input')
 requireAccess(body.privacy==='local-only'&&body.maxCost===0,'external_compute_not_authorized',403)
 const rows=s.all("SELECT * FROM models WHERE tenant=? AND status='published' ORDER BY created DESC,id LIMIT 100",u.tenant)
 const compatible=[]
 for(const row of rows){const m=modelResult(s,row),kind=m.artifact.architecture.kind||'dense';if(kind!==body.kind)continue
  // Only compare measured quality on the same fingerprint, never unrelated datasets.
  if(body.datasetFingerprint&&m.manifest.datasetFingerprint!==body.datasetFingerprint)continue
  const stat=s.get('SELECT avg(latency_ms) latency,count(*) n FROM inference_events WHERE tenant=? AND model_id=? AND success=1',u.tenant,row.id)
  const metric=kind==='transformer'? -m.manifest.results.holdout.loss:m.manifest.results.holdout.accuracy
  compatible.push({row,kind,datasetFingerprint:m.manifest.datasetFingerprint,quality:metric,latencyMs:stat.latency??null,samples:stat.n})
 }
 requireAccess(compatible.length,'no_compatible_published_model',409)
 const fingerprints=new Set(compatible.map(x=>x.datasetFingerprint))
 requireAccess(body.preference!=='quality'||fingerprints.size===1,'incomparable_evaluation_datasets',409)
 if(body.preference==='latency')requireAccess(compatible.some(x=>x.samples>0),'latency_not_measured',409)
 const ranked=compatible.filter(x=>body.preference!=='latency'||x.samples>0).sort((a,b)=>body.preference==='quality'?b.quality-a.quality:a.latencyMs-b.latencyMs)
 const winner=ranked[0],result=measuredPredict(s,u,winner.row,body.input,body.quantized===true)
 return {modelId:winner.row.id,result,routing:{preference:body.preference,privacy:'local-only',externalCost:0,candidates:ranked.map(({row,quality,latencyMs,samples,datasetFingerprint})=>({id:row.id,quality,latencyMs,samples,datasetFingerprint})),scope:'Published, matching task family. Quality comparable only on exact dataset fingerprint. Latency is historical mean of successful measured calls.'}}
}
export function overview(s,u,registry){
 const counts=(table,field)=>s.all('SELECT '+field+' state,count(*) n FROM '+table+' WHERE tenant=? GROUP BY '+field,u.tenant)
 const models=counts('models','status'),jobs=counts('jobs','status'),reviews=counts('review_tasks','status')
 const inference=s.get('SELECT count(*) calls,sum(success) succeeded,avg(CASE WHEN success=1 THEN latency_ms END) avgLatencyMs,coalesce(sum(external_cost),0) externalCost FROM inference_events WHERE tenant=?',u.tenant)
 const providers=providerStatus(),agentRuns=counts('agent_runs','status'),semanticIndexes=s.get('SELECT count(*) n FROM semantic_indexes WHERE tenant=?',u.tenant).n
 const recent=s.get('SELECT count(*) n FROM inference_events WHERE tenant=? AND created>=?',u.tenant,Date.now()-60000).n
 return {recordedAt:Date.now(),models,jobs,reviews,agentRuns,semanticIndexes,inference:{...inference,succeeded:inference.succeeded||0,lastMinuteCalls:recent},health:{database:'responding',backend:s.backend||'sqlite',schema:5,worker:'not independently monitored',externalProviders:providers.gemini.configured?'Gemini configured; live health not tested':'Gemini disabled',ollama:providers.ollama.configured?'Configured; live health not tested':'Disabled'},capabilities:{total:registry.length,localEvidence:registry.filter(x=>x.status==='local_evidence').length,individualLocalAcceptance:registry.filter(x=>x.status==='local_acceptance').length,releaseValidated:0},limitations:'Tenant-scoped persisted counts and observed inference calls. Worker heartbeat and actual infrastructure resource telemetry are not implemented.'}
}

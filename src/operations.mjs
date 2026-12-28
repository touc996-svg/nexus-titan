import {availableParallelism,arch,platform,totalmem,freemem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {modelResult} from './runtime.mjs'
import {measuredPredict} from './engineering.mjs'

export function portableExport(s,u,row,body){
 requireAccess(u.role==='manager'&&body.confirm===true,'model_export_confirmation',403)
 requireAccess(row.tenant===u.tenant&&['draft','reviewed','published'].includes(row.status),'model_export_state',409)
 const r=modelResult(s,row)
 const portable={artifact:r.artifact,artifactSha256:r.artifactSha256}
 s.audit(u.tenant,u.id,'model.artifact_exported',row.id)
 return portable
}
export function pinnedPredict(s,u,row,input,digest,quantized=false){
 requireAccess(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest),'expected_digest_required')
 requireAccess(row.digest===digest,'model_version_mismatch',409)
 return {...measuredPredict(s,u,row,input,quantized),modelId:row.id,revision:row.revision}
}
export function throughputProbe(s,u,row,body){
 requireAccess(body.confirm===true,'probe_confirmation',403)
 requireAccess(Array.isArray(body.inputs)&&body.inputs.length>=1&&body.inputs.length<=16,'probe_input_limit')
 requireAccess(row.status==='published','published_model_required',409)
 const start=performance.now(),results=[]
 for(const input of body.inputs){
  try{const r=measuredPredict(s,u,row,input,body.quantized===true);results.push({ok:true,latencyMs:r.totalLatencyMs??r.latencyMs,artifactSha256:r.artifactSha256})}
  catch(e){if(!e.status||e.status>=500)throw e;results.push({ok:false,error:e.message})}
 }
 const elapsedMs=performance.now()-start,succeeded=results.filter(r=>r.ok).length
 const summary={modelId:row.id,attempted:results.length,succeeded,failed:results.length-succeeded,elapsedMs,successfulCallsPerSecond:elapsedMs>0?succeeded*1000/elapsedMs:null,results,scope:'Sequential local calls including audit and metering overhead; not concurrent load or production capacity.'}
 s.audit(u.tenant,u.id,'model.throughput_probe',sha(summary))
 return summary
}
export function operations(s,u,minutes=60,target=99){
 requireAccess(Number.isInteger(minutes)&&minutes>=1&&minutes<=1440&&Number.isFinite(target)&&target>=90&&target<=100,'operations_window')
 const since=Date.now()-minutes*60000,tenant=u.tenant
 const inf=s.get(`SELECT count(*) calls,coalesce(sum(success),0) succeeded,
 coalesce(sum(CASE WHEN latency_ms<10 THEN 1 ELSE 0 END),0) b0,
 coalesce(sum(CASE WHEN latency_ms>=10 AND latency_ms<50 THEN 1 ELSE 0 END),0) b1,
 coalesce(sum(CASE WHEN latency_ms>=50 AND latency_ms<250 THEN 1 ELSE 0 END),0) b2,
 coalesce(sum(CASE WHEN latency_ms>=250 AND latency_ms<1000 THEN 1 ELSE 0 END),0) b3,
 coalesce(sum(CASE WHEN latency_ms>=1000 THEN 1 ELSE 0 END),0) b4
 FROM inference_events WHERE tenant=? AND created>=?`,tenant,since)
 const calls=Number(inf.calls),succeeded=Number(inf.succeeded),failed=calls-succeeded,allowedFailures=calls*(1-target/100)
 const jobs=s.get("SELECT count(*) completed,avg(updated-created) elapsed FROM jobs WHERE tenant=? AND updated>=? AND status='completed'",tenant,since)
 const mission=s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND updated>=? AND kind='mission' AND status='completed'",tenant,since)
 const reviews=s.get("SELECT count(*) n FROM review_tasks WHERE tenant=? AND created>=?",tenant,since)
 const reviewedMissions=s.get("SELECT count(*) n FROM jobs j WHERE j.tenant=? AND j.updated>=? AND j.kind='mission' AND j.status='completed' AND EXISTS(SELECT 1 FROM review_tasks r WHERE r.tenant=j.tenant AND r.job_id=j.id)",tenant,since)
 const actual={recordedAt:Date.now(),windowMinutes:minutes,inference:{calls,succeeded,failed,errorRate:calls?failed/calls:null,latencyHistogram:[{range:'<10 ms',count:Number(inf.b0)},{range:'10–<50 ms',count:Number(inf.b1)},{range:'50–<250 ms',count:Number(inf.b2)},{range:'250–<1000 ms',count:Number(inf.b3)},{range:'1000+ ms',count:Number(inf.b4)}],slo:{targetSuccessPercent:target,allowedFailures,observedFailures:failed,remainingFailureBudget:calls?allowedFailures-failed:null,met:calls?100*succeeded/calls>=target:null}},jobs:{completed:Number(jobs.completed),meanCompletionMs:jobs.elapsed===null?null:Number(jobs.elapsed),completedMissions:Number(mission.n),reviewTasksCreated:Number(reviews.n),reviewRequiredRate:Number(mission.n)?Number(reviewedMissions.n)/Number(mission.n):null},dependencies:{database:s.get('SELECT 1 AS ok')?.ok===1?'query passed':'query failed',backend:s.backend||'sqlite',worker:'not independently monitored',providers:'not probed'},scope:'Tenant-scoped stored inference events and completed jobs; job duration includes queue time. SLO is an operator-selected target, not an SLA. No simulated telemetry.'}
 if(u.role==='manager')actual.host={platform:platform(),architecture:arch(),availableParallelism:availableParallelism(),totalMemoryBytes:totalmem(),freeMemoryBytes:freemem(),processRssBytes:process.memoryUsage.rss(),processCpuMicroseconds:process.cpuUsage(),processUptimeSeconds:process.uptime(),scope:'Shared process/host snapshot, not tenant resource attribution; CPU counters cumulative. No GPU or external peer probe.'}
 return actual
}

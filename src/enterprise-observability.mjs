import {randomUUID} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {put,list,remove} from './enterprise-records.mjs'
import {requireAccess} from './errors.mjs'
const buckets=[.005,.01,.025,.05,.1,.25,.5,1,2.5,5,10]
export function httpTelemetry(){
 const states=new Map()
 function observe(tenant,status,seconds){
  if(!tenant||!Number.isFinite(seconds)||seconds<0)return
  if(!states.has(tenant)){if(states.size>=1000)return;states.set(tenant,{started:Date.now(),count:0,sum:0,buckets:buckets.map(()=>0),statuses:{}})}
  const v=states.get(tenant);v.count++;v.sum+=seconds
  buckets.forEach((b,i)=>{if(seconds<=b)v.buckets[i]++})
  const code=String(Math.floor(status/100))+'xx';v.statuses[code]=(v.statuses[code]||0)+1
 }
 function snapshot(tenant){const v=states.get(tenant)||{started:null,count:0,sum:0,buckets:buckets.map(()=>0),statuses:{}};return {...structuredClone(v),bounds:buckets,scope:'Authenticated tenant HTTP responses in this process since first observation; excludes unauthenticated requests and other processes.'}}
 function prometheus(tenant){
  const v=snapshot(tenant)
  return ['# TYPE titan_http_requests_total counter',...Object.entries(v.statuses).map(([k,n])=>'titan_http_requests_total{status_class="'+k+'"} '+n),'# TYPE titan_http_request_duration_seconds histogram',...buckets.map((b,i)=>'titan_http_request_duration_seconds_bucket{le="'+b+'"} '+v.buckets[i]),'titan_http_request_duration_seconds_bucket{le="+Inf"} '+v.count,'titan_http_request_duration_seconds_sum '+v.sum,'titan_http_request_duration_seconds_count '+v.count].join('\n')+'\n'
 }
 return {observe,snapshot,prometheus}
}
export function workerHeartbeat(s,id,phase,now=Date.now()){
 if(!s.enterpriseV5)return
 requireAccess(['working','idle','stopped','error'].includes(phase),'worker_phase')
 for(const {id:t} of s.all('SELECT id FROM tenants'))s.tx(()=>{
  const rows=list(s,t,'worker',100)
  for(const r of rows)if(r.updated<now-86400000)remove(s,t,'worker',r.id)
  if(rows.length>=100&&!rows.some(r=>r.id===id))return
  put(s,t,'worker',id,{phase,processId:process.pid,backend:s.backend||'sqlite'},now)
 })
}
export function workerSnapshot(s,u,now=Date.now()){
 return list(s,u.tenant,'worker',100).map(r=>({id:r.id,phase:r.data.phase,lastSeen:r.updated,ageSeconds:Math.max(0,(now-r.updated)/1000),scope:'Last completed worker loop observation; not CPU utilization',status:r.data.phase==='stopped'?'stopped':now-r.updated>90000?'stale':r.data.phase}))
}
export function workerLoop(s){
 const id=randomUUID()
 let last=0
 return {beat(phase,force=false){const now=Date.now();if(force||now-last>=5000){workerHeartbeat(s,id,phase,now);last=now}},stop(){workerHeartbeat(s,id,'stopped')}}
}

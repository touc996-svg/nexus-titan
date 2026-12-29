import {renderDemoGuard} from './render-demo.mjs'
import {Worker,MessageChannel,receiveMessageOnPort} from 'node:worker_threads'
import {isAbsolute} from 'node:path'
import {readFileSync,statSync} from 'node:fs'
import {X509Certificate} from 'node:crypto'
import {storePrimitives,sentinelHistory,sha} from './store-crypto.mjs'
import {NEON_STAGING,neonStageGuard} from './neon-staging-config.mjs'
import {requireAccess} from './errors.mjs'
export function pgConfig(env=process.env){
 const config={host:env.TITAN_PG_HOST,port:Number(env.TITAN_PG_PORT||5432),database:env.TITAN_PG_DATABASE,user:env.TITAN_PG_USER,password:env.TITAN_PG_PASSWORD,tenant:env.TITAN_PG_TENANT}
 validateConfig(config)
 requireAccess(env.TITAN_PG_LOCAL_CONFIRM==='YES_DEDICATED_TITAN_DATABASE','postgres_local_confirmation_required',500)
 return config
}
// Dedicated private TLS staging only, no automatic remote discovery or production cutover.
// Use explicit DNS and the operator's approved CA; no connection-string SSL overrides.
export function pgTLSConfig(env=process.env){
 requireAccess(env.TITAN_PG_TLS_CONFIRM==='YES_PRIVATE_TLS_STAGING','postgres_tls_confirmation_required',500)
 const config={host:env.TITAN_PG_HOST,port:Number(env.TITAN_PG_PORT||5432),database:env.TITAN_PG_DATABASE,user:env.TITAN_PG_USER,password:env.TITAN_PG_PASSWORD,tenant:env.TITAN_PG_TENANT,remoteTLS:true}
 const caPath=env.TITAN_PG_CA_FILE
 requireAccess(typeof caPath==='string'&&isAbsolute(caPath),'postgres_tls_ca_required',500)
 try{
  requireAccess(statSync(caPath).isFile()&&statSync(caPath).size<1024*1024,'postgres_tls_ca_invalid',500)
  const certs=readFileSync(caPath,'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)
  requireAccess(certs?.length&&certs.every(c=>new X509Certificate(c).ca),'postgres_tls_ca_invalid',500)
  config.ca=certs.join('\n')
 }catch{throw Error('postgres_tls_ca_invalid')}
 validateConfig(config)
 return config
}
function validateConfig(config){
 if(config?.neonStaging===true){
  if(config.neonRenderDemo===true)renderDemoGuard();else neonStageGuard();requireAccess(config.remoteTLS===true&&['host','port','database','user','tenant'].every(k=>config[k]===NEON_STAGING[k]),'postgres_neon_scope_rejected',500)
 }
 if(config?.remoteTLS===true){
  requireAccess(typeof config.host==='string'&&config.host.length<=253&&/^(?=.+[a-zA-Z])(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(config.host)&&typeof config.password==='string'&&config.password.length>=12&&typeof config.ca==='string'&&config.ca.length>0,'postgres_tls_configuration_required',500)
 }else requireAccess(config&&typeof config.host==='string'&&isAbsolute(config.host),'postgres_local_unix_socket_required',500)
 requireAccess(Number.isInteger(config.port)&&config.port>=1024&&config.port<=65535&&/^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/.test(config.database||'')&&/^[a-z_][a-z0-9_]{0,62}$/.test(config.user||'')&&/^[a-z0-9-]{2,36}$/.test(config.tenant||''),'postgres_configuration_required',500)
}
export function openPostgresStore(config=pgConfig(),key=process.env.TITAN_KEY){
 validateConfig(config)
 requireAccess(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key),'TITAN_KEY must be 64 hex characters',500)
 const {port1,port2}=new MessageChannel()
 const worker=new Worker(new URL('./pg-worker.mjs',import.meta.url),{workerData:{port:port2,config},transferList:[port2]})
 let closed=false,poisoned=false
 worker.on('error',()=>{poisoned=true});worker.unref();port1.unref()
 function rpc(op,sql,args){
  if(closed||poisoned)throw Error('postgres_connection_closed')
  const state=new Int32Array(new SharedArrayBuffer(4))
  port1.postMessage({op,sql,args,state:state.buffer})
  if(Atomics.wait(state,0,0,config.neonStaging===true&&op==='init'?30000:12000)==='timed-out'){poisoned=true;worker.terminate();throw Error('postgres_operation_timeout')}
  const reply=receiveMessageOnPort(port1)?.message
  if(!reply){poisoned=true;worker.terminate();throw Error('postgres_rpc_missing')}
  if(!reply.ok)throw Error(reply.code)
  return reply.value
 }
 const get=(sql,...args)=>rpc('get',sql,args),all=(sql,...args)=>rpc('all',sql,args),run=(sql,...args)=>rpc('run',sql,args)
 let primitives=storePrimitives(key,{all,run},'PostgreSQL')
 const tx=fn=>{
  rpc('begin')
  try{const out=fn();if(out&&typeof out.then==='function')throw Error('postgres_async_transaction_callback');rpc('commit');return out}
  catch(e){try{rpc('rollback')}catch{poisoned=true;worker.terminate()}throw e}
 }
 const close=()=>{if(closed)return;try{if(!poisoned)rpc('close')}finally{closed=true;port1.close();worker.terminate()}}
 try{
  const init=rpc('init')
  try{
   const history=sentinelHistory(primitives,init.sentinel)
   const meta=init.enterpriseV5?get("SELECT body_box,digest FROM enterprise_records WHERE tenant=? AND kind='key_epoch' AND id='current'",init.tenant):null
   const epoch=meta?primitives.open(JSON.stringify(['enterprise:v1',init.tenant,'key_epoch','current']),meta.body_box):null
   if(meta)requireAccess(typeof epoch?.epoch==='string'&&sha(epoch)===meta.digest,'key_epoch_integrity',500)
   primitives=storePrimitives(key,{all,run},'PostgreSQL',epoch?.epoch??null,history)
  }catch{throw Error('wrong_key')}
  return {backend:'postgresql',enterpriseV5:init.enterpriseV5,tenant:init.tenant,role:init.role,get,all,run,tx,...primitives,health:()=>rpc('health'),close}
 }catch(e){try{close()}catch{}throw e}
}

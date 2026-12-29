import {renderProfile,renderRequest} from './render-demo.mjs'
import {serveReplyEvents} from './reply-stream.mjs'
import {ttsStatus,synthesizeLocal} from './local-tts.mjs'
import {securityIncidents,openIncident,containIncident,verifyIncident} from './security-incident.mjs'
import {gpuStatus,gpuPropose,gpuDecide,gpuClaim,gpuList} from './gpu-authorization.mjs'
import {generationStatus,generateMedia,listMedia,getMedia,deleteMedia} from './generative-media.mjs'
import {streamingStatus,streamingSpeech} from './streaming-speech.mjs'
import {generateReport,reportGet,reportDelete} from './generated-report.mjs'
import {createServer as createHttpsServer} from 'node:https'
import {privateTLS} from './private-tls.mjs'
import * as delegation from './agent-delegation.mjs'
import * as computeAdmission from './compute-admission.mjs'
import {securityCheck} from './priority-security.mjs'
import {evaluateSpeech} from './speech-evaluation.mjs'
import * as priorityEngineering from './priority-engineering.mjs'
import * as priorityOps from './priority-operations.mjs'
import {loadRegistry,scopeSummary} from './release-scope.mjs'
import {passkeyStatus,passkeyOperation} from './passkeys.mjs'
import {traceExporter} from './trace-v5.mjs'
import * as v5 from './enterprise-v5.mjs'
import {httpTelemetry,workerSnapshot,workerLoop} from './enterprise-observability.mjs'
import {ready,remove} from './enterprise-records.mjs'
import {randomUUID} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {portableExport,pinnedPredict,throughputProbe,operations} from './operations.mjs'
import {localStatus,visionAnalyze,transcribeLocal,generateLocal,mediaTrace,deleteMediaTrace} from './local-intelligence.mjs'
import {nomicList,nomicIndex,nomicSearch,groundedAnswer} from './nomic.mjs'
import {agentCatalog,agentPlan,agentCreate,agentRead,agentTransition,agentEnqueue,agentRunRead,agentCancel,workAgentOnce} from './agents.mjs'
import {semanticList,semanticTrain,semanticArtifact,semanticSearch} from './semantic.mjs'
import {resetPassword} from './recovery.mjs'
import {providerStatus,providerRouter} from './providers.mjs'
import {researchCatalog,researchRun} from './research.mjs'
import {checkAdmin} from './mfa.mjs'
import {ingest,link,search,memory,document} from './knowledge.mjs'
import {verifyChunk,knowledgeFreshness,exportDocument} from './knowledge-evidence.mjs'
import {twin,scenario,proposal,decide} from './twin.mjs'
import {integrationStatus} from './protocols.mjs'
import * as peerOps from './priority-integrations.mjs'
import {saveDataset,readDataset,measuredPredict,gatewayInfer,overview} from './engineering.mjs'
import {createServer} from 'node:http'
import {readFileSync,realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {passwordMatches,passwordHash,sha} from './store.mjs'
import {openConfiguredStore} from './configured-store.mjs'
import {ApiError,requireAccess} from './errors.mjs'
import {validateAny,inspectAttention} from './advanced-model.mjs'
import {fixture} from './fixture.mjs'
import {enqueueTraining,transitionModel,enqueueMission,inspectJob,modelResult,workOnce} from './runtime.mjs'
const registry=loadRegistry()
const dummy=passwordHash(randomBytes(20).toString('hex'))
function modelConfig(s,u,row){const x=s.open(u.tenant+':'+row.id+':model-input',row.input_box);if(x.engine==='titan.automl.v1')return {...x,architecture:row.result_box?modelResult(s,row).artifact.architecture:{kind:'automl-pending'}};if(x.engine!=='titan.optimization.v1')return x;return {...x.config,architecture:row.result_box?modelResult(s,row).artifact.architecture:x.config.architecture}}
export function titanServer(s,tls=null){
 const render=renderProfile()
 if(render)requireAccess(s.backend==='postgresql'&&s.tenant==='titan-staging'&&s.enterpriseV5===true,'render_demo_database_required',500)
 const loginAttempts=new Map(),stepAttempts=new Map(),routeProvider=providerRouter(),telemetry=httpTelemetry(),tracer=traceExporter()
 const staticPaths={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/spatial.js':['spatial.js','text/javascript; charset=utf-8'],'/webgl.js':['webgl.js','text/javascript; charset=utf-8'],'/live-context.js':['live-context.js','text/javascript; charset=utf-8'],'/voice-endpoint.js':['voice-endpoint.js','text/javascript; charset=utf-8'],'/reply-stream-client.js':['reply-stream-client.js','text/javascript; charset=utf-8']}
 const headers={'Permissions-Policy':'camera=(self), microphone=(self), display-capture=(self)','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"}
 if(render)headers['Strict-Transport-Security']='max-age=31536000'
 const bind=tls?handler=>createHttpsServer(tls,handler):createServer
 return bind(async(req,res)=>{
 const traceId=randomUUID(),started=performance.now(),span=tracer.begin(req.method);let tenant
 res.setHeader('X-Request-Id',traceId);res.setHeader('traceparent',span.header)
 res.once('finish',()=>{telemetry.observe(tenant,res.statusCode,(performance.now()-started)/1000);span.end(res.statusCode)})
 const json=(status,value)=>{res.writeHead(status,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify(value))}
 try{
 const url=new URL(req.url,'http://localhost'),path=url.pathname
 renderRequest(render,req,path)
 if(req.method==='GET'&&staticPaths[path]){const [name,mime]=staticPaths[path];res.writeHead(200,{...headers,'Content-Type':mime});return res.end(readFileSync(new URL('../public/'+name,import.meta.url)))}
 if(req.method==='GET'&&path==='/health'){if(s.backend==='postgresql'){try{requireAccess(s.health(),'postgres_unready',503)}catch{return json(503,{status:'unavailable',database:'postgresql'})}return json(200,{status:'ok',schema:5,database:'postgresql'})}try{requireAccess(s.get('SELECT 1 AS ok')?.ok===1,'sqlite_unready',503)}catch{return json(503,{status:'unavailable',database:'sqlite'})}return json(200,{status:'ok',schema:5})}
 requireAccess(path.startsWith('/api/'),'not_found',404)
 const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort()});const signal=controller.signal
 let body={}
 if(req.method==='POST'){requireAccess(req.headers['content-type']?.split(';')[0]==='application/json','json_required',415);let len=0,chunks=[];for await(const chunk of req){len+=chunk.length;requireAccess(len<=(['/api/live/vision','/api/live/transcribe'].includes(path)?720000:128000),'body_limit',413);chunks.push(chunk)}try{body=JSON.parse(Buffer.concat(chunks).toString())}catch{throw new ApiError('invalid_json')}requireAccess(body&&typeof body==='object'&&!Array.isArray(body),'invalid_body')}
 else requireAccess(req.method==='GET','method_not_allowed',405)
 if(path==='/api/recovery/reset'&&req.method==='POST'){
  const ip=req.socket.remoteAddress,now=Date.now();for(const [k,v] of loginAttempts)if(v.until<now)loginAttempts.delete(k)
  const attempt=loginAttempts.get(ip)||{n:0,until:now+60000};requireAccess(attempt.n<10&&loginAttempts.size<10000,'rate_limit',429);attempt.n++;loginAttempts.set(ip,attempt)
  return json(200,resetPassword(s,body,now))
 }
 if(path==='/api/login'&&req.method==='POST'){
  const ip=req.socket.remoteAddress,now=Date.now()
  for(const [k,v] of loginAttempts)if(v.until<now)loginAttempts.delete(k)
  const attempt=loginAttempts.get(ip)||{n:0,until:now+60000};requireAccess(attempt.n<10&&loginAttempts.size<10000,'rate_limit',429);attempt.n++;loginAttempts.set(ip,attempt)
  const u=s.get('SELECT * FROM users WHERE tenant=? AND username=? AND active=1',String(body.tenant||''),String(body.username||''))
  const match=passwordMatches(body.password,u?.password||dummy);requireAccess(match&&u,'invalid_credentials',401)
  checkAdmin(s,u,body.totp,process.env.TITAN_REQUIRE_MFA==='1'||process.env.NODE_ENV==='production',now)
  const token=randomBytes(32).toString('hex');s.run('DELETE FROM sessions WHERE expires<?',now);s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),u.id,now+3600000);s.audit(u.tenant,u.id,'session.login',u.id)
  return json(200,{token,user:{id:u.id,tenant:u.tenant,role:u.role,username:u.username}})
 }
 const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];requireAccess(token,'authentication_required',401)
 const u=s.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>? AND u.active=1',sha(token),Date.now());requireAccess(u,'authentication_required',401)
 if(u.role==='manager'&&(process.env.TITAN_REQUIRE_MFA==='1'||process.env.NODE_ENV==='production'))requireAccess(s.get('SELECT user_id FROM admin_mfa WHERE user_id=?',u.id),'admin_mfa_setup_required',403)
 tenant=u.tenant
 const engineering=()=>requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403),manager=()=>requireAccess(u.role==='manager','manager_required',403)
 if(path.startsWith('/api/v5/')){
  ready(s);engineering()
  const op=path.slice('/api/v5/'.length)
  if(req.method==='GET'){
   if(op==='security-incidents')return json(200,securityIncidents(s,u))
   if(op==='gpu-permits')return json(200,{...gpuStatus(),permits:gpuList(s,u)})
   if(op==='generation-status')return json(200,generationStatus())
   if(op==='ai-media')return json(200,listMedia(s,u))
   if(op==='ai-media/get')return json(200,getMedia(s,u,url.searchParams.get('id')))
   if(op==='passkeys'){manager();return json(200,await passkeyStatus(s,u))}
   if(op==='batches')return json(200,priorityOps.batches(s,u))
   if(op==='batch')return json(200,priorityOps.batchRead(s,u,url.searchParams.get('id')))
   if(op==='deployment-health')return json(200,priorityOps.deploymentHealth(s,u,url.searchParams.get('id')))
   if(op==='dataset-lineage')return json(200,priorityOps.datasetLineage(s,u,url.searchParams.get('id')))
   if(op==='dataset-snapshot')return json(200,priorityOps.datasetSnapshot(s,u,url.searchParams.get('id')))
   if(op==='storage')return json(200,priorityOps.storageMetric(s,u))
   if(op==='incidents')return json(200,priorityOps.incidents(s,u))
   if(op==='scope')return json(200,scopeSummary(registry))
   if(op==='compute-profile'){manager();return json(200,priorityEngineering.computeProfile(s,u))}
   if(op==='generated-report')return json(200,reportGet(s,u,url.searchParams.get('id')))
   if(op==='provenance')return json(200,priorityEngineering.provenance(s,u,url.searchParams.get('id')))
   if(op==='catalog')return json(200,v5.catalog(s,u))
   if(op==='sessions')return json(200,v5.sessions(s,u,token))
   if(op==='stepup'){let active=false;try{v5.requireStep(s,u,token);active=true}catch(e){if(!e.status)throw e}return json(200,{active})}
   if(op==='operations')return json(200,{http:telemetry.snapshot(u.tenant),workers:workerSnapshot(s,u),database:s.get('SELECT 1 AS ok').ok===1?'ready':'unavailable',backend:s.backend||'sqlite',...(u.role==='manager'?{traceExport:tracer.status()}:{})})
   if(op==='metrics'){manager();res.writeHead(200,{...headers,'Content-Type':'text/plain; version=0.0.4; charset=utf-8'});return res.end(telemetry.prometheus(u.tenant))}
   if(op==='policy')return json(200,v5.policyStatus(s,u,url.searchParams.get('id')))
   if(op==='monitor')return json(200,v5.monitor(s,u,url.searchParams.get('id')))
  }else{
   if(op==='security-incidents/open')return json(201,openIncident(s,u,token,body))
   if(op==='security-incidents/contain')return json(200,containIncident(s,u,token,body))
   if(op==='security-incidents/verify')return json(200,verifyIncident(s,u,token,body))
   if(op==='gpu-permits/propose')return json(201,gpuPropose(s,u,body))
   if(op==='gpu-permits/decide')return json(200,gpuDecide(s,u,token,body))
   if(op==='gpu-permits/claim')return json(200,gpuClaim(s,u,body))
   if(op==='ai-media/create'){manager();return json(201,await generateMedia(s,u,token,body,signal))}
   if(op==='ai-media/delete')return json(200,deleteMedia(s,u,body))
   if(op.startsWith('passkeys/')){
    manager();const now=Date.now();for(const [k,v] of stepAttempts)if(v.until<now)stepAttempts.delete(k)
    const a=stepAttempts.get(u.id)||{n:0,until:now+60000};requireAccess(a.n<5&&stepAttempts.size<10000,'rate_limit',429);a.n++;stepAttempts.set(u.id,a)
    return json(200,await passkeyOperation(s,u,token,op.slice('passkeys/'.length),body))
   }
   if(op==='stepup'){
    manager();const now=Date.now();for(const [k,v] of stepAttempts)if(v.until<now)stepAttempts.delete(k)
    const a=stepAttempts.get(u.id)||{n:0,until:now+60000};requireAccess(a.n<5&&stepAttempts.size<10000,'rate_limit',429);a.n++;stepAttempts.set(u.id,a)
    return json(200,v5.stepUp(s,u,token,body))
   }
   if(op==='batch/create')return json(202,priorityOps.batchCreate(s,u,body))
   if(op==='compute-estimate')return json(200,computeAdmission.estimate(s,u,body))
   if(op==='compute-queue')return json(202,computeAdmission.queueBudgeted(s,u,body))
   if(op==='generated-report/create')return json(201,generateReport(s,u,body))
   if(op==='generated-report/delete')return json(200,reportDelete(s,u,body))
   if(op==='experiment-compare')return json(200,priorityEngineering.modelComparison(s,u,body))
   if(op==='secret-scan'||op==='certificate-expiry'){manager();return json(200,securityCheck(s,u,op,body))}
   if(op==='speech-wer')return json(200,evaluateSpeech(s,u,body))
   if(op==='serving-memory')return json(200,priorityEngineering.servingMemory(s,u,body))
   if(op==='batch/change')return json(200,priorityOps.batchChange(s,u,token,body))
   if(op==='capacity')return json(200,priorityOps.capacity(s,u,body))
   if(op==='slo/check')return json(200,priorityOps.checkSlo(s,u,body))
   if(op==='incident/ack')return json(200,priorityOps.incidentAck(s,u,body))
   if(op==='sessions/revoke')return json(200,v5.sessions(s,u,token,body))
   if(op==='evaluation/export'){manager();requireAccess(body.confirm===true,'confirmation_required',403);return json(200,v5.evaluationData(s,u,body.id))}
   if(op==='evaluate')return json(201,v5.evaluation(s,u,body))
   if(op==='propose')return json(201,v5.propose(s,u,body))
   if(op==='decide')return json(200,v5.decide(s,u,token,body))
   if(op==='deployment/change')return json(200,v5.changeDeployment(s,u,token,body))
   if(op==='predict')return json(200,v5.serve(s,u,body))
   if(op==='feedback')return json(201,v5.feedback(s,u,body))
   if(op==='policy')return json(200,v5.policyConfigure(s,u,token,body))
   if(op==='retrain')return json(202,v5.retrain(s,u,token,body))
   if(op==='schedule')return json(201,v5.schedule(s,u,token,body))
   if(op==='schedule/change')return json(200,v5.scheduleStatus(s,u,token,body))
  }
  throw new ApiError('not_found',404)
 }
 if(path==='/api/providers'&&req.method==='GET'){engineering();return json(200,providerStatus())}
 if(path==='/api/providers/infer'&&req.method==='POST'){engineering();return json(200,await routeProvider(s,u,body))}
 if(path==='/api/live/status'&&req.method==='GET'){engineering();return json(200,{...localStatus(),streamingSpeech:streamingStatus(),tts:ttsStatus(),replyStreaming:{configured:process.env.TITAN_LIVE_STREAM_REPLY==='YES_LOCAL_STREAM'}})}
 if(path==='/api/live/trace'&&req.method==='GET'){engineering();return json(200,mediaTrace(s,u,url.searchParams.get('id')))}
 if(path==='/api/live/trace/delete'&&req.method==='POST'){engineering();return json(200,deleteMediaTrace(s,u,body))}
 if(['/api/live/vision','/api/live/chat'].includes(path)&&req.method==='POST'&&body.stream===true){
  engineering();requireAccess(process.env.TITAN_LIVE_STREAM_REPLY==='YES_LOCAL_STREAM','local_stream_disabled',409)
  const checkSession=()=>requireAccess(s.get('SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>? AND u.active=1 AND u.id=? AND u.tenant=? AND u.role IN (?,?)',sha(token),Date.now(),u.id,u.tenant,'manager','engineer'),'authentication_required',401)
  return await serveReplyEvents({res,headers,signal,authorize:checkSession,run:async onDelta=>{
   let r
   if(path==='/api/live/vision')r=await visionAnalyze(s,u,body,signal,onDelta,checkSession)
   else{
    requireAccess(body.confirm===true&&typeof body.prompt==='string'&&body.prompt.length<=4000,'local_chat_consent',403)
    r=await generateLocal(u,{prompt:body.prompt,maxTokens:body.maxTokens??128,signal,onDelta})
    checkSession();s.audit(u.tenant,u.id,'live.chat',r.outputDigest)
   }
   return r
  }})
 }
 if(path==='/api/live/vision'&&req.method==='POST'){engineering();return json(200,await visionAnalyze(s,u,body,signal))}
 if(path.startsWith('/api/live/stream/')&&req.method==='POST'){engineering();return json(200,await streamingSpeech(s,u,token,path.slice('/api/live/stream/'.length),body,signal))}
 if(path==='/api/live/synthesize'&&req.method==='POST'){engineering();return json(200,await synthesizeLocal(s,u,body,signal))}
 if(path==='/api/live/transcribe'&&req.method==='POST'){engineering();return json(200,await transcribeLocal(s,u,body,signal))}
 if(path==='/api/live/chat'&&req.method==='POST'){engineering();requireAccess(body.confirm===true&&typeof body.prompt==='string'&&body.prompt.length<=4000,'local_chat_consent',403);const r=await generateLocal(u,{prompt:body.prompt,maxTokens:body.maxTokens??128,signal});s.audit(u.tenant,u.id,'live.chat',r.outputDigest);return json(200,r)}
 if(path==='/api/nomic/indexes'&&req.method==='GET'){engineering();return json(200,nomicList(s,u))}
 if(path==='/api/nomic/indexes'&&req.method==='POST'){manager();return json(201,await nomicIndex(s,u,body,signal))}
 if(path==='/api/nomic/search'&&req.method==='POST'){engineering();return json(200,await nomicSearch(s,u,body,signal))}
 if(path==='/api/nomic/answer'&&req.method==='POST'){engineering();return json(200,await groundedAnswer(s,u,body,signal))}
 if(path==='/api/research'&&req.method==='GET'){engineering();return json(200,researchCatalog())}
 if(path==='/api/research/run'&&req.method==='POST'){engineering();return json(200,researchRun(s,u,body.id,body.input))}
 if(path==='/api/agents/decompose'&&req.method==='POST'){engineering();return json(200,delegation.decompose(s,u,body))}
 if(path==='/api/agents/delegations/detail'&&req.method==='GET'){engineering();return json(200,delegation.delegationDetail(s,u,url.searchParams.get('id')))}
 if(path==='/api/agents/delegations'&&req.method==='GET'){engineering();return json(200,delegation.delegationList(s,u))}
 if(path==='/api/agents/delegations'&&req.method==='POST'){engineering();return json(201,delegation.delegation(s,u,body))}
 if(path==='/api/agents/delegations/decide'&&req.method==='POST'){manager();return json(200,delegation.decideDelegation(s,u,body))}
 if(path==='/api/agents/plan'&&req.method==='POST'){engineering();return json(200,await agentPlan(s,u,body,signal))}
 if(path==='/api/agents'&&req.method==='GET'){engineering();return json(200,agentCatalog(s,u))}
 if(path==='/api/agents'&&req.method==='POST'){engineering();return json(201,agentCreate(s,u,body))}
 const ad=path.match(/^\/api\/agents\/([a-f0-9-]{36})(?:\/(publish|revoke|run))?$/)
 if(ad){engineering();if(req.method==='GET'&&!ad[2])return json(200,agentRead(s,u,ad[1]));if(req.method==='POST'&&ad[2]){if(ad[2]==='run')return json(202,agentEnqueue(s,u,ad[1],body));manager();return json(200,agentTransition(s,u,ad[1],ad[2]))}}
 const ar=path.match(/^\/api\/agent-runs\/([a-f0-9-]{36})(?:\/(cancel))?$/)
 if(ar){engineering();if(req.method==='GET'&&!ar[2])return json(200,agentRunRead(s,u,ar[1]));if(req.method==='POST'&&ar[2])return json(200,agentCancel(s,u,ar[1]))}
 if(path==='/api/semantic/indexes'&&req.method==='GET'){engineering();return json(200,semanticList(s,u))}
 if(path==='/api/semantic/indexes'&&req.method==='POST'){manager();return json(201,semanticTrain(s,u,body))}
 const si=path.match(/^\/api\/semantic\/indexes\/([a-f0-9-]{36})$/)
 if(si&&req.method==='GET'){engineering();return json(200,semanticArtifact(s,u,si[1]))}
 if(path==='/api/semantic/search'&&req.method==='POST'){engineering();return json(200,semanticSearch(s,u,body))}
 if(path==='/api/knowledge/documents'&&req.method==='GET'){engineering();return json(200,s.all('SELECT id,title,revision,parent,digest,created FROM knowledge_documents WHERE tenant=? ORDER BY created DESC',u.tenant))}
 if(path==='/api/knowledge/documents'&&req.method==='POST'){engineering();return json(201,ingest(s,u,body))}
 const kd=path.match(/^\/api\/knowledge\/documents\/([a-f0-9-]{36})$/)
 if(kd&&req.method==='GET'){engineering();return json(200,document(s,u,kd[1]))}
 if(path==='/api/knowledge/verify-chunk'&&req.method==='POST'){engineering();return json(200,verifyChunk(s,u,body))}
 if(path==='/api/knowledge/freshness'&&req.method==='GET'){engineering();return json(200,knowledgeFreshness(s,u))}
 if(path==='/api/knowledge/export'&&req.method==='POST'){manager();return json(200,exportDocument(s,u,body))}
 if(path==='/api/knowledge/link'&&req.method==='POST'){engineering();return json(201,link(s,u,body))}
 if(path==='/api/knowledge/search'&&req.method==='POST'){engineering();return json(200,search(s,u,body))}
 if(path==='/api/memory'&&req.method==='POST'){engineering();return json(200,memory(s,u,body))}
 if(path==='/api/twin'&&req.method==='GET'){engineering();const rev=url.searchParams.get('revision');return json(200,twin(s,u,rev===null?undefined:Number(rev)))}
 if(path==='/api/twin/scenario'&&req.method==='POST'){engineering();return json(200,scenario(s,u,body))}
 const tp=path.match(/^\/api\/twin\/proposals\/([a-f0-9-]{36})(?:\/(approve|reject))?$/)
 if(tp){engineering();if(req.method==='GET'&&!tp[2])return json(200,proposal(s,u,tp[1]));if(req.method==='POST'&&tp[2]){manager();return json(200,decide(s,u,tp[1],tp[2]==='approve'))}}
 if(path==='/api/logout'&&req.method==='POST'){s.tx(()=>{s.run('DELETE FROM sessions WHERE digest=?',sha(token));if(s.enterpriseV5)remove(s,u.tenant,'stepup',sha(token))});return json(200,{ok:true})}
 if(path==='/api/registry'&&req.method==='GET'){engineering();return json(200,registry)}
 if(path==='/api/fixture'&&req.method==='GET'){engineering();const kind=url.searchParams.get('kind');if(!kind||kind==='dense')return json(200,fixture());requireAccess(['mlp','cnn','transformer','iris'].includes(kind),'fixture_kind');return json(200,JSON.parse(readFileSync(new URL('../datasets/'+kind+'.json',import.meta.url),'utf8')))}
 if(path==='/api/integrations'&&req.method==='GET'){engineering();return json(200,integrationStatus())}
 if(path==='/api/integrations/mcp'&&req.method==='POST'){manager();return json(200,await peerOps.invokeTool(s,u,body,signal))}
 if(path==='/api/integrations/mutations'&&req.method==='GET'){engineering();return json(200,peerOps.mutationList(s,u))}
 if(path==='/api/integrations/mutations'&&req.method==='POST'){engineering();return json(201,peerOps.proposeMutation(s,u,body))}
 if(path==='/api/integrations/mutations/decide'&&req.method==='POST'){manager();return json(200,await peerOps.decideMutation(s,u,body,signal,token))}
 if(path==='/api/integrations/mcp/discover'&&req.method==='POST'){manager();return json(200,await peerOps.discoverTools(s,u,body,signal))}
 if(path==='/api/integrations/a2a'&&req.method==='POST'){manager();return json(200,await peerOps.sendMessage(s,u,body,signal))}
 if(path==='/api/integrations/a2a/exchanges'&&req.method==='GET'){manager();return json(200,peerOps.exchanges(s,u))}
 if(path==='/api/integrations/a2a/status'&&req.method==='POST'){manager();return json(200,await peerOps.taskStatus(s,u,body,signal))}
 if(path==='/api/operations'&&req.method==='GET'){engineering();return json(200,operations(s,u,Number(url.searchParams.get('minutes')??60),Number(url.searchParams.get('target')??99)))}
 if(path==='/api/overview'&&req.method==='GET'){engineering();return json(200,overview(s,u,registry))}
 if(path==='/api/timeline'&&req.method==='GET'){engineering();return json(200,s.all('SELECT id,event,target,created FROM audit WHERE tenant=? ORDER BY id DESC LIMIT 300',u.tenant).reverse())}
 if(path==='/api/datasets'&&req.method==='GET'){engineering();return json(200,s.all('SELECT id,name,revision,digest,created FROM dataset_versions WHERE tenant=? ORDER BY created DESC',u.tenant))}
 if(path==='/api/datasets'&&req.method==='POST'){engineering();return json(201,saveDataset(s,u,body))}
 const datasetPath=path.match(/^\/api\/datasets\/([a-f0-9-]{36})$/)
 if(datasetPath&&req.method==='GET'){engineering();return json(200,readDataset(s,u,datasetPath[1]))}
 if(path==='/api/gateway/infer'&&req.method==='POST'){engineering();return json(200,gatewayInfer(s,u,body))}

 if(path==='/api/models'&&req.method==='GET'){engineering();return json(200,s.all('SELECT id,name,revision,status,digest,created FROM models WHERE tenant=? ORDER BY created DESC LIMIT 200',u.tenant))}
 if(path==='/api/models'&&req.method==='POST'){engineering();validateAny(body.input);return json(202,enqueueTraining(s,u,body))}
 if(path==='/api/jobs'&&req.method==='GET'){engineering();return json(200,s.all('SELECT id,kind,model_id,status,attempts,created,updated,error FROM jobs WHERE tenant=? ORDER BY created DESC LIMIT 200',u.tenant))}
 if(path==='/api/reviews'&&req.method==='GET'){manager();return json(200,s.all('SELECT id,job_id,status,created,decided FROM review_tasks WHERE tenant=? ORDER BY created DESC LIMIT 200',u.tenant))}
 if(path==='/api/audit/verify'&&req.method==='GET'){manager();return json(200,s.verifyAudit(u.tenant))}
 if(path==='/api/audit'&&req.method==='GET'){manager();return json(200,s.all('SELECT id,event,target,created FROM audit WHERE tenant=? ORDER BY id DESC LIMIT 200',u.tenant))}
 const m=path.match(/^\/api\/models\/([a-f0-9-]{36})(?:\/(review|publish|revoke|predict|mission|attention|optimize|export|predict-pinned|probe))?$/)
 if(m){engineering();const [_,id,op]=m,row=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id);requireAccess(row,'not_found',404)
  if(req.method==='GET'&&!op)return json(200,{id,status:row.status,name:row.name,revision:row.revision,result:row.result_box?modelResult(s,row):null,configuration:modelConfig(s,u,row)})
  requireAccess(req.method==='POST','method_not_allowed',405)
  if(['review','publish','revoke'].includes(op)){manager();return json(200,transitionModel(s,u,id,op))}
  if(op==='optimize'){requireAccess(row.status==='published','published_model_required',409);const original=modelConfig(s,u,row),base=modelResult(s,row);requireAccess(original.engine==='titan.numpy.v2'&&!base.optimization,'original_model_required',409);requireAccess(['lora','distill'].includes(body.mode)&&((body.mode==='lora'&&base.artifact.architecture.kind==='transformer'&&Number.isInteger(body.rank)&&body.rank>=1&&body.rank<=4)||(body.mode==='distill'&&base.artifact.architecture.kind==='mlp')),'optimization_mode');validateAny(body.config);requireAccess(body.config.engine==='titan.numpy.v2','advanced_dataset_required');return json(202,enqueueTraining(s,u,{name:body.name,previous:id,input:{engine:'titan.optimization.v1',mode:body.mode,rank:body.rank,base,original,config:body.config}}))}
  if(op==='export'){manager();return json(200,portableExport(s,u,row,body))}
  if(op==='predict-pinned')return json(200,pinnedPredict(s,u,row,body.features,body.expectedDigest,body.quantized===true))
  if(op==='probe')return json(200,throughputProbe(s,u,row,body))
  if(op==='predict'){requireAccess(row.status==='published','published_model_required',409);const r=measuredPredict(s,u,row,body.features,body.quantized===true);return json(200,r)}
  if(op==='attention'){requireAccess(row.status==='published','published_model_required',409);return json(200,inspectAttention(modelResult(s,row),body.prompt))}
  if(op==='mission')return json(202,enqueueMission(s,u,id,body.features,body.requestId))
 }
 const j=path.match(/^\/api\/jobs\/([a-f0-9-]{36})(?:\/(cancel))?$/)
 if(j){engineering();const [_,id,op]=j;if(req.method==='GET'&&!op)return json(200,inspectJob(s,u,id))
  if(req.method==='POST'&&op==='cancel'){return json(200,s.tx(()=>{const job=s.get('SELECT * FROM jobs WHERE tenant=? AND id=?',u.tenant,id);requireAccess(job,'not_found',404);requireAccess(job.owner===u.id||u.role==='manager','owner_required',403);requireAccess(['queued','running'].includes(job.status),'cancel_conflict',409);s.run("UPDATE jobs SET status='cancelled',lease=NULL,updated=? WHERE id=? AND tenant=?",Date.now(),id,u.tenant);if(job.kind==='train')s.run("UPDATE models SET status='cancelled' WHERE id=? AND tenant=?",job.model_id,u.tenant);s.audit(u.tenant,u.id,'job.cancelled',id);return {status:'cancelled'}}))}
 }
 const r=path.match(/^\/api\/reviews\/([a-f0-9-]{36})\/(approve|reject)$/)
 if(r&&req.method==='POST'){manager();return json(200,s.tx(()=>{const [_,id,op]=r,t=s.get('SELECT * FROM review_tasks WHERE id=? AND tenant=?',id,u.tenant);requireAccess(t,'not_found',404);requireAccess(t.status==='pending','review_conflict',409);const model=s.get('SELECT m.status FROM jobs j JOIN models m ON m.id=j.model_id AND m.tenant=j.tenant WHERE j.id=? AND j.tenant=?',t.job_id,u.tenant);requireAccess(model?.status==='published','model_revoked',409);const status=op==='approve'?'approved':'rejected';s.run('UPDATE review_tasks SET status=?,decided=? WHERE id=? AND tenant=?',status,Date.now(),id,u.tenant);s.audit(u.tenant,u.id,'review.'+status,id);return {status}}))}
 throw new ApiError('not_found',404)
 }catch(e){if(!res.headersSent)json(e.status||500,{error:e.status?e.message:'internal_error'});else res.end()}
 })
}
function isMain(){try{return !!process.argv[1]&&realpathSync(fileURLToPath(import.meta.url))===realpathSync(process.argv[1])}catch{return false}}
if(isMain()){
 const tls=privateTLS(),store=openConfiguredStore(),server=titanServer(store,tls),port=Number(process.env.PORT||8080)
 server.requestTimeout=15000;server.headersTimeout=10000;server.listen(port,process.env.TITAN_HOST||'127.0.0.1',()=>console.log('TITAN listening on',server.address().port))
 let busy=false;const lifecycle=workerLoop(store);const worker=process.env.TITAN_INLINE_WORKER==='1'?setInterval(async()=>{if(busy)return;busy=true;try{v5.tickSchedules(store);if(stopping)return;v5.tickMLOps(store);if(stopping)return;const a=await workOnce(store);if(stopping)return;const b=await workAgentOnce(store);if(stopping)return;const c=priorityOps.tickBatch(store);lifecycle.beat(a||b||c?'working':'idle')}catch{console.error('worker iteration failed');try{lifecycle.beat('error',true)}catch{}}finally{busy=false}},400):null
 let stopping=false;const stop=()=>{if(stopping)return;stopping=true;if(worker)clearInterval(worker);server.close(()=>{const timer=setInterval(()=>{if(busy)return;clearInterval(timer);try{if(worker)lifecycle.stop()}finally{store.close()}},50)})};process.on('SIGTERM',stop);process.on('SIGINT',stop)
}

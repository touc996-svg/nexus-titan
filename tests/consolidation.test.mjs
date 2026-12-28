import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,createUser,sha} from '../src/store.mjs'
import {fixture} from '../src/fixture.mjs'
import {enqueueTraining,transitionModel,workOnce} from '../src/runtime.mjs'
import * as v5 from '../src/enterprise-v5.mjs'
import {put,read,quarantineRestoredEnterprise} from '../src/enterprise-records.mjs'

test('KS distance handles ties and shifted distributions exactly',()=>{
 assert.equal(v5.ksDistance([0,0,1,1],[1,0,0,1]),0)
 assert.equal(v5.ksDistance([0,0,1,1],[2,3,4,5]),1)
 assert.equal(v5.ksDistance([0,1],[0,2]),.5)
 assert.throws(()=>v5.ksDistance([NaN],[1]))
})
test('authorized automatic retraining and challenger rollback are one-shot, atomic and preserve manual publication',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try {
 const owner=createUser(s,{tenant:'alpha',username:'manager',password:'Test only strong password',role:'manager'}),u={id:owner,tenant:'alpha',role:'manager'}
 const other={id:createUser(s,{tenant:'beta',username:'manager',password:'Test only strong password',role:'manager'}),tenant:'beta',role:'manager'}
 const engineer={id:createUser(s,{tenant:'alpha',username:'engineer',password:'Test only strong password',role:'engineer'}),tenant:'alpha',role:'engineer'}
 const token=randomBytes(32).toString('hex')
 // Simulate an existing verified step-up session; original HTTP MFA tests remain unchanged.
 s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),owner,Date.now()+600000)
 put(s,'alpha','stepup',sha(token),{userId:owner,expires:Date.now()+600000})
 const models=[]
 for(const seed of [42,43]){const input=fixture();input.parameters.seed=seed
 const q=enqueueTraining(s,u,{name:'Model '+seed,input});assert.ok(await workOnce(s));transitionModel(s,u,q.modelId,'review');transitionModel(s,u,q.modelId,'publish');models.push(q.modelId)}
 const rows=Array.from({length:24},(_,i)=>({x:[(i%2?1:-1)*(3+i*.001),.17],y:i%2}))
 const ev=v5.evaluation(s,u,{championId:models[0],challengerId:models[1],rows,authorized:true,source:'Independent synthetic',license:'CC0',confirm:true})
 const approve=()=>{const p=v5.propose(s,u,{name:'Automation test',evaluationId:ev.id,canaryPercent:100,shadow:true,confirm:true});v5.decide(s,u,token,{id:p.id,decision:'approve',confirm:true});return p.deploymentId}
 const id=approve(),input=fixture();input.dataset.train=input.dataset.train.map(r=>({...r,x:r.x.map(x=>x*1.11)}))
 const b={id,expectedRevision:1,action:'arm',minSamples:20,minLabels:10,maxKS:.4,minAccuracy:.8,retainEncryptedFeatures:true,autoRollback:true,training:{authorized:true,name:'Triggered training',input},confirm:true}
 assert.throws(()=>v5.policyConfigure(s,engineer,token,b),/manager_required/)
 assert.throws(()=>v5.policyConfigure(s,u,token,{...b,retainEncryptedFeatures:false}),/policy_config/)
 assert.throws(()=>v5.policyStatus(s,other,id),/not_found/)
 const armed=v5.policyConfigure(s,u,token,b);assert.equal(armed.state,'armed');assert.equal(armed.training,undefined);assert.equal(armed.sampleCount,0)
 for(let i=0;i<20;i++){const p=v5.serve(s,u,{id,requestId:randomUUID(),features:[7+i*.01,.17]});assert.equal(p.modelId,models[1]);v5.feedback(s,u,{requestId:p.id,label:1-p.result.class,confirm:true})}
 assert.equal(v5.policyStatus(s,u,id).policy.sampleCount,20)
 assert.equal(v5.tickMLOps(s),1);assert.equal(v5.tickMLOps(s),0)
 const status=v5.policyStatus(s,u,id).policy
 assert.equal(status.state,'triggered');assert.equal(status.rollback,true);assert.equal(status.sampleCount,0);assert.equal(status.measurement.accuracy,0);assert.ok(status.measurement.ks[0]>=.4)
 const p=v5.serve(s,u,{id,requestId:randomUUID(),features:[7,.17]});assert.equal(p.modelId,models[0]);assert.equal(p.shadow,null)
 assert.ok(await workOnce(s));assert.equal(s.get('SELECT status FROM models WHERE id=?',status.queued.modelId).status,'draft')
 assert.equal(s.get('SELECT previous FROM models WHERE id=?',status.queued.modelId).previous,models[0])
 // Restoration quarantines automation rather than dispatching from the backup.
 const id2=approve();v5.policyConfigure(s,u,token,{...b,id:id2});s.tx(()=>quarantineRestoredEnterprise(s));assert.equal(v5.policyStatus(s,u,id2).policy.state,'paused');assert.equal(v5.tickMLOps(s),0)
 assert.equal(s.verifyAudit('alpha').invalid,0)
 }finally{s.close()}
})

test('parallel research workers, approved conditional branch and durable dependency synthesis',async()=>{
 const {agentCreate,agentTransition,agentEnqueue,workAgentOnce,agentRunRead}=await import('../src/agents.mjs')
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try {
 const u={tenant:'alpha',id:createUser(s,{tenant:'alpha',username:'manager',password:'Test only strong password'}),role:'manager'}
 const config={execution:'parallel',parallelism:2,toolGrants:['research','synthesis'],maxCalls:4,timeoutMs:15000,nodes:[
 {id:'one',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[3],x:[2],tolerance:1e-9}}},
 {id:'two',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[2],tolerance:1e-9}}},
 {id:'branch',tool:'research',dependsOn:['one'],when:{from:'one',path:['output','feasible'],equals:false},args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[2],tolerance:1e-9}}},
 {id:'report',tool:'synthesis',dependsOn:['one','two','branch'],args:{}}
 ]}
 assert.throws(()=>agentCreate(s,u,{name:'Invalid parallel network',config:{...config,toolGrants:['grounded'],nodes:[{id:'x',tool:'grounded',args:{},dependsOn:[]}]}}),/parallel_pure_tools_only/)
 const d=agentCreate(s,u,{name:'Parallel research',config});agentTransition(s,u,d.id,'publish')
 const q=agentEnqueue(s,u,d.id,{requestId:randomUUID(),input:{}});assert.ok(await workAgentOnce(s))
 const r=agentRunRead(s,u,q.id);assert.equal(r.status,'completed');assert.equal(r.steps.length,4)
 const a=r.steps.find(x=>x.node_id==='one').result,b=r.steps.find(x=>x.node_id==='two').result
 assert.equal(a.output.feasible,true);assert.equal(b.output.feasible,false);assert.ok(a.workerThread>0&&b.workerThread>0&&a.workerThread!==b.workerThread)
 assert.equal(r.steps.find(x=>x.node_id==='branch').result.status,'skipped')
 assert.equal(r.report.final.dependencies.length,3);assert.equal(s.verifyAudit('alpha').invalid,0)
 }finally{s.close()}
})

test('offline root rotation copies data, rejects old root, preserves historical audit and uses new signing key',async()=>{
 const {mkdtempSync,rmSync,readFileSync,existsSync}=await import('node:fs')
 const {tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {rotateRootCopy}=await import('../src/rotate-root-copy.mjs')
 const dir=mkdtempSync(join(tmpdir(),'titan-root-')),source=join(dir,'original.sqlite'),dest=join(dir,'rotated.sqlite'),dest2=join(dir,'rotated-second.sqlite'),k=randomBytes(32).toString('hex'),next=randomBytes(32).toString('hex'),last=randomBytes(32).toString('hex')
 let s
 try {
 s=openStore(source,k)
 const u={tenant:'alpha',id:createUser(s,{tenant:'alpha',username:'manager',password:'Test only strong password'}),role:'manager'}
 const q=enqueueTraining(s,u,{name:'Model to rotate',input:fixture()});assert.ok(await workOnce(s))
 const token=randomBytes(32).toString('hex');s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),u.id,Date.now()+100000)
 const oldModel=s.get('SELECT result_box,digest FROM models WHERE id=?',q.modelId),before=s.open('alpha:'+q.modelId+':model-result',oldModel.result_box)
 s.close();s=null;const oldBytes=readFileSync(source)
 const report=rotateRootCopy(source,dest,k,next);assert.ok(report.changed>0);assert.deepEqual(readFileSync(source),oldBytes)
 assert.throws(()=>openStore(dest,k),/wrong_key/)
 s=openStore(dest,next);const row=s.get('SELECT result_box,digest FROM models WHERE id=?',q.modelId);assert.notEqual(row.result_box,oldModel.result_box);assert.equal(row.digest,oldModel.digest);assert.deepEqual(s.open('alpha:'+q.modelId+':model-result',row.result_box),before);assert.equal(s.get('SELECT count(*) n FROM sessions').n,0)
 assert.equal(s.verifyAudit('alpha').invalid,0);assert.match(s.get('SELECT receipt FROM audit ORDER BY id DESC LIMIT 1').receipt,/^v2\./)
 s.close();s=null
 rotateRootCopy(dest,dest2,next,last);s=openStore(dest2,last);assert.equal(s.verifyAudit('alpha').invalid,0)
 assert.throws(()=>rotateRootCopy(source,join(dir,'bad.sqlite'),randomBytes(32).toString('hex'),last),/wrong_key/);assert.equal(existsSync(join(dir,'bad.sqlite')),false)
 }finally{s?.close();rmSync(dir,{recursive:true,force:true})}
})

test('WebAuthn opt-in fails closed; actual software ES256 registration, signature, replay, origin and revocation',async()=>{
 const {passkeyOperation:op,passkeyStatus}=await import('../src/passkeys.mjs')
 const {encodeCBOR}=await import('@levischuck/tiny-cbor')
 const {generateKeyPairSync,createHash,sign}=await import('node:crypto')
 const s=openStore(':memory:',randomBytes(32).toString('hex')), old={enable:process.env.TITAN_PASSKEY_ENABLE,origin:process.env.TITAN_PASSKEY_ORIGIN}
 try{
 const u={id:createUser(s,{tenant:'alpha',username:'manager',password:'Strong fixture password',role:'manager'}),tenant:'alpha',role:'manager',username:'manager'},token=randomBytes(32).toString('hex')
 s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),u.id,Date.now()+600000)
 put(s,u.tenant,'stepup',sha(token),{userId:u.id,expires:Date.now()+600000})
 delete process.env.TITAN_PASSKEY_ENABLE
 assert.equal((await passkeyStatus(s,u)).configured,false)
 await assert.rejects(op(s,u,token,'register/options',{confirm:true}),/passkeys_not_configured/)
 process.env.TITAN_PASSKEY_ENABLE='YES_LOCAL_WEBAUTHN';process.env.TITAN_PASSKEY_ORIGIN='http://localhost:8083'
 assert.equal((await passkeyStatus(s,u)).configured,true)
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),j=publicKey.export({format:'jwk'})
 const id=randomBytes(32),id64=id.toString('base64url'),rp=createHash('sha256').update('localhost').digest()
 const cose=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(j.x,'base64url')],[-3,Buffer.from(j.y,'base64url')]]))
 const len=Buffer.alloc(2);len.writeUInt16BE(id.length)
 const data=(kind,challenge,origin='http://localhost:8083')=>Buffer.from(JSON.stringify({type:'webauthn.'+kind,challenge,origin,crossOrigin:false}))
 const reg=await op(s,u,token,'register/options',{confirm:true})
 const auth=Buffer.concat([rp,Buffer.from([0x45]),Buffer.alloc(4),Buffer.alloc(16),len,id,Buffer.from(cose)])
 const response={id:id64,rawId:id64,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data('create',reg.challenge).toString('base64url'),attestationObject:Buffer.from(encodeCBOR(new Map([['fmt','none'],['attStmt',new Map()],['authData',auth]]))).toString('base64url')}}
 const registered=await op(s,u,token,'register/verify',{confirm:true,response})
 assert.equal(registered.registered,true)
 await assert.rejects(op(s,u,token,'register/verify',{confirm:true,response}),/passkey_challenge_invalid/)
 const assertion=(challenge,origin,count)=>{
  const ctr=Buffer.alloc(4);ctr.writeUInt32BE(count)
  const authenticatorData=Buffer.concat([rp,Buffer.from([5]),ctr]),clientDataJSON=data('get',challenge,origin)
  const signature=sign('sha256',Buffer.concat([authenticatorData,createHash('sha256').update(clientDataJSON).digest()]),privateKey)
  return {id:id64,rawId:id64,type:'public-key',clientExtensionResults:{},response:{authenticatorData:authenticatorData.toString('base64url'),clientDataJSON:clientDataJSON.toString('base64url'),signature:signature.toString('base64url')}}
 }
 let options=await op(s,u,token,'authenticate/options',{confirm:true})
 await assert.rejects(op(s,u,token,'authenticate/verify',{confirm:true,response:assertion(options.challenge,'http://localhost:9999',1)}),/passkey_verification_failed/)
 options=await op(s,u,token,'authenticate/options',{confirm:true})
 const signed=assertion(options.challenge,'http://localhost:8083',1)
 assert.equal((await op(s,u,token,'authenticate/verify',{confirm:true,response:signed})).verified,true)
 await assert.rejects(op(s,u,token,'authenticate/verify',{confirm:true,response:signed}),/passkey_challenge_invalid/)
 assert.equal(read(s,u.tenant,'stepup',sha(token)).data.method,'passkey')
 assert.equal((await op(s,u,token,'revoke',{confirm:true,id:registered.id})).revoked,true)
 await assert.rejects(op(s,u,token,'authenticate/options',{confirm:true}),/passkey_credential_count/)
 assert.equal(s.verifyAudit(u.tenant).invalid,0)
 }finally{s.close();for(const [k,v] of [['TITAN_PASSKEY_ENABLE',old.enable],['TITAN_PASSKEY_ORIGIN',old.origin]])if(v===undefined)delete process.env[k];else process.env[k]=v}
})

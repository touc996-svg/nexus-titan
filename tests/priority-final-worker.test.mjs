import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore,createUser} from '../src/store.mjs'
import {enqueueTraining} from '../src/runtime.mjs'
import {fixture} from '../src/fixture.mjs'
import {workerSnapshot} from '../src/enterprise-observability.mjs'
const record=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
const wait=async(fn,ms=12000)=>{const end=Date.now()+ms;while(Date.now()<end){const r=fn();if(r)return r;await new Promise(r=>setTimeout(r,25))}throw Error('worker_test_timeout')}
async function use(fn){
 const dir=mkdtempSync(join(tmpdir(),'titan-worker-final-')),db=join(dir,'state.sqlite'),key=randomBytes(32).toString('hex'),s=openStore(db,key),u={tenant:'alpha',role:'engineer'}
 u.id=createUser(s,{tenant:u.tenant,username:'worker-test',password:'Synthetic worker password!',role:u.role})
 const children=[]
 const start=(file='src/worker.mjs',extra={})=>{const p=spawn(process.execPath,[file],{env:{...process.env,TITAN_DB_BACKEND:'sqlite',TITAN_DB:db,TITAN_KEY:key,...extra},stdio:['ignore','pipe','pipe']});children.push(p);let logs='';p.stdout.on('data',b=>logs+=b);p.stderr.resume();p.logs=()=>logs;return p}
 try{await fn({s,u,start})}finally{for(const p of children)if(p.exitCode===null&&p.signalCode===null){p.kill('SIGKILL');await once(p,'exit')}s.close();rmSync(dir,{recursive:true,force:true})}
}
const queued=(s,u)=>enqueueTraining(s,u,{name:'Worker process fixture',input:fixture()})
test('TITAN-0261 separate process startup reports persisted heartbeat and completes actual queued training; invalid key fails',async()=>use(async({s,u,start})=>{
 const invalid=start('src/worker.mjs',{TITAN_KEY:'invalid'});assert.notEqual((await once(invalid,'exit'))[0],0)
 const q=queued(s,u),p=start()
 await wait(()=>p.logs().includes('worker ready'))
 await wait(()=>s.get('SELECT status FROM jobs WHERE id=?',q.jobId)?.status==='completed')
 const beat=workerSnapshot(s,u);assert.equal(beat.length,1);assert.ok(['working','idle'].includes(beat[0].phase));p.kill('SIGTERM');assert.equal((await once(p,'exit'))[0],0)
 record('0261',{processStarted:true,jobCompleted:true,invalidKeyDenied:true,heartbeat:beat[0].phase})
}))
test('TITAN-0262 real SIGTERM drains current job and does not claim next queued job',async()=>use(async({s,u,start})=>{
 const a=queued(s,u),b=queued(s,u);s.run('UPDATE jobs SET created=created-10000 WHERE id=?',a.jobId)
 // NumPy transformer training gives an asynchronous interval for SIGTERM.
 const config=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../datasets/transformer.json',import.meta.url),'utf8'))
 // Replace first queued job with normal advanced training rather than altering encrypted data.
 s.run("UPDATE jobs SET status='cancelled' WHERE id=?",a.jobId)
 const heavy=enqueueTraining(s,u,{name:'Drain fixture',input:config});s.run('UPDATE jobs SET created=created-20000 WHERE id=?',heavy.jobId)
 const p=start();await wait(()=>s.get('SELECT status FROM jobs WHERE id=?',heavy.jobId)?.status==='running');p.kill('SIGTERM')
 assert.equal((await once(p,'exit'))[0],0)
 assert.equal(s.get('SELECT status FROM jobs WHERE id=?',heavy.jobId).status,'completed');assert.equal(s.get('SELECT status FROM jobs WHERE id=?',b.jobId).status,'queued')
 assert.equal(workerSnapshot(s,u).at(0).phase,'stopped')
 record('0262',{signal:'SIGTERM',inFlight:'completed',next:'queued',heartbeat:'stopped'})
}))
test('TITAN-0207 real worker kill, expired lease, restarted worker recovers training once',async()=>use(async({s,u,start})=>{
 const config=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../datasets/transformer.json',import.meta.url),'utf8'))
 const q=enqueueTraining(s,u,{name:'Failure injection fixture',input:config}),p=start()
 await wait(()=>s.get('SELECT status FROM jobs WHERE id=?',q.jobId)?.status==='running');p.kill('SIGKILL');await once(p,'exit')
 const old=s.get('SELECT lease,attempts FROM jobs WHERE id=?',q.jobId);assert.equal(old.attempts,1)
 s.run('UPDATE jobs SET lease_until=? WHERE id=?',Date.now()-1,q.jobId)
 const p2=start();await wait(()=>s.get('SELECT status FROM jobs WHERE id=?',q.jobId)?.status==='completed',25000)
 const job=s.get('SELECT attempts,lease FROM jobs WHERE id=?',q.jobId);assert.equal(job.attempts,2);assert.equal(job.lease,null);assert.equal(s.get("SELECT count(*) n FROM audit WHERE tenant=? AND event='training.completed' AND target=?",u.tenant,q.jobId).n,1)
 p2.kill('SIGTERM');await once(p2,'exit');record('0207',{killed:true,controlledLeaseExpiry:true,attempts:2,committedOnce:true})
}))
test('TITAN-0831 bounded supervisor restarts killed child and gracefully stops replacement',async()=>use(async({s,u,start})=>{
 const p=start('scripts/supervise-worker.mjs')
 const first=await wait(()=>p.logs().match(/"workerPid":(\d+),"attempt":1/));process.kill(Number(first[1]),'SIGKILL')
 const second=await wait(()=>p.logs().match(/"workerPid":(\d+),"attempt":2/));assert.notEqual(first[1],second[1]);await wait(()=>p.logs().includes('worker ready'));p.kill('SIGTERM');assert.equal((await once(p,'exit'))[0],0)
 assert.match(p.logs(),/"stopped":true/);record('0831',{originalKilled:true,replacementStarted:true,supervisorStopped:true})
}))
test('TITAN-0209 controlled multi-fault drill: worker crash, revoked owner, concurrent recovery and audit integrity',async()=>use(async({s,u,start})=>{
 const beta={tenant:'beta',role:'engineer'};beta.id=createUser(s,{tenant:'beta',username:'second-worker-test',password:'Synthetic chaos fixture password',role:beta.role})
 const config=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../datasets/transformer.json',import.meta.url),'utf8'))
 const crashed=enqueueTraining(s,u,{name:'Chaos isolated training',input:config})
 const p=start();await wait(()=>s.get('SELECT status FROM jobs WHERE id=?',crashed.jobId)?.status==='running');p.kill('SIGKILL');await once(p,'exit')
 const revoked=queued(s,beta);s.run('UPDATE users SET active=0 WHERE id=?',beta.id)
 const good=queued(s,u)
 s.run('UPDATE jobs SET lease_until=? WHERE id=?',Date.now()-1,crashed.jobId)
 const a=start(),b=start()
 await wait(()=>[crashed,revoked,good].every(q=>['completed','failed'].includes(s.get('SELECT status FROM jobs WHERE id=?',q.jobId)?.status)),25000)
 assert.equal(s.get('SELECT status FROM jobs WHERE id=?',crashed.jobId).status,'completed')
 assert.equal(s.get('SELECT status FROM jobs WHERE id=?',good.jobId).status,'completed')
 assert.equal(s.get('SELECT error FROM jobs WHERE id=?',revoked.jobId).error,'owner_revoked')
 assert.equal(s.get('SELECT result_box FROM models WHERE id=?',revoked.modelId).result_box,null)
 assert.equal(s.get("SELECT count(*) n FROM audit WHERE event='training.completed' AND target=?",crashed.jobId).n,1)
 assert.equal(s.verifyAudit('alpha').invalid,0);assert.equal(s.verifyAudit('beta').invalid,0)
 for(const p of [a,b]){p.kill('SIGTERM');await once(p,'exit')}
 record('0209',{faults:['SIGKILL','controlled lease expiry','owner revocation'],concurrentWorkers:2,recovered:2,revokedFailed:true,auditInvalid:0,scope:'Disposable SQLite process-level chaos, not network partitions or PostgreSQL failover.'})
}))

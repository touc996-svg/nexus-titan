import test,{before} from 'node:test'
import assert from 'node:assert/strict'
import {recoveryDrill} from '../scripts/priority-recovery-drill.mjs'
let result
before(async()=>{result=await recoveryDrill(5000)})
test('TITAN-0420 actual disposable disaster drill restores authenticated service and verifies inference',()=>{
 assert.deepEqual(result.service,{health:200,login:200,inference:200,classification:1,auditInvalid:0});assert.equal(result.restore.tamperDenied,true)
 console.log(JSON.stringify({capabilityId:'TITAN-0420',output:{service:result.service,tamperDenied:result.restore.tamperDenied,scope:result.scope}}))
})
test('TITAN-0838 actual snapshot restoration preserves prior model and excludes post-snapshot committed records',()=>{
 assert.equal(result.restore.integrity,'ok');assert.equal(result.restore.restoredPublishedModel,true);assert.equal(result.restore.postSnapshotAbsent,true);assert.equal(result.restore.tamperDenied,true)
 console.log(JSON.stringify({capabilityId:'TITAN-0838',output:{snapshot:result.snapshot,restore:result.restore,scope:result.scope}}))
})
test('TITAN-0839 measured local recovery duration from restore to verified authenticated inference, objective evaluated not assumed',async()=>{
 const t=result.timing;assert.ok(t.measuredRtoMs>0);assert.equal(t.metTarget,t.measuredRtoMs<=t.targetMs);await assert.rejects(recoveryDrill(0),/invalid_recovery_target/)
 console.log(JSON.stringify({capabilityId:'TITAN-0839',output:{...t,invalidTargetDenied:true,scope:result.scope}}))
})

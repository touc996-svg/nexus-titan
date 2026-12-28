import test from 'node:test'
import assert from 'node:assert/strict'
import {runAcceptance,testFiles} from '../scripts/priority-regression.mjs'
test('TITAN-0257 actual unit runner selects known tests, invokes Node and rejects arbitrary file',async()=>{
 let output='';const r=await runAcceptance({mode:'unit',unitFile:'tests/live-context.test.mjs',output:t=>output+=t})
 assert.equal(r.passed,true);assert.match(output,/pass 1/);assert.ok(r.runs[0].elapsedMs>0)
 await assert.rejects(runAcceptance({mode:'unit',unitFile:'../../unknown.mjs'}),/invalid_regression_selection/)
 console.log(JSON.stringify({capabilityId:'TITAN-0257',output:{exitCode:r.runs[0].exitCode,actualTestCount:1,invalidFileDenied:true,scope:'Actual Node unit subprocess.'}}))
})

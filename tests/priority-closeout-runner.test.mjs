import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runAcceptance} from '../scripts/priority-regression.mjs'
test('TITAN-0259 regression runner executes all three actual subprocess stages, records failed stage and continues',async()=>{
 const prior=process.cwd(),d=mkdtempSync(join(tmpdir(),'titan-regression-runner-'))
 try{
  for(const sub of ['tests','ml','scripts'])mkdirSync(join(d,sub))
  writeFileSync(join(d,'tests','fixture.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('addition',()=>assert.equal(2+3,5))")
  writeFileSync(join(d,'ml','test_engine.py'),'import unittest\nclass Acceptance(unittest.TestCase):\n def test_product(self): self.assertEqual(6*7,42)\n')
  writeFileSync(join(d,'scripts','check-registry.mjs'),"import assert from 'node:assert/strict';assert.equal(new Set(['a','b']).size,2)")
  process.chdir(d);const a=await runAcceptance({output:()=>{}})
  assert.equal(a.passed,true);assert.deepEqual(a.runs.map(r=>r.exitCode),[0,0,0])
  writeFileSync(join(d,'tests','fixture.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('failure',()=>assert.equal(2+3,9))")
  const b=await runAcceptance({output:()=>{}});assert.equal(b.passed,false);assert.deepEqual(b.runs.map(r=>r.exitCode),[1,0,0])
  await assert.rejects(runAcceptance({mode:'all',unitFile:'../../x'}),/invalid_regression_selection/)
  console.log(JSON.stringify({capabilityId:'TITAN-0259',positive:a.runs,negative:b.runs,scope:'Real Node, Python and registry process execution on isolated deterministic fixtures; separate full-project regression receipt.'}))
 }finally{process.chdir(prior);rmSync(d,{recursive:true,force:true})}
})

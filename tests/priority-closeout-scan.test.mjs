import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('TITAN-0781 actual imported Trivy findings reconcile and high/critical/identity gate fails closed',()=>{
 const report=JSON.parse(readFileSync('evidence/priority-closeout/security/trivy-before-inventory.json','utf8'))
 assert.equal(report.findings.filter(x=>x.Severity==='CRITICAL').length,2);assert.equal(report.findings.filter(x=>x.Severity==='HIGH').length,117)
 const d=mkdtempSync(join(tmpdir(),'titan-scan-'))
 try{
  const fixture={ArtifactType:'container_image',CreatedAt:report.createdAt,Metadata:{ImageID:report.imageId,OS:report.os},Results:[{Type:'debian',Vulnerabilities:report.findings}]}
  const input=join(d,'report.json'),output=join(d,'summary.json')
  const run=id=>spawnSync(process.env.TITAN_PYTHON||'python3',['scripts/vulnerability-gate.py',input,id,output],{encoding:'utf8'})
  writeFileSync(input,JSON.stringify(fixture))
  assert.equal(run(report.imageId).status,1);const summary=JSON.parse(readFileSync(output));assert.equal(summary.passed,false);assert.equal(summary.severityCounts.HIGH,117);assert.equal(summary.blockingComponents.tar,22)
  assert.notEqual(run('sha256:'+'0'.repeat(64)).status,0)
  // Representative parser branch only, never a new image scan or a clean claim.
  fixture.Results[0].Vulnerabilities=[];writeFileSync(input,JSON.stringify(fixture));assert.equal(run(report.imageId).status,0)
  fixture.Results=[];writeFileSync(input,JSON.stringify(fixture));assert.notEqual(run(report.imageId).status,0)
  console.log(JSON.stringify({capabilityId:'TITAN-0781',output:report.severityCounts,blocking:true,scope:'User-supplied actual Mac Trivy scan inventory plus local gate; synthetic parser positive only; new image scan not performed.'}))
 }finally{rmSync(d,{recursive:true,force:true})}
})

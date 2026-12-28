import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,readFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {sourceIdentity,evidenceInventory,verifyInventory} from '../scripts/priority-evidence-inventory.mjs'
import {openStore,createUser} from '../src/store.mjs'
const log=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
const git=(root,...args)=>{const r=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(r.status,0,r.stderr)}
async function temp(fn){const d=mkdtempSync(join(tmpdir(),'titan-evidence-final-'));try{await fn(d)}finally{rmSync(d,{recursive:true,force:true})}}
test('TITAN-0246 verify real independent TITAN Git root and history; reject unrelated directory',async()=>temp(d=>{
 const r=sourceIdentity(process.cwd());assert.equal(r.name,'nexus-titan');assert.ok(r.historyCount>1);assert.match(r.head,/^[a-f0-9]{40}$/);assert.throws(()=>sourceIdentity(d),/repository_unavailable/)
 log('0246',r)
}))
test('TITAN-0247 actual initial schema migration from empty database creates working tenant and rejects unknown version',async()=>temp(d=>{
 const file=join(d,'first.sqlite'),key=randomBytes(32).toString('hex'),db=new DatabaseSync(file)
 assert.equal(db.prepare('PRAGMA user_version').get().user_version,0);db.close()
 const s=openStore(file,key);assert.equal(s.get('PRAGMA user_version').user_version,5)
 const id=createUser(s,{tenant:'initial',username:'manager',password:'Synthetic migration password'})
 assert.equal(s.get('SELECT tenant FROM users WHERE id=?',id).tenant,'initial');s.db.exec('PRAGMA user_version=999');s.close()
 assert.throws(()=>openStore(file,key),/unsupported_schema/);log('0247',{initial:0,after:5,userPersisted:true,unknownVersionDenied:true})
}))
test('TITAN-0264 actual standalone reproducibility script compares original trained artifacts and rejects wrong digest',()=>{
 const p=spawnSync(process.execPath,['scripts/reproduce-dense.mjs'],{encoding:'utf8',timeout:15000});assert.equal(p.status,0,p.stderr);const r=JSON.parse(p.stdout);assert.equal(r.reproduced,true)
 const bad=spawnSync(process.execPath,['scripts/reproduce-dense.mjs','0'.repeat(64)],{encoding:'utf8',timeout:15000});assert.notEqual(bad.status,0)
 log('0264',{...r,wrongDigestDenied:true})
})
test('TITAN-0265 actual evidence export hashes tracked bytes, excludes untracked file and rejects fake repository',async()=>temp(d=>{
 git(d,'init','-q');writeFileSync(join(d,'package.json'),JSON.stringify({name:'nexus-titan',version:'fixture'}));mkdirSync(join(d,'evidence'));writeFileSync(join(d,'evidence','result.txt'),'actual measured result');writeFileSync(join(d,'evidence','untracked.txt'),'untracked private fixture');git(d,'add','package.json','evidence/result.txt');git(d,'-c','user.name=Fixture','-c','user.email=fixture@localhost','commit','-qm','fixture')
 const alias=join(d,'alias');symlinkSync(d,alias,'dir')
 const e=evidenceInventory(alias);assert.deepEqual(e,evidenceInventory(d));assert.equal(e.entries.length,1);assert.throws(()=>sourceIdentity(join(d,'evidence')),/repository_root_required/);assert.equal(e.entries[0].sha256,createHash('sha256').update('actual measured result').digest('hex'));assert.equal(e.entries[0].bytes,22)
 writeFileSync(join(d,'package.json'),'{"name":"another-product"}');assert.throws(()=>evidenceInventory(d),/not_titan_repository/)
 log('0265',{tracked:1,untrackedExcluded:true,hash:e.entries[0].sha256,wrongRepositoryDenied:true})
}))
test('TITAN-0275 release evidence inventory checks real project tracked evidence and detects altered manifest or file',async()=>temp(d=>{
 const current=evidenceInventory(process.cwd());assert.ok(current.entries.length>20);assert.equal(verifyInventory(process.cwd(),current).verified,true)
 const changed=structuredClone(current);changed.entries[0].sha256='0'.repeat(64);assert.throws(()=>verifyInventory(process.cwd(),changed),/evidence_manifest_invalid/)
 git(d,'init','-q');writeFileSync(join(d,'package.json'),'{"name":"nexus-titan","version":"fixture"}');mkdirSync(join(d,'evidence'));writeFileSync(join(d,'evidence','receipt.txt'),'first');git(d,'add','.');git(d,'-c','user.name=Fixture','-c','user.email=fixture@localhost','commit','-qm','fixture');const e=evidenceInventory(d);writeFileSync(join(d,'evidence','receipt.txt'),'changed');assert.throws(()=>verifyInventory(d,e),/evidence_inventory_mismatch/)
 log('0275',{trackedEntries:current.entries.length,inventorySha256:current.inventorySha256,tamperDenied:true,scope:'Inventory is unsigned, not independent validation.'})
}))

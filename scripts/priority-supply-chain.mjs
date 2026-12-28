import {readFileSync,statSync,lstatSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {scanSecrets,dependencyInventory} from '../src/priority-security.mjs'
const r=spawnSync('git',['ls-files','-z'],{encoding:'utf8',maxBuffer:2*1024*1024})
if(r.status!==0)throw Error('git_inventory_failed')
const files=r.stdout.split('\0').filter(f=>/^(?:src|public|ml|scripts|infra|postgres|\.github)\//.test(f)||['Dockerfile','package.json'].includes(f)).filter(f=>/\.(?:mjs|js|ts|py|sh|sql|yaml|yml|tf|json|html|css|md)$/.test(f)||f==='Dockerfile')
const findings=[],excluded=[]
for(const f of files){
 if(lstatSync(f).isSymbolicLink()||statSync(f).size>512000){excluded.push(f);continue}
 for(const finding of scanSecrets(readFileSync(f,'utf8')).findings)findings.push({file:f,...finding})
}
const lock=dependencyInventory(JSON.parse(readFileSync('package-lock.json','utf8')))
console.log(JSON.stringify({filesScanned:files.length-excluded.length,excluded,findings,lockfile:lock,scope:'Local tracked source subset and declared lockfile integrity. No secret value emitted; no live vulnerability query.'},null,2))
if(findings.length||lock.missingIntegrity||excluded.length)process.exitCode=1

import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {readFileSync,lstatSync,realpathSync} from 'node:fs'
import {resolve,relative,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function git(root,args){
 const r=spawnSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024,timeout:10000})
 if(r.status!==0||r.error)throw Error('repository_unavailable');return r.stdout.trimEnd()
}
export function sourceIdentity(root){
 const actual=git(root,['rev-parse','--show-toplevel'])
 if(realpathSync(actual)!==realpathSync(root))throw Error('repository_root_required')
 const config=JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'))
 if(config.name!=='nexus-titan')throw Error('not_titan_repository')
 const head=git(root,['rev-parse','HEAD'])
 return {name:config.name,version:config.version,head,historyCount:Number(git(root,['rev-list','--count','HEAD'])),scope:'Actual independent local Git repository; remote hosting and branch protections not certified.'}
}
export function evidenceInventory(root){
 const identity=sourceIdentity(root)
 const paths=git(root,['ls-files','-z','--','evidence']).split('\0').filter(Boolean).sort()
 const entries=paths.map(path=>{
  const absolute=resolve(root,path),rel=relative(resolve(root),absolute)
  if(!rel.startsWith('evidence'+sep)||rel!==path.split('/').join(sep))throw Error('evidence_path_invalid')
  const st=lstatSync(absolute);if(!st.isFile()||st.isSymbolicLink()||st.size>20*1024*1024)throw Error('evidence_file_invalid')
  const bytes=readFileSync(absolute);return {path,bytes:bytes.length,sha256:digest(bytes)}
 })
 if(!entries.length)throw Error('evidence_inventory_empty')
 return {identity,entries,inventorySha256:digest(JSON.stringify(entries)),scope:'Tracked evidence bytes and digests; no claim that evidence contents establish independent acceptance. Untracked files excluded.'}
}
export function verifyInventory(root,expected){
 if(!expected||!Array.isArray(expected.entries)||expected.inventorySha256!==digest(JSON.stringify(expected.entries)))throw Error('evidence_manifest_invalid')
 const current=evidenceInventory(root)
 if(current.inventorySha256!==expected.inventorySha256)throw Error('evidence_inventory_mismatch')
 return {verified:true,entries:current.entries.length,inventorySha256:current.inventorySha256}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,manifest]=process.argv.slice(2),root=process.cwd()
 if(mode==='verify'&&manifest)console.log(JSON.stringify(verifyInventory(root,JSON.parse(readFileSync(manifest,'utf8'))),null,2))
 else if(!mode||mode==='export')console.log(JSON.stringify(evidenceInventory(root),null,2))
 else throw Error('usage: node scripts/priority-evidence-inventory.mjs [export|verify path]')
}

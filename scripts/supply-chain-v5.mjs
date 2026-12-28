import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {arch,platform} from 'node:os'
const dest=process.argv[2]||'evidence/v5/supply-chain';mkdirSync(dest,{recursive:true})
const run=(cmd,args)=>{const p=spawnSync(cmd,args,{encoding:'utf8',maxBuffer:16*1024*1024,timeout:60000});if(p.status!==0)throw Error(cmd+' failed exit '+p.status);return p.stdout}
const sbom=JSON.parse(run('npm',['sbom','--sbom-format','cyclonedx','--package-lock-only','--ignore-scripts']))
writeFileSync(dest+'/npm.cdx.json',JSON.stringify(sbom,null,2)+'\n')
const py=JSON.parse(run(process.env.TITAN_PYTHON||'python3',['-c','import json,importlib.metadata as m; print(json.dumps([{ "name": n, "version": m.version(n)} for n in ("numpy","Pillow")]))']))
const files=run('git',['ls-files','-co','--exclude-standard','-z']).split('\0').filter(x=>/^(src|ml|public|migrations|postgres|tests|scripts|infra|\.github)\//.test(x)||['Dockerfile','package.json','package-lock.json','requirements.txt','requirements-dev.txt'].includes(x))
const inventory=Object.fromEntries([...new Set(files)].sort().map(f=>[f,createHash('sha256').update(readFileSync(f)).digest('hex')]))
const report={generatedAt:new Date().toISOString(),baseCommit:run('git',['rev-parse','HEAD']).trim(),workingTreeDirty:run('git',['status','--porcelain']).length>0,platform:platform(),arch:arch(),node:process.version,python:py,npmSbomComponents:sbom.components?.length??0,inventory,scope:'Unsigned local source and dependency inventory; no signed provenance, vulnerability scan, image SBOM or SLSA level claimed.'}
writeFileSync(dest+'/source-inventory.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({components:report.npmSbomComponents,sourceFiles:files.length,python:py,scope:report.scope}))

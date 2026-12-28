import {rotateRootCopy} from '../src/rotate-root-copy.mjs'
import {spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
const [source,destination]=process.argv.slice(2)
if(process.env.TITAN_ROOT_ROTATION_CONFIRM!=='YES_OFFLINE_PRIVATE_COPY'||!source||!destination)throw Error('Explicit offline private-copy confirmation required; source and new destination required')
const handles=spawnSync('lsof',['-t','--',...[source,source+'-wal',source+'-shm'].filter(existsSync)],{encoding:'utf8',timeout:10000})
if(handles.error||![0,1].includes(handles.status)||handles.stderr.trim()||handles.stdout.trim())throw Error('Stop all SQLite writers; cannot verify closed source')
console.log(JSON.stringify(rotateRootCopy(source,destination,process.env.TITAN_KEY,process.env.TITAN_NEW_KEY),null,2))

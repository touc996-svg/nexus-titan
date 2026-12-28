import {openStore} from '../src/store.mjs'
import {backupStore} from '../src/backup.mjs'
import {rotateDataKeys} from '../src/rotate-data-keys.mjs'
import {existsSync} from 'node:fs'
const [db,backup,epoch]=process.argv.slice(2)
if(process.env.TITAN_ROTATION_CONFIRM!=='YES_OFFLINE_SQLITE_BACKUP_AND_ROTATE'||!db||!existsSync(db)||!backup||!epoch)throw Error('Stop all TITAN processes, drain queues; provide existing SQLite path, new private backup path and new epoch; explicit TITAN_ROTATION_CONFIRM required.')
const s=openStore(db)
try{const saved=backupStore(s,backup);console.log(JSON.stringify({backup:saved}));console.log(JSON.stringify(rotateDataKeys(s,epoch),null,2))}finally{s.close()}

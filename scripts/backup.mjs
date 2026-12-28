import {openStore} from '../src/store.mjs'
import {backupStore,restoreStore} from '../src/backup.mjs'
const [mode,source,destination,digest]=process.argv.slice(2)
if(mode==='backup'){const s=openStore(source);try{console.log(JSON.stringify(backupStore(s,destination)))}finally{s.close()}}
else if(mode==='restore')console.log(JSON.stringify(restoreStore(source,destination,process.env.TITAN_KEY,digest)))
else throw Error('backup <source> <new-destination> | restore <snapshot> <new-destination> <sha256>')

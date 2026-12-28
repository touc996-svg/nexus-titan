import {openConfiguredStore} from '../src/configured-store.mjs'
import {issueRecovery} from '../src/recovery.mjs'
if(process.env.TITAN_RECOVERY_OWNERSHIP_VERIFIED!=='YES')throw Error('Verify account ownership out of band before issuing a recovery secret.')
const s=openConfiguredStore();try{const r=issueRecovery(s,process.env.TITAN_TENANT,process.env.TITAN_USERNAME);console.log(JSON.stringify(r))}finally{s.close()}

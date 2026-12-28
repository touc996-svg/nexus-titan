import {openConfiguredStore} from '../src/configured-store.mjs'
import {enrollAdmin} from '../src/mfa.mjs'
const s=openConfiguredStore();try{console.log(enrollAdmin(s,process.env.TITAN_TENANT,process.env.TITAN_USERNAME,process.env.TITAN_TOTP_SECRET,process.env.TITAN_TOTP_CODE))}finally{s.close()}

import {openStore} from '../src/store.mjs'
import {enrollAdmin} from '../src/mfa.mjs'
const s=openStore();try{console.log(enrollAdmin(s,process.env.TITAN_TENANT,process.env.TITAN_USERNAME,process.env.TITAN_TOTP_SECRET,process.env.TITAN_TOTP_CODE))}finally{s.close()}

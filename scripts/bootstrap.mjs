import {createUser} from '../src/store.mjs'
import {openConfiguredStore} from '../src/configured-store.mjs'
const {TITAN_TENANT,TITAN_USERNAME,TITAN_PASSWORD,TITAN_ROLE}=process.env
if(!TITAN_TENANT||!TITAN_USERNAME||!TITAN_PASSWORD)throw Error('Set TITAN_KEY, TITAN_TENANT, TITAN_USERNAME, TITAN_PASSWORD (14+ chars); optional TITAN_ROLE')
const s=openConfiguredStore();try{console.log('Created account',createUser(s,{tenant:TITAN_TENANT,username:TITAN_USERNAME,password:TITAN_PASSWORD,role:TITAN_ROLE||'manager'}))}finally{s.close()}

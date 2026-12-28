// Disposable browser fixture; no user data. Outputs just two test TOTP codes.
import {openStore,createUser} from '../src/store.mjs'
import {fixture} from '../src/fixture.mjs'
import {enqueueTraining,workOnce,transitionModel} from '../src/runtime.mjs'
import {enrollAdmin,totp} from '../src/mfa.mjs'
import {agentCreate,agentTransition} from '../src/agents.mjs'
const s=openStore(),t='browser-fixture',username='manager'
try{
 const id=createUser(s,{tenant:t,username,password:process.env.TITAN_PASSWORD,role:'manager'}),u={tenant:t,id,role:'manager'}
 for(const seed of [42,43]){const input=fixture();input.parameters.seed=seed;const q=enqueueTraining(s,u,{name:'Browser model '+seed,input});await workOnce(s);transitionModel(s,u,q.modelId,'review');transitionModel(s,u,q.modelId,'publish')}
 const def=agentCreate(s,u,{name:'Browser scheduled synthesis',config:{nodes:[{id:'done',tool:'synthesis',args:{},dependsOn:[]}],toolGrants:['synthesis'],maxCalls:1,timeoutMs:1000}});agentTransition(s,u,def.id,'publish')
 const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000);enrollAdmin(s,t,username,secret,totp(secret,step-2),(step-2)*30000)
 console.log(JSON.stringify({login:totp(secret,step-1),stepup:totp(secret,step)}))
}finally{s.close()}

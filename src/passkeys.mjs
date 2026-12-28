// Opt-in local WebAuthn administrative step-up. All authenticator verification is delegated to SimpleWebAuthn.
import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {list,read,put,remove} from './enterprise-records.mjs'
import {requireStep} from './enterprise-v5.mjs'
function config(){
 if(process.env.TITAN_PASSKEY_ENABLE!=='YES_LOCAL_WEBAUTHN')return null
 let origin;try{origin=new URL(process.env.TITAN_PASSKEY_ORIGIN)}catch{return null}
 if(origin.protocol!=='http:'||origin.hostname!=='localhost'||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password)return null
 return {origin:origin.origin,rpID:'localhost'}
}
async function library(){try{return await import('@simplewebauthn/server')}catch{requireAccess(false,'passkey_library_unavailable',503)}}
function active(s,u,token){
 requireAccess(u.role==='manager'&&s.get("SELECT u.id FROM users u JOIN sessions ss ON ss.user_id=u.id WHERE u.tenant=? AND u.id=? AND u.active=1 AND u.role='manager' AND ss.digest=? AND ss.expires>?",u.tenant,u.id,sha(token),Date.now()),'manager_session_required',403)
}
const records=(s,u)=>list(s,u.tenant,'passkey',500).filter(r=>r.data.owner===u.id)
const credentialId=(u,id)=>sha(u.id+':'+id)
const challengeId=(token,kind)=>sha(token+':'+kind)
export async function passkeyStatus(s,u){
 const c=config();if(!c)return {configured:false,credentials:[]}
 try{await library()}catch{return {configured:false,reason:'passkey_library_unavailable',credentials:[]}}
 return {configured:true,origin:c.origin,credentials:records(s,u).map(r=>({id:r.id,created:r.created,deviceType:r.data.deviceType,backedUp:r.data.backedUp}))}
}
export async function passkeyOperation(s,u,token,op,b){
 const cf=config();requireAccess(cf,'passkeys_not_configured',503);active(s,u,token)
 requireAccess(b.confirm===true,'confirmation_required',403)
 const lib=await library(),t=u.tenant
 if(op==='revoke'){
  return s.tx(()=>{requireStep(s,u,token);const r=read(s,t,'passkey',b.id);requireAccess(r?.data.owner===u.id,'not_found',404);remove(s,t,'passkey',b.id);remove(s,t,'stepup',sha(token));s.audit(t,u.id,'passkey.revoked',r.id);return {revoked:true}})
 }
 const [kind,phase]=op.split('/')
 requireAccess(['register','authenticate'].includes(kind)&&['options','verify'].includes(phase),'not_found',404)
 if(kind==='register')requireStep(s,u,token)
 const id=challengeId(token,kind)
 if(phase==='options'){
  const keys=records(s,u)
  requireAccess(kind==='register'?keys.length<5:keys.length>0,'passkey_credential_count',409)
  const options=kind==='register'?await lib.generateRegistrationOptions({
   rpName:'NEXUS TITAN',rpID:cf.rpID,userID:Buffer.from(sha(t+':'+u.id),'hex'),userName:u.username,
   attestationType:'none',excludeCredentials:keys.map(r=>({id:r.data.credential.id})),
   authenticatorSelection:{residentKey:'preferred',userVerification:'required'},timeout:60000
  }):await lib.generateAuthenticationOptions({rpID:cf.rpID,userVerification:'required',allowCredentials:keys.map(r=>({id:r.data.credential.id})),timeout:60000})
  s.tx(()=>{active(s,u,token);if(kind==='register')requireStep(s,u,token)
   for(const r of list(s,t,'passkey_challenge',1000))if(r.data.expires<=Date.now())remove(s,t,'passkey_challenge',r.id)
   requireAccess(list(s,t,'passkey_challenge',1000).length<1000,'passkey_challenge_limit',429)
   put(s,t,'passkey_challenge',id,{owner:u.id,kind,challenge:options.challenge,expires:Date.now()+60000,origin:cf.origin})
  })
  return options
 }
 // Consume the challenge before asynchronous verification; replay and concurrent use fail closed.
 const challenge=s.tx(()=>{active(s,u,token);const r=read(s,t,'passkey_challenge',id);requireAccess(r?.data.owner===u.id&&r.data.kind===kind&&r.data.expires>Date.now()&&r.data.origin===cf.origin,'passkey_challenge_invalid',409);remove(s,t,'passkey_challenge',id);return r.data.challenge})
 const response=b.response
 requireAccess(response&&typeof response.id==='string'&&response.id.length<=2048,'passkey_response_invalid')
 if(kind==='register'){
  let result
  try{result=await lib.verifyRegistrationResponse({response,expectedChallenge:challenge,expectedOrigin:cf.origin,expectedRPID:cf.rpID,requireUserVerification:true})}catch{requireAccess(false,'passkey_verification_failed',403)}
  requireAccess(result?.verified&&result.registrationInfo?.credential,'passkey_verification_failed',403)
  const r=result.registrationInfo,c=r.credential,keyId=credentialId(u,c.id)
  return s.tx(()=>{active(s,u,token);requireStep(s,u,token)
   requireAccess(!records(s,u).some(x=>x.data.credential.id===c.id)&&records(s,u).length<5,'passkey_duplicate_or_limit',409)
   // Reject duplicates across users in the same tenant.
   requireAccess(!list(s,t,'passkey',500).some(x=>x.data.credential.id===c.id)&&list(s,t,'passkey',500).length<500,'passkey_duplicate_or_limit',409)
   put(s,t,'passkey',keyId,{owner:u.id,revision:1,credential:{id:c.id,publicKey:Buffer.from(c.publicKey).toString('base64url'),counter:c.counter},deviceType:r.credentialDeviceType,backedUp:r.credentialBackedUp})
   s.audit(t,u.id,'passkey.registered',keyId);return {registered:true,id:keyId}
  })
 }
 const keyId=credentialId(u,response.id),r=read(s,t,'passkey',keyId)
 requireAccess(r?.data.owner===u.id,'passkey_not_found',404);const c=r.data.credential
 let result
 try{result=await lib.verifyAuthenticationResponse({response,expectedChallenge:challenge,expectedOrigin:cf.origin,expectedRPID:cf.rpID,credential:{id:c.id,publicKey:Buffer.from(c.publicKey,'base64url'),counter:c.counter},requireUserVerification:true})}catch{requireAccess(false,'passkey_verification_failed',403)}
 requireAccess(result?.verified,'passkey_verification_failed',403)
 return s.tx(()=>{active(s,u,token)
  const current=read(s,t,'passkey',keyId);requireAccess(current?.data.owner===u.id&&current.data.revision===r.data.revision&&current.data.credential.counter===c.counter,'passkey_credential_changed',409)
  put(s,t,'passkey',keyId,{...r.data,revision:r.data.revision+1,credential:{...c,counter:result.authenticationInfo.newCounter}})
  const expires=Date.now()+300000
  put(s,t,'stepup',sha(token),{userId:u.id,expires,method:'passkey'})
  s.audit(t,u.id,'passkey.stepup',keyId);return {verified:true,expires}
 })
}

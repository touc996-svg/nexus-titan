import {randomBytes,randomUUID,createHash,createHmac,createCipheriv,createDecipheriv,hkdfSync} from 'node:crypto'
import {requireAccess} from './errors.mjs'
export const sha=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
export const uuid=()=>randomUUID()
export function storePrimitives(key,{all,run},backend,storedEpoch=null,auditHistory=null){
 requireAccess(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key),'TITAN_KEY must be 64 hex characters',500)
 key=key.toLowerCase()
 const k=Buffer.from(key,'hex')
 // Versioned data-encryption subkeys are domain separated from the retained root/audit key.
 // Root compromise is NOT remediated by changing the epoch.
 const validEpoch=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(x)
 const epoch=storedEpoch||process.env.TITAN_DATA_KEY_EPOCH||null
 requireAccess(epoch===null||validEpoch(epoch),'invalid_data_key_epoch',500)
 const subkey=v=>Buffer.from(hkdfSync('sha256',k,Buffer.from('nexus-titan:data-key:v2'),Buffer.from(v),32))
 const sealWithEpoch=(aad,value,v)=>{
  requireAccess(v===null||validEpoch(v),'invalid_data_key_epoch',500)
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',v===null?k:subkey(v),iv)
  cipher.setAAD(Buffer.from(v===null?aad:JSON.stringify(['titan:gcm:v2',v,aad])))
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()])
  const parts=[iv,cipher.getAuthTag(),ciphertext].map(b=>b.toString('base64')).join('.')
  return v===null?parts:'v2.'+v+'.'+parts
 }
 const seal=(aad,value)=>sealWithEpoch(aad,value,epoch)
 const open=(aad,value)=>{
  requireAccess(typeof value==='string','invalid_ciphertext',409)
  const parts=value.split('.'),v=parts.length===5&&parts[0]==='v2'?parts[1]:null
  requireAccess(v===null?parts.length===3:validEpoch(v),'invalid_ciphertext',409)
  const [iv,tag,body]=(v===null?parts:parts.slice(2)).map(x=>Buffer.from(x,'base64'))
  requireAccess(iv.length===12&&tag.length===16,'invalid_ciphertext',409)
  const c=createDecipheriv('aes-256-gcm',v===null?k:subkey(v),iv)
  c.setAAD(Buffer.from(v===null?aad:JSON.stringify(['titan:gcm:v2',v,aad])))
  c.setAuthTag(tag);return JSON.parse(Buffer.concat([c.update(body),c.final()]).toString())
 }
 const keyId=sha(key).slice(0,24)
 const auditKeys=auditHistory?.auditKeys??{},legacyKey=auditHistory?.legacyAuditKey??key
 const keyPattern=/^[a-f0-9]{64}$/i
 requireAccess(keyPattern.test(legacyKey)&&Object.keys(auditKeys).length<=8&&Object.entries(auditKeys).every(([id,v])=>/^[a-f0-9]{24}$/.test(id)&&keyPattern.test(v)&&sha(v).slice(0,24)===id),'audit_keyring_invalid',500)
 const mac=(signing,version,tenant,actor,event,target,created,nonce)=>createHmac('sha256',Buffer.from(signing,'hex')).update(JSON.stringify([version,tenant,actor,event,target,created,nonce])).digest('hex')
 const receipt=(tenant,actor,event,target,created,nonce)=>auditHistory?'v2.'+keyId+'.'+nonce+'.'+mac(key,'audit:v2:'+keyId,tenant,actor,event,target,created,nonce):nonce+'.'+mac(key,'audit:v1',tenant,actor,event,target,created,nonce)
 const audit=(tenant,actor,event,target)=>{const created=Date.now();return run('INSERT INTO audit(tenant,actor,event,target,created,receipt) VALUES(?,?,?,?,?,?)',tenant,actor,event,target,created,receipt(tenant,actor,event,target,created,uuid()))}
 const verifyAudit=tenant=>{const rows=all('SELECT * FROM audit WHERE tenant=? ORDER BY id',tenant);let verified=0,legacy=0,invalid=0
  for(const r of rows){if(!r.receipt){legacy++;continue}const p=r.receipt.split('.');let expected
   if(p.length===2)expected=mac(legacyKey,'audit:v1',r.tenant,r.actor,r.event,r.target,r.created,p[0])
   else if(p.length===4&&p[0]==='v2'){const signing=p[1]===keyId?key:auditKeys[p[1]];if(signing)expected=mac(signing,'audit:v2:'+p[1],r.tenant,r.actor,r.event,r.target,r.created,p[2])}
   if(expected&&expected===p.at(-1))verified++;else invalid++
  }return {verified,legacy,invalid,scope:`Per-record HMAC and append-only ${backend} triggers. Privileged deletion, truncation, replay and legacy integrity require external anchoring.`}
 }
 return {seal,open,sealWithEpoch,encryptionEpoch:epoch,audit,verifyAudit}
}

// Sentinel v2 is authenticated by the current data root. Old receipt keys are retained for verification, not new writes.
export function sentinelHistory(primitives,box){
 const v=primitives.open('titan:key-check:v1',box)
 if(v==='TITAN')return null
 requireAccess(v?.marker==='TITAN'&&v.version===2&&typeof v.legacyAuditKey==='string'&&v.auditKeys&&typeof v.auditKeys==='object'&&!Array.isArray(v.auditKeys),'wrong_key',500)
 return {legacyAuditKey:v.legacyAuditKey,auditKeys:v.auditKeys}
}

import {randomBytes,randomUUID,createHash,createHmac,createCipheriv,createDecipheriv} from 'node:crypto'
import {requireAccess} from './errors.mjs'
export const sha=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
export const uuid=()=>randomUUID()
export function storePrimitives(key,{all,run},backend){
 requireAccess(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key),'TITAN_KEY must be 64 hex characters',500)
 const k=Buffer.from(key,'hex')
 const seal=(aad,value)=>{const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,iv);cipher.setAAD(Buffer.from(aad));const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);return [iv,cipher.getAuthTag(),ciphertext].map(b=>b.toString('base64')).join('.')}
 const open=(aad,value)=>{const [iv,tag,body]=value.split('.').map(x=>Buffer.from(x,'base64'));const c=createDecipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(aad));c.setAuthTag(tag);return JSON.parse(Buffer.concat([c.update(body),c.final()]).toString())}
 const receipt=(tenant,actor,event,target,created,nonce)=>nonce+'.'+createHmac('sha256',k).update(JSON.stringify(['audit:v1',tenant,actor,event,target,created,nonce])).digest('hex')
 const audit=(tenant,actor,event,target)=>{const created=Date.now();return run('INSERT INTO audit(tenant,actor,event,target,created,receipt) VALUES(?,?,?,?,?,?)',tenant,actor,event,target,created,receipt(tenant,actor,event,target,created,uuid()))}
 const verifyAudit=tenant=>{const rows=all('SELECT * FROM audit WHERE tenant=? ORDER BY id',tenant);let verified=0,legacy=0,invalid=0;for(const r of rows){if(!r.receipt){legacy++;continue}if(r.receipt===receipt(r.tenant,r.actor,r.event,r.target,r.created,r.receipt.split('.')[0]))verified++;else invalid++}return {verified,legacy,invalid,scope:`Per-record HMAC and append-only ${backend} triggers. Privileged deletion, truncation, replay and legacy integrity require external anchoring.`}}
 return {seal,open,audit,verifyAudit}
}

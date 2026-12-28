import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {randomBytes,randomUUID,createHash,createCipheriv,createDecipheriv,scryptSync,timingSafeEqual} from 'node:crypto'
import {requireAccess} from './errors.mjs'
export const sha=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
export const uuid=()=>randomUUID()
export function openStore(path=process.env.TITAN_DB||'data/titan.sqlite',key=process.env.TITAN_KEY){
 requireAccess(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key),'TITAN_KEY must be 64 hex characters',500)
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700})
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
 db.exec('BEGIN IMMEDIATE')
 try{const v=db.prepare('PRAGMA user_version').get().user_version;if(v===0)db.exec(readFileSync(new URL('../migrations/001_foundation.sql',import.meta.url),'utf8'));else requireAccess(v===1||v===2,'unsupported_schema',500);if(v<2)db.exec(readFileSync(new URL('../migrations/002_advanced_model.sql',import.meta.url),'utf8'));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');db.close();throw e}
 const k=Buffer.from(key,'hex')
 const seal=(aad,value)=>{const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,iv);cipher.setAAD(Buffer.from(aad));const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);return [iv,cipher.getAuthTag(),ciphertext].map(b=>b.toString('base64')).join('.')}
 const open=(aad,value)=>{const [iv,tag,body]=value.split('.').map(x=>Buffer.from(x,'base64'));const c=createDecipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(aad));c.setAuthTag(tag);return JSON.parse(Buffer.concat([c.update(body),c.final()]).toString())}
 const get=(sql,...args)=>db.prepare(sql).get(...args),all=(sql,...args)=>db.prepare(sql).all(...args),run=(sql,...args)=>db.prepare(sql).run(...args)
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
 try{tx(()=>{const sentinel=get("SELECT value FROM store_meta WHERE key='encryption_sentinel'");if(sentinel){try{requireAccess(open('titan:key-check:v1',sentinel.value)==='TITAN','wrong_key',500)}catch{throw Error('wrong_key')}}else run("INSERT INTO store_meta VALUES('encryption_sentinel',?)",seal('titan:key-check:v1','TITAN'))})}catch(e){db.close();throw e}
 const audit=(tenant,actor,event,target)=>run('INSERT INTO audit(tenant,actor,event,target,created) VALUES(?,?,?,?,?)',tenant,actor,event,target,Date.now())
 return {db,get,all,run,tx,audit,seal,open,close:()=>db.close()}
}
export function passwordHash(password){requireAccess(typeof password==='string'&&password.length>=14&&password.length<=128,'password_length');const salt=randomBytes(16);return salt.toString('hex')+':'+scryptSync(password,salt,64).toString('hex')}
export function passwordMatches(password,hash){if(typeof password!=='string'||password.length>128)return false;const [salt,h]=hash.split(':');return timingSafeEqual(scryptSync(password,Buffer.from(salt,'hex'),64),Buffer.from(h,'hex'))}
export function createUser(s,{tenant,name,username,password,role='manager'}){
 requireAccess(/^[a-z0-9-]{2,36}$/.test(tenant)&&/^[a-z0-9_.-]{3,64}$/.test(username)&&['manager','engineer','employee'].includes(role),'invalid_identity')
 const hash=passwordHash(password),id=uuid()
 return s.tx(()=>{s.run('INSERT OR IGNORE INTO tenants(id,name) VALUES(?,?)',tenant,name||tenant);s.run('INSERT INTO users(id,tenant,username,password,role) VALUES(?,?,?,?,?)',id,tenant,username,hash,role);s.audit(tenant,id,'user.created',id);return id})
}

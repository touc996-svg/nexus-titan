import {openHardenedSQLite} from './sqlite-hardening.mjs'
import {readFileSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {uuid,storePrimitives,sentinelHistory} from './store-crypto.mjs'
export {sha,uuid} from './store-crypto.mjs'
import {requireAccess} from './errors.mjs'
export function openStore(path=process.env.TITAN_DB||'data/titan.sqlite',key=process.env.TITAN_KEY){
 requireAccess(typeof key==='string'&&/^[a-f0-9]{64}$/i.test(key),'TITAN_KEY must be 64 hex characters',500)
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700})
 const db=openHardenedSQLite(path);db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
 db.exec('BEGIN IMMEDIATE')
 try{const v=db.prepare('PRAGMA user_version').get().user_version;if(v===0)db.exec(readFileSync(new URL('../migrations/001_foundation.sql',import.meta.url),'utf8'));else requireAccess(v===1||v===2||v===3||v===4||v===5,'unsupported_schema',500);if(v<2)db.exec(readFileSync(new URL('../migrations/002_advanced_model.sql',import.meta.url),'utf8'));if(v<3)db.exec(readFileSync(new URL('../migrations/003_knowledge_twin.sql',import.meta.url),'utf8'));if(v<4)db.exec(readFileSync(new URL('../migrations/004_recovery.sql',import.meta.url),'utf8'));if(v<5)db.exec(readFileSync(new URL('../migrations/005_intelligence.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/006_enterprise_extension.sql',import.meta.url),'utf8'));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');db.close();throw e}
 const get=(sql,...args)=>db.prepare(sql).get(...args),all=(sql,...args)=>db.prepare(sql).all(...args),run=(sql,...args)=>db.prepare(sql).run(...args)
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
 const epoch=get("SELECT value FROM store_meta WHERE key='data_key_epoch'")?.value
 let primitives=storePrimitives(key,{all,run},'SQLite',epoch)
 try{tx(()=>{const sentinel=get("SELECT value FROM store_meta WHERE key='encryption_sentinel'");if(sentinel){try{const history=sentinelHistory(primitives,sentinel.value);if(history)primitives=storePrimitives(key,{all,run},'SQLite',epoch,history)}catch{throw Error('wrong_key')}}else run("INSERT INTO store_meta VALUES('encryption_sentinel',?)",primitives.seal('titan:key-check:v1','TITAN'))})}catch(e){db.close();throw e}
 return {db,get,all,run,tx,enterpriseV5:true,...primitives,close:()=>db.close()}
}
export function passwordHash(password){requireAccess(typeof password==='string'&&password.length>=14&&password.length<=128,'password_length');const salt=randomBytes(16);return salt.toString('hex')+':'+scryptSync(password,salt,64).toString('hex')}
export function passwordMatches(password,hash){if(typeof password!=='string'||password.length>128)return false;const [salt,h]=hash.split(':');return timingSafeEqual(scryptSync(password,Buffer.from(salt,'hex'),64),Buffer.from(h,'hex'))}
export function createUser(s,{tenant,name,username,password,role='manager'}){
 requireAccess(/^[a-z0-9-]{2,36}$/.test(tenant)&&/^[a-z0-9_.-]{3,64}$/.test(username)&&['manager','engineer','employee'].includes(role),'invalid_identity')
 const hash=passwordHash(password),id=uuid()
 return s.tx(()=>{if(s.backend==='postgresql'){requireAccess(s.tenant===tenant&&s.get('SELECT id FROM tenants WHERE id=?',tenant),'tenant_not_provisioned',403)}else s.run('INSERT OR IGNORE INTO tenants(id,name) VALUES(?,?)',tenant,name||tenant);s.run('INSERT INTO users(id,tenant,username,password,role) VALUES(?,?,?,?,?)',id,tenant,username,hash,role);s.audit(tenant,id,'user.created',id);return id})
}

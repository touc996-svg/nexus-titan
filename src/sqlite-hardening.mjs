// The service uses fixed SQL and ordinary tables, not FTS virtual tables.
// Defense in depth: this is NOT a vendor patch or a malicious-file sandbox.
import {DatabaseSync,constants as c} from 'node:sqlite'
import {isAbsolute} from 'node:path'
import {existsSync} from 'node:fs'
const backupTargets=new WeakMap()
export function openHardenedSQLite(path,options={}){
 const db=new DatabaseSync(path,{...options,allowExtension:false,defensive:true})
 try{
  if(typeof db.setAuthorizer!=='function')throw Error('sqlite_authorizer_required_node_24_10')
  db.exec('PRAGMA trusted_schema=OFF')
  if(db.prepare('PRAGMA trusted_schema').get().trusted_schema!==0)throw Error('sqlite_trusted_schema_disable_failed')
  // Existing foreign virtual/shadow tables are outside the TITAN schema.
  // Run before application reads or integrity checks.
  if(db.prepare('PRAGMA table_list').all().some(t=>t.type==='virtual'||t.type==='shadow'))throw Error('sqlite_virtual_schema_denied')
  db.setAuthorizer((action,arg1,arg2)=>{
   if(action===c.SQLITE_ATTACH)return backupTargets.has(db)&&arg1===backupTargets.get(db)?c.SQLITE_OK:c.SQLITE_DENY
   if(action===c.SQLITE_DETACH)return c.SQLITE_DENY
   if(action===c.SQLITE_CREATE_VTABLE||action===c.SQLITE_DROP_VTABLE)return c.SQLITE_DENY
   if(action===c.SQLITE_PRAGMA&&arg2!==null&&arg2!==undefined&&['trusted_schema','writable_schema','legacy_file_format'].includes(String(arg1).toLowerCase()))return c.SQLITE_DENY
   if(action===c.SQLITE_FUNCTION&&String(arg2).toLowerCase()==='load_extension')return c.SQLITE_DENY
   return c.SQLITE_OK
  })
  return db
 }catch(e){db.close();throw e}
}

// Only the internal synchronous backup operation may authorize the one
// ATTACH that SQLite implements internally for VACUUM INTO. Ordinary SQL,
// including directly prepared VACUUM INTO, remains denied.
export function vacuumIntoTrusted(db,destination){
 if(typeof destination!=='string'||!isAbsolute(destination)||existsSync(destination)||backupTargets.has(db))throw Error('sqlite_backup_target_denied')
 backupTargets.set(db,destination)
 try{db.prepare('VACUUM INTO ?').run(destination)}finally{backupTargets.delete(db)}
}

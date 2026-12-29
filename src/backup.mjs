import {quarantineRestoredEnterprise} from './enterprise-records.mjs'
import {openHardenedSQLite,vacuumIntoTrusted} from './sqlite-hardening.mjs'
import {mkdtempSync,rmSync,openSync,fstatSync,readSync,closeSync,constants,writeFileSync,chmodSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStore} from './store.mjs'
import {createHash} from 'node:crypto'
import {requireAccess} from './errors.mjs'
const max=64*1024*1024
function bytes(path){
 // Pin one descriptor, reject symlinks/nonregular files and cap actual reads.
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  const st=fstatSync(fd);requireAccess(st.isFile()&&st.size<=max,'backup_size_limit')
  const data=Buffer.alloc(st.size);let offset=0
  while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,null);requireAccess(n>0,'backup_changed_during_read');offset+=n}
  const after=fstatSync(fd);requireAccess(after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs,'backup_changed_during_read')
  return data
 }finally{closeSync(fd)}
}
function digest(data){return createHash('sha256').update(data).digest('hex')}
function verifyFile(path){const db=openHardenedSQLite(path,{readOnly:true});try{requireAccess(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','integrity_check_failed');requireAccess(db.prepare('PRAGMA foreign_key_check').all().length===0,'foreign_key_check_failed');return db.prepare('PRAGMA user_version').get().user_version}finally{db.close()}}
export function backupStore(s,destination){
 requireAccess(typeof destination==='string'&&!existsSync(destination),'backup_destination_exists');const dir=mkdtempSync(join(tmpdir(),'titan-backup-')),path=join(dir,'snapshot.sqlite')
 try{vacuumIntoTrusted(s.db,path);chmodSync(path,0o600);const schema=verifyFile(path),data=bytes(path);writeFileSync(destination,data,{flag:'wx',mode:0o600});return {schema,bytes:data.length,sha256:digest(data),integrity:'ok'}}finally{rmSync(dir,{recursive:true,force:true})}
}
export function restoreStore(source,destination,key,expectedSha){
 requireAccess(typeof expectedSha==='string'&&/^[0-9a-f]{64}$/.test(expectedSha),'backup_digest_required');const data=bytes(source);requireAccess(digest(data)===expectedSha,'backup_digest_mismatch');requireAccess(!['','-wal','-shm','-journal'].some(x=>existsSync(destination+x)),'backup_destination_exists')
 // Inspect exactly the pinned, digest-checked bytes in a private staging file,
 // not the original path a second time. No untrusted file is considered safe
 // merely because its operator-supplied digest matches.
 const dir=mkdtempSync(join(tmpdir(),'titan-restore-')),staged=join(dir,'verified.sqlite')
 try{writeFileSync(staged,data,{flag:'wx',mode:0o600});verifyFile(staged)}finally{rmSync(dir,{recursive:true,force:true})}
 writeFileSync(destination,data,{flag:'wx',mode:0o600});let s
 try{s=openStore(destination,key);const tenants=s.all('SELECT id FROM tenants');s.tx(()=>{s.run('DELETE FROM sessions');s.run('DELETE FROM password_recovery');quarantineRestoredEnterprise(s);for(const t of tenants)s.audit(t.id,'offline-operator','backup.restored',expectedSha)});return {integrity:'ok',tenants:tenants.length,sourceSha256:expectedSha,sessionsRevoked:true,recoveryTokensRevoked:true}}
 catch(e){s?.close();s=null;for(const suffix of ['', '-wal','-shm'])rmSync(destination+suffix,{force:true});throw e}finally{s?.close()}
}

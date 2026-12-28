import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync,statSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStore,createUser,sha} from '../src/store.mjs'
import {backupStore,restoreStore} from '../src/backup.mjs'
import {issueRecovery} from '../src/recovery.mjs'
test('TITAN-0205 local backup restore verification: live WAL snapshot, tenant records, encrypted key check, invalid digest, no overwrite, session and recovery revocation',()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-backup-test-')),key=randomBytes(32).toString('hex'),db=join(dir,'live.sqlite'),file=join(dir,'backup.sqlite'),out=join(dir,'restored.sqlite'),s=openStore(db,key)
 try{const u=createUser(s,{tenant:'alpha',username:'manager',password:'Backup test fixture password!'});createUser(s,{tenant:'beta',username:'manager',password:'Backup test fixture password!'});s.run('INSERT INTO sessions VALUES(?,?,?)',sha('token'),u,Date.now()+100000);issueRecovery(s,'alpha','manager');const b=backupStore(s,file);assert.equal(b.integrity,'ok');assert.equal(b.schema,4);assert.equal(statSync(file).mode&0o777,0o600);assert.throws(()=>backupStore(s,file),/backup_destination_exists/);assert.throws(()=>restoreStore(file,out,key,'0'.repeat(64)),/backup_digest_mismatch/);assert.throws(()=>restoreStore(file,out,'0'.repeat(64),b.sha256),/wrong_key/);assert.ok(!existsSync(out));const r=restoreStore(file,out,key,b.sha256);assert.equal(r.tenants,2);const restored=openStore(out,key);try{assert.equal(restored.get('SELECT count(*) n FROM users').n,2);assert.equal(restored.get('SELECT count(*) n FROM sessions').n,0);assert.equal(restored.get('SELECT count(*) n FROM password_recovery').n,0);assert.equal(restored.verifyAudit('alpha').invalid,0);assert.equal(restored.verifyAudit('beta').invalid,0);assert.ok(restored.get("SELECT id FROM audit WHERE tenant='alpha' AND event='backup.restored'"))}finally{restored.close()}assert.equal(s.get('SELECT count(*) n FROM sessions').n,1);console.log(JSON.stringify({capabilityId:'TITAN-0205',snapshot:b,restore:r,scope:'local SQLite only; not PostgreSQL/cloud disaster recovery'}))}finally{s.close();rmSync(dir,{recursive:true,force:true})}
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync,readFileSync,symlinkSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openHardenedSQLite} from '../src/sqlite-hardening.mjs'
import {openStore} from '../src/store.mjs'
import {backupStore,restoreStore} from '../src/backup.mjs'
import {exportPg} from '../scripts/pg-export.mjs'

test('real SQLite hardening rejects virtual tables and unsafe PRAGMA changes, preserves model store backup and export',()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-sqlite-guard-'))
 let s
 try{
  const key='a'.repeat(64)
  s=openStore(join(dir,'normal.sqlite'),key)
  assert.equal(s.get('PRAGMA trusted_schema').trusted_schema,0)
  for(const sql of ['CREATE VIRTUAL TABLE denied USING fts5(text)','PRAGMA trusted_schema=ON','PRAGMA writable_schema=ON',"SELECT load_extension('untrusted')"])assert.throws(()=>s.db.exec(sql))
  const backup=join(dir,'snapshot.sqlite'),restored=join(dir,'restored.sqlite')
  const receipt=backupStore(s,backup)
  assert.equal(receipt.integrity,'ok')
  assert.equal(restoreStore(backup,restored,key,receipt.sha256).integrity,'ok')
  assert.ok(exportPg(restored,join(dir,'export.sql')).store_meta>0)
  // Benign, locally constructed schema; no exploit payload.
  const foreign=join(dir,'foreign.sqlite')
  const d=new DatabaseSync(foreign)
  try{d.exec('CREATE VIRTUAL TABLE foreign_fts USING fts5(text)')}finally{d.close()}
  const original=readFileSync(foreign)
  assert.throws(()=>openHardenedSQLite(foreign,{readOnly:true}),/sqlite_virtual_schema_denied/)
  assert.deepEqual(readFileSync(foreign),original)
 }finally{s?.close();rmSync(dir,{recursive:true,force:true})}
})

test('SQLite external attach and direct vacuum export are denied; authorized restore pins digest-checked regular files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-restore-guard-')),key='b'.repeat(64)
 const s=openStore(join(dir,'source.sqlite'),key)
 try{
  const foreign=join(dir,'foreign.sqlite'),direct=join(dir,'unexpected.sqlite')
  const d=new DatabaseSync(foreign);d.exec('CREATE TABLE harmless(x)');d.close()
  assert.throws(()=>s.db.prepare('ATTACH DATABASE ? AS external').run(foreign))
  assert.throws(()=>s.db.prepare('VACUUM INTO ?').run(direct))
  assert.equal(existsSync(direct),false)
  const snapshot=join(dir,'snapshot.sqlite'),r=backupStore(s,snapshot)
  const link=join(dir,'alias.sqlite'),dest=join(dir,'restored.sqlite')
  symlinkSync(snapshot,link)
  assert.throws(()=>restoreStore(link,dest,key,r.sha256),e=>e.code==='ELOOP'||e.code==='EMLINK')
  assert.equal(existsSync(dest),false)
  writeFileSync(dest+'-wal','sentinel')
  assert.throws(()=>restoreStore(snapshot,dest,key,r.sha256),/backup_destination_exists/)
  assert.equal(readFileSync(dest+'-wal','utf8'),'sentinel')
  rmSync(dest+'-wal')
  assert.throws(()=>restoreStore(snapshot,dest,key,'0'.repeat(64)),/backup_digest_mismatch/)
  assert.equal(existsSync(dest),false)
  assert.equal(restoreStore(snapshot,dest,key,r.sha256).integrity,'ok')
  assert.throws(()=>s.db.prepare('ATTACH DATABASE ? AS external').run(foreign))
 }finally{s.close();rmSync(dir,{recursive:true,force:true})}
})

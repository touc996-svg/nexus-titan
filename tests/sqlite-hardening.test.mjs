import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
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

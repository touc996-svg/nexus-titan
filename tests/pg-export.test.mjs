import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,statSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {exportPg} from '../scripts/pg-export.mjs'
test('Schema 5 offline PostgreSQL staging COPY export preserves encrypted data and rejects overwrites',()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-pg-export-')),source=join(dir,'fixture.sqlite'),out=join(dir,'fixture.sql'),key=randomBytes(32).toString('hex')
 let s
 try{
 s=openStore(source,key);const user=createUser(s,{tenant:'alpha',username:'manager',password:'Synthetic password only!',role:'manager'})
 s.run('UPDATE tenants SET name=? WHERE id=?','A\tB\nC\\D','alpha');const marker=s.get("SELECT value FROM store_meta WHERE key='encryption_sentinel'").value
 const counts=exportPg(source,out),sql=readFileSync(out,'utf8')
 assert.equal(counts.users,1);assert.equal(counts.tenants,1);assert.equal(counts.semantic_indexes,0);assert.ok(sql.includes(marker));assert.ok(sql.includes('A\\tB\\nC\\\\D'));assert.ok(sql.includes('BEGIN;'));assert.ok(sql.endsWith('COMMIT;\n'));assert.match(sql,/target table not empty/);assert.match(sql,/setval\(pg_get_serial_sequence/);assert.equal(statSync(out).mode&0o777,0o600);assert.ok(!sql.includes('Synthetic password only!'));assert.throws(()=>exportPg(source,out),/no overwrite/);assert.equal(s.get('SELECT id FROM users WHERE id=?',user).id,user);assert.equal(s.get('PRAGMA user_version').user_version,5)
 s.db.exec('PRAGMA user_version=99');assert.throws(()=>exportPg(source,join(dir,'bad.sql')),/schema 5/);assert.equal(existsSync(join(dir,'bad.sql')),false)
 }finally{s?.close();rmSync(dir,{recursive:true,force:true})}
})

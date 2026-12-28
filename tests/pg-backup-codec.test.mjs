import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { sealPgBackup, openPgBackup, backupDigest, completedCatalogPipe } from '../src/pg-backup-codec.mjs'
test('backup encryption codec: authenticated header and contents, independent key, tamper/truncation rejection', () => {
  // Unit fixture only: PostgreSQL-specific archive validation occurs in the real pg_dump/restore test.
  const dump = Buffer.concat([Buffer.from('PGDMP'), randomBytes(700)])
  const backupKey = randomBytes(32).toString('hex'), titanKey = randomBytes(32).toString('hex')
  const blob = sealPgBackup(dump, { tenant: 'titan-demo', titanKey }, backupKey)
  const next = sealPgBackup(dump, { tenant: 'titan-demo', titanKey }, backupKey)
  assert.notDeepEqual(blob, next)
  assert.equal(blob.includes(Buffer.from(titanKey)), false)
  assert.equal(blob.includes(Buffer.from('titan-demo')), false)
  const decoded = openPgBackup(blob, backupKey)
  assert.deepEqual(decoded.dump, dump)
  assert.equal(decoded.metadata.titanKey, titanKey)
  assert.equal(decoded.metadata.dumpSha256, backupDigest(dump))
  assert.throws(() => openPgBackup(blob, randomBytes(32).toString('hex')), /authentication/)
  for (const offset of [0, 8, 20, 36, blob.length - 1]) {
    const modified = Buffer.from(blob); modified[offset] ^= 1
    assert.throws(() => openPgBackup(modified, backupKey))
  }
  assert.throws(() => openPgBackup(blob.subarray(0, blob.length - 1), backupKey))
  assert.throws(() => sealPgBackup(Buffer.from('not a pg dump'), { tenant: 'titan-demo', titanKey }, backupKey))
  assert.throws(() => sealPgBackup(dump, { tenant: 'invalid tenant!', titanKey }, backupKey))
})

test('catalog-only EPIPE accepted after successful exit; restore and other failures rejected', () => {
  const r = { status: 0, signal: null, error: { code: 'EPIPE' }, stdout: Buffer.from('TOC') }
  assert.equal(completedCatalogPipe('pg_restore', ['--list'], r), true)
  assert.equal(completedCatalogPipe('pg_restore', ['--exit-on-error'], r), false)
  assert.equal(completedCatalogPipe('pg_dump', ['--list'], r), false)
  assert.equal(completedCatalogPipe('pg_restore', ['--list'], { ...r, status: 1 }), false)
  assert.equal(completedCatalogPipe('pg_restore', ['--list'], { ...r, signal: 'SIGTERM' }), false)
  assert.equal(completedCatalogPipe('pg_restore', ['--list'], { ...r, error: { code: 'ENOBUFS' } }), false)
  assert.equal(completedCatalogPipe('pg_restore', ['--list'], { ...r, stdout: Buffer.alloc(0) }), false)
})

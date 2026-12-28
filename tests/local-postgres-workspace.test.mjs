import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { openStore, createUser } from '../src/store.mjs'
import { enqueueTraining } from '../src/runtime.mjs'
import { fixture } from '../src/fixture.mjs'
import { inspectSource, snapshotSource } from '../scripts/local-postgres-workspace.mjs'

test('persistent cutover: verify SQLite key, tenant, integrity, audit and independent backup; deny active jobs', async () => {
  const d = mkdtempSync(join(tmpdir(), 'titan-cutover-check-'))
  const path = join(d, 'source.sqlite'), copy = join(d, 'copy.sqlite'), key = randomBytes(32).toString('hex')
  let s
  try {
    s = openStore(path, key)
    const owner = createUser(s, { tenant: 'titan-demo', username: 'manager', password: 'synthetic-password-12345' })
    const q = enqueueTraining(s, { id: owner, tenant: 'titan-demo', role: 'manager' }, { name: 'test model', input: fixture() })
    s.close(); s = null
    assert.deepEqual(inspectSource(path, key, 'titan-demo'), { tenants: ['titan-demo'], models: 1, users: 1, jobs: 1, agents: 0 })
    assert.throws(() => inspectSource(path, randomBytes(32).toString('hex'), 'titan-demo'), /key check failed/)
    assert.throws(() => inspectSource(path, key, 'missing'), /Tenant not found/)
    await snapshotSource(path, copy)
    assert.equal(statSync(copy).mode & 0o777, 0o600)
    assert.deepEqual(inspectSource(copy, key, 'titan-demo'), inspectSource(path, key, 'titan-demo'))
    await assert.rejects(snapshotSource(path, copy), /must be new/)
    s = openStore(path, key); s.run("UPDATE jobs SET status='running' WHERE id=?", q.jobId); s.close(); s = null
    assert.throws(() => inspectSource(path, key, 'titan-demo'), /Running jobs remain/)
    assert.equal(inspectSource(copy, key, 'titan-demo').jobs, 1)
  } finally {
    if (s) s.close()
    rmSync(d, { recursive: true, force: true })
  }
})

// Authenticated, bounded local PostgreSQL backup envelope. No secrets in the cleartext header.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
const MAGIC = Buffer.from('TITANPG1')
export const MAX_DUMP = 64 * 1024 * 1024
const MAX_META = 4096
export const MAX_ENVELOPE = MAX_DUMP + MAX_META + 64
const digest = value => createHash('sha256').update(value).digest('hex')
const hex = x => typeof x === 'string' && /^[0-9a-f]{64}$/i.test(x)
function keyBuffer(key) { if (!hex(key)) throw Error('invalid backup key'); return Buffer.from(key, 'hex') }
function metadataValid(m) {
  return m?.format === 1 && m.schema === 5 && m.database === 'titan_dedicated' &&
    m.runtimeRole === 'titan_runtime_local' && /^[a-z0-9-]{2,36}$/.test(m.tenant || '') &&
    hex(m.titanKey) && hex(m.dumpSha256) && Number.isFinite(Date.parse(m.created))
}
export function sealPgBackup(dump, { tenant, titanKey }, backupKey) {
  if (!Buffer.isBuffer(dump) || dump.length < 5 || dump.length > MAX_DUMP || dump.subarray(0, 5).toString() !== 'PGDMP') throw Error('invalid or oversized PostgreSQL custom dump')
  const metadata = { format: 1, schema: 5, database: 'titan_dedicated', runtimeRole: 'titan_runtime_local', tenant, titanKey, created: new Date().toISOString(), dumpSha256: digest(dump) }
  if (!metadataValid(metadata)) throw Error('invalid PostgreSQL backup metadata')
  const json = Buffer.from(JSON.stringify(metadata))
  if (json.length > MAX_META) throw Error('backup metadata too large')
  const len = Buffer.alloc(4); len.writeUInt32BE(json.length)
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyBuffer(backupKey), iv)
  c.setAAD(MAGIC)
  const encrypted = Buffer.concat([c.update(len), c.update(json), c.update(dump), c.final()])
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), encrypted])
}
export function openPgBackup(envelope, backupKey) {
  if (!Buffer.isBuffer(envelope) || envelope.length > MAX_ENVELOPE || envelope.length < 8 + 12 + 16 + 4 || !envelope.subarray(0, 8).equals(MAGIC)) throw Error('invalid backup envelope')
  let plain
  try {
    const d = createDecipheriv('aes-256-gcm', keyBuffer(backupKey), envelope.subarray(8, 20))
    d.setAAD(MAGIC); d.setAuthTag(envelope.subarray(20, 36))
    plain = Buffer.concat([d.update(envelope.subarray(36)), d.final()])
  } catch { throw Error('backup authentication failed') }
  const n = plain.readUInt32BE(0)
  if (n < 1 || n > MAX_META || n + 4 > plain.length) throw Error('invalid backup metadata length')
  let metadata
  try { metadata = JSON.parse(plain.subarray(4, 4 + n).toString('utf8')) } catch { throw Error('invalid backup metadata') }
  const dump = plain.subarray(4 + n)
  if (!metadataValid(metadata) || dump.length > MAX_DUMP || dump.subarray(0, 5).toString() !== 'PGDMP' || digest(dump) !== metadata.dumpSha256) throw Error('backup contents failed validation')
  return { metadata, dump }
}
export const backupDigest = digest

// pg_restore --list may exit after reading the TOC, before consuming the archive.
// Node then reports EPIPE while the child exits successfully. Never allow that
// exception for a full restoration, or for a nonzero exit, signal or empty TOC.
export function completedCatalogPipe(command, args, result) {
  return command === 'pg_restore' && args.length === 1 && args[0] === '--list' &&
    result.status === 0 && result.signal === null && result.error?.code === 'EPIPE' &&
    !!result.stdout?.length
}

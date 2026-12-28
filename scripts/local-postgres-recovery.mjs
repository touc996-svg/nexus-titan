import {quarantineRestoredEnterprise} from '../src/enterprise-records.mjs'
// Local persistent PostgreSQL backup, authenticated recovery drill, and operations status.
// Never restores over the live workspace. No remote/cloud targets.
import { existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync, lstatSync, readdirSync, unlinkSync, linkSync, openSync, closeSync, fsyncSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { openPostgresStore } from '../src/postgres-store.mjs'
import { MAX_DUMP, MAX_ENVELOPE, sealPgBackup, openPgBackup, backupDigest, completedCatalogPipe } from '../src/pg-backup-codec.mjs'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = join(homedir(), '.nexus-titan-postgres'), backupDir = join(root, 'backups'), keyPath = join(root, 'backup-key')
const socket = join(root, 's'), data = join(root, 'data'), database = 'titan_dedicated', role = 'titan_runtime_local', admin = userInfo().username
const bin = process.env.TITAN_PG_BIN, pgPort = '55434'
process.umask(0o077)
const check = (ok, message) => { if (!ok) throw Error(message) }
const fresh = (path, bytes) => writeFileSync(path, bytes, { flag: 'wx', mode: 0o600, flush: true })
function owned(path, directory = false) {
  const s = lstatSync(path)
  check((directory ? s.isDirectory() : s.isFile()) && !s.isSymbolicLink() && s.uid === process.getuid() && !(s.mode & 0o077), 'Not a private owner-only ' + (directory ? 'directory' : 'file') + ': ' + path)
  return s
}
function readPrivate(path, max = 8192) {
  const s = owned(path); check(s.size <= max, 'File exceeds local pilot limit: ' + basename(path))
  return readFileSync(path)
}
function workspace() {
  owned(root, true)
  const s = JSON.parse(readPrivate(join(root, 'workspace.json')).toString())
  check(s.version === 1 && s.database === database && /^[a-z0-9-]{2,36}$/.test(s.tenant), 'Invalid workspace marker')
  return s
}
function run(cmd, args, input, limit = 4_000_000) {
  // Do not inherit PG connection overrides or expose raw pg errors, rows or passwords in public output.
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (/^PG[A-Z]/.test(k)) delete env[k]
  const r = spawnSync(join(bin, cmd), args, { env, input, timeout: 180000, maxBuffer: limit, cwd: repo })
  if ((r.error && !completedCatalogPipe(cmd, args, r)) || r.status !== 0) {
    // PostgreSQL diagnostics can contain data. Keep them private; do not echo them.
    const failureLog = join(root, 'recovery-errors.log')
    if (!existsSync(failureLog)) fresh(failureLog, '')
    owned(failureLog)
    appendFileSync(failureLog, Buffer.concat([Buffer.from(new Date().toISOString() + ' ' + cmd + ' exit ' + r.status + ' error ' + (r.error?.code || 'none') + '\n'), (r.stderr || Buffer.alloc(0)).subarray(0, 200_000), Buffer.from('\n')]))
    throw Error(cmd + ' failed (exit ' + (r.status ?? 'unknown') + ', error ' + (r.error?.code || 'none') + '); inspect private log ' + failureLog)
  }
  return r.stdout
}
function clusterRunning(clusterData) {
  return spawnSync(join(bin, 'pg_ctl'), ['-D', clusterData, 'status'], { stdio: 'ignore' }).status === 0
}
function psql(sock, port, db, sql) {
  return run('psql', ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', sock, '-p', port, '-U', admin, '-d', db], Buffer.from(sql)).toString().trim()
}
function names() {
  if (!existsSync(backupDir)) return []
  owned(backupDir, true)
  return readdirSync(backupDir).filter(n => /^titan-pg-[0-9TZ-]+-[a-f0-9]{12}\.tpg$/.test(n)).sort()
}
function getBackupKey(create = false) {
  if (!existsSync(keyPath)) {
    check(create && names().length === 0, 'Backup key missing: recover the original backup-key; never regenerate it over existing backups')
    fresh(keyPath, randomBytes(32).toString('hex') + '\n')
  }
  const key = readPrivate(keyPath).toString().trim()
  check(/^[0-9a-f]{64}$/i.test(key), 'Invalid backup encryption key')
  return key
}
function readBackup(name = 'latest') {
  const list = names()
  const selected = name === 'latest' ? list.at(-1) : name
  check(selected && list.includes(selected), 'Backup not found in the private workspace')
  const bytes = readPrivate(join(backupDir, selected), MAX_ENVELOPE)
  const opened = openPgBackup(bytes, getBackupKey())
  return { ...opened, name: selected, digest: backupDigest(bytes), bytes: bytes.length }
}
function durableWrite(path, bytes) {
  const partial = path + '.partial-' + randomBytes(6).toString('hex')
  let fd
  try {
    fd = openSync(partial, 'wx', 0o600); writeFileSync(fd, bytes); fsyncSync(fd); closeSync(fd); fd = undefined
    // Publish only a complete file; exclusive link never overwrites an existing backup.
    linkSync(partial, path)
  } finally {
    if (fd !== undefined) closeSync(fd)
    if (existsSync(partial)) unlinkSync(partial)
  }
}
function dumpCatalog(dump) {
  const list = run('pg_restore', ['--list'], dump).toString()
  for (const table of ['store_meta', 'tenants', 'users', 'models', 'audit', 'agent_definitions', 'tenant_role_map'])
    check(new RegExp('TABLE DATA titan ' + table + '(?: |$)', 'm').test(list), 'Backup missing expected table data: ' + table)
}
function createBackup() {
  const s = workspace()
  check(clusterRunning(data), 'Start the dedicated PostgreSQL cluster before backup')
  if (!existsSync(backupDir)) mkdirSync(backupDir, { mode: 0o700 })
  owned(backupDir, true)
  // The pilot provisions one runtime login. Fail rather than creating an unrestorable multi-role archive.
  const mapped = psql(socket, pgPort, database, "SELECT role_name::text || ':' || tenant FROM titan.tenant_role_map ORDER BY role_name;")
  check(mapped === role + ':' + s.tenant, 'Unexpected tenant role mapping; operator-specific recovery required')
  const key = getBackupKey(true), titanKey = readPrivate(join(root, 'key')).toString().trim()
  const dump = run('pg_dump', ['-w', '-Fc', '-h', socket, '-p', pgPort, '-U', admin, database], undefined, MAX_DUMP)
  dumpCatalog(dump)
  const sealed = sealPgBackup(dump, { tenant: s.tenant, titanKey }, key)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const name = 'titan-pg-' + stamp + '-' + randomBytes(6).toString('hex') + '.tpg'
  durableWrite(join(backupDir, name), sealed)
  const verified = readBackup(name)
  console.log(JSON.stringify({ result: 'PASS: encrypted PostgreSQL backup, catalog and authentication verified', file: join(backupDir, name), bytes: verified.bytes, sha256: verified.digest, created: verified.metadata.created, tenant: s.tenant, restoration: 'not yet drilled' }, null, 2))
}
function verify(name) {
  workspace()
  const b = readBackup(name)
  dumpCatalog(b.dump)
  console.log(JSON.stringify({ result: 'PASS: authenticated backup and PostgreSQL archive catalog', file: b.name, sha256: b.digest, bytes: b.bytes, created: b.metadata.created, tenant: b.metadata.tenant }, null, 2))
}
function drill(name) {
  workspace()
  check(process.env.TITAN_PG_DRILL_CONFIRM === 'YES_PRIVATE_DISPOSABLE_RESTORE', 'Explicit private disposable restore confirmation required')
  const b = readBackup(name)
  dumpCatalog(b.dump)
  const tmp = mkdtempSync('/tmp/titan-pg-drill-'), scratchData = join(tmp, 'data'), scratchSocket = join(tmp, 's'), scratchPort = '55435'
  mkdirSync(scratchSocket, { mode: 0o700 })
  let store, result
  try {
    run('initdb', ['-D', scratchData, '-U', admin, '--locale=C', '--encoding=UTF8', '--auth-local=peer', '--auth-host=scram-sha-256'])
    writeFileSync(join(scratchData, 'pg_hba.conf'), 'local all ' + admin + ' peer\nlocal ' + database + ' ' + role + ' scram-sha-256\nlocal all all reject\n', { mode: 0o600 })
    run('pg_ctl', ['-D', scratchData, '-l', join(tmp, 'postgres.log'), '-o', "-k " + scratchSocket + " -p " + scratchPort + " -c listen_addresses='' -c unix_socket_permissions=0700", '-w', 'start'])
    run('createdb', ['-w', '-h', scratchSocket, '-p', scratchPort, '-U', admin, database])
    const pwd = randomBytes(32).toString('hex')
    psql(scratchSocket, scratchPort, database, "CREATE ROLE titan_tenant_access_no_login NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; CREATE ROLE " + role + " LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '" + pwd + "'; GRANT titan_tenant_access_no_login TO " + role + ";")
    run('pg_restore', ['--exit-on-error', '--single-transaction', '--no-owner', '-w', '-h', scratchSocket, '-p', scratchPort, '-U', admin, '-d', database], b.dump)
    // Old auth tokens are never accepted from a restored snapshot.
    psql(scratchSocket, scratchPort, database, 'DELETE FROM titan.sessions; DELETE FROM titan.password_recovery;')
    store = openPostgresStore({ host: scratchSocket, port: Number(scratchPort), database, user: role, tenant: b.metadata.tenant, password: pwd }, b.metadata.titanKey)
    check(store.health(), 'Restored runtime unhealthy')
    const restoredEnterprise=store.tx(()=>quarantineRestoredEnterprise(store))
    check(JSON.stringify(store.all('SELECT id FROM tenants').map(r => r.id)) === JSON.stringify([b.metadata.tenant]), 'Restored tenant role isolation failed')
    const audit = store.verifyAudit(b.metadata.tenant); check(!audit.invalid, 'Restored audit receipts failed')
    check(store.get('SELECT count(*) AS n FROM sessions').n === 0 && store.get('SELECT count(*) AS n FROM password_recovery').n === 0, 'Session revocation failed')
    const count = table => store.get('SELECT count(*) AS n FROM ' + table).n
    check(count('users') > 0, 'Restored tenant has no users')
    result = { result: 'PASS: authenticated backup restored in separate private PostgreSQL cluster', file: b.name, sha256: b.digest, tenant: b.metadata.tenant, users: count('users'), models: count('models'), jobs: count('jobs'), agentDefinitions: count('agent_definitions'), auditVerified: audit.verified, auditLegacy: audit.legacy, enterpriseSchedulesPaused: restoredEnterprise.paused, oldTokensRevoked: true, verifiedAt: new Date().toISOString() }
  } finally {
    try { store?.close() } finally {
      if (clusterRunning(scratchData)) {
        try { run('pg_ctl', ['-D', scratchData, '-m', 'fast', '-w', 'stop']) } catch { throw Error('Private drill cluster stop failed: ' + tmp) }
      }
      if (existsSync(join(scratchData, 'postmaster.pid'))) throw Error('Private drill cluster cleanup requires attention: ' + tmp)
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  const receipt = join(backupDir, 'drill-' + b.digest + '.json')
  if (!existsSync(receipt)) durableWrite(receipt, Buffer.from(JSON.stringify(result, null, 2) + '\n'))
  console.log(JSON.stringify(result, null, 2))
}
async function status() {
  const s = workspace(), list = names()
  const r = { tenant: s.tenant, clusterRunning: clusterRunning(data), http: 'unreachable', backupCount: list.length, latest: null }
  try {
    const reply = await fetch('http://127.0.0.1:8083/health', { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const body = await reply.json()
    r.http = reply.ok && body.status === 'ok' && body.database === 'postgresql' ? 'postgresql-ready' : 'unexpected-health-response'
  } catch {}
  if (list.length) {
    try {
      const b = readBackup()
      const receipt = join(backupDir, 'drill-' + b.digest + '.json')
      const drilled = existsSync(receipt) && JSON.parse(readPrivate(receipt).toString()).sha256 === b.digest
      r.latest = { file: b.name, created: b.metadata.created, ageHours: Number(((Date.now() - Date.parse(b.metadata.created)) / 3600000).toFixed(2)), authenticated: true, drillRecorded: drilled }
    } catch { r.latest = { authenticated: false, action: 'inspect backup/key' } }
  }
  console.log(JSON.stringify(r, null, 2))
  if (r.http !== 'postgresql-ready' || !r.clusterRunning || !r.latest?.authenticated || r.latest.ageHours > 36) process.exitCode = 1
}
function schedule() {
  workspace(); readBackup() // Never schedule before the initial backup has authenticated successfully.
  check(process.env.TITAN_BACKUP_SCHEDULE_CONFIRM === 'YES_LOCAL_ONLY', 'Explicit local daily backup confirmation required')
  const dir = join(homedir(), 'Library', 'LaunchAgents')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, 'com.nexus.titan.postgres-backup.plist'), out = join(root, 'scheduled-backup.log')
  if (!existsSync(out)) fresh(out, '')
  owned(out)
  const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
  const plist = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.nexus.titan.postgres-backup</string><key>ProgramArguments</key><array><string>' + esc(process.execPath) + '</string><string>' + esc(join(repo, 'scripts/local-postgres-recovery.mjs')) + '</string><string>backup</string></array><key>EnvironmentVariables</key><dict><key>TITAN_PG_BIN</key><string>' + esc(bin) + '</string></dict><key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>15</integer></dict><key>StandardOutPath</key><string>' + esc(out) + '</string><key>StandardErrorPath</key><string>' + esc(out) + '</string></dict></plist>\n'
  fresh(path, plist)
  console.log('Prepared daily local backup schedule at 03:15. Not activated:', path)
}
async function main() {
  check(process.platform === 'darwin' && process.getuid() !== 0, 'Non-root macOS dedicated TITAN workspace required')
  check(/^[a-z_][a-z0-9_]{0,62}$/.test(admin), 'Unsupported macOS admin username')
  check(typeof bin === 'string' && bin.startsWith('/') && existsSync(join(bin, 'pg_dump')), 'Set TITAN_PG_BIN to PostgreSQL 17 bin directory')
  const [command, name] = process.argv.slice(2)
  if (command === 'backup') createBackup()
  else if (command === 'verify') verify(name)
  else if (command === 'drill') drill(name)
  else if (command === 'status') await status()
  else if (command === 'schedule') schedule()
  else throw Error('Usage: backup | verify [filename] | drill [filename] | status | schedule')
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })

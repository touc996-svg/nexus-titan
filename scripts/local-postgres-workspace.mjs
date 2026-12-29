// Dedicated local PostgreSQL cutover. No cloud, existing PostgreSQL cluster, or ΩMEGA access.
import {openHardenedSQLite} from '../src/sqlite-hardening.mjs'
import {backup} from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { homedir, userInfo } from 'node:os'
import { existsSync, mkdirSync, lstatSync, realpathSync, readFileSync, writeFileSync, chmodSync, unlinkSync, appendFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { storePrimitives, sentinelHistory } from '../src/store-crypto.mjs'
import { openPostgresStore } from '../src/postgres-store.mjs'
import {rotateDataKeys} from '../src/rotate-data-keys.mjs'
import { exportPg } from './pg-export.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const home = realpathSync(homedir())
const root = join(home, '.nexus-titan-postgres')
const data = join(root, 'data'), socket = join(root, 's'), log = join(root, 'migration.log')
const state = join(root, 'workspace.json'), dbName = 'titan_dedicated', port = 55434
const role = 'titan_runtime_local', admin = userInfo().username
const pgBin = process.env.TITAN_PG_BIN
const privateMode = 0o600

function check(condition, message) { if (!condition) throw new Error(message) }
function privateFile(path) {
  const st = lstatSync(path)
  check(st.isFile() && !st.isSymbolicLink() && st.uid === process.getuid() && !(st.mode & 0o077), 'Not a private owner-only file: ' + path)
  return readFileSync(path, 'utf8')
}
function checkRoot() {
  const st = lstatSync(root)
  check(st.isDirectory() && !st.isSymbolicLink() && st.uid === process.getuid() && !(st.mode & 0o077), 'Invalid private TITAN workspace directory')
}
function writeNew(path, value) { writeFileSync(path, value, { flag: 'wx', mode: privateMode }) }
function baseEnv() {
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (/^PG[A-Z]/.test(k)) delete env[k]
  return env
}
function pg(command, args, { input, capture = false } = {}) {
  const r = spawnSync(join(pgBin, command), args, { input, env: baseEnv(), encoding: 'utf8', timeout: 180000, maxBuffer: 8_000_000, cwd: repo })
  if (existsSync(log)) appendFileSync(log, command + ' exit ' + r.status + '\n' + (r.stderr || '') + '\n', { mode: privateMode })
  check(!r.error && r.status === 0, command + ' failed. Details (may contain sensitive data): ' + log)
  return capture ? r.stdout.trim() : undefined
}
function psql(args, input) {
  return pg('psql', ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-h', socket, '-p', String(port), '-U', admin, '-d', dbName, ...args], { input, capture: true })
}
function running() {
  return spawnSync(join(pgBin, 'pg_ctl'), ['-D', data, 'status'], { env: baseEnv(), stdio: 'ignore' }).status === 0
}
function startCluster() {
  if (!running()) pg('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-w', 'start'])
}
function stopCluster() {
  if (running()) pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
}
function config(tenant, password) { return { host: socket, port, database: dbName, user: role, tenant, password } }
function stateRead() {
  checkRoot()
  const s = JSON.parse(privateFile(state))
  check(s.version === 1 && /^[a-z0-9-]{2,36}$/.test(s.tenant) && s.database === dbName, 'Invalid workspace marker')
  return s
}
export function inspectSource(path, key, tenant) {
  const db = openHardenedSQLite(path, { readOnly: true })
  try {
    check(db.prepare('PRAGMA user_version').get().user_version === 5, 'Source SQLite must be schema 5; no source migration performed')
    check(db.prepare('PRAGMA quick_check').get().quick_check === 'ok' && db.prepare('PRAGMA foreign_key_check').all().length === 0, 'Source database integrity check failed')
    const tenants = db.prepare('SELECT id FROM tenants ORDER BY id').all().map(r => r.id)
    check(tenants.includes(tenant), 'Tenant not found. Available IDs: ' + tenants.join(', '))
    let primitives = storePrimitives(key, { all: (q, ...a) => db.prepare(q).all(...a) }, 'SQLite')
    const sentinel = db.prepare("SELECT value FROM store_meta WHERE key='encryption_sentinel'").get()
    let keyVerified = false
    try {if(sentinel){const history=sentinelHistory(primitives,sentinel.value);if(history)primitives=storePrimitives(key,{all:(q,...a)=>db.prepare(q).all(...a)},'SQLite',null,history);keyVerified=true}} catch {}
    check(keyVerified, 'SQLite encryption key check failed')
    for (const id of tenants) check(primitives.verifyAudit(id).invalid === 0, 'Invalid source audit receipt')
    const count = (table, filter = '') => db.prepare('SELECT count(*) AS n FROM ' + table + filter).get().n
    check(!count('jobs', " WHERE status='running'") && !count('agent_runs', " WHERE status='running'"), 'Running jobs remain in SQLite; settle or recover them before cutover')
    check(db.prepare("SELECT count(*) AS n FROM users WHERE tenant=? AND active=1").get(tenant).n > 0, 'No active login in selected tenant')
    return { tenants, models: count('models'), users: count('users'), jobs: count('jobs'), agents: count('agent_definitions') }
  } finally { db.close() }
}
export async function snapshotSource(source, destination) {
  check(resolve(source) !== resolve(destination) && !existsSync(destination), 'Snapshot destination must be new')
  const src = openHardenedSQLite(source, { readOnly: true })
  try { await backup(src, destination) } finally { src.close() }
  chmodSync(destination, privateMode)
}
function ensureClosed(path) {
  // Only identify existing handles; never signal another process.
  const result = spawnSync('lsof', ['-t', '--', ...[path, path+'-wal', path+'-shm'].filter(existsSync)], { encoding: 'utf8', timeout: 10000 })
  check(!result.error && [0, 1].includes(result.status) && !result.stderr.trim(), 'Unable to verify SQLite is closed; stop the existing TITAN service and worker')
  check(!result.stdout.trim(), 'SQLite is still open in another process. Stop the old TITAN service and worker first.')
}
function verifyRuntime(tenant, key, password) {
  const store = openPostgresStore(config(tenant, password), key)
  try {
    check(store.health(), 'PostgreSQL health check failed')
    check(JSON.stringify(store.all('SELECT id FROM tenants').map(r => r.id)) === JSON.stringify([tenant]), 'Tenant isolation check failed')
    const audit = store.verifyAudit(tenant)
    check(audit.invalid === 0, 'Imported tenant audit verification failed')
    check(store.get('SELECT count(*) AS n FROM users WHERE active=1').n > 0, 'No imported active users')
    console.log('Verified PostgreSQL tenant, encryption key, RLS role, and audit receipts.')
  } finally { store.close() }
}
async function prepare(sourceArg, tenant) {
  check(process.env.TITAN_PG_CUTOVER_CONFIRM === 'YES_SQLITE_WRITERS_STOPPED', 'Confirm all old SQLite writers are stopped')
  check(sourceArg && /^[a-z0-9-]{2,36}$/.test(tenant || ''), 'Usage: prepare /path/to/titan.sqlite tenant-id')
  check(!existsSync(root), 'Dedicated workspace already exists. No overwrite. Use status/start if ready; otherwise inspect the private migration log.')
  const source = realpathSync(sourceArg), keyPath = join(dirname(source), 'key')
  check(source === join(home, '.nexus-titan-v3-batch02', 'titan.sqlite'), 'This Mac cutover is restricted to the identified V3 Batch 02 SQLite file')
  check(lstatSync(source).isFile(), 'Missing source SQLite file')
  const key = privateFile(keyPath).trim()
  check(/^[a-f0-9]{64}$/i.test(key), 'Invalid source encryption key')
  ensureClosed(source)
  console.log('Source preflight:', JSON.stringify(inspectSource(source, key, tenant)))
  await import('pg') // Fail before creating data if dependency is unavailable.
  mkdirSync(root, { mode: 0o700 })
  mkdirSync(socket, { mode: 0o700 })
  writeNew(log, '')
  writeNew(join(root, 'key'), key + '\n')
  const password = randomBytes(32).toString('hex')
  writeNew(join(root, 'runtime-password'), password + '\n')
  const snapshot = join(root, 'sqlite-before-cutover.sqlite')
  const staging = join(root, 'private-staging.sql')
  let complete = false
  try {
    await snapshotSource(source, snapshot)
    const summary = inspectSource(snapshot, key, tenant)
    const counts = exportPg(snapshot, staging)
    ensureClosed(source)
    console.log('SQLite backup and export verified:', JSON.stringify(counts))
    pg('initdb', ['-D', data, '-U', admin, '--locale=C', '--encoding=UTF8', '--auth-local=peer', '--auth-host=scram-sha-256', '--data-checksums'])
    appendFileSync(join(data, 'postgresql.conf'), "\n# Dedicated TITAN local workspace\nlisten_addresses = ''\nport = " + port + "\nunix_socket_directories = '" + socket.replaceAll("'", "''") + "'\nunix_socket_permissions = 0700\npassword_encryption = 'scram-sha-256'\n")
    writeFileSync(join(data, 'pg_hba.conf'), 'local all ' + admin + ' peer\nlocal ' + dbName + ' ' + role + ' scram-sha-256\nlocal all all reject\n', { mode: privateMode })
    startCluster()
    pg('createdb', ['-w', '-h', socket, '-p', String(port), '-U', admin, dbName])
    psql(['-f', 'postgres/schema-v5.sql'])
    psql(['-f', 'postgres/runtime-v5.sql'])
    psql(['-f', 'postgres/enterprise-v5.sql'])
    psql(['-f', staging])
    psql([], "BEGIN;\nCREATE ROLE " + role + " LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '" + password + "';\nGRANT titan_tenant_access_no_login TO " + role + ";\nINSERT INTO titan.tenant_role_map VALUES ('" + role + "','" + tenant + "');\nDELETE FROM titan.sessions;\nDELETE FROM titan.password_recovery;\nCOMMIT;\n")
    verifyRuntime(tenant, key, password)
    // The database is fully provisioned, but do not declare it ready until shut down cleanly.
    stopCluster()
    unlinkSync(staging)
    writeNew(state, JSON.stringify({ version: 1, tenant, database: dbName, source, imported: counts, sourceSummary: summary, created: new Date().toISOString() }, null, 2) + '\n')
    complete = true
    console.log('PASS: persistent dedicated PostgreSQL database prepared. Original SQLite untouched. Prior sessions and recovery codes revoked in new database only.')
    console.log('Workspace:', root, '| tenant:', tenant, '| other imported tenants are not exposed by this tenant-specific server.')
  } finally {
    if (!complete) {
      try { stopCluster() } catch {}
      console.error('Cutover not marked ready. Original SQLite preserved; private staging retained at ' + root + '. Do not delete it or rerun prepare blindly.')
    }
  }
}
function launch() {
  check(process.env.NODE_ENV !== 'production', 'Local PostgreSQL pilot cannot run in production mode')
  const s = stateRead()
  ensureClosed(s.source)
  const key = privateFile(join(root, 'key')).trim(), password = privateFile(join(root, 'runtime-password')).trim()
  startCluster()
  verifyRuntime(s.tenant, key, password)
  const env = { ...baseEnv(), TITAN_DB_BACKEND: 'postgresql', TITAN_PG_LOCAL_CONFIRM: 'YES_DEDICATED_TITAN_DATABASE', TITAN_PG_HOST: socket, TITAN_PG_PORT: String(port), TITAN_PG_DATABASE: dbName, TITAN_PG_USER: role, TITAN_PG_TENANT: s.tenant, TITAN_PG_PASSWORD: password, TITAN_KEY: key, TITAN_HOST: '127.0.0.1', PORT: '8083', TITAN_INLINE_WORKER: '1' }
  delete env.TITAN_DB
  check(env.NODE_ENV !== 'production', 'Local PostgreSQL pilot cannot run in production mode')
  const r = spawnSync(process.execPath, ['src/server.mjs'], { cwd: repo, env, stdio: 'inherit' })
  if (r.error || (r.status !== 0 && r.signal !== 'SIGINT' && r.signal !== 'SIGTERM')) throw Error('TITAN server exited unsuccessfully')
}

// Explicit additive upgrade of the existing dedicated workspace; never re-import its data.
function upgradeV5(){
 const s=stateRead()
 check(process.env.TITAN_V5_MIGRATION_CONFIRM==='YES_VERIFIED_BACKUP','Run backup and restore drill first; explicitly confirm the verified backup.')
 startCluster()
 check(psql(['-Atc',"SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND usename='titan_runtime_local'"])==='0','Stop TITAN server and all tenant workers before upgrade')
 const exists=psql(['-Atc',"SELECT to_regclass('titan.enterprise_records') IS NOT NULL"])
 if(exists==='f')psql(['-f','postgres/enterprise-v5.sql'])
 else check(exists==='t','Unexpected extension catalog status')
 const store=openPostgresStore(config(s.tenant,privateFile(join(root,'runtime-password')).trim()),privateFile(join(root,'key')).trim())
 try{check(store.enterpriseV5&&store.health(),'Enterprise extension verification failed');check(!store.verifyAudit(s.tenant).invalid,'Audit verification failed');console.log('V5 extension verified by dedicated tenant runtime. Core schema remains 5; existing rows preserved.')}finally{store.close()}
}
function rotatePgEpoch(epoch){
 const s=stateRead()
 check(process.env.TITAN_PG_ROTATION_CONFIRM==='YES_VERIFIED_BACKUP_AND_ALL_WRITERS_STOPPED','Verify a new encrypted backup and isolated restoration first; stop every runtime.')
 check(typeof epoch==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(epoch),'Provide a valid new epoch name')
 startCluster()
 check(psql(['-Atc',"SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND usename='titan_runtime_local'"])==='0','Stop all tenant workers and servers before rotating')
 const status=spawnSync(process.execPath,[join(repo,'scripts/local-postgres-recovery.mjs'),'status'],{cwd:repo,env:baseEnv(),encoding:'utf8',timeout:180000,maxBuffer:2_000_000})
 // Status can exit 1 because HTTP is intentionally stopped. The actual local backup must still authenticate.
 check(!status.error&&[0,1].includes(status.status),'Backup status unavailable')
 let recovery;try{recovery=JSON.parse(status.stdout)}catch{throw Error('Backup status invalid')}
 check(recovery.tenant===s.tenant&&recovery.latest?.authenticated===true&&recovery.latest?.drillRecorded===true&&Number.isFinite(recovery.latest.ageHours)&&recovery.latest.ageHours>=0&&recovery.latest.ageHours<=1,'Run a fresh authenticated backup and isolated restore drill before rotation')
 const key=privateFile(join(root,'key')).trim(),cfg=config(s.tenant,privateFile(join(root,'runtime-password')).trim())
 let store=openPostgresStore(cfg,key)
 try{check(store.encryptionEpoch!==epoch,'Choose a new epoch');console.log(JSON.stringify(rotateDataKeys(store,epoch,{postgresOffline:true}),null,2))}finally{store.close()}
 store=openPostgresStore(cfg,key)
 try{check(store.encryptionEpoch===epoch&&store.verifyAudit(s.tenant).invalid===0,'Post-rotation verification failed');console.log('PASS: PostgreSQL encrypted tenant fields rotated, persistent epoch reopened.')}finally{store.close()}
}
async function main() {
  process.umask(0o077)
  check(process.platform === 'darwin' && process.getuid() !== 0, 'This operator script is for the non-root macOS workspace')
  check(/^[a-z_][a-z0-9_]{0,62}$/.test(admin), 'Unsupported operating system username')
  check(!/[\r\n\\]/.test(socket) && Buffer.byteLength(socket) < 85, 'Unsupported private socket path')
  check(typeof pgBin === 'string' && pgBin.startsWith('/') && existsSync(join(pgBin, 'pg_ctl')), 'Set TITAN_PG_BIN to your PostgreSQL 17 bin directory')
  const [command, source, tenant] = process.argv.slice(2)
  if (command === 'prepare') await prepare(source, tenant)
  else if (command === 'start') launch()
  else if (command === 'upgrade-v5') upgradeV5()
  else if (command === 'rotate-data-keys') rotatePgEpoch(source)
  else if (command === 'status') {
    const s = stateRead()
    console.log(JSON.stringify({ ready: true, database: s.database, tenant: s.tenant, clusterRunning: running(), imported: s.imported }, null, 2))
  } else if (command === 'stop') {
    stateRead()
    stopCluster()
    console.log('Dedicated local PostgreSQL cluster stopped; persistent data retained.')
  } else throw Error('Usage: prepare <sqlite> <tenant> | start | status | upgrade-v5 | rotate-data-keys <epoch> | stop (stop TITAN server first)')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1 })

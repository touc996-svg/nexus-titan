// Explicit, offline staging export. Does not connect to PostgreSQL or mutate SQLite.
import {openHardenedSQLite} from '../src/sqlite-hardening.mjs'
import {openSync,writeSync,closeSync,unlinkSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
const baseTables=['store_meta','tenants','users','sessions','models','jobs','steps','review_tasks','audit','model_checkpoints','dataset_versions','inference_events','knowledge_documents','knowledge_links','consent_memory','twin_states','twin_proposals','admin_mfa','password_recovery','semantic_indexes','agent_definitions','agent_runs','agent_run_steps']
const name=x=>{if(!/^[a-z_][a-z_0-9]*$/.test(x))throw Error('invalid identifier');return '"'+x+'"'}
const esc=v=>v===null?'\\N':String(v).replace(/\\/g,'\\\\').replace(/\t/g,'\\t').replace(/\n/g,'\\n').replace(/\r/g,'\\r')
export function exportPg(source,destination){
 if(resolve(source)===resolve(destination)||existsSync(destination))throw Error('destination must be new; no overwrite')
 const db=openHardenedSQLite(source,{readOnly:true});let fd,success=false;const tables=[...baseTables]
 try{
 db.exec('BEGIN');if(db.prepare('PRAGMA user_version').get().user_version!==5)throw Error('schema 5 required')
 if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('SQLite integrity check failed')
 if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='enterprise_records'").get()&&db.prepare('SELECT count(*) n FROM enterprise_records').get().n>0)tables.push('enterprise_records')
 fd=openSync(destination,'wx',0o600)
 const write=s=>writeSync(fd,s)
 write('\\set ON_ERROR_STOP on\nBEGIN;\nSET LOCAL search_path=titan,pg_catalog;\n')
 for(const t of tables)write('LOCK TABLE titan.'+name(t)+' IN ACCESS EXCLUSIVE MODE;\n')
 write('DO $$ BEGIN\n')
 for(const t of tables)write('IF EXISTS(SELECT 1 FROM titan.'+name(t)+') THEN RAISE EXCEPTION \'target table not empty: '+t+'\'; END IF;\n')
 write('IF EXISTS(SELECT 1 FROM titan.tenant_role_map) THEN RAISE EXCEPTION \'target role map not empty\'; END IF;\nEND $$;\n')
 const counts={}
 for(const t of tables){
 const columns=db.prepare('PRAGMA table_info('+name(t)+')').all().map(r=>r.name)
 if(!columns.length)throw Error('missing table '+t)
 const stmt=db.prepare('SELECT '+columns.map(name).join(',')+' FROM '+name(t));stmt.setReadBigInts(true);let n=0
 write('COPY titan.'+name(t)+' ('+columns.map(name).join(',')+') FROM STDIN;\n')
 for(const row of stmt.iterate()){write(columns.map(c=>esc(row[c])).join('\t')+'\n');n++}
 write('\\.\n');counts[t]=n
 }
 write("SELECT setval(pg_get_serial_sequence('titan.audit','id'),coalesce((SELECT max(id) FROM titan.audit),1),EXISTS(SELECT 1 FROM titan.audit));\n")
 for(const [t,n] of Object.entries(counts))write('DO $$ BEGIN IF (SELECT count(*) FROM titan.'+name(t)+') <> '+n+' THEN RAISE EXCEPTION \'row count mismatch: '+t+'\'; END IF; END $$;\n')
 write('COMMIT;\n');db.exec('COMMIT');success=true;return counts
 }finally{if(fd!==undefined)closeSync(fd);db.close();if(!success&&fd!==undefined)unlinkSync(destination)}
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname){if(process.env.TITAN_PG_EXPORT_CONFIRM!=='YES_SENSITIVE_EXPORT')throw Error('Explicit sensitive export confirmation required');if(process.argv.length!==4)throw Error('Usage: node scripts/pg-export.mjs source.sqlite new-target.sql');console.log(JSON.stringify({counts:exportPg(process.argv[2],process.argv[3]),scope:'Offline staging COPY export only; sensitive file, not PostgreSQL execution.'},null,2))}

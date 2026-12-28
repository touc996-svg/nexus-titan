import {openStore} from './store.mjs'
import {openPostgresStore,pgConfig} from './postgres-store.mjs'
export function openConfiguredStore(){
 const backend=process.env.TITAN_DB_BACKEND||'sqlite'
 if(backend==='sqlite')return openStore()
 if(backend==='postgresql'){
  if(process.env.NODE_ENV==='production'||(process.env.TITAN_HOST&&process.env.TITAN_HOST!=='127.0.0.1'))throw Error('postgresql_pilot_loopback_only')
  return openPostgresStore(pgConfig())
 }
 throw Error('unsupported_database_backend')
}

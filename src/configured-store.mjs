import {RENDER_BACKEND,renderProfile} from './render-demo.mjs'
import {neonStageConfig,neonRenderConfig} from './neon-staging-config.mjs'
import {openStore} from './store.mjs'
import {openPostgresStore,pgConfig,pgTLSConfig} from './postgres-store.mjs'
export function openConfiguredStore(){
 const backend=process.env.TITAN_DB_BACKEND||'sqlite'
 renderProfile()
 if(backend===RENDER_BACKEND)return openPostgresStore(neonRenderConfig())
 if(backend==='sqlite')return openStore()
 if(backend==='postgresql'){
  if(process.env.NODE_ENV==='production'||(process.env.TITAN_HOST&&process.env.TITAN_HOST!=='127.0.0.1'))throw Error('postgresql_pilot_loopback_only')
  return openPostgresStore(pgConfig())
 }
 if(backend==='postgresql-neon-staging')return openPostgresStore(neonStageConfig())
 if(backend==='postgresql-tls'){
  if(process.env.NODE_ENV==='production'||(process.env.TITAN_HOST&&process.env.TITAN_HOST!=='127.0.0.1')||process.env.TITAN_REQUIRE_MFA!=='1')throw Error('postgresql_tls_private_staging_only')
  return openPostgresStore(pgTLSConfig())
 }
 throw Error('unsupported_database_backend')
}

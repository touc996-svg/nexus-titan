// Explicitly pinned to the dedicated, synthetic-data staging project.
// This is not a public deployment backend.
import {rootCertificates,checkServerIdentity} from 'node:tls'
import {renderDemoGuard} from './render-demo.mjs'
export const NEON_STAGING=Object.freeze({
 project:'snowy-queen-99344789',host:'ep-dry-dew-blpdt7b3.c-17.us-east-1.aws.neon.tech',
 port:5432,database:'titan_staging',user:'titan_runtime_staging',admin:'titan_staging_admin',tenant:'titan-staging'
})
export function neonStageGuard(env=process.env){
 if(env.TITAN_NEON_STAGING_CONFIRM!=='YES_SYNTHETIC_NEON_STAGING'||env.NODE_ENV==='production'||
    (env.TITAN_HOST&&env.TITAN_HOST!=='127.0.0.1')||env.TITAN_REQUIRE_MFA!=='1'||
    env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('postgres_neon_private_staging_only')
}
export function neonStageConfig(env=process.env){
 neonStageGuard(env)
 const {host,port,database,user,tenant}=NEON_STAGING
 const password=env.TITAN_NEON_RUNTIME_PASSWORD
 if(typeof password!=='string'||password.length<12||password.length>1024)throw Error('postgres_neon_credentials_required')
 return {host,port,database,user,tenant,password,remoteTLS:true,neonStaging:true,ca:rootCertificates.join('\n')}
}
// Uses only the already dedicated synthetic staging project and its runtime role.
export function neonRenderConfig(env=process.env){
 renderDemoGuard(env)
 const {host,port,database,user,tenant}=NEON_STAGING
 const password=env.TITAN_NEON_RUNTIME_PASSWORD
 if(typeof password!=='string'||password.length<12||password.length>1024)throw Error('postgres_neon_credentials_required')
 return {host,port,database,user,tenant,password,remoteTLS:true,neonStaging:true,neonRenderDemo:true,ca:rootCertificates.join('\n')}
}
export function neonTLSOptions(host){
 if(host!==NEON_STAGING.host||process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('postgres_neon_tls_configuration_rejected')
 return {ca:rootCertificates.join('\n'),rejectUnauthorized:true,servername:host,minVersion:'TLSv1.2'}
}
// Verify the actual client-to-Neon TLS transport, not the proxy-to-Postgres leg.
// Deliberately fails if pg changes its socket interface.
export function verifyNeonSocket(socket,host){
 if(host!==NEON_STAGING.host||socket?.encrypted!==true||socket.authorized!==true||
    typeof socket.getProtocol!=='function'||!['TLSv1.2','TLSv1.3'].includes(socket.getProtocol())||
    typeof socket.getPeerCertificate!=='function')throw Error('postgres_neon_tls_required')
 const cert=socket.getPeerCertificate()
 if(!cert||!Object.keys(cert).length||checkServerIdentity(host,cert))throw Error('postgres_neon_hostname_rejected')
 return socket.getProtocol()
}
// Dashboard URLs are only inputs for extracting credentials. No URL SSL options
// are forwarded to pg, which always receives explicit strict TLS options.
export function parseNeonURL(raw,expectedUser){
 let u,password,user,path
 try{u=new URL(raw);password=decodeURIComponent(u.password);user=decodeURIComponent(u.username);path=decodeURIComponent(u.pathname)}catch{throw Error('postgres_neon_url_invalid')}
 if(!['postgresql:','postgres:'].includes(u.protocol)||u.hostname!==NEON_STAGING.host||
    (u.port&&u.port!=='5432')||path!=='/'+NEON_STAGING.database||user!==expectedUser||
    ![NEON_STAGING.user,NEON_STAGING.admin].includes(expectedUser)||u.hash||
    password.length<12||password.length>1024)throw Error('postgres_neon_url_scope_rejected')
 for(const [key,value] of u.searchParams){
  if(!((key==='sslmode'&&['require','verify-ca','verify-full'].includes(value))||
       (key==='channel_binding'&&['require','prefer'].includes(value))))throw Error('postgres_neon_url_option_rejected')
 }
 return password
}

// node-postgres 8.16.3 negotiates PLUS if enabled, but otherwise allows SCRAM
// fallback. Observe the selected mechanism during authentication and require it
// after the driver has successfully validated the server proof.
export function neonBoundClient(Client){
 return class extends Client{
  constructor(options){
   super({...options,enableChannelBinding:true})
   this.neonChannelBound=false
   this.connection.on('authenticationSASLFinal',()=>{
    this.neonChannelBound=this.saslSession?.mechanism==='SCRAM-SHA-256-PLUS'
   })
  }
 }
}
export function verifyNeonClient(client,host){
 const protocol=verifyNeonSocket(client.connection?.stream,host)
 if(client.neonChannelBound!==true)throw Error('postgres_neon_channel_binding_required')
 return protocol
}

// Keep Neon startup identical to the successful direct TLS probe, then apply
// the required fixed session settings over the authenticated connection.
// No caller-provided SQL or startup options are accepted.
export function neonRuntimeClientConfig(config){
 if(!config||['host','port','database','user','tenant'].some(k=>config[k]!==NEON_STAGING[k])||
    typeof config.password!=='string'||config.password.length<12)throw Error('postgres_neon_scope_rejected')
 return {host:config.host,port:config.port,database:config.database,user:config.user,password:config.password,
  ssl:neonTLSOptions(config.host),connectionTimeoutMillis:15000,statement_timeout:5000,query_timeout:6000}
}
export async function configureNeonSession(client){
 const protocol=verifyNeonClient(client,NEON_STAGING.host)
 await client.query("SET search_path = titan, pg_catalog")
 await client.query("SET lock_timeout = '4000ms'")
 await client.query("SET idle_in_transaction_session_timeout = '10000ms'")
 await client.query("SET statement_timeout = '5000ms'")
 await client.query("SET application_name = 'nexus-titan-tenant'")
 const settings=(await client.query("SELECT current_database() AS db, session_user AS login, current_user AS role, current_schemas(false)::text[] AS schemas, (SELECT setting FROM pg_settings WHERE name='lock_timeout') AS lock_ms, (SELECT setting FROM pg_settings WHERE name='idle_in_transaction_session_timeout') AS idle_ms, (SELECT setting FROM pg_settings WHERE name='statement_timeout') AS statement_ms")).rows[0]
 if(!settings||settings.db!==NEON_STAGING.database||settings.login!==NEON_STAGING.user||settings.role!==NEON_STAGING.user||
    !Array.isArray(settings.schemas)||settings.schemas.join(',')!=='titan,pg_catalog'||Number(settings.lock_ms)!==4000||
    Number(settings.idle_ms)!==10000||Number(settings.statement_ms)!==5000)throw Error('postgres_neon_session_settings_rejected')
 return protocol
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {NEON_STAGING as stage,neonStageConfig,neonTLSOptions,verifyNeonSocket,parseNeonURL,neonBoundClient,verifyNeonClient,neonRuntimeClientConfig,configureNeonSession} from '../src/neon-staging-config.mjs'
const env={TITAN_NEON_STAGING_CONFIRM:'YES_SYNTHETIC_NEON_STAGING',TITAN_REQUIRE_MFA:'1',TITAN_NEON_RUNTIME_PASSWORD:'test-only-password'}
const url=(host=stage.host,user=stage.user,db=stage.database,params='sslmode=require&channel_binding=require')=>'postgresql://'+user+':test-only-password@'+host+'/'+db+'?'+params
test('Neon profile is dedicated, explicit, loopback and MFA-required',()=>{
 const c=neonStageConfig(env);assert.equal(c.host,stage.host);assert.equal(c.user,stage.user);assert.equal(c.tenant,stage.tenant);assert.equal(c.remoteTLS,true);assert.equal(c.neonStaging,true)
 for(const bad of [{NODE_ENV:'production'},{TITAN_HOST:'0.0.0.0'},{TITAN_REQUIRE_MFA:'0'},{TITAN_NEON_STAGING_CONFIRM:''},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{TITAN_NEON_RUNTIME_PASSWORD:'short'}])assert.throws(()=>neonStageConfig({...env,...bad}))
})
test('URL parsing pins direct endpoint database and role; never forwards SSL flags',()=>{
 assert.equal(parseNeonURL(url(),stage.user),'test-only-password')
 assert.equal(parseNeonURL(url(stage.host,stage.admin),stage.admin),'test-only-password')
 for(const bad of [url('other.neon.tech'),url(stage.host.replace('.','-pooler.')),url(stage.host,stage.admin),url(stage.host,stage.user,'postgres'),url(stage.host,stage.user,stage.database,'sslmode=disable'),url(stage.host,stage.user,stage.database,'sslmode=require&options=-c+role%3Dadmin'),'not a URL'])assert.throws(()=>parseNeonURL(bad,stage.user))
 const o=neonTLSOptions(stage.host);assert.equal(o.rejectUnauthorized,true);assert.equal(o.servername,stage.host);assert.equal(o.minVersion,'TLSv1.2');assert.ok(o.ca.includes('BEGIN CERTIFICATE'))
})
test('Socket inspection rejects absent, insecure, unauthorized, wrong-name or obsolete TLS',()=>{
 const socket={encrypted:true,authorized:true,getProtocol:()=>'TLSv1.3',getPeerCertificate:()=>({subjectaltname:'DNS:'+stage.host})}
 assert.equal(verifyNeonSocket(socket,stage.host),'TLSv1.3')
 for(const bad of [null,{}, {...socket,encrypted:false},{...socket,authorized:false},{...socket,getProtocol:()=>'TLSv1.1'},{...socket,getPeerCertificate:()=>({})},{...socket,getPeerCertificate:()=>({subjectaltname:'DNS:wrong.example'})}])assert.throws(()=>verifyNeonSocket(bad,stage.host))
 assert.throws(()=>verifyNeonSocket(socket,'another.neon.tech'))
})

test('Channel binding must actually negotiate SCRAM-SHA-256-PLUS',()=>{
 class FakeClient{constructor(options){this.options=options;this.connection=new EventEmitter();this.connection.stream={encrypted:true,authorized:true,getProtocol:()=>'TLSv1.3',getPeerCertificate:()=>({subjectaltname:'DNS:'+stage.host})}}}
 const Client=neonBoundClient(FakeClient),c=new Client({})
 assert.equal(c.options.enableChannelBinding,true)
 assert.throws(()=>verifyNeonClient(c,stage.host))
 c.saslSession={mechanism:'SCRAM-SHA-256'};c.connection.emit('authenticationSASLFinal')
 assert.throws(()=>verifyNeonClient(c,stage.host))
 c.saslSession={mechanism:'SCRAM-SHA-256-PLUS'};c.connection.emit('authenticationSASLFinal')
 assert.equal(verifyNeonClient(c,stage.host),'TLSv1.3')
})


test('Neon runtime uses direct verified connection without proxy startup options',()=>{
 const cfg=neonStageConfig(env),opts=neonRuntimeClientConfig(cfg)
 assert.equal(opts.host,stage.host);assert.equal(opts.user,stage.user)
 assert.equal(opts.ssl.rejectUnauthorized,true)
 assert.equal(opts.connectionTimeoutMillis,15000)
 assert.equal(Object.hasOwn(opts,'options'),false)
 assert.throws(()=>neonRuntimeClientConfig({...cfg,user:stage.admin}))
 assert.throws(()=>neonRuntimeClientConfig({...cfg,host:'other.neon.tech'}))
})
test('Verified TLS precedes fixed session setup and setting readback fails closed',async()=>{
 const settings={db:stage.database,login:stage.user,role:stage.user,schemas:['titan','pg_catalog'],lock_ms:'4000',idle_ms:'10000',statement_ms:'5000'}
 const queries=[]
 const c={neonChannelBound:true,connection:{stream:{encrypted:true,authorized:true,getProtocol:()=>'TLSv1.3',getPeerCertificate:()=>({subjectaltname:'DNS:'+stage.host})}},query:async sql=>{queries.push(sql);return {rows:[settings]}}}
 assert.equal(await configureNeonSession(c),'TLSv1.3')
 assert.deepEqual(queries.slice(0,5),["SET search_path = titan, pg_catalog","SET lock_timeout = '4000ms'","SET idle_in_transaction_session_timeout = '10000ms'","SET statement_timeout = '5000ms'","SET application_name = 'nexus-titan-tenant'"])
 assert.equal(queries.length,6)
 settings.schemas=['public','pg_catalog'];await assert.rejects(()=>configureNeonSession(c),/session_settings_rejected/)
 settings.schemas=['titan','pg_catalog'];settings.lock_ms='0';await assert.rejects(()=>configureNeonSession(c),/session_settings_rejected/)
 settings.lock_ms='4000';settings.login=stage.admin;await assert.rejects(()=>configureNeonSession(c),/session_settings_rejected/)
 const before=queries.length;c.neonChannelBound=false
 await assert.rejects(()=>configureNeonSession(c),/channel_binding_required/);assert.equal(queries.length,before)
})

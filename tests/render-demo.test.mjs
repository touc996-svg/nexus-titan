import test from 'node:test'
import assert from 'node:assert/strict'
import {renderDemoGuard,renderRequest,renderProfile} from '../src/render-demo.mjs'
import {neonRenderConfig,neonStageConfig,NEON_STAGING} from '../src/neon-staging-config.mjs'
const host='titan-demo.onrender.com'
const env={TITAN_DB_BACKEND:'postgresql-neon-render-demo',RENDER:'true',TITAN_RENDER_DEMO_CONFIRM:'YES_SYNTHETIC_RENDER_DEMO',NODE_ENV:'production',TITAN_HOST:'0.0.0.0',TITAN_REQUIRE_MFA:'1',RENDER_EXTERNAL_HOSTNAME:host,RENDER_EXTERNAL_URL:'https://'+host,TITAN_NEON_RUNTIME_PASSWORD:'synthetic-test-password'}
test('Render demo uses only pinned synthetic Neon role and preserves private staging denial',()=>{
 const c=neonRenderConfig(env);assert.equal(c.host,NEON_STAGING.host);assert.equal(c.tenant,NEON_STAGING.tenant);assert.equal(c.user,NEON_STAGING.user);assert.equal(c.neonRenderDemo,true);assert.equal(c.remoteTLS,true)
 assert.throws(()=>neonStageConfig({...env,TITAN_NEON_STAGING_CONFIRM:'YES_SYNTHETIC_NEON_STAGING'}),/private_staging_only/)
 assert.equal(renderProfile({}),null)
})
test('Render mode denies missing consent, wrong hostname, insecure TLS, paid peers and SQLite fallback',()=>{
 for(const bad of [{RENDER:'false'},{TITAN_RENDER_DEMO_CONFIRM:''},{RENDER_EXTERNAL_HOSTNAME:'evil.test'},{RENDER_EXTERNAL_URL:'http://'+host},{TITAN_HOST:'127.0.0.1'},{TITAN_REQUIRE_MFA:'0'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{NODE_ENV:'development'},{TITAN_GEMINI_EXTERNAL_AUTHORIZED:'YES'},{TITAN_REMOTE_GPU_ENABLE:'YES_APPROVED_SEPARATE_WORKER'},{TITAN_DB_BACKEND:'sqlite'},{IS_PULL_REQUEST:'true'}])assert.throws(()=>renderDemoGuard({...env,...bad}))
 assert.throws(()=>renderProfile({RENDER:'true'}))
})
test('Render ingress requires exact host, HTTPS and same-origin mutation; internal probe only',()=>{
 const p=renderDemoGuard(env),valid={method:'POST',headers:{host,'x-forwarded-proto':'https',origin:'https://'+host},socket:{remoteAddress:'10.0.0.2'}}
 assert.doesNotThrow(()=>renderRequest(p,valid,'/api/login'))
 for(const headers of [{host:'evil.test'},{'x-forwarded-proto':'http'},{origin:'https://evil.test'},{origin:undefined}])assert.throws(()=>renderRequest(p,{...valid,headers:{...valid.headers,...headers}},'/api/login'))
 const probe={method:'GET',headers:{host:'127.0.0.1:8080'},socket:{remoteAddress:'127.0.0.1'}}
 assert.doesNotThrow(()=>renderRequest(p,probe,'/health'));assert.throws(()=>renderRequest(p,probe,'/api/jobs'))
 assert.doesNotThrow(()=>renderRequest(p,{method:'GET',headers:{host},socket:{remoteAddress:'10.0.0.2'}},'/health'))
})
test('actual HTTP ingress and login using disposable SQLite fixture, not live Neon acceptance',async()=>{
 const {openStore,createUser}=await import('../src/store.mjs')
 const {titanServer}=await import('../src/server.mjs')
 const {request}=await import('node:http')
 const {once}=await import('node:events')
 const {randomBytes}=await import('node:crypto')
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
 let server
 try{
  createUser(s,{tenant:'titan-staging',username:'staging-engineer',password:'synthetic-test-password',role:'engineer'})
  Object.assign(process.env,env)
  assert.throws(()=>titanServer(s),/render_demo_database_required/)
  // Explicit fixture adapter; the live profile still requires real PostgreSQL.
  const adapter={...s,backend:'postgresql',tenant:'titan-staging',enterpriseV5:true,health:()=>s.get('SELECT 1 AS ok').ok===1}
  server=titanServer(adapter);server.listen(0,'127.0.0.1');await once(server,'listening')
  const call=(path,body,extra={})=>new Promise((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port:server.address().port,path,method:body?'POST':'GET',headers:{host,'x-forwarded-proto':'https',origin:'https://'+host,...(body?{'content-type':'application/json'}:{}),...extra}},r=>{let data='';r.on('data',c=>data+=c);r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,body:JSON.parse(data)}))});req.on('error',reject);req.end(body?JSON.stringify(body):undefined)
  })
  const login={tenant:'titan-staging',username:'staging-engineer',password:'synthetic-test-password'}
  assert.equal((await call('/api/login',login,{origin:'https://evil.test'})).status,403)
  assert.equal((await call('/api/login',{...login,password:'wrong'})).status,401)
  const auth=await call('/api/login',login);assert.equal(auth.status,200);assert.equal(auth.headers['strict-transport-security'],'max-age=31536000')
  assert.match(auth.headers['content-security-policy'],/default-src 'self'/)
  const headers={authorization:'Bearer '+auth.body.token}
  assert.equal((await call('/api/v5/scope',null,headers)).status,200)
  assert.equal((await call('/api/v5/passkeys',null,headers)).status,403)
  assert.equal((await call('/api/v5/scope')).status,401)
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve))
  for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v
  s.close()
 }
})

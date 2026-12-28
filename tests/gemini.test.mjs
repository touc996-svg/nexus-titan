import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {geminiRouter,geminiStatus} from '../src/gemini.mjs'
test('Gemini fixed HTTPS request contract, approval, durable reservation and failed-response quota (fixture, no external call)',async()=>{
 const keys=['TITAN_GEMINI_API_KEY','TITAN_GEMINI_MODEL','TITAN_GEMINI_DAILY_REQUESTS','TITAN_GEMINI_EXTERNAL_AUTHORIZED'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try{
 for(const tenant of ['alpha','beta'])createUser(s,{tenant,username:'manager',password:'Fixture password more than 14!',role:'manager'})
 const a=s.get('SELECT * FROM users WHERE tenant=?','alpha'),b=s.get('SELECT * FROM users WHERE tenant=?','beta');let calls=0
 const router=geminiRouter(async(url,req)=>{calls++;assert.equal(url.href,'https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture:generateContent');assert.equal(req.redirect,'error');assert.equal(req.headers['x-goog-api-key'],'test-only');assert.equal(JSON.parse(req.body).generationConfig.maxOutputTokens,8);return new Response(JSON.stringify(calls===1?{candidates:[{finishReason:'STOP',content:{parts:[{text:'fixture text'}]}}],usageMetadata:{candidatesTokenCount:3,promptTokenCount:2}}:{candidates:[]}),{headers:{'content-type':'application/json'}})})
 process.env.TITAN_GEMINI_API_KEY='test-only';process.env.TITAN_GEMINI_MODEL='gemini-fixture';process.env.TITAN_GEMINI_DAILY_REQUESTS='2';delete process.env.TITAN_GEMINI_EXTERNAL_AUTHORIZED
 const input={provider:'gemini',model:'gemini-fixture',prompt:'test',confirm:true,acceptPotentialCharges:true,maxTokens:8}
 await assert.rejects(router(s,a,input),/gemini_not_configured/);process.env.TITAN_GEMINI_EXTERNAL_AUTHORIZED='YES';assert.equal(geminiStatus().configured,true)
 await assert.rejects(router(s,{...a,role:'engineer'},input),/gemini_approval_required/);await assert.rejects(router(s,a,{...input,acceptPotentialCharges:false}),/gemini_approval_required/);assert.equal(calls,0)
 const r=await router(s,a,input);assert.equal(r.text,'fixture text');assert.equal(r.cost,null);assert.equal(r.generatedTokens,3)
 await assert.rejects(router(s,b,input),/gemini_response_invalid/);assert.equal(s.get("SELECT count(*) n FROM audit WHERE event='provider.gemini_reserved'").n,2)
 const restarted=geminiRouter(async()=>{throw Error('must not call')});await assert.rejects(restarted(s,a,input),/gemini_daily_limit/);assert.equal(calls,2)
 console.log(JSON.stringify({scope:'Injected response fixture, no Google HTTP request or provider inference.',requestContract:true,result:r,blocked:'manager/consent/unconfigured/output/daily quota'}))
 }finally{for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];s.close()}
})

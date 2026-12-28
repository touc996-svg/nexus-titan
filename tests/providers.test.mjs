import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
test('TITAN-0055 configured local adapter: real HTTP contract, explicit consent, output bounds and role denial',async()=>{
 const env={url:process.env.TITAN_OLLAMA_URL,model:process.env.TITAN_OLLAMA_MODEL,local:process.env.TITAN_OLLAMA_LOCAL_ONLY};const calls=[];let mode='ok'
 const peer=createServer(async(req,res)=>{let b='';for await(const c of req)b+=c;calls.push({path:req.url,body:JSON.parse(b)});if(mode==='redirect'){res.writeHead(302,{location:'http://127.0.0.1:1/'});return res.end()}res.setHeader('content-type','application/json');res.end(JSON.stringify({model:'fixture:local',done:true,response:'fixture peer reply',eval_count:mode==='overflow'?999:3}))})
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s),password='Provider test fixture password!'
 try{peer.listen(0,'127.0.0.1');await once(peer,'listening');process.env.TITAN_OLLAMA_URL='http://127.0.0.1:'+peer.address().port;process.env.TITAN_OLLAMA_MODEL='fixture:local';process.env.TITAN_OLLAMA_LOCAL_ONLY='YES'
 for(const role of ['engineer','employee'])createUser(s,{tenant:'alpha',username:role,password,role})
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 const ask=async(path,body,tok,expected=200)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body!==undefined?{'content-type':'application/json'}:{}),...(tok?{authorization:'Bearer '+tok}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j}
 const login=async username=>(await ask('login',{tenant:'alpha',username,password})).token;const engineer=await login('engineer'),employee=await login('employee')
 const b={provider:'ollama',model:'fixture:local',prompt:'test',maxTokens:8,confirm:true}
 assert.equal((await ask('providers',undefined,engineer)).ollama.configured,true)
 await ask('providers/infer',b,employee,403);await ask('providers/infer',{...b,confirm:false},engineer,403);await ask('providers/infer',{...b,model:'foreign'},engineer,403);await ask('providers/infer',{...b,maxTokens:257},engineer,400);assert.equal(calls.length,0)
 const r=await ask('providers/infer',b,engineer);assert.equal(r.text,'fixture peer reply');assert.equal(r.generatedTokens,3);assert.equal(r.directExternalRequests,0);assert.equal(r.peerBillingVerified,false);assert.equal(calls[0].path,'/api/generate');assert.equal(calls[0].body.options.num_predict,8);assert.equal(calls[0].body.stream,false)
 mode='overflow';await ask('providers/infer',b,engineer,502);mode='redirect';await ask('providers/infer',b,engineer,502)
 process.env.TITAN_OLLAMA_URL='https://example.invalid/';await ask('providers/infer',b,engineer,403)
 assert.equal(s.get("SELECT count(*) n FROM audit WHERE event='provider.ollama'").n,1)
 console.log(JSON.stringify({capabilityId:'TITAN-0055',scope:'Actual HTTP against controlled protocol fixture, NOT real Ollama model',result:r,negative:'403 unauthorized/remote/model, 400 token limit, 502 redirect/output limit'}))
 }finally{for(const [k,v] of [['TITAN_OLLAMA_URL',env.url],['TITAN_OLLAMA_MODEL',env.model],['TITAN_OLLAMA_LOCAL_ONLY',env.local]])if(v===undefined)delete process.env[k];else process.env[k]=v;for(const x of [server,peer]){x.close();await once(x,'close')}s.close()}
})

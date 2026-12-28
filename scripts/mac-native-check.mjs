// Opt-in actual local model integration: never starts/pulls a model or calls an external URL.
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
if(process.env.TITAN_MAC_LOCAL_CONFIRM!=='YES_LOCAL_PEERS_ONLY')throw Error('Confirm locally installed peers and no provider billing before running.')
process.env.TITAN_OLLAMA_URL??='http://127.0.0.1:11434'
process.env.TITAN_OLLAMA_MODEL??='qwen2.5:3b'
process.env.TITAN_OLLAMA_VISION_MODEL??='moondream:latest'
process.env.TITAN_OLLAMA_EMBED_MODEL??='nomic-embed-text:latest'
process.env.TITAN_OLLAMA_LOCAL_ONLY='YES'
const s=openStore(':memory:',randomBytes(32).toString('hex')),password=randomBytes(16).toString('hex')
createUser(s,{tenant:'native-demo',username:'manager',password,role:'manager'})
const server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port+'/api/';let token
async function req(path,body){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();if(!r.ok)throw Error(path+': '+r.status+' '+JSON.stringify(d));return d}
try{
 token=(await req('login',{tenant:'native-demo',username:'manager',password})).token
 const result=await req('live/chat',{confirm:true,prompt:'Name one use of a bicycle. Answer in one sentence.',maxTokens:64});assert.ok(result.text.length);console.log(JSON.stringify({stage:'actual native text',...result}))
 const image=readFileSync(new URL('../datasets/multimodal-demo/shapes.png',import.meta.url)).toString('base64')
 const v=await req('live/vision',{confirm:true,source:'file',frameId:randomUUID(),capturedAt:Date.now(),image,prompt:'Describe the shapes and colors in this image.',maxTokens:128});assert.equal(v.width,128);assert.equal(v.height,96);assert.ok(v.text.length);console.log(JSON.stringify({stage:'actual native image',...v}))
 const docs=[]
 for(const [title,text] of [['Automotive repair','The workshop mechanic replaces worn car brake pads and inspects the vehicle engine.'],['Garden care','A gardener plants flowers in fertile soil, waters seedlings and prunes roses.'],['Financial accounting','The bookkeeper reconciles financial transactions and prepares a ledger of expenses.']])docs.push(await req('knowledge/documents',{title,text,license:'CC0',source:'synthetic independently labeled retrieval fixture',authorized:true}))
 await req('knowledge/link',{source:docs[0].id,target:docs[2].id,relation:'maintenance expenditure'})
 const index=await req('nomic/indexes',{confirm:true});assert.equal(index.dimensions,768);console.log(JSON.stringify({stage:'actual native embedding index',...index}))
 for(const [query,expected] of [['Where can I have an automobile serviced?',docs[0].id],['How should seedlings and roses be tended?',docs[1].id]]){
 const r=await req('nomic/search',{confirm:true,indexId:index.id,query,topK:1,depth:1});console.log(JSON.stringify({stage:'actual native retrieval',query,expected,observed:r.results[0]?.id,score:r.results[0]?.score,result:r.results[0]?.title}));assert.equal(r.results[0]?.id,expected)
 }
 // Grounded generation is deliberately validated, not assumed successful on a small model.
 const grounded=await req('nomic/answer',{confirm:true,indexId:index.id,query:'What maintenance work does the mechanic perform?',topK:1,depth:0});console.log(JSON.stringify({stage:'actual grounded answer',...grounded}));assert.ok(grounded.citations.length,'Model supplied no grounded citation')
 console.log('Native application integration passed. GPU allocation is not measured by this script.')
}finally{server.close();await once(server,'close');s.close()}

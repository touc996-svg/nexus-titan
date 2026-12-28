import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
test('original skip-gram embedding training and semantic retrieval, graph path provenance, consent and tenant isolation',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s),password='Semantic fixture password!'
 try{for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']])createUser(s,{tenant,username,password,role});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 const req=async(path,body,token,expect=200)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const j=await r.json();assert.equal(r.status,expect,JSON.stringify(j).slice(0,350));return j}
 const login=async(tenant,username)=>(await req('login',{tenant,username,password})).token,a=await login('alpha','manager'),e=await login('alpha','engineer'),b=await login('beta','manager')
 const add=(title,text,token=a,previous)=>req('knowledge/documents',{title,text,license:'CC0',source:'synthetic test corpus',authorized:true,...(previous?{previous}:{})},token,201)
 const road=await add('automobile','automobile engine road driver vehicle wheel '.repeat(35)),car=await add('car','car engine road driver vehicle wheel '.repeat(35)),garden=await add('garden','garden flower soil plant seed water '.repeat(35)),flower=await add('flower','flower leaf garden soil plant seed '.repeat(35)),foreign=await add('private','private secret unrelated information '.repeat(15),b)
 await req('knowledge/link',{source:road.id,target:car.id,relation:'related'},a,201);await req('knowledge/link',{source:car.id,target:garden.id,relation:'dependency'},a,201);await req('knowledge/link',{source:garden.id,target:flower.id,relation:'dependency'},a,201)
 const config={confirm:true,seed:123,dimensions:12,epochs:18}
 await req('semantic/indexes',config,e,403);await req('semantic/indexes',{...config,confirm:false},a,400);await req('semantic/indexes',{...config,dimensions:100},a,400)
 const trained=await req('semantic/indexes',config,a,201);assert.ok(trained.training.loss<trained.training.initialLoss);assert.equal(trained.training.history.length,18);assert.equal(trained.training.dimensions,12)
 const art=await req('semantic/indexes/'+trained.id,undefined,e);assert.equal(art.digest,sha(art.model));assert.ok(art.model.weights.length>=4);assert.equal(art.model.weights[0].length,12);assert.equal(art.model.outputWeights.length,12)
 await req('semantic/indexes/'+trained.id,undefined,b,404);assert.deepEqual(await req('semantic/indexes',undefined,b),[])
 const query={query:'automobile',indexId:trained.id,topK:4,depth:0};const result=await req('semantic/search',query,e)
 const match=result.results.find(x=>x.id===car.id),unrelated=result.results.find(x=>x.id===garden.id)
 assert.equal(match.lexical,0);assert.ok(match.similarity>unrelated.similarity,JSON.stringify(result.results.map(x=>[x.title,x.similarity])));assert.ok(!result.results.some(x=>x.id===foreign.id));assert.equal(result.related.length,0)
 const graph=await req('semantic/search',{...query,topK:1,depth:3},e);assert.equal(graph.results[0].id,road.id);const provenance=graph.related.find(x=>x.id===flower.id);assert.equal(provenance.path.length,3);assert.equal(provenance.root,road.id);assert.equal(provenance.digest,flower.digest);assert.equal(provenance.depth,3);await req('semantic/search',{...query,depth:4},e,400);await req('semantic/search',{...query,query:'neverobservedword'},e,409);await req('semantic/search',query,b,404)
 await add('revised','car repaired engine road vehicle driver '.repeat(8),a,car.id);await req('semantic/search',query,e,409)
 console.log(JSON.stringify({scope:'synthetic corpus, no generalization claim',initialLoss:trained.training.initialLoss,finalLoss:trained.training.loss,semanticNonLexical:match.similarity,unrelated:unrelated.similarity,graphHops:provenance.path.length,artifactDigest:trained.artifactDigest}))
 }finally{server.close();await once(server,'close');s.close()}
})

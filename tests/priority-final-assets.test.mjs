import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {fixture} from '../src/fixture.mjs'
import {enqueueTraining,workOnce} from '../src/runtime.mjs'
import {read,put} from '../src/enterprise-records.mjs'
import {titanServer} from '../src/server.mjs'
import {spawnSync} from 'node:child_process'
let s,server,base,owner,other,model,u
before(async()=>{
 s=openStore(':memory:',randomBytes(32).toString('hex'));const password='Synthetic visual report password'
 const id=createUser(s,{tenant:'alpha',username:'manager',password});u={tenant:'alpha',id,role:'manager'};createUser(s,{tenant:'beta',username:'manager',password})
 const q=enqueueTraining(s,u,{name:'Report fixture',input:fixture()});model=q.modelId;await workOnce(s)
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 owner=(await req('login',{tenant:'alpha',username:'manager',password},null)).token;other=(await req('login',{tenant:'beta',username:'manager',password},null)).token
})
after(()=>{server?.closeAllConnections();server?.close();s?.close()})
async function req(path,body,t=owner,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();assert.equal(r.status,expected,JSON.stringify(data));return data}
const make=()=>({modelId:model,ttlHours:1,confirm:true})
test('TITAN-0167 generated deterministic visual report integrity verifies real PNG bytes and refuses corrupt stored asset',async()=>{
 await req('v5/generated-report/create',{...make(),confirm:false},owner,403)
 const r=await req('v5/generated-report/create',make(),owner,201),raw=Buffer.from(r.image,'base64')
 assert.equal(createHash('sha256').update(raw).digest('hex'),r.sha256)
 const decoded=spawnSync(process.env.TITAN_PYTHON||'python3',['-c','import sys,io;from PIL import Image;im=Image.open(io.BytesIO(sys.stdin.buffer.read()));im.load();print(im.size)'],{input:raw,encoding:'utf8'});assert.equal(decoded.status,0,decoded.stderr);assert.match(decoded.stdout,/480, 240/)
 assert.equal((await req('v5/generated-report?id='+r.id,undefined)).sha256,r.sha256)
 await req('v5/generated-report?id='+r.id,undefined,other,404)
 const old=read(s,u.tenant,'generated_report',r.id).data
 put(s,u.tenant,'generated_report',r.id,{...old,image:Buffer.from('tampered').toString('base64')})
 await req('v5/generated-report?id='+r.id,undefined,owner,409)
 console.log(JSON.stringify({capabilityId:'TITAN-0167',output:{digest:r.sha256,bytes:r.bytes,decodedPng:true,tamperedDenied:409,otherDenied:404,scope:r.scope}}))
})
test('TITAN-0170 actual encrypted generated media expires and authorized deletion removes live asset, cross-tenant denial',async()=>{
 const r=await req('v5/generated-report/create',make(),owner,201)
 await req('v5/generated-report/delete',{id:r.id,confirm:true},other,404);await req('v5/generated-report/delete',{id:r.id,confirm:false},owner,403)
 const old=read(s,u.tenant,'generated_report',r.id).data;put(s,u.tenant,'generated_report',r.id,{...old,expires:Date.now()-1})
 await req('v5/generated-report?id='+r.id,undefined,owner,404)
 await req('v5/generated-report/delete',{id:r.id,confirm:true},owner,200)
 assert.equal(read(s,u.tenant,'generated_report',r.id),null)
 console.log(JSON.stringify({capabilityId:'TITAN-0170',output:{expiredDenied:true,deletedLiveRecord:true,crossTenantDenied:true,scope:'Encrypted generated PNG live record removed. No secure disk erasure or backup deletion claim.'}}))
})

import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
const password='Research test fixture password!'
let store,server,base,token,employee,other,catalog
async function request(path,body,tok,expected=200){const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(tok?{authorization:'Bearer '+tok}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const json=await res.json();assert.equal(res.status,expected,JSON.stringify(json).slice(0,300));return json}
before(async()=>{store=openStore(':memory:',randomBytes(32).toString('hex'));for(const [tenant,username,role] of [['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','engineer','engineer']])createUser(store,{tenant,username,password,role});server=titanServer(store);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/';const login=async(tenant,username)=>(await request('login',{tenant,username,password})).token;token=await login('alpha','engineer');employee=await login('alpha','employee');other=await login('beta','engineer');catalog=await request('research',undefined,token)})
after(async()=>{server.close();await once(server,'close');store.close()})
const close=(v,e,tol=1e-8)=>assert.ok(Math.abs(v-e)<=tol,'expected '+e+' observed '+v)
const cases=[
['0501',o=>assert.deepEqual(o.entries,[[0,1,8],[1,0,15]]),{a:{rows:1,cols:2,entries:[[0,0,1],[0,0,2]]}}],
['0502',o=>close(o.value,1/3),{a:1,b:0}],
['0503',o=>close(o.value,Math.exp(-1),1e-7),{lambda:100,steps:1}],
['0504',o=>close(o.value,101**-10,1e-28),{lambda:1}],
['0505',o=>{assert.deepEqual(o.grid,[0,.25,.5,.25,0]);close(o.cfl,.25)}, {dt:1}],
['0506',o=>{close(o.root,Math.SQRT2);assert.ok(o.residual<1e-8)}, {a:2,b:3}],
['0507',o=>{close(o.value,4);assert.ok(o.residual<1e-8)}, {matrix:[[1,2],[0,1]]}],
['0508',o=>{close(o.conditionInfinity,4);assert.deepEqual(o.inverse,[[1,0],[0,.25]])}, {matrix:[[1,2],[2,4]]}],
['0509',o=>{close(o.sum,.6,1e-15);assert.ok(o.absoluteErrorBound>=Math.abs(o.sum-.6))},{values:[1,'2']}],
['0510',o=>{close(o.exact,1/3);assert.equal(o.series.length,6);assert.ok(o.series.at(-1).error<o.series[0].error/500)}, {levels:13}],
['0511',o=>{close(o.estimate,3);assert.ok(o.interval[0]<3&&o.interval[1]>3);assert.equal(o.replicates,1000)}, {replicates:1}],
['0512',o=>{close(o.observed,6);assert.ok(o.pValue>0&&o.pValue<.2)}, {replicates:6000}],
['0516',o=>{close(o.series[0].survival,2/3);close(o.series[1].survival,2/3);close(o.series[2].survival,0);assert.equal(o.median,3)}, {observations:[{time:-1,event:true}]}],
['0518',o=>{assert.equal(o.median,2);assert.equal(o.mad,1);assert.deepEqual(o.outliers.map(q=>q.index),[4])},{values:[1,1,1]}],
['0542',o=>assert.deepEqual(o.forecast,[14.25,14.25,14.25]),{alpha:1.1}],
['0545',o=>{close(o.coverage,2/3);close(o.meanWidth,5/3)}, {lower:[0,1,6]}],
['0546',o=>{close(o.mae,1);close(o.rmse,1);assert.ok(o.series.every(q=>q.target>q.origin))},{initial:6}],
['0557',o=>{close(o.peak.frequency,2);close(o.peak.magnitude,.5)}, {sampleRate:0}],
['0558',o=>{close(o.series[0].correlation,1);close(o.series[1].correlation,-5/6)}, {values:[1,1,1,1]}],
['0513',o=>{close(o.analyticMean,2/3);close(o.sampleMean,2/3,.025);assert.ok(o.interval[0]<o.analyticMean&&o.interval[1]>o.analyticMean)}, {successes:11}],
['0514',o=>{close(o.rhat,Math.sqrt(.75));assert.equal(o.splitChains,4)}, {chains:[[1,1,1,1],[2,2,2,2]]}],
['0519',o=>{close(o.observedMean,3);close(o.lowerMean,1.5);close(o.upperMean,6.5)}, {upper:1}],
['0524',o=>assert.equal(o.classification,'strictly_convex'), {hessian:[[1,2],[0,1]]}],
['0526',o=>{assert.deepEqual(o.frontierIndices,[0,1,3,4]);assert.deepEqual(o.dominatedIndices,[2])}, {points:[[1,2],[3]]}],
['0528',o=>{assert.equal(o.feasible,true);assert.deepEqual(o.residuals,[-1,-2])}, {x:[1]}],
['0533',o=>{close(o.antitheticEstimate,.5);assert.ok(o.antitheticVariance<1e-20&&o.plainVariance>0)}, {replicates:2}],
['0543',o=>{close(o.slope,1);close(o.intercept,1);assert.deepEqual(o.forecast,[7,8,9])}, {values:[1,1,1,1]}],
['0551',o=>assert.deepEqual(o.events.map(x=>x.id),['early','tie','late']), {events:[{id:'a',time:1},{id:'a',time:2}]}],
['0567',o=>{close(o.matrix[0][1],111.19508,1e-4);close(o.matrix[1][0],o.matrix[0][1]);close(o.matrix[2][2],0)}, {coordinates:[[91,0]]}],
['0521',o=>{assert.deepEqual(o.point,[2,2]);close(o.value,10)}, {bounds:[[4,0],[0,4]]}],
['0522',o=>{assert.deepEqual(o.point,[2,2]);close(o.value,10);assert.equal(o.examined,25)}, {upper:[101,4]}],
['0529',o=>{assert.equal(o.dualFeasible,true);close(o.upperBound,10)}, {dual:[-1,1]}],
['0531',o=>{close(o.meanWait,2/3);assert.equal(o.makespan,6);assert.deepEqual(o.events.map(e=>e.departure),[3,5,6])}, {arrivals:[2,1,5]}],
['0534',o=>{close(o.utilization,.5);close(o.meanWait,.25);close(o.absoluteDifference,.05)}, {arrival:4}],
['0535',o=>{assert.deepEqual(o.series,[10,12,10,8]);close(o.balanceError,0)}, {outflows:[100,4,2]}],
['0541',o=>{assert.deepEqual(o.seasonality,[-2,2]);assert.ok(o.residual.every(x=>x===0))}, {period:4}],
['0544',o=>assert.deepEqual(o.quantiles.map(x=>x.value),[2,3,4]), {probabilities:[.5,.25]}],
['0564',o=>{assert.deepEqual(o.path,['A','B','C']);close(o.distance,3)}, {edges:[['A','B',-1]]}]
]
for(const [suffix,verify,invalid] of cases){const id='TITAN-'+suffix;test(id+' positive numerical reference, invalid input, authorization and reproducibility',async()=>{
 const op=catalog.find(c=>c.id===id);assert.ok(op);const b={id,input:op.example}
 const result=await request('research/run',b,token);assert.equal(result.capabilityId,id);verify(result.output);assert.match(result.outputDigest,/^[0-9a-f]{64}$/);assert.equal(result.releaseAccepted,false)
 const replay=await request('research/run',b,token);assert.equal(replay.outputDigest,result.outputDigest)
 await request('research/run',{id,input:{...op.example,...invalid}},token,400)
 await request('research/run',b,undefined,401);await request('research/run',b,employee,403)
 // Audit receipts remain tenant scoped, and unauthorized attempts do not create events.
 assert.ok(store.get('SELECT id FROM audit WHERE tenant=? AND event=? AND target=?','alpha','research.run',id+':'+result.outputDigest))
 assert.equal(store.get('SELECT id FROM audit WHERE tenant=? AND event=? AND target=?','beta','research.run',id+':'+result.outputDigest),undefined)
 // Evidence includes actual numerical output captured by Node's TAP reporter.
 console.log(JSON.stringify({capabilityId:id,input:op.example,output:result.output,outputDigest:result.outputDigest,durationMs:result.durationMs,negative:'HTTP 400',unauthenticated:'HTTP 401',employee:'HTTP 403'}))
})}
test('research adverse numerical cases produce negative findings, not false success',async()=>{
 const n=await request('research/run',{id:'TITAN-0524',input:{hessian:[[-1,0],[0,1]],tolerance:1e-9}},token);assert.equal(n.output.classification,'nonconvex')
 const f=await request('research/run',{id:'TITAN-0528',input:{a:[[1]],b:[0],x:[3],tolerance:0}},token);assert.equal(f.output.feasible,false);assert.equal(f.output.maxViolation,3)
 const g=await request('research/run',{id:'TITAN-0564',input:{nodes:['A','B'],edges:[],start:'A',end:'B'}},token);assert.equal(g.output.reachable,false)
})
test('research catalog and unknown operations fail closed',async()=>{assert.equal(catalog.length,cases.length);await request('research',undefined,employee,403);await request('research/run',{id:'__proto__',input:{}},token,400);assert.equal((await request('research',undefined,other)).length,cases.length)})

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
['0005',o=>{assert.equal(o.valid,true);assert.deepEqual(o.counts,[{label:0,train:2,holdout:1},{label:1,train:2,holdout:1}])},{minimum:0}],
['0006',o=>{assert.deepEqual(o.means,[2,2]);assert.deepEqual(o.train,[[-1,0],[1,0]]);assert.deepEqual(o.holdout,[[99,2]])},{holdout:[[1]]}],
['0007',o=>{assert.deepEqual(o.means,[2,5]);assert.deepEqual(o.train,[[1,5],[3,4],[2,6]]);assert.deepEqual(o.holdout,[[2,100]]);assert.equal(o.trainImputed,2)},{train:[[null,1],[null,2]]}],
['0008',o=>{assert.deepEqual(o.features,['x1','x2']);assert.deepEqual(o.rows,[{x:[1,2],y:0},{x:[3,4],y:1}])},{csv:'x,label\n1,2'}],
['0031',o=>{assert.deepEqual(o.counts,[[1,1],[1,2]]);close(o.accuracy,.6)},{predicted:[0]}],
['0131',o=>{assert.deepEqual(o.matches,['name']);assert.deepEqual(o.missing,['active']);assert.deepEqual(o.mismatched,['age']);assert.deepEqual(o.unexpected,['other']);close(o.recall,1/3)},{expected:[]}],
['0133',o=>{close(o.score,.5);assert.deepEqual(o.results.map(x=>x.passed),[true,false])},{absoluteTolerance:-1}],
['0303',o=>{assert.equal(o.alert,true);assert.deepEqual(o.changes.map(x=>x.kind),['type','removed','added'])},{current:[{name:'x',type:'nonsense'}]}],
['0304',o=>{close(o.psi,.2*Math.log(7/3));assert.equal(o.alert,false)},{bins:[1,0]}],
['0306',o=>{assert.deepEqual(o.selected,[1,2,6,7]);assert.equal(o.groups.length,2)},{perClass:5}],
['0309',o=>{close(o.score,.8125);assert.equal(o.missing,1);assert.equal(o.duplicateRows,1)},{rows:[[1],[1,2]]}],
['0326',o=>{close(o.models[0].brier,.025);close(o.models[0].ece,.15);assert.ok(o.models[1].brier>o.models[0].brier)},{bins:0}],
['0329',o=>{assert.deepEqual(o.frontier,['a','b']);assert.deepEqual(o.results[2].dominatedBy,['a','b'])},{models:[{id:'x',loss:-1,latency:0}]}],
['0459',o=>{close(o.macroRecall,.75);close(o.microRecall,2/3)},{queries:[{id:'q',relevant:[],retrieved:[]}]}],
['0321',o=>{assert.equal(o.accuracy,1);assert.equal(o.fitCount,3);assert.equal(o.holdoutUsed,false);assert.deepEqual(o.folds.flatMap(f=>f.validationIndices).sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i));assert.ok(o.folds.every(f=>f.class0===2&&f.class1===2))},{k:7}],
['0322',o=>{assert.deepEqual(o.winner.features,[0]);assert.equal(o.holdout.accuracy,1);assert.equal(o.fitCount,10);assert.ok(o.candidates[0].loss<o.candidates.at(-1).loss)},{subsets:[[0],[99]]}],
['0323',o=>{assert.equal(o.candidates.length,2);assert.equal(new Set(o.candidates.map(c=>c.config.kind)).size,2);assert.equal(o.holdout.accuracy,1);assert.equal(o.fitCount,7)},{configs:[{kind:'logistic',epochs:10,lambda:0},{kind:'logistic',epochs:20,lambda:0}]}],
['0324',o=>{assert.equal(o.artifact.kind,'random-forest');assert.equal(o.artifact.trees.length,9);assert.ok(o.artifact.trees.some(t=>Object.hasOwn(t,'feature')));assert.equal(o.holdout.accuracy,1)},{config:{kind:'forest',trees:500,depth:2}}],
['0325',o=>{assert.equal(o.artifact.kind,'logistic');assert.ok(o.artifact.weights[0]>1);assert.equal(o.holdout.accuracy,1);assert.equal(o.artifact.means[0],0)},{config:{kind:'logistic',epochs:0,lambda:.01}}],
['0327',o=>{assert.equal(o.fitCount,7);assert.equal(o.budget,7);assert.equal(o.skippedCandidates,1);assert.equal(o.holdout.accuracy,1)},{maxFits:3}],
['0328',o=>{assert.deepEqual(o.rounds.map(x=>x.ranking.length),[4,2,1]);assert.equal(o.fitCount,15);assert.equal(o.holdout.accuracy,1)},{budgets:[40,10]}],
['0116',o=>{close(o.value,2500);close(o.roundTripError,0)}, {to:'kg'}],
['0117',o=>{assert.equal(o.consistent,true);assert.deepEqual(o.differences,[])}, {left:{unknown:1}}],
['0118',o=>{assert.equal(o.satisfiable,true);assert.deepEqual(o.witness,{x:2,y:3})}, {domains:{x:[]}}],
['0119',o=>{assert.equal(o.passed,true);assert.equal(o.comparisons.length,2)}, {relativeTolerance:-1}],
['0120',o=>{assert.equal(o.holdsWithinDomain,false);assert.deepEqual(o.counterexample,{x:-1})}, {claim:{op:'eval'}}],
['0121',o=>{assert.equal(o.conflictFound,true);assert.equal(o.conflict.assignment.amount,500);assert.equal(o.conflict.rules.length,2)}, {rules:[]}],
['0122',o=>{assert.equal(o.valid,true);assert.deepEqual(o.violations,[])}, {trace:['requested',null]}],
['0123',o=>{assert.equal(o.reachable.length,4);assert.deepEqual(o.reachable.find(x=>x.state==='done').path,['start','ready','done'])}, {maxDepth:33}],
['0124',o=>{assert.equal(o.passed,100);assert.equal(o.failures,0)}, {property:'eval'}],
['0125',o=>{close(o.mae,1);close(o.rmse,1);close(o.bias,0)}, {trainingEnd:4}],
['0126',o=>{close(o.forecast,6);close(o.mae,2)}, {train:[]}],
['0127',o=>{close(o.baseProfit,300);assert.deepEqual(o.series.map(v=>v.profit),[200,300,400])}, {factor:'arbitrary'}],
['0128',o=>{assert.equal(o.valid,false);assert.deepEqual(o.findings,[{index:1,column:'id',issue:'type_mismatch'}])}, {columns:[{name:'__proto__',type:'string',required:true}]}],
['0129',o=>{assert.deepEqual(o.duplicateGroups,[[0,2]]);assert.equal(o.duplicateRecords,1)}, {keys:['missing']}],
['0130',o=>{const a=o.results.find(x=>x.column==='amount');assert.equal(a.absent,1);assert.equal(a.nulls,1);close(a.missingFraction,2/3)}, {columns:['id','id']}],
['0134',o=>{close(o.precisionAtK,1/3);close(o.recallAtK,.5);close(o.reciprocalRank,1)}, {retrieved:['A','A']}],

['0552',o=>assert.deepEqual(o.series,[{t:1,y:2},{t:3,y:6},{t:5,y:10}]),{targets:[-1]}],
['0554',o=>{assert.deepEqual(o.values,[2,4,6,8,10]);assert.deepEqual(o.imputedIndices,[1,2])},{values:[null,2]}],
['0556',o=>{assert.deepEqual(o.series.map(x=>x.smoothed),[1,3,3,3,1])},{window:4}],
['0559',o=>assert.deepEqual(o.series,[{start:0,end:5,count:2,sum:6,mean:3},{start:5,end:10,count:1,sum:8,mean:8}]),{window:0}],
['0562',o=>{assert.deepEqual(o.results.map(x=>[x.inside,x.boundary]),[[true,false],[false,false],[true,true]])},{polygon:[[0,0],[4,4],[0,4],[4,0]]}],
['0571',o=>close(o.totalKgCO2e,90),{sources:[{id:'x',activity:-1,factor:1}]}],
['0573',o=>{close(o.finalStorage,0);close(o.totalUnmet,2)}, {initialStorage:-1}],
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

test('Formal verification returns honest negative findings and bounded scope',async()=>{
 const v=name=>({var:name}),lit=value=>({value})
 const run=async(id,input)=>(await request('research/run',{id:'TITAN-'+id,input},token)).output
 const unsat=await run('0118',{domains:{x:[1,2]},constraints:[{left:v('x'),op:'gt',right:lit(3)}]});assert.equal(unsat.satisfiable,false);assert.equal(unsat.witness,null);assert.equal(unsat.explored,2)
 const dimension=await run('0117',{left:{length:1},right:{time:1}});assert.equal(dimension.consistent,false);assert.equal(dimension.differences.length,2)
 const tol=await run('0119',{actual:[5],expected:[4],absoluteTolerance:0,relativeTolerance:0});assert.equal(tol.passed,false)
 const universal=await run('0120',{domains:{x:[0,1]},claim:{left:v('x'),op:'ge',right:lit(0)}});assert.equal(universal.holdsWithinDomain,true);assert.equal(universal.counterexample,null)
 const noConflict=await run('0121',{domains:{x:[1,2]},rules:[{id:'a',when:[{left:v('x'),op:'eq',right:lit(1)}],decision:'yes'},{id:'b',when:[{left:v('x'),op:'eq',right:lit(2)}],decision:'no'}]});assert.equal(noConflict.conflictFound,false)
 const invalidTrace=await run('0122',{trace:['requested','executed'],transitions:[['requested','approved'],['approved','executed']],requiredBefore:[['approved','executed']]});assert.equal(invalidTrace.valid,false);assert.equal(invalidTrace.violations.length,2)
 const bounded=await run('0123',{states:['a','b','c'],transitions:[['a','b'],['b','c']],initial:'a',maxDepth:1});assert.deepEqual(bounded.notReached,['c'])
 const temperature=await run('0116',{value:32,from:'F',to:'C'});close(temperature.value,0,1e-8)
})

test('AutoML holdout labels never enter training, fold selection or fitted artifact; contamination rejected',async()=>{
 const op=catalog.find(x=>x.id==='TITAN-0323'),run=async input=>(await request('research/run',{id:op.id,input},token)).output
 const a=await run(op.example),b=await run({...op.example,holdout:op.example.holdout.map(x=>({...x,y:1-x.y}))})
 assert.deepEqual(a.candidates,b.candidates);assert.equal(a.artifactDigest,b.artifactDigest);assert.equal(a.holdout.accuracy,1);assert.equal(b.holdout.accuracy,0)
 await request('research/run',{id:op.id,input:{...op.example,holdout:[op.example.train[0],op.example.holdout[2]]}},token,400)
 await request('research/run',{id:op.id,input:{...op.example,authorized:false}},token,400)
})

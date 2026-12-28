// Bounded original CPU training for binary tabular classification. No provider calls.
import {requireAccess} from './errors.mjs'
import {sha} from './store.mjs'
import {fitStandardizer} from './data-lab.mjs'
const ok=(v,c='automl_input')=>requireAccess(v,c)
const arr=(x,min,max)=>{ok(Array.isArray(x)&&x.length>=min&&x.length<=max);return x}
const int=(x,min,max)=>{ok(Number.isInteger(x)&&x>=min&&x<=max);return x}
const num=(x,min=-1e6,max=1e6)=>{ok(typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max);return x}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length
const rng=seed=>{let x=int(seed,1,2147483647);return ()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296}}
const shuffle=(a,r)=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function dataset(p){
 ok(p.authorized===true,'dataset_authorization_required')
 const train=arr(p.train,8,128),holdout=arr(p.holdout,2,64),d=arr(train[0]?.x,1,8).length,seen=new Set()
 const clean=rows=>rows.map(row=>{ok(row&&Array.isArray(row.x)&&row.x.length===d&&[0,1].includes(row.y),'dataset_shape');const x=row.x.map(v=>num(v,-10000,10000)),key=JSON.stringify(x);ok(!seen.has(key),'duplicate_or_holdout_contamination');seen.add(key);return {x,y:row.y}})
 const a=clean(train),b=clean(holdout);ok([a,b].every(t=>t.some(r=>r.y===0)&&t.some(r=>r.y===1)),'class_coverage')
 return {train:a,holdout:b,d,seed:int(p.seed,1,2147483647),digest:sha({train:a,holdout:b})}
}

function logistic(rows,features,{epochs,lambda}){
 const s=fitStandardizer(rows.map(r=>features.map(i=>r.x[i]))),data=rows.map(r=>({x:s.transform(features.map(i=>r.x[i])),y:r.y})),w=features.map(()=>0);let b=0
 const sigmoid=z=>1/(1+Math.exp(-Math.max(-40,Math.min(40,z))))
 for(let epoch=0;epoch<epochs;epoch++){const g=w.map(()=>0);let gb=0;for(const r of data){const e=sigmoid(b+w.reduce((sum,v,i)=>sum+v*r.x[i],0))-r.y;gb+=e;for(let j=0;j<w.length;j++)g[j]+=e*r.x[j]}b-=.2*gb/data.length;for(let j=0;j<w.length;j++)w[j]-=.2*(g[j]/data.length+lambda*w[j])}
 return {predict:x=>{const z=s.transform(features.map(i=>x[i]));return sigmoid(b+w.reduce((sum,v,i)=>sum+v*z[i],0))},artifact:{kind:'logistic',features,weights:w,bias:b,means:s.means,scales:s.scales,epochs,lambda}}
}
function forest(rows,features,{trees,depth},seed){
 const r=rng(seed),models=[]
 const impurity=a=>{const q=mean(a.map(x=>x.y));return 2*q*(1-q)}
 function node(a,level){const probability=mean(a.map(x=>x.y));if(level===depth||a.length<4||probability===0||probability===1)return {probability}
  let best=null,score=impurity(a)
  for(const feature of shuffle(features,r).slice(0,Math.max(1,Math.ceil(Math.sqrt(features.length))))){const xs=[...new Set(a.map(x=>x.x[feature]))].sort((a,b)=>a-b);for(let i=1;i<xs.length;i++){const threshold=(xs[i-1]+xs[i])/2,left=a.filter(x=>x.x[feature]<=threshold),right=a.filter(x=>x.x[feature]>threshold);if(!left.length||!right.length)continue;const q=(left.length*impurity(left)+right.length*impurity(right))/a.length;if(q<score-1e-12){score=q;best={feature,threshold,left,right}}}}
  if(!best)return {probability};return {feature:best.feature,threshold:best.threshold,left:node(best.left,level+1),right:node(best.right,level+1)}
 }
 for(let i=0;i<trees;i++)models.push(node(Array.from({length:rows.length},()=>rows[Math.floor(r()*rows.length)]),0))
 const vote=(n,x)=>Object.hasOwn(n,'probability')?n.probability:vote(x[n.feature]<=n.threshold?n.left:n.right,x)
 return {predict:x=>mean(models.map(t=>vote(t,x))),artifact:{kind:'random-forest',features,trees:models,depth,seed}}
}
function score(model,rows){const results=rows.map(r=>({actual:r.y,probability:model.predict(r.x)}));return {accuracy:mean(results.map(r=>Number(Number(r.probability>=.5)===r.actual))),loss:mean(results.map(({actual,probability:p})=>-(actual*Math.log(Math.max(1e-9,p))+(1-actual)*Math.log(Math.max(1e-9,1-p))))),brier:mean(results.map(r=>(r.actual-r.probability)**2)),predictions:results}}
function features(d,x){if(x===undefined)return Array.from({length:d},(_,i)=>i);const a=arr(x,1,d).map(i=>int(i,0,d-1));ok(new Set(a).size===a.length,'duplicate_feature');return a}
function config(c){ok(c&&['logistic','forest'].includes(c.kind),'algorithm');return c.kind==='logistic'?{kind:c.kind,epochs:int(c.epochs,5,200),lambda:num(c.lambda,0,1)}:{kind:c.kind,trees:int(c.trees,3,15),depth:int(c.depth,1,4)}}
const fit=(rows,f,c,seed)=>c.kind==='logistic'?logistic(rows,f,c):forest(rows,f,c,seed)
function folds(rows,k,seed){k=int(k,2,5);const r=rng(seed),out=Array.from({length:k},()=>[]);for(const y of [0,1]){const ids=shuffle(rows.flatMap((x,i)=>x.y===y?[i]:[]),r);ok(ids.length>=k,'insufficient_class_support');ids.forEach((id,i)=>out[i%k].push(id))}return out.map(x=>x.sort((a,b)=>a-b))}
function evaluate(d,c,f,k){const ids=folds(d.train,k,d.seed),results=ids.map((indices,i)=>{const set=new Set(indices),train=d.train.filter((_,j)=>!set.has(j)),test=indices.map(j=>d.train[j]),metric=score(fit(train,f,c,d.seed+i),test);return {fold:i,validationIndices:indices,trainingCount:train.length,accuracy:metric.accuracy,loss:metric.loss,class0:test.filter(x=>x.y===0).length,class1:test.filter(x=>x.y===1).length}});return {accuracy:mean(results.map(r=>r.accuracy)),loss:mean(results.map(r=>r.loss)),folds:results}}
const compare=(a,b)=>a.loss-b.loss||b.accuracy-a.accuracy||a.index-b.index
function result(d,winner,candidates,fitCount){const model=fit(d.train,winner.features,winner.config,d.seed),holdout=score(model,d.holdout);return {datasetFingerprint:d.digest,candidates,winner,holdout,artifact:model.artifact,artifactDigest:sha(model.artifact),fitCount:fitCount+1,scope:'Synthetic/user-authorized binary data; holdout evaluated only after selection. Not a published model or independent generalization claim.'}}
const sample={authorized:true,seed:43,train:[-8,-7,-6,-5,-4,-3,3,4,5,6,7,8].map((x,i)=>({x:[x,i%2],y:Number(x>0)})),holdout:[-2,-1,1,2].map((x,i)=>({x:[x,i%2],y:Number(x>0)}))}
const lc={kind:'logistic',epochs:60,lambda:.01},fc={kind:'forest',trees:9,depth:3}
const ops=[]
const add=(id,title,example,limit,run)=>ops.push({id:'TITAN-'+id,title,example,limit,run})
const ranked=(d,cs,k)=>cs.map((c,index)=>({index,config:c.config,features:c.features,...evaluate(d,c.config,c.features,k)})).sort(compare)
add('0321','Stratified K-fold evaluator',{...sample,k:3,config:lc},'Actual binary logistic or random forest fit per stratified fold. Holdout is not involved in folds.',p=>{const d=dataset(p),k=int(p.k,2,5),c=config(p.config),f=features(d.d,p.features);return {datasetFingerprint:d.digest,...evaluate(d,c,f,k),fitCount:k,holdoutUsed:false}})
add('0322','Feature subset optimizer',{...sample,k:3,config:lc,subsets:[[0],[1],[0,1]]},'Compare explicitly proposed feature subsets via training-fold losses, then fit winner and evaluate independent holdout.',p=>{const d=dataset(p),k=int(p.k,2,5),c=config(p.config),cs=arr(p.subsets,2,8).map(f=>({config:c,features:features(d.d,f)}));ok(new Set(cs.map(x=>JSON.stringify(x.features))).size===cs.length,'duplicate_subset');const r=ranked(d,cs,k);return result(d,r[0],r,r.length*k)})
add('0323','Algorithm tournament',{...sample,k:3,configs:[lc,fc]},'Compare two bounded algorithm families on identical folds, train winner, evaluate holdout once.',p=>{const d=dataset(p),k=int(p.k,2,5),cs=arr(p.configs,2,4).map(c=>({config:config(c),features:features(d.d)}));ok(new Set(cs.map(x=>x.config.kind)).size===2,'distinct_algorithms_required');const r=ranked(d,cs,k);return result(d,r[0],r,r.length*k)})
add('0324','Random forest baseline',{...sample,config:fc},'Original bootstrap decision trees with random feature subsets, Gini split search and averaged leaf probabilities; depth <=4, <=15 trees.',p=>{const d=dataset(p),c=config(p.config);ok(c.kind==='forest','forest_required');const f=features(d.d,p.features),model=fit(d.train,f,c,d.seed);return {datasetFingerprint:d.digest,artifact:model.artifact,artifactDigest:sha(model.artifact),holdout:score(model,d.holdout),fitCount:1}})
add('0325','Regularized logistic baseline',{...sample,config:lc},'Original full-batch gradient descent with L2 weights and training-only feature scaler; binary targets only.',p=>{const d=dataset(p),c=config(p.config);ok(c.kind==='logistic','logistic_required');const f=features(d.d,p.features),model=fit(d.train,f,c,d.seed);return {datasetFingerprint:d.digest,artifact:model.artifact,artifactDigest:sha(model.artifact),holdout:score(model,d.holdout),fitCount:1}})
add('0327','Hyperparameter search budget',{...sample,k:3,configs:[{...lc,lambda:0},{...lc,lambda:.05},{...lc,lambda:.2}],maxFits:7},'Hard model-fit ceiling includes final fit. Deterministic candidate prefix; fold losses select winner, then holdout.',p=>{const d=dataset(p),k=int(p.k,2,5),budget=int(p.maxFits,k+1,36),cs=arr(p.configs,1,8).map(c=>({config:config(c),features:features(d.d)})),take=Math.min(cs.length,Math.floor((budget-1)/k)),r=ranked(d,cs.slice(0,take),k);return {...result(d,r[0],r,take*k),budget,skippedCandidates:cs.length-take}})
add('0328','Successive halving',{...sample,k:2,lambdas:[0,.01,.1,.5],budgets:[10,40,80]},'Successive halving with fresh deterministic training per round at increasing epoch budgets, no holdout ranking.',p=>{const d=dataset(p),k=int(p.k,2,5),budgets=arr(p.budgets,2,4).map(x=>int(x,5,200));ok(budgets.every((x,i)=>!i||x>budgets[i-1]),'increasing_budgets');let candidates=arr(p.lambdas,2,8).map(x=>num(x,0,1));ok(new Set(candidates).size===candidates.length,'duplicate_lambda');const rounds=[];let fits=0,rank;for(const epochs of budgets){rank=ranked(d,candidates.map(lambda=>({config:{kind:'logistic',epochs,lambda},features:features(d.d)})),k);fits+=rank.length*k;rounds.push({epochs,ranking:rank.map(x=>({lambda:x.config.lambda,loss:x.loss,accuracy:x.accuracy}))});candidates=rank.slice(0,Math.ceil(rank.length/2)).map(x=>x.config.lambda)}return {...result(d,rank[0],rank,fits),rounds}})
export const automlOperations=ops

// Validate queued requests before storing them. The same operation validates again in the worker.
export const deployableAutoMLIds=Object.freeze(['TITAN-0322','TITAN-0323','TITAN-0324','TITAN-0325','TITAN-0327','TITAN-0328'])
export function validateQueuedAutoML(input){
 ok(input?.engine==='titan.automl.v1'&&deployableAutoMLIds.includes(input.operation),'automl_operation')
 const p=input.dataset;ok(p&&typeof p==='object'&&!Array.isArray(p),'dataset_shape')
 const d=dataset(p)
 switch(input.operation){
 case 'TITAN-0322': {const k=int(p.k,2,5);folds(d.train,k,d.seed);config(p.config);const subsets=arr(p.subsets,2,8).map(f=>features(d.d,f));ok(new Set(subsets.map(x=>JSON.stringify(x))).size===subsets.length,'duplicate_subset');break}
 case 'TITAN-0323': {folds(d.train,p.k,d.seed);const cs=arr(p.configs,2,4).map(config);ok(new Set(cs.map(x=>x.kind)).size===2,'distinct_algorithms_required');break}
 case 'TITAN-0324': case 'TITAN-0325': {const c=config(p.config);ok(c.kind===(input.operation==='TITAN-0324'?'forest':'logistic'),'algorithm');features(d.d,p.features);break}
 case 'TITAN-0327': {const k=int(p.k,2,5);folds(d.train,k,d.seed);int(p.maxFits,k+1,36);arr(p.configs,1,8).map(config);break}
 case 'TITAN-0328': {folds(d.train,p.k,d.seed);const budgets=arr(p.budgets,2,4).map(x=>int(x,5,200)),ls=arr(p.lambdas,2,8).map(x=>num(x,0,1));ok(budgets.every((x,i)=>!i||x>budgets[i-1]),'increasing_budgets');ok(new Set(ls).size===ls.length,'duplicate_lambda');break}
 }
 return {dimensions:d.d,trainCount:d.train.length,holdoutCount:d.holdout.length,datasetFingerprint:d.digest}
}

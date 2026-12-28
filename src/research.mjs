import {verificationOperations} from './verification.mjs'
import {automlOperations} from './automl.mjs'
import {dataLabOperations} from './data-lab.mjs'
// Bounded deterministic CPU research operations. Inputs are data, never executable code.
import {requireAccess} from './errors.mjs'
import {sha} from './store.mjs'
import {performance} from 'node:perf_hooks'
const ensure=(v,msg='invalid_research_input')=>requireAccess(v,msg)
const num=(v,min=-1e6,max=1e6)=>{ensure(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max);return v}
const int=(v,min,max)=>{ensure(Number.isSafeInteger(v)&&v>=min&&v<=max);return v}
const arr=(v,min=1,max=256)=>{ensure(Array.isArray(v)&&v.length>=min&&v.length<=max);return v}
const vec=(v,min=1,max=256)=>arr(v,min,max).map(x=>num(x))
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length
const variance=x=>x.reduce((a,b)=>a+(b-mean(x))**2,0)/(x.length-1)
const quantile=(x,p)=>{const a=[...x].sort((a,b)=>a-b),i=(a.length-1)*p;return a[Math.floor(i)]+(a[Math.ceil(i)]-a[Math.floor(i)])*(i-Math.floor(i))}
const matrix=x=>{const a=arr(x,1,32).map(r=>vec(r,1,32));ensure(a.every(r=>r.length===a[0].length),'matrix_shape');return a}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const norm=x=>Math.hypot(...x)
const rng=seed=>{let a=int(seed,0,4294967295)>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296}}
const coeff=x=>vec(x,1,12)
const polynomial=c=>x=>c.reduceRight((s,v)=>s*x+v,0)
const finite=x=>{ensure(Number.isFinite(x),'numerical_overflow');return x}
const operations={}
function add(id,title,example,limit,run){operations[id]={id,title,example,limit,run}}
add('TITAN-0501','Sparse matrix multiplication',{a:{rows:2,cols:3,entries:[[0,0,2],[1,2,3]]},b:{rows:3,cols:2,entries:[[0,1,4],[2,0,5]]}},'Coordinate storage; maximum 64×64, 512 entries per matrix.',p=>{
 function sparse(v){ensure(v&&typeof v==='object');const rows=int(v.rows,1,64),cols=int(v.cols,1,64),entries=arr(v.entries,0,512),seen=new Set();for(const e of entries){ensure(Array.isArray(e)&&e.length===3);int(e[0],0,rows-1);int(e[1],0,cols-1);num(e[2]);const k=e.slice(0,2).join(',');ensure(!seen.has(k),'duplicate_coordinate');seen.add(k)}return {rows,cols,entries}}
 const a=sparse(p.a),b=sparse(p.b);ensure(a.cols===b.rows,'matrix_shape');const index=new Map(),out=new Map();for(const [r,c,v] of b.entries){if(!index.has(r))index.set(r,[]);index.get(r).push([c,v])}let products=0;for(const [r,k,x] of a.entries)for(const [c,y] of index.get(k)||[]){const key=r+','+c;out.set(key,(out.get(key)||0)+x*y);products++}return {rows:a.rows,cols:b.cols,entries:[...out].filter(([,x])=>x!==0).map(([k,x])=>[...k.split(',').map(Number),x]).sort((x,y)=>x[0]-y[0]||x[1]-y[1]),products}
})
add('TITAN-0502','Adaptive quadrature',{coefficients:[0,0,1],a:0,b:1,tolerance:1e-8},'Adaptive Simpson polynomial integration; bounded interval and recursion, explicit non-convergence.',p=>{
 const f=polynomial(coeff(p.coefficients)),a=num(p.a,-10,10),b=num(p.b,-10,10),tol=num(p.tolerance,1e-12,.1);ensure(a<b,'interval_order');let evals=0;const g=x=>{ensure(++evals<=65536,'evaluation_budget');return finite(f(x))};const simp=(a,b,fa,fm,fb)=>(b-a)*(fa+4*fm+fb)/6
 function recurse(a,b,fa,fm,fb,s,e,d){const m=(a+b)/2,l=g((a+m)/2),r=g((m+b)/2),left=simp(a,m,fa,l,fm),right=simp(m,b,fm,r,fb),err=Math.abs(left+right-s)/15;if(err<=e)return [left+right+(left+right-s)/15,err];ensure(d>0,'quadrature_not_converged');const L=recurse(a,m,fa,l,fm,left,e/2,d-1),R=recurse(m,b,fm,r,fb,right,e/2,d-1);return [L[0]+R[0],L[1]+R[1]]}
 const fa=g(a),fm=g((a+b)/2),fb=g(b),[value,errorEstimate]=recurse(a,b,fa,fm,fb,simp(a,b,fa,fm,fb),tol,18);return {value,errorEstimate,evaluations:evals}
})
add('TITAN-0503','ODE integrator',{lambda:-1,y0:1,duration:1,steps:32},'RK4 for scalar affine autonomous equation y′=λy+forcing; not arbitrary expression execution.',p=>{
 const l=num(p.lambda,-100,100),y0=num(p.y0),forcing=num(p.forcing??0),duration=num(p.duration,1e-6,20),n=int(p.steps,1,4096),h=duration/n,f=y=>l*y+forcing;ensure(Math.abs(l*h)<=2,'step_stability');let y=y0;const series=[{t:0,y}];for(let i=0;i<n;i++){const k1=f(y),k2=f(y+h*k1/2),k3=f(y+h*k2/2),k4=f(y+h*k3);y=finite(y+h*(k1+2*k2+2*k3+k4)/6);if(i===n-1||(i+1)%Math.ceil(n/100)===0)series.push({t:(i+1)*h,y})}return {value:y,step:h,series}
})
add('TITAN-0504','Stiff ODE solver',{lambda:-1000,y0:1,duration:1,steps:10},'Backward Euler on scalar dissipative affine ODE; first-order error.',p=>{
 const l=num(p.lambda,-1e6,0),y0=num(p.y0),forcing=num(p.forcing??0),duration=num(p.duration,1e-6,20),n=int(p.steps,1,4096),h=duration/n;let y=y0;for(let i=0;i<n;i++)y=finite((y+h*forcing)/(1-h*l));return {value:y,step:h,method:'backward Euler',amplification:1/(1-h*l)}
})
add('TITAN-0505','PDE finite difference grid',{initial:[0,0,1,0,0],alpha:1,dx:1,dt:.25,steps:1},'Explicit 1D heat equation, fixed Dirichlet endpoints, CFL ≤ 0.5.',p=>{
 let a=vec(p.initial,3,128);const alpha=num(p.alpha,1e-9,100),dx=num(p.dx,1e-6,100),dt=num(p.dt,1e-9,100),steps=int(p.steps,1,1024),r=alpha*dt/dx**2;ensure(r<=.5,'unstable_grid');for(let k=0;k<steps;k++){const next=[...a];for(let i=1;i<a.length-1;i++)next[i]=a[i]+r*(a[i-1]-2*a[i]+a[i+1]);a=next}return {grid:a,cfl:r,steps}
})
add('TITAN-0506','Root bracketing solver',{coefficients:[-2,0,1],a:0,b:2,tolerance:1e-9},'Bisection for polynomial with sign-changing interval (or endpoint root).',p=>{
 const f=polynomial(coeff(p.coefficients));let a=num(p.a,-10,10),b=num(p.b,-10,10);const tol=num(p.tolerance,1e-12,.1);ensure(a<b,'interval_order');let fa=f(a),fb=f(b);if(fa===0)return {root:a,residual:0,iterations:0};if(fb===0)return {root:b,residual:0,iterations:0};ensure(Math.sign(fa)!==Math.sign(fb),'root_not_bracketed');let n=0;while(b-a>tol&&n<100){const m=(a+b)/2,fm=f(m);n++;if(fm===0)return {root:m,residual:0,iterations:n};if(Math.sign(fm)===Math.sign(fa)){a=m;fa=fm}else b=m}const root=(a+b)/2;return {root,residual:Math.abs(f(root)),bracket:[a,b],iterations:n}
})
add('TITAN-0507','Eigenvalue estimation',{matrix:[[3,1],[1,3]],iterations:100,tolerance:1e-8},'Power iteration on real symmetric matrices; residual reported, degeneracy and starting direction limit global dominance.',p=>{
 const a=matrix(p.matrix),n=a.length;ensure(n===a[0].length&&a.every((r,i)=>r.every((v,j)=>Math.abs(v-a[j][i])<1e-12)),'symmetric_matrix_required');const it=int(p.iterations,1,1024),tol=num(p.tolerance,1e-12,.1);let v=Array.from({length:n},(_,i)=>i+1);v=v.map(x=>x/norm(v));let value=0,residual=Infinity;for(let i=0;i<it;i++){const w=a.map(r=>dot(r,v)),len=norm(w);ensure(len>0,'zero_iteration');v=w.map(x=>x/len);const av=a.map(r=>dot(r,v));value=dot(v,av);residual=norm(av.map((x,j)=>x-value*v[j]));if(residual<=tol)return {value,vector:v,residual,iterations:i+1}}return {value,vector:v,residual,iterations:it,converged:false}
})
add('TITAN-0508','Condition number analysis',{matrix:[[1,0],[0,4]]},'Infinity-norm condition estimate from pivoted Gauss-Jordan inverse; singular/near-singular rejected.',p=>{
 const a=matrix(p.matrix),n=a.length;ensure(n===a[0].length,'square_matrix_required');const normInf=m=>Math.max(...m.map(r=>r.reduce((s,x)=>s+Math.abs(x),0))),scale=normInf(a);ensure(scale>0,'singular_matrix');const w=a.map((r,i)=>[...r,...Array.from({length:n},(_,j)=>i===j?1:0)]);for(let i=0;i<n;i++){let k=i;for(let j=i+1;j<n;j++)if(Math.abs(w[j][i])>Math.abs(w[k][i]))k=j;ensure(Math.abs(w[k][i])>scale*1e-14,'singular_matrix');[w[k],w[i]]=[w[i],w[k]];const v=w[i][i];w[i]=w[i].map(x=>x/v);for(let j=0;j<n;j++)if(j!==i){const q=w[j][i];w[j]=w[j].map((x,l)=>x-q*w[i][l])}}const inverse=w.map(r=>r.slice(n));return {conditionInfinity:scale*normInf(inverse),inverse}
})
add('TITAN-0509','Floating point error bound',{values:[.1,.2,.3]},'Sequential IEEE-754 sum forward bound assuming normal finite arithmetic; not exact decimal accounting.',p=>{
 const x=vec(p.values),u=Number.EPSILON/2,n=x.length-1,gamma=n*u/(1-n*u);return {sum:x.reduce((a,b)=>a+b,0),absoluteErrorBound:gamma*x.reduce((a,b)=>a+Math.abs(b),0),unitRoundoff:u}
})
add('TITAN-0510','Numerical convergence plot',{coefficients:[0,0,1],a:0,b:1,levels:6},'Composite trapezoidal refinement against polynomial antiderivative; numeric series plotted by UI.',p=>{
 const c=coeff(p.coefficients),f=polynomial(c),a=num(p.a,-10,10),b=num(p.b,-10,10),levels=int(p.levels,2,12);ensure(a<b,'interval_order');const exact=c.reduce((s,x,i)=>s+x*(b**(i+1)-a**(i+1))/(i+1),0),series=[];for(let k=0;k<levels;k++){const n=2**k,h=(b-a)/n;let sum=(f(a)+f(b))/2;for(let i=1;i<n;i++)sum+=f(a+i*h);const value=h*sum;series.push({steps:n,value,error:Math.abs(value-exact)})}return {exact,series}
})
add('TITAN-0511','Bootstrap uncertainty',{values:[1,2,3,4,5],replicates:1000,seed:42,confidence:.95},'IID nonparametric percentile interval for mean; no causal inference.',p=>{
 const x=vec(p.values,2),n=int(p.replicates,100,5000),r=rng(p.seed),c=num(p.confidence,.5,.999),samples=[];for(let i=0;i<n;i++){let sum=0;for(let j=0;j<x.length;j++)sum+=x[Math.floor(r()*x.length)];samples.push(sum/x.length)}return {estimate:mean(x),interval:[quantile(samples,(1-c)/2),quantile(samples,(1+c)/2)],replicates:n,seed:p.seed}
})
add('TITAN-0512','Permutation hypothesis test',{a:[1,2,3],b:[7,8,9],replicates:1000,seed:9},'Two-sided randomized mean-difference test under exchangeability, plus-one correction.',p=>{
 const a=vec(p.a,2,128),b=vec(p.b,2,128),pool=[...a,...b],n=int(p.replicates,100,5000),r=rng(p.seed),observed=Math.abs(mean(a)-mean(b));let extreme=0;for(let i=0;i<n;i++){const x=[...pool];for(let j=x.length-1;j>0;j--){const k=Math.floor(r()*(j+1));[x[j],x[k]]=[x[k],x[j]]}if(Math.abs(mean(x.slice(0,a.length))-mean(x.slice(a.length)))>=observed-1e-12)extreme++}return {observed,pValue:(extreme+1)/(n+1),extreme,replicates:n,seed:p.seed}
})
add('TITAN-0516','Survival curve estimation',{observations:[{time:1,event:true},{time:2,event:false},{time:3,event:true}]},'Kaplan-Meier with right censoring, tied events precede censoring; not medical advice.',p=>{
 const x=arr(p.observations,1,256).map(o=>{ensure(o&&typeof o.event==='boolean');return {time:num(o.time,0,1e6),event:o.event}}).sort((a,b)=>a.time-b.time);let atRisk=x.length,s=1;const series=[];for(const t of [...new Set(x.map(o=>o.time))]){const group=x.filter(o=>o.time===t),events=group.filter(o=>o.event).length,censored=group.length-events;s*=1-events/atRisk;series.push({time:t,atRisk,events,censored,survival:s});atRisk-=group.length}return {series,median:series.find(q=>q.survival<=.5)?.time??null}
})
add('TITAN-0518','Robust outlier estimator',{values:[1,2,2,3,100],threshold:3.5},'Median absolute deviation modified z-score; zero MAD is reported as degenerate.',p=>{
 const x=vec(p.values,3),threshold=num(p.threshold,1,10),median=quantile(x,.5),mad=quantile(x.map(v=>Math.abs(v-median)),.5);ensure(mad>0,'zero_mad');const scores=x.map(v=>.67448975*(v-median)/mad);return {median,mad,outliers:scores.map((score,index)=>({score,index})).filter(q=>Math.abs(q.score)>threshold),scores}
})
add('TITAN-0542','Exponential smoothing',{values:[10,12,14,16],alpha:.5,horizon:3},'Simple level smoothing; no seasonal/trend model.',p=>{
 const x=vec(p.values,2),alpha=num(p.alpha,1e-6,1),n=int(p.horizon,1,64);let level=x[0];const fitted=[level];for(const v of x.slice(1)){level=alpha*v+(1-alpha)*level;fitted.push(level)}return {level,fitted,forecast:Array(n).fill(level)}
})
add('TITAN-0545','Forecast interval coverage',{actual:[1,2,3],lower:[0,1,4],upper:[2,3,5]},'Empirical inclusive coverage and mean width; requires external holdout predictions supplied by caller.',p=>{
 const a=vec(p.actual),l=vec(p.lower),u=vec(p.upper);ensure(a.length===l.length&&a.length===u.length&&l.every((v,i)=>v<=u[i]),'interval_shape');const covered=a.filter((v,i)=>v>=l[i]&&v<=u[i]).length;return {coverage:covered/a.length,covered,total:a.length,meanWidth:mean(u.map((v,i)=>v-l[i]))}
})
add('TITAN-0546','Rolling origin evaluation',{values:[1,2,3,4,5,6],initial:3,horizon:1},'Expanding-origin naive last-value forecast, no future observations used.',p=>{
 const x=vec(p.values,4),initial=int(p.initial,2,x.length-1),h=int(p.horizon,1,x.length-initial),errors=[],series=[];for(let i=initial;i+h<=x.length;i++)for(let j=0;j<h;j++){const expected=x[i+j],predicted=x[i-1];errors.push(expected-predicted);series.push({origin:i-1,target:i+j,predicted,expected})}return {mae:mean(errors.map(Math.abs)),rmse:Math.sqrt(mean(errors.map(e=>e*e))),series}
})
add('TITAN-0557','Frequency spectrum analysis',{values:[0,1,0,-1,0,1,0,-1],sampleRate:8},'Direct DFT, one-sided raw magnitudes normalized by N; no windowing.',p=>{
 const x=vec(p.values,4,256),fs=num(p.sampleRate,1e-6,1e6),n=x.length,series=[];for(let k=0;k<=Math.floor(n/2);k++){let re=0,im=0;for(let j=0;j<n;j++){const angle=2*Math.PI*k*j/n;re+=x[j]*Math.cos(angle);im-=x[j]*Math.sin(angle)}series.push({frequency:k*fs/n,magnitude:Math.hypot(re,im)/n})}const peak=series.slice(1).reduce((a,b)=>b.magnitude>a.magnitude?b:a);return {series,peak}
})
add('TITAN-0558','Autocorrelation profile',{values:[1,-1,1,-1,1,-1],maxLag:3},'Biased sample autocorrelation, stationary interpretation not assumed.',p=>{
 const x=vec(p.values,3),n=int(p.maxLag,1,x.length-1),m=mean(x),d=x.map(v=>v-m),den=dot(d,d);ensure(den>0,'constant_series');const series=[];for(let lag=0;lag<=n;lag++){let s=0;for(let i=lag;i<d.length;i++)s+=d[i]*d[i-lag];series.push({lag,correlation:s/den})}return {series}
})
add('TITAN-0564','Route graph shortest path',{nodes:['A','B','C'],edges:[['A','B',1],['B','C',2],['A','C',5]],start:'A',end:'C'},'Directed graph Dijkstra with nonnegative weights; not real navigation.',p=>{
 const nodes=arr(p.nodes,1,128),valid=n=>typeof n==='string'&&n.length>0&&n.length<=64;ensure(nodes.every(valid)&&new Set(nodes).size===nodes.length&&nodes.includes(p.start)&&nodes.includes(p.end),'invalid_graph_nodes');const edges=arr(p.edges,0,1024);for(const e of edges){ensure(Array.isArray(e)&&e.length===3&&nodes.includes(e[0])&&nodes.includes(e[1]),'invalid_edge');num(e[2],0,1e6)}const dist=new Map(nodes.map(n=>[n,Infinity])),prev=new Map(),todo=new Set(nodes);dist.set(p.start,0);while(todo.size){const u=[...todo].reduce((a,b)=>dist.get(a)<=dist.get(b)?a:b);todo.delete(u);if(!Number.isFinite(dist.get(u))||u===p.end)break;for(const [a,b,w] of edges)if(a===u&&todo.has(b)&&dist.get(a)+w<dist.get(b)){dist.set(b,dist.get(a)+w);prev.set(b,a)}}if(!Number.isFinite(dist.get(p.end)))return {reachable:false,path:[],distance:null};const path=[];for(let v=p.end;v!==undefined;v=prev.get(v))path.unshift(v);return {reachable:true,path,distance:dist.get(p.end)}
})

add('TITAN-0513','Bayesian posterior sampler',{successes:7,trials:10,priorAlpha:1,priorBeta:1,draws:2000,seed:17},'Beta-Bernoulli conjugate posterior with integer shapes; bounded independent Gamma draws, not MCMC.',p=>{
 const trials=int(p.trials,1,100),success=int(p.successes,0,trials),a=int(p.priorAlpha,1,20)+success,b=int(p.priorBeta,1,20)+trials-success,n=int(p.draws,100,5000),r=rng(p.seed),gamma=k=>{let sum=0;for(let i=0;i<k;i++)sum-=Math.log(Math.max(1e-15,1-r()));return sum},draws=[];for(let i=0;i<n;i++){const x=gamma(a),y=gamma(b);draws.push(x/(x+y))}return {alpha:a,beta:b,analyticMean:a/(a+b),sampleMean:mean(draws),interval:[quantile(draws,.025),quantile(draws,.975)],draws:n,seed:p.seed}
})
add('TITAN-0514','Markov chain diagnostics',{chains:[[1,2,3,4,1,2,3,4],[1,2,3,4,1,2,3,4]]},'Classical split R-hat, not rank-normalized R-hat or effective sample size; near 1 is not proof of convergence.',p=>{
 const chains=arr(p.chains,2,16).map(c=>vec(c,4,256));ensure(chains.every(c=>c.length===chains[0].length&&c.length%2===0),'chain_shape');const n=chains[0].length/2,split=chains.flatMap(c=>[c.slice(0,n),c.slice(n)]),w=mean(split.map(variance)),b=n*variance(split.map(mean));ensure(w>0,'degenerate_chain');return {rhat:Math.sqrt(((n-1)/n*w+b/n)/w),withinVariance:w,betweenVariance:b,splitChains:split.length,drawsPerSplit:n}
})
add('TITAN-0519','Missingness sensitivity',{values:[2,null,4,null],lower:0,upper:10},'Worst-case bounded mean under arbitrary missingness, not an imputation model.',p=>{
 const values=arr(p.values,1,256),l=num(p.lower),u=num(p.upper);ensure(l<=u,'invalid_bounds');const observed=values.filter(v=>v!==null).map(v=>num(v,l,u)),missing=values.length-observed.length,sum=observed.reduce((a,b)=>a+b,0);return {observedMean:observed.length?mean(observed):null,missing,lowerMean:(sum+missing*l)/values.length,upperMean:(sum+missing*u)/values.length}
})
add('TITAN-0524','Convex objective check',{hessian:[[2,1],[1,2]],tolerance:1e-9},'PSD check for constant symmetric Hessian via tolerance-aware LDL-style elimination; borderline numerical cases indeterminate.',p=>{
 const a=matrix(p.hessian),n=a.length,tol=num(p.tolerance,1e-12,.001);ensure(n===a[0].length&&a.every((r,i)=>r.every((v,j)=>Math.abs(v-a[j][i])<=tol)),'symmetric_matrix_required');const w=a.map(r=>[...r]);let borderline=false;for(let k=0;k<n;k++){const pivot=w[k][k];if(pivot < -tol)return {classification:'nonconvex',pivot,index:k};if(Math.abs(pivot)<=tol){if(w[k].slice(k+1).some(v=>Math.abs(v)>tol))return {classification:'indeterminate',reason:'near-zero pivot with off-diagonal coupling'};borderline=true;continue}for(let i=k+1;i<n;i++)for(let j=k+1;j<n;j++)w[i][j]-=w[i][k]*w[k][j]/pivot}return {classification:borderline?'indeterminate':'strictly_convex',tolerance:tol}
})
add('TITAN-0526','Multiobjective Pareto frontier',{points:[[1,4],[2,2],[3,3],[4,1],[2,2]]},'All objectives minimized; exact finite comparisons, duplicate objective points retained.',p=>{
 const a=matrix(p.points);ensure(a[0].length>=2,'objective_count');const dominates=(x,y)=>x.every((v,j)=>v<=y[j])&&x.some((v,j)=>v<y[j]);return {frontierIndices:a.map((_,i)=>i).filter(i=>!a.some((v,j)=>i!==j&&dominates(v,a[i]))),dominatedIndices:a.map((_,i)=>i).filter(i=>a.some((v,j)=>i!==j&&dominates(v,a[i])))}
})
add('TITAN-0528','Feasibility certificate',{a:[[1,1],[-1,0]],b:[5,0],x:[2,2],tolerance:1e-9},'Verifies supplied candidate for Ax≤b under specified tolerance; not an infeasibility proof.',p=>{
 const a=matrix(p.a),b=vec(p.b),x=vec(p.x),tol=num(p.tolerance,0,.001);ensure(a.length===b.length&&a[0].length===x.length,'constraint_shape');const residuals=a.map((r,i)=>dot(r,x)-b[i]);return {feasible:residuals.every(v=>v<=tol),residuals,maxViolation:Math.max(0,...residuals),tolerance:tol}
})
add('TITAN-0533','Monte Carlo variance reduction',{coefficients:[0,1],replicates:1000,seed:81},'Integrate polynomial over [0,1] with equal evaluation budgets; antithetic pair means vs independent pair means.',p=>{
 const f=polynomial(coeff(p.coefficients)),n=int(p.replicates,100,5000),r=rng(p.seed),plain=[],anti=[];for(let i=0;i<n;i++){const u=r(),v=r();plain.push((f(u)+f(v))/2);anti.push((f(u)+f(1-u))/2)}return {plainEstimate:mean(plain),antitheticEstimate:mean(anti),plainVariance:variance(plain),antitheticVariance:variance(anti),evaluationsPerMethod:n*2,seed:p.seed}
})
add('TITAN-0543','Autoregressive forecast',{values:[1,2,3,4,5,6],horizon:3},'AR(1) OLS with intercept, fitted to supplied historical values; no forecast accuracy guarantee.',p=>{
 const x=vec(p.values,4),n=int(p.horizon,1,64),a=x.slice(0,-1),b=x.slice(1),am=mean(a),bm=mean(b),d=a.map(v=>v-am),den=dot(d,d);ensure(den>1e-15,'constant_series');const slope=dot(d,b.map(v=>v-bm))/den,intercept=bm-slope*am,forecast=[];let y=x.at(-1);for(let i=0;i<n;i++){y=finite(intercept+slope*y);forecast.push(y)}return {intercept,slope,forecast}
})
add('TITAN-0551','Event time ordering',{events:[{id:'late',time:20},{id:'early',time:10},{id:'tie',time:10}]},'Stable sort by numeric epoch milliseconds, original insertion order breaks ties; not clock synchronization.',p=>{
 const seen=new Set(),events=arr(p.events,1,256).map((e,index)=>{ensure(e&&typeof e.id==='string'&&e.id.length>0&&e.id.length<=64&&!seen.has(e.id),'duplicate_or_invalid_event');seen.add(e.id);return {id:e.id,time:int(e.time,0,Number.MAX_SAFE_INTEGER),index}});events.sort((a,b)=>a.time-b.time||a.index-b.index);return {events}
})
add('TITAN-0567','Distance matrix estimation',{coordinates:[[0,0],[0,1],[1,0]]},'Great-circle haversine distance in kilometres using mean spherical Earth radius 6371.0088 km; not road routing.',p=>{
 const a=arr(p.coordinates,1,64).map(v=>{ensure(Array.isArray(v)&&v.length===2,'coordinate_shape');return [num(v[0],-90,90),num(v[1],-180,180)].map(x=>x*Math.PI/180)}),r=6371.0088;return {unit:'km',matrix:a.map(([lat,lon])=>a.map(([la,lo])=>{const h=Math.sin((la-lat)/2)**2+Math.cos(lat)*Math.cos(la)*Math.sin((lo-lon)/2)**2;return 2*r*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))}))}
})
add('TITAN-0521','Linear program solver',{objective:[3,2],bounds:[[0,4],[0,4]],a:[[1,1],[1,0]],b:[4,2]},'Bounded two-variable linear program, finite rectangular bounds; vertex enumeration with numerical tolerance.',p=>{
 const c=vec(p.objective,2,2),bounds=arr(p.bounds,2,2).map(x=>vec(x,2,2)),a=arr(p.a,0,32).map(x=>vec(x,2,2)),b=vec(p.b,0,32);ensure(a.length===b.length&&bounds.every(x=>x[0]<x[1]),'constraint_shape')
 const rows=[...a,[1,0],[-1,0],[0,1],[0,-1]],rhs=[...b,bounds[0][1],-bounds[0][0],bounds[1][1],-bounds[1][0]];let best=null,count=0
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){const [x,y]=rows[i],[z,w]=rows[j],d=x*w-y*z;if(Math.abs(d)<1e-12)continue;const point=[(rhs[i]*w-y*rhs[j])/d,(x*rhs[j]-rhs[i]*z)/d];if(!rows.every((r,k)=>dot(r,point)<=rhs[k]+1e-8))continue;count++;const value=dot(c,point);if(!best||value>best.value)best={point,value}}
 return {status:best?'optimal_within_tolerance':'no_feasible_vertex_found',point:best?.point??null,value:best?.value??null,feasibleVertices:count}
})
add('TITAN-0522','Integer program solver',{objective:[3,2],upper:[4,4],a:[[1,1],[1,0]],b:[4,2]},'Exact enumeration of nonnegative bounded integer variables, at most 100,000 candidates.',p=>{
 const c=vec(p.objective,1,6),u=arr(p.upper,c.length,c.length).map(v=>int(v,0,100)),a=arr(p.a,0,32).map(x=>vec(x,c.length,c.length)),b=vec(p.b,0,32);ensure(a.length===b.length&&u.reduce((v,x)=>v*(x+1),1)<=100000,'enumeration_budget');ensure([...c,...a.flat(),...b].every(Number.isSafeInteger),'integer_coefficients_required');let best=null,examined=0
 function rec(x){if(x.length<c.length){for(let i=0;i<=u[x.length];i++)rec([...x,i]);return}examined++;if(a.some((r,i)=>dot(r,x)>b[i]))return;const value=dot(c,x);if(!best||value>best.value)best={point:x,value}}
 rec([]);return {status:best?'optimal':'infeasible',point:best?.point??null,value:best?.value??null,examined}
})
add('TITAN-0529','Dual bound calculation',{a:[[1,1],[1,0]],b:[4,2],objective:[3,2],dual:[2,1]},'Verifies weak-duality upper bound for max c·x, Ax≤b, x≥0; only verified dual feasible vectors produce bounds.',p=>{
 const a=matrix(p.a),b=vec(p.b,a.length,a.length),c=vec(p.objective,a[0].length,a[0].length),y=vec(p.dual,a.length,a.length);ensure(y.every(v=>v>=0),'negative_dual');const slack=c.map((v,j)=>a.reduce((t,r,i)=>t+r[j]*y[i],0)-v),valid=slack.every(v=>v>=0);return {dualFeasible:valid,slack,upperBound:valid?dot(b,y):null}
})
add('TITAN-0531','Discrete event simulator',{arrivals:[0,1,5],services:[3,2,1]},'Deterministic nonpreemptive single-server FCFS; supplied ordered arrivals and service durations.',p=>{
 const a=vec(p.arrivals),s=vec(p.services,a.length,a.length);ensure(a.every((v,i)=>v>=0&&(!i||v>=a[i-1]))&&s.every(v=>v>0),'invalid_event_schedule');let end=0;const events=a.map((arrival,i)=>{const start=Math.max(arrival,end);end=start+s[i];return {arrival,start,departure:end,wait:start-arrival}});return {events,meanWait:mean(events.map(v=>v.wait)),makespan:end}
})
add('TITAN-0534','Queue equilibrium comparison',{arrival:2,service:4,observedMeanWait:.3},'M/M/1 stationary queue formulas; exponential IID arrivals/services assumed; compares supplied observed wait.',p=>{
 const l=num(p.arrival,0,1e6),m=num(p.service,1e-6,1e6),observed=num(p.observedMeanWait,0,1e6);ensure(l<m,'unstable_queue');const utilization=l/m,meanWait=l/(m*(m-l));return {utilization,meanWait,meanSystemTime:1/(m-l),meanQueueLength:l*meanWait,observedMeanWait:observed,absoluteDifference:Math.abs(observed-meanWait)}
})
add('TITAN-0535','System dynamics stocks',{initial:10,inflows:[3,2,0],outflows:[1,4,2]},'Discrete single-stock mass balance; rejects negative stock and negative flows.',p=>{
 let stock=num(p.initial,0,1e6);const i=vec(p.inflows),o=vec(p.outflows,i.length,i.length);ensure([...i,...o].every(v=>v>=0),'negative_flow');const series=[stock];for(let j=0;j<i.length;j++){stock+=i[j]-o[j];ensure(stock>=0,'stock_underflow');series.push(stock)}return {series,final:stock,totalIn:i.reduce((a,b)=>a+b,0),totalOut:o.reduce((a,b)=>a+b,0),balanceError:stock-p.initial-i.reduce((a,b)=>a+b,0)+o.reduce((a,b)=>a+b,0)}
})
add('TITAN-0541','Seasonal decomposition',{values:[10,14,10,14,10,14],period:2},'Additive seasonal decomposition with linear least-squares trend on complete cycles; no missing data.',p=>{
 const x=vec(p.values,4),k=int(p.period,2,32);ensure(x.length%k===0&&x.length>=2*k,'complete_cycles_required');const cycles=Array.from({length:x.length/k},(_,i)=>mean(x.slice(i*k,(i+1)*k))),t=cycles.map((_,i)=>i*k+(k-1)/2),tm=mean(t),ym=mean(cycles),d=t.map(v=>v-tm),slope=dot(d,cycles.map(v=>v-ym))/dot(d,d),trend=x.map((_,i)=>ym+slope*(i-tm)),seasonality=Array.from({length:k},(_,j)=>mean(x.flatMap((v,i)=>i%k===j?[v-trend[i]]:[]))),residual=x.map((v,i)=>v-trend[i]-seasonality[i%k]);return {trend,seasonality,residual}
})
add('TITAN-0544','Quantile forecast',{values:[1,2,3,4,5],window:5,probabilities:[.25,.5,.75]},'Empirical stationary historical quantiles over an explicit trailing window, not a calibrated conditional forecast.',p=>{
 const x=vec(p.values,2),w=int(p.window,2,x.length),q=vec(p.probabilities,1,10);ensure(q.every(v=>v>0&&v<1)&&q.every((v,i)=>!i||q[i-1]<v),'quantile_order');return {window:w,quantiles:q.map(probability=>({probability,value:quantile(x.slice(-w),probability)}))}
})
for(const op of [...verificationOperations,...dataLabOperations,...automlOperations])add(op.id,op.title,op.example,op.limit,op.run)
export const researchCatalog=()=>Object.values(operations).map(({run,...data})=>data)
export function computeResearch(id,input){
 ensure(Object.hasOwn(operations,id),'research_operation')
 ensure(input&&typeof input==='object'&&!Array.isArray(input),'invalid_research_input')
 // Every operation is bounded by its own dimensions/iterations. No provider calls or user code.
 const op=operations[id],started=performance.now(),output=op.run(input)
 const result={capabilityId:id,title:op.title,inputDigest:sha(JSON.stringify(input)),output,outputDigest:sha(JSON.stringify(output)),durationMs:performance.now()-started,methodLimitations:op.limit,execution:'deterministic CPU algorithm (seeded where applicable)',releaseAccepted:false}
 return result
}
export function researchRun(s,u,id,input){const result=computeResearch(id,input);s.audit(u.tenant,u.id,'research.run',id+':'+result.outputDigest);return result}

import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {sha,uuid} from './store.mjs'
import {requireAccess,ApiError} from './errors.mjs'
import {document} from './knowledge.mjs'
const words=s=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
const script=fileURLToPath(new URL('../ml/semantic.py',import.meta.url))
const aad=(u,id)=>u.tenant+':'+id+':semantic'
function corpus(s,u){return s.all('SELECT id,digest FROM knowledge_documents WHERE tenant=? AND NOT EXISTS(SELECT 1 FROM knowledge_documents c WHERE c.tenant=knowledge_documents.tenant AND c.parent=knowledge_documents.id) ORDER BY id',u.tenant)}
function row(s,u,id){const r=s.get('SELECT * FROM semantic_indexes WHERE tenant=? AND id=?',u.tenant,id);requireAccess(r,'not_found',404);return r}
function unpack(s,u,r){const model=s.open(aad(u,r.id),r.artifact_box);requireAccess(sha(model)===r.artifact_digest,'semantic_integrity',409);return model}
export function semanticList(s,u){return s.all('SELECT * FROM semantic_indexes WHERE tenant=? ORDER BY revision DESC',u.tenant).filter(r=>unpack(s,u,r).format==='titan.skipgram.v1').map(({id,revision,corpus_digest,artifact_digest,created})=>({id,revision,corpus_digest,artifact_digest,created}))}
export function semanticTrain(s,u,b){
 requireAccess(u.role==='manager','manager_required',403)
 requireAccess(b.confirm===true&&Number.isInteger(b.seed)&&b.seed>=0&&b.seed<=4294967295&&Number.isInteger(b.dimensions)&&b.dimensions>=4&&b.dimensions<=32&&Number.isInteger(b.epochs)&&b.epochs>=2&&b.epochs<=30,'semantic_training_parameters')
 const refs=corpus(s,u),digest=sha(refs);requireAccess(refs.length>=2,'semantic_corpus_size')
 const docs=refs.map(x=>{const d=document(s,u,x.id);return {id:d.id,text:d.title+' '+d.text}})
 const input=JSON.stringify({documents:docs,seed:b.seed,dimensions:b.dimensions,epochs:b.epochs});requireAccess(Buffer.byteLength(input)<512000,'semantic_corpus_limit',413)
 requireAccess(s.get('SELECT count(*) n FROM semantic_indexes WHERE tenant=?',u.tenant).n<10,'semantic_index_quota',429)
 const p=spawnSync(process.env.TITAN_PYTHON||'python3',['-I',script],{input,encoding:'utf8',timeout:20000,maxBuffer:3*1024*1024,env:{PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C.UTF-8',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1'}})
 if(p.error)throw new ApiError('semantic_engine_unavailable',503)
 let data;try{data=JSON.parse(p.stdout)}catch{throw new ApiError('semantic_engine_failed',503)}
 requireAccess(p.status===0&&data.result,data.error||'semantic_engine_failed',400)
 const id=uuid(),model={...data.result,corpusDigest:digest,documents:refs},artifactDigest=sha(model)
 return s.tx(()=>{requireAccess(sha(corpus(s,u))===digest,'corpus_changed',409);requireAccess(s.get('SELECT count(*) n FROM semantic_indexes WHERE tenant=?',u.tenant).n<10,'semantic_index_quota',429);const revision=(s.get('SELECT max(revision) n FROM semantic_indexes WHERE tenant=?',u.tenant).n||0)+1;s.run('INSERT INTO semantic_indexes VALUES(?,?,?,?,?,?,?,?)',id,u.tenant,u.id,revision,digest,artifactDigest,s.seal(aad(u,id),model),Date.now());s.audit(u.tenant,u.id,'semantic.trained',id);return {id,revision,corpusDigest:digest,artifactDigest,training:model.training,vocabularySize:model.vocabulary.length}})
}
export function semanticArtifact(s,u,id){const r=row(s,u,id),model=unpack(s,u,r);requireAccess(model.format==='titan.skipgram.v1','semantic_index_kind',409);return {id,revision:r.revision,digest:r.artifact_digest,model}}
function embed(text,model,index){const v=Array(model.training.dimensions).fill(0);let used=0;for(const token of words(text)){const i=index.get(token);if(i===undefined)continue;const w=model.weights[i],norm=Math.hypot(...w)||1;for(let j=0;j<v.length;j++)v[j]+=w[j]/norm;used++}const norm=Math.hypot(...v);return {vector:norm?v.map(x=>x/norm):v,used}}
function cite(d){return {id:d.id,title:d.title,revision:d.revision,digest:d.digest,source:d.source,license:d.license,excerpt:d.text.slice(0,500)}}
export function semanticSearch(s,u,b){
 requireAccess(typeof b.query==='string'&&b.query.trim().length>0&&b.query.length<=500&&Number.isInteger(b.topK)&&b.topK>=1&&b.topK<=12&&Number.isInteger(b.depth)&&b.depth>=0&&b.depth<=3,'semantic_query')
 const r=row(s,u,b.indexId),model=unpack(s,u,r),refs=corpus(s,u);requireAccess(model.format==='titan.skipgram.v1','semantic_index_kind',409);requireAccess(sha(refs)===r.corpus_digest,'semantic_index_stale',409)
 const index=new Map(model.vocabulary.map((w,i)=>[w,i])),q=embed(b.query,model,index);requireAccess(q.used>0,'semantic_query_out_of_vocabulary',409)
 const docs=new Map(refs.map(x=>[x.id,document(s,u,x.id)])),qs=new Set(words(b.query))
 const ranked=[...docs.values()].map(d=>{const text=d.title+' '+d.text,e=embed(text,model,index),terms=new Set(words(text)),lexical=[...qs].filter(x=>terms.has(x)).length/qs.size,similarity=q.vector.reduce((sum,v,i)=>sum+v*e.vector[i],0);return {...cite(d),lexical,similarity,score:.25*lexical+.75*similarity}}).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,b.topK)
 // Expand only current document revisions, preserving original links and explicit root-to-node paths.
 const edges=s.all('SELECT source,target,relation FROM knowledge_links WHERE tenant=? ORDER BY source,target,relation',u.tenant).filter(e=>docs.has(e.source)&&docs.has(e.target)),visited=new Set(ranked.map(x=>x.id)),queue=ranked.map(x=>({id:x.id,path:[],root:x.id,depth:0})),related=[]
 while(queue.length&&related.length<24){const cur=queue.shift();if(cur.depth>=b.depth)continue;for(const edge of edges){if(edge.source!==cur.id&&edge.target!==cur.id)continue;const next=edge.source===cur.id?edge.target:edge.source;if(visited.has(next))continue;visited.add(next);const path=[...cur.path,edge];const item={id:next,path,root:cur.root,depth:cur.depth+1};related.push({...cite(docs.get(next)),path,root:cur.root,depth:item.depth});queue.push(item);if(related.length>=24)break}}
 s.audit(u.tenant,u.id,'semantic.retrieved',r.id);return {indexId:r.id,artifactDigest:r.artifact_digest,queryTokensUsed:q.used,results:ranked,related,scope:'Learned local skip-gram embeddings plus lexical score and explicit bounded multi-hop graph context. No generated answer, external model, automatic entity extraction or independent semantic generalization claim.'}
}

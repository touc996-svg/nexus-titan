import {readReplyEvents,sentenceQueue,waitForFreshFrame,frameTooDark} from './reply-stream-client.js'
import {VoiceEndpoint,LiveConversation,naturalLivePrompt,TALK_MAX_MS,TALK_MAX_TURNS} from './voice-endpoint.js'
import {conversationPrompt} from './live-context.js'
import {SpatialGraph,layout,architectureStages,drawArchitecture,architectureError} from './spatial.js'
const $=id=>document.getElementById(id)
const app=$('workspace'),views=['overview','engineering','training','enterprise','data','security','evaluation','registry','evidence','integrations','knowledge','twin','research','agents','semantic','live','operations','mlops','mission-v5','access-v5','generative','unavailable']
const centers=[
 ['Operations','Global Command Center','overview','◈',true],['Model engineering','Neural Architect','engineering','◇',true],['Model engineering','Model Training Laboratory','training','▥',true],['Model engineering','Model Evaluation Center','evaluation','◎',true],['Intelligence','Agent Operations Center','enterprise','⌘',true],['Intelligence','Cognitive Reasoning Laboratory','research','♧',true],['Intelligence','Live Multimodal Intelligence','live','◉',true],['Intelligence','Knowledge Intelligence','knowledge','⌗',true],['Enterprise & infrastructure','Enterprise Operations','enterprise','▣',true],['Enterprise & infrastructure','Enterprise Digital Twin','twin','▦',true],['Enterprise & infrastructure','Data Engineering','data','⇄',true],['Enterprise & infrastructure','Cloud & DevOps Center','operations','☁',true],['Enterprise & infrastructure','Cybersecurity Command Center','security','⊙',true],['Enterprise & infrastructure','Governance','enterprise','✓',true],['Engineering','Generative Studio','generative','◐',true],['Engineering','Developer Engineering Studio','unavailable','⌨',false],['Engineering','Engineering Evidence Center','evidence','▤',true],['Engineering','Authorized MCP & A2A','integrations','⇄',true],['Intelligence','Agent Workflow Studio','agents','⌘',true],['Intelligence','Semantic Research Studio','semantic','⌗',true],['Engineering','Capability Directory','registry','☷',true]]
centers.push(['Model engineering','MLOps Command Center','mlops','◎',true],['Intelligence','Agent Mission Control','mission-v5','⌘',true],['Enterprise & infrastructure','Enterprise Access Control','access-v5','⊙',true])
let token='',user=null,models=[],jobs=[],registry=[],events=[],datasets=[],reviews=[],overview=null,config=null,selectedModel=null,selectedJob=null,previous=null,selectedCenter=centers[0],previousDataset=null,page=0,timer=null,replay=null,position=0,followLive=true,lastTechnical=null,busy=false,mode='3d',privacy=false
const prefs={favorites:new Set(JSON.parse(localStorage.getItem('titan-ui-favorites')||'[]')),recent:[]}
const els=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
const status=v=>{$('status').textContent=v}
const fmt=v=>v===null||v===undefined?'Not measured':typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:3}):String(v)
const pct=v=>typeof v==='number'?(v*100).toFixed(1)+'%':'—'
const time=v=>new Date(v).toLocaleString()
async function api(path,body){const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data}
const action=fn=>async e=>{e?.preventDefault();if(busy)return;busy=true;status('Working…');try{await fn(e);status('Ready')}catch(err){status(err.message);if(!token)$('login-status').textContent=err.message}finally{busy=false}}
function button(label,fn,cls='subtle'){const b=els('button',label,cls);b.type='button';b.onclick=action(fn);return b}
function record(target,title,subtitle,stat,fn){const row=els('div',undefined,'record'),text=els('div');text.append(els('strong',title),els('small',subtitle));row.append(text);if(stat)row.append(els('span',stat,'chip status-'+stat));if(fn)row.append(button('Open',fn));target.append(row);return row}
function empty(target,message){target.replaceChildren(els('p',message))}
function detail(target,entries){const grid=els('div',undefined,'detail-grid');for(const [label,v] of entries){const e=els('div');e.append(els('small',label),els('strong',fmt(v)));grid.append(e)}target.append(grid)}
function technical(v){lastTechnical=v;$('technical').hidden=false;$('output').textContent=JSON.stringify(v,null,2)}
function download(value,name){const u=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=els('a');a.href=u;a.download=name;a.click();URL.revokeObjectURL(u)}
const graph=new SpatialGraph($('spatial'),n=>{$('node-info').textContent=n.label+' · '+n.type+' · '+n.status;const b=n.type==='model'?button('Inspect model',()=>{navigate(centers[1]);return openModel(n.id)}):n.type==='job'?button('Inspect job',()=>{navigate(centers[4]);return openJob(n.id)}):null;if(b&&!privacy)$('node-info').append(b)})
function renderNav(){const nav=$('navigation');nav.replaceChildren();let group,box;for(const c of centers){if(user?.role==='employee'&&c[2]!=='enterprise')continue;if(c[0]!==group){group=c[0];box=els('div',undefined,'nav-group');box.append(els('p',group));nav.append(box)}const b=els('button');b.append(els('span',c[3],'nav-symbol'),els('span',c[1],'nav-label'));if(!c[4])b.append(els('span','Planned','pending'));b.setAttribute('aria-current',selectedCenter===c?'page':'false');b.title=c[1];b.onclick=()=>navigate(c);box.append(b)}}
function navigate(c){if(selectedCenter[2]==='live'&&c[2]!=='live')stopLive();if(selectedCenter[2]==='generative'&&c[2]!=='generative')cancelGeneration();selectedCenter=c;for(const v of views)$(v+'-view').hidden=v!==c[2];$('page-title').textContent=c[1];$('breadcrumb').textContent=c[0]+' / '+c[1];$('section-label').textContent=c[0].toUpperCase();$('page-description').textContent=c[4]?'Tenant-scoped operational workspace':'Specified capability area · implementation pending';$('unavailable-title').textContent=c[1];$('favorite').textContent=prefs.favorites.has(c[1])?'★ Favorited':'☆ Favorite';prefs.recent=[c[1],...prefs.recent.filter(x=>x!==c[1])].slice(0,8);app.classList.remove('mobile-open');renderNav();if(c[2]==='overview')graph.draw();if(c[2]==='engineering')drawModel();if(c[2]==='evaluation')renderEvaluation();if(c[2]==='registry')renderRegistry();if(c[2]==='integrations')loadIntegrations().catch(e=>status(e.message));if(c[2]==='knowledge')loadKnowledge().catch(e=>status(e.message));if(c[2]==='twin')loadTwin().catch(e=>status(e.message));if(c[2]==='research')loadResearch().catch(e=>status(e.message));if(c[2]==='agents')loadAgents().catch(e=>status(e.message));if(c[2]==='semantic'){loadSemantic().catch(e=>status(e.message));loadNomic().catch(e=>status(e.message))}if(c[2]==='live')loadLive().catch(e=>status(e.message));if(c[2]==='operations'){loadOperations().catch(e=>status(e.message));loadV5Ops().catch(e=>empty($('v5-ops-output'),e.message));loadPriorityOps().catch(e=>empty($('priority-ops-output'),e.message))}if(c[2]==='mlops'){loadV5().catch(e=>status(e.message));loadPriorityBatches().catch(e=>empty($('priority-batches'),e.message))};if(c[2]==='mission-v5')loadSchedules().catch(e=>status(e.message));if(c[2]==='access-v5')loadAccess().catch(e=>status(e.message));if(c[2]==='generative')loadGeneration().catch(e=>status(e.message))}
function count(list,states){return list.filter(x=>states.includes(x.state)).reduce((n,x)=>n+x.n,0)}
function renderOverview(){if(!overview)return;const m=$('metrics');m.replaceChildren();for(const [title,value,sub] of [['Published models',count(overview.models,['published']),'Current deployment registry'],['Queued / running',count(overview.jobs,['queued','running']),'Actual persisted operations'],['Pending approvals',count(overview.reviews,['pending']),'Human decision required'],['Mean inference latency',overview.inference.avgLatencyMs===null?'—':fmt(overview.inference.avgLatencyMs)+' ms',overview.inference.succeeded+' successful calls'],['Inference calls / minute',overview.inference.lastMinuteCalls,'Measured in last 60 seconds'],['Internal inference cost','$'+fmt(overview.inference.externalCost),'Local events only; external cost not measured'],['Agent runs queued / running',count(overview.agentRuns,['queued','running']),'Persisted governed workflows'],['Semantic indexes',overview.semanticIndexes,'Trained tenant index versions'],['Capability evidence',overview.capabilities.localEvidence+overview.capabilities.individualLocalAcceptance,'Evidence-linked, not release validated'],['Release accepted',overview.capabilities.releaseValidated,'Independent acceptance pending']]){const card=els('div',undefined,'metric');card.append(els('span',title),els('strong',String(value)),els('small',sub));m.append(card)}
 const g=layout(privacy?models.map((m,i)=>({...m,name:'Model '+(i+1)})):models,jobs);if(privacy)for(const n of g.nodes)if(n.type==='job')n.label=n.label.split(' ')[0]+' job';graph.setGraph(g);const list=$('graph-list');list.replaceChildren();for(const n of g.nodes)record(list,n.label,n.type+' · '+(n.type==='job'?'model link recorded':'workspace membership'),n.status,()=>{if(n.type==='model'){navigate(centers[1]);return openModel(n.id)}if(n.type==='job'){navigate(centers[4]);return openJob(n.id)}});if(g.omitted)list.append(els('p',g.omitted+' nodes outside visualization cap. See full registry and queues.'))
 const t=$('active-jobs');t.replaceChildren();for(const j of jobs.filter(j=>['queued','running'].includes(j.status)).slice(0,8))record(t,j.kind+(privacy?'':' · '+j.id.slice(0,8)),'Attempts '+j.attempts,j.status,privacy?null:()=>{navigate(centers[4]);return openJob(j.id)});if(!t.children.length)empty(t,'No active jobs.')
 const h=$('health');h.replaceChildren();for(const [k,v] of Object.entries(overview.health))record(h,k,String(v));renderTimeline()
}
function renderTimeline(){const t=$('timeline');t.replaceChildren();$('time-range').max=Math.max(0,events.length-1);if(followLive)position=Math.max(0,events.length-1);position=Math.min(position,Math.max(0,events.length-1));$('time-range').value=position;const current=events[position];$('current-event').textContent=current?time(current.created)+' · '+current.event:'No recorded events';graph.highlight=current?.target||null;graph.draw();for(const [i,e] of events.slice(Math.max(0,events.length-35)).entries()){const index=events.length-Math.min(35,events.length)+i;const row=record(t,e.event,time(e.created)+(privacy?'':' · '+e.target.slice(0,8)),index===position?'Selected':null,()=>{followLive=false;position=index;renderTimeline()});if(index===position)row.setAttribute('aria-current','true')}}
function stopReplay(){clearInterval(replay);replay=null;$('play').textContent='Replay'}
$('time-range').oninput=()=>{stopReplay();followLive=false;position=+$('time-range').value;renderTimeline()}
$('rewind').onclick=()=>{stopReplay();followLive=false;position=0;renderTimeline()}
$('live').onclick=()=>{stopReplay();followLive=true;renderTimeline()}
$('play').onclick=()=>{if(replay){stopReplay();return}if(!events.length)return;followLive=false;if(position>=events.length-1)position=0;$('play').textContent='Pause';renderTimeline();replay=setInterval(()=>{if(position>=events.length-1){stopReplay();return}position++;renderTimeline()},1000/(+$('speed').value))}
$('mode3d').onclick=()=>{mode='3d';$('spatial').hidden=false;$('graph-list').hidden=true;$('mode3d').setAttribute('aria-pressed','true');$('mode2d').setAttribute('aria-pressed','false');graph.draw()}
$('mode2d').onclick=()=>{mode='2d';$('spatial').hidden=true;$('graph-list').hidden=false;$('mode3d').setAttribute('aria-pressed','false');$('mode2d').setAttribute('aria-pressed','true')}
$('reset-camera').onclick=()=>graph.reset()
function renderLists(){const targets=[['models',models,m=>m.name,m=>'v'+m.revision+' · '+m.id.slice(0,8),m=>openModel(m.id)],['jobs',$('mission-only').checked?jobs.filter(j=>j.kind==='mission'):jobs,j=>j.kind+' · '+j.id.slice(0,8),j=>'Attempts '+j.attempts+' · '+time(j.updated),j=>openJob(j.id)],['training-jobs',jobs.filter(j=>j.kind==='train'),j=>'Training · '+j.id.slice(0,8),j=>'Attempts '+j.attempts,j=>openJob(j.id)],['datasets',datasets,d=>d.name,d=>'v'+d.revision+' · '+d.digest.slice(0,12),d=>openDataset(d.id)]]
 for(const [id,data,title,sub,fn] of targets){const t=$(id);t.replaceChildren();for(const item of data)record(t,title(item),sub(item),item.status,()=>fn(item));if(!data.length)empty(t,'No records yet.')}
 const rt=$('reviews');rt.replaceChildren();for(const r of reviews){const row=record(rt,'Review task',r.job_id.slice(0,8),r.status);if(r.status==='pending'&&user.role==='manager'){row.append(button('Approve',async()=>{if(confirm('Approve this internal review task?')){await api('reviews/'+r.id+'/approve',{});await refresh()}}),button('Reject',async()=>{if(confirm('Reject this internal review task?')){await api('reviews/'+r.id+'/reject',{});await refresh()}}))}}if(!reviews.length)empty(rt,'No pending or decided reviews.');const au=$('audit');au.replaceChildren();for(const e of events.slice().reverse())record(au,e.event,time(e.created)+(privacy?'':' · '+e.target.slice(0,8)));if(!events.length)empty(au,'No events recorded.')
}
async function refresh(){if(!token||user.role==='employee')return;const result=await Promise.all([api('overview'),api('models'),api('jobs'),api('timeline'),api('datasets'),user.role==='manager'?api('reviews'):Promise.resolve([])]);[overview,models,jobs,events,datasets,reviews]=result;renderOverview();renderLists();$('connection').textContent='Live · '+new Date().toLocaleTimeString();$('connection').classList.add('live');if(selectedJob&&['training','enterprise'].includes(selectedCenter[2]))await openJob(selectedJob.id)}
function startPoll(){clearInterval(timer);timer=setInterval(()=>{if(!token||busy||document.hidden)return;refresh().catch(()=>{$('connection').textContent='Disconnected · retrying';$('connection').classList.remove('live')})},3000)}
const field=(target,label,value,onChange,type='number',options=null)=>{const l=els('label',label);let input;if(options){input=els('select');for(const v of options){const opt=els('option',v);opt.value=v;input.append(opt)}}else{input=els('input');input.type=type;if(type==='number')input.step='any'}input.value=String(value);input.onchange=()=>{onChange(input.value);syncConfig();drawModel()};l.append(input);target.append(l)}
function syncConfig(){if(config)$('config').value=JSON.stringify(config,null,2)}
function drawModel(){if(!config)return;const a=config.architecture,error=architectureError(a);$('train').querySelector('button.primary').disabled=!!error;if(error){$('architecture-summary').textContent=error;drawArchitecture($('network'),[]);return}const vocab=a.kind==='transformer'?new Set(config.dataset.train.join('')).size+4:0;const stages=architectureStages(a,vocab);drawArchitecture($('network'),stages);$('architecture-summary').textContent=stages.map(s=>s.label+' ['+s.shape.join('×')+']').join(' → ')+' · '+fmt(stages.reduce((n,s)=>n+s.params,0))+' estimated trainable parameters';$('dataset-note').textContent=(config.dataset.synthetic?'Synthetic fixture':'Caller-attested dataset')+' · '+(config.dataset.train?.length||0)+' train / '+(config.dataset.validation?.length||0)+' validation / '+(config.dataset.holdout?.length||0)+' holdout'}
function renderLayers(){const t=$('layer-order');t.replaceChildren();if(config?.architecture?.kind!=='mlp')return;const a=config.architecture;for(const [i,size] of a.hidden.entries()){const b=button('Layer '+(i+1)+' · '+size+' units',()=>{});b.draggable=true;b.ondragstart=e=>e.dataTransfer.setData('text/plain',String(i));b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();const from=Number(e.dataTransfer.getData('text/plain'));if(Number.isInteger(from)&&from>=0&&from<a.hidden.length){const [item]=a.hidden.splice(from,1);a.hidden.splice(i,0,item);buildFields()}};t.append(b);if(i>0)t.append(button('Move '+(i+1)+' left',()=>{[a.hidden[i-1],a.hidden[i]]=[a.hidden[i],a.hidden[i-1]];buildFields()}))}}
function buildFields(){const a=config.architecture,t=config.training||config.parameters,arch=$('arch-fields'),training=$('training-fields');arch.replaceChildren();training.replaceChildren();for(const [key,v] of Object.entries(a)){if(key==='kind'||key==='loss')continue;if(Array.isArray(v))field(arch,key,v.join(','),x=>a[key]=x.split(',').map(Number),'text');else if(typeof v==='number')field(arch,key,v,x=>a[key]=Number(x));else if(key==='activation')field(arch,key,v,x=>a[key]=x,'text',['tanh','relu']);else if(key==='optimizer')field(arch,key,v,x=>a[key]=x,'text',['sgd','momentum'])}
 for(const [key,v] of Object.entries(t)){if(Array.isArray(v))field(training,key,v.join(','),x=>t[key]=x.split(',').map(Number),'text');else field(training,key,v,x=>t[key]=Number(x))}
 if(config.training){if(!Object.hasOwn(t,'lrDecay'))field(training,'Learning rate decay per epoch',1,x=>t.lrDecay=Number(x));if(!Object.hasOwn(t,'gradientClipNorm'))field(training,'Gradient clipping maximum norm',5,x=>t.gradientClipNorm=Number(x))}
 renderLayers();syncConfig();drawModel()
}
$('iris-fixture').onclick=action(async()=>{config=await api('fixture?kind=iris');previous=null;$('architecture').value='mlp';$('name').value='Iris classifier';buildFields()})
$('fixture').onclick=action(async()=>{config=await api('fixture?kind='+$('architecture').value);previous=null;buildFields()})
$('architecture').onchange=action(async()=>{config=await api('fixture?kind='+$('architecture').value);previous=null;buildFields()})
$('apply-config').onclick=action(async()=>{config=JSON.parse($('config').value);$('architecture').value=config.architecture.kind||'dense';buildFields()})
$('save-dataset').onclick=action(async()=>{if(!config)throw Error('Load an advanced model fixture');const saved=await api('datasets',{name:$('name').value,config,...(previousDataset?{previous:previousDataset}:{})});previousDataset=saved.id;technical(saved);await refresh()})
$('train').onsubmit=action(async()=>{if(!config)throw Error('Load a model configuration first');const result=await api('models',{name:$('name').value,input:config,...(previous?{previous}:{})});previous=null;technical(result);await refresh();navigate(centers[2]);await openJob(result.jobId)})
async function openDataset(id){const d=await api('datasets/'+id);const t=$('dataset-detail');t.replaceChildren(els('h3',d.name+' · v'+d.revision),els('p','Fingerprint: '+d.digest));t.append(button('Use configuration',()=>{config=d.config;previousDataset=d.id;$('architecture').value=config.architecture.kind;navigate(centers[1]);buildFields()}),button('Export dataset',()=>download(d.config,'titan-dataset.json')),button('Inspect lineage',async()=>{const r=await api('v5/dataset-lineage?id='+encodeURIComponent(id));const target=els('div');target.append(els('h3','Verified version chain'));for(const v of r.chain)record(target,v.name+' · v'+v.revision,v.digest);target.append(button('Export lineage',()=>download(r,'titan-lineage.json')));t.append(target)}),button('Snapshot receipt',async()=>download(await api('v5/dataset-snapshot?id='+encodeURIComponent(id)),'titan-dataset-snapshot.json')))}
async function openModel(id){selectedModel=await api('models/'+id);const m=selectedModel,t=$('model-detail');t.replaceChildren(els('h3',m.name+' · v'+m.revision),els('p',m.status));if(m.result){const r=m.result.manifest.results,man=m.result.manifest;detail(t,[['Holdout accuracy',pct(r.holdout.accuracy)],['Holdout loss',r.holdout.loss],['Baseline accuracy',pct(r.baselineAccuracy)],['Quantized accuracy',pct(r.quantizedHoldout?.accuracy)],['Parameters',man.parameterCount],['Training elapsed',fmt(r.elapsedMs)+' ms'],['Macro F1',pct(r.holdout.macroF1)],['Peak RSS',r.peakRssKiB?fmt(r.peakRssKiB/1024)+' MiB':r.memory?fmt(r.memory.peakSampledRssBytes/1048576)+' MiB':'—'],['Perplexity',r.holdout.perplexity??'Not applicable']]);t.append(els('p','Artifact integrity: '+m.result.artifactSha256.slice(0,24)+'…'),button('Technical evidence',()=>technical(m.result)),button('Export model provenance',async()=>download(await api('v5/provenance?id='+encodeURIComponent(id)),'titan-model-provenance.json')))}$('model-actions').hidden=false
 for(const b of document.querySelectorAll('[data-op]'))b.disabled=({review:m.status!=='draft'||user.role!=='manager',publish:m.status!=='reviewed'||user.role!=='manager',revoke:!['draft','reviewed','published'].includes(m.status)||user.role!=='manager',predict:m.status!=='published',mission:m.status!=='published'})[b.dataset.op]
 const kind=m.configuration.architecture.kind
 const tabular=m.configuration.engine==='titan.automl.v1'
 $('quantized').disabled=tabular;if(tabular)$('quantized').checked=false;$('download').disabled=tabular&&(!m.result||user.role!=='manager'||m.status==='revoked')
 $('gateway').disabled=m.status!=='published'
 if(!tabular&&m.result&&user.role==='manager'&&['draft','reviewed','published'].includes(m.status))t.append(button('Download portable model',async()=>{if(confirm('Export trained model weights or trees?'))download(await api('models/'+m.id+'/export',{confirm:true}),'titan-model-'+m.id+'.json')}))
 if(m.status==='published')t.append(button('Run measured serving probe',async()=>{if(!confirm('Run four local predictions using the current input?'))return;const input=JSON.parse($('features').value),r=await api('models/'+m.id+'/probe',{confirm:true,inputs:Array(4).fill(input),quantized:$('quantized').checked});technical(r);await refresh()}))
 $('optimize').hidden=m.status!=='published'||!['mlp','transformer'].includes(kind)||!!m.result?.optimization
 $('features').value=JSON.stringify(kind==='transformer'?{prompt:'a x a',maxNewTokens:16}:m.configuration.dataset.holdout[0].x);$('attention').hidden=kind!=='transformer'||m.status!=='published';$('attention-view').replaceChildren()
}
for(const b of document.querySelectorAll('[data-op]'))b.onclick=action(async()=>{const op=b.dataset.op,body=['predict','mission'].includes(op)?{features:JSON.parse($('features').value),quantized:$('quantized').checked,requestId:crypto.randomUUID()}:{};const r=await api('models/'+selectedModel.id+'/'+(op==='predict'?'predict-pinned':op),op==='predict'?{...body,expectedDigest:selectedModel.result.artifactSha256}:body);const out=$('prediction');out.replaceChildren(els('h3',op==='predict'?'Inference result':'Operation result'));if(op==='predict'){if(r.text!==undefined)out.append(els('p',r.text));else detail(out,[['Predicted class',r.class],['Probability',pct(r.probability)]]);out.append(els('p','Observed latency: '+fmt(r.totalLatencyMs??r.latencyMs)+' ms'))}else out.append(els('p',r.status||r.jobId));out.append(button('Technical details',()=>technical(r)));await refresh();await openModel(selectedModel.id)})
$('gateway').onclick=action(async()=>{if(!selectedModel?.result)throw Error('Select a published model');const r=await api('gateway/infer',{kind:selectedModel.configuration.architecture.kind||'dense',preference:'quality',privacy:'local-only',maxCost:0,datasetFingerprint:selectedModel.result.manifest.datasetFingerprint,input:JSON.parse($('features').value),quantized:$('quantized').checked});$('prediction').replaceChildren(els('h3','Gateway result'),els('p',r.result.text??('Predicted class '+r.result.class)),els('p','Selected '+r.modelId.slice(0,8)+' · '+r.routing.preference+' · local only'),button('Routing receipt',()=>technical(r)));await refresh()})
async function loadIntegrations(){const i=await api('integrations'),t=$('integration-status');t.replaceChildren();detail(t,[['MCP peer',i.mcpConfigured?'Configured':'Not configured'],['A2A peer',i.a2aConfigured?'Configured':'Not configured']]);t.append(els('p',i.scope));for(const [form,enabled] of [[$('mcp-form'),i.mcpConfigured],[$('a2a-form'),i.a2aConfigured]])for(const e of form.elements)e.disabled=!enabled||user.role!=='manager';$('a2a-refresh').disabled=user.role!=='manager';if(user.role==='manager')await loadExchanges()}
$('mcp-form').onsubmit=action(async e=>{const f=new FormData(e.target),r=await api('integrations/mcp',{tool:f.get('tool'),args:JSON.parse(f.get('args')),confirm:f.has('confirm')});$('integration-result').replaceChildren(els('p','Authorized local tool returned a result.'),button('Inspect receipt',()=>technical(r)))})
let a2aPending=null
$('a2a-form').onsubmit=action(async e=>{const f=new FormData(e.target),text=f.get('text');if(a2aPending&&a2aPending.text!==text&&!confirm('The previous request may have been delivered. Submit a different request?'))return;if(!a2aPending||a2aPending.text!==text)a2aPending={text,id:crypto.randomUUID()};const r=await api('integrations/a2a',{text,confirm:f.has('confirm'),requestId:a2aPending.id});a2aPending=null;$('integration-result').replaceChildren(els('p','Configured local agent returned a response.'),button('Inspect receipt',()=>technical(r)));await loadExchanges()})
$('attention').onclick=action(async()=>{const prompt=JSON.parse($('features').value).prompt,r=await api('models/'+selectedModel.id+'/attention',{prompt}),t=$('attention-view');t.replaceChildren(els('h3','Actual causal attention'),els('p',r.scope));for(const [i,head] of r.heads.entries()){const block=els('details');block.append(els('summary','Head '+(i+1)));const table=els('table',undefined,'attention-table'),tr=els('tr');tr.append(els('th','Query / key'));for(const tok of r.tokens)tr.append(els('th',tok));table.append(tr);for(const [j,row] of head.entries()){const line=els('tr');line.append(els('th',r.tokens[j]));for(const val of row)line.append(els('td',val.toFixed(2),val>.5?'high-attention':''));table.append(line)}block.append(table);t.append(block)}})
$('new-version').onclick=action(async()=>{if(!selectedModel)throw Error('Select a model');if(selectedModel.configuration.engine==='titan.automl.v1'){const m=selectedModel,name=prompt('Name for a new version trained from the same authorized configuration',m.name);if(!name)return;const {architecture,...input}=m.configuration,queued=await api('models',{name,input,previous:m.id});await refresh();navigate(centers[2]);await openJob(queued.jobId);return}previous=selectedModel.id;config=structuredClone(selectedModel.configuration);$('name').value=selectedModel.name;$('architecture').value=config.architecture.kind||'dense';buildFields()})
$('download').onclick=action(async()=>{if(!selectedModel?.result)throw Error('Artifact not available');if(selectedModel.configuration.engine==='titan.automl.v1'){if(!confirm('Export original trained model weights or trees?'))return;download(await api('models/'+selectedModel.id+'/export',{confirm:true}),'titan-model-'+selectedModel.id+'.json');return}download(selectedModel.result,'titan-model-'+selectedModel.id+'.json')})
async function openJob(id){selectedJob=await api('jobs/'+id);const j=selectedJob;for(const target of [$('job-detail'),$('training-detail')]){target.replaceChildren(els('h3',j.kind+' · '+j.status));detail(target,[['Job ID',j.id],['Attempts',j.attempts],['Checkpoint epoch',j.checkpoint?.epoch??'None'],['Steps',j.steps.length],['Error',j.error||'None recorded']]);if(['queued','running'].includes(j.status))target.append(button('Cancel job',async()=>{await api('jobs/'+id+'/cancel',{});await refresh();await openJob(id)},'danger'));target.append(button('Technical evidence',()=>technical(j)),button('Export execution receipt',()=>download(j,'titan-job-'+j.id+'.json')))}
 const net=$('mission-network');net.replaceChildren();if(!j.steps.length)empty(net,'No completed agent steps yet.');else{const steps=els('div',undefined,'steps');for(const step of j.steps){const card=els('div',undefined,'step');card.append(els('strong',step.sequence+' · '+step.name),els('p','Persisted result'),button('Inspect step',()=>technical(step.result)));steps.append(card)}net.append(steps)}
 drawLoss(j.checkpoint?.history||[])}
$('mission-refresh').onclick=action(refresh)
$('mission-only').onchange=()=>renderLists()
function drawLoss(history){const c=$('loss-chart'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight;if(!ctx||!w||!h)return;const dpr=Math.min(devicePixelRatio||1,2);c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr);const css=getComputedStyle(document.documentElement),v=n=>css.getPropertyValue(n).trim();ctx.fillStyle=v('--canvas');ctx.fillRect(0,0,w,h);ctx.fillStyle=v('--muted');ctx.font='12px system-ui';if(!history.length){ctx.fillText('No persisted epoch history yet',14,25);$('loss-table').replaceChildren();return}const max=Math.max(...history.flatMap(x=>[x.train.loss,x.validation.loss]),.01),x=i=>35+i*(w-50)/Math.max(1,history.length-1),y=n=>h-26-n/max*(h-48);ctx.strokeStyle=v('--edge');ctx.beginPath();ctx.moveTo(35,15);ctx.lineTo(35,h-26);ctx.lineTo(w-10,h-26);ctx.stroke();for(const [key,color] of [['train','--accent'],['validation','--violet']]){ctx.strokeStyle=v(color);ctx.lineWidth=2;ctx.beginPath();history.forEach((e,i)=>i?ctx.lineTo(x(i),y(e[key].loss)):ctx.moveTo(x(i),y(e[key].loss)));ctx.stroke();ctx.fillStyle=v(color);ctx.fillText(key,50+(key==='validation'?80:0),14)}const last=history.at(-1);$('loss-table').replaceChildren();detail($('loss-table'),[['Epoch',last.epoch],['Train loss',last.train.loss],['Validation loss',last.validation.loss],['Validation accuracy',pct(last.validation.accuracy)],['Learning rate',last.learningRate],['Optimizer steps',last.optimizerSteps],['Peak RSS',last.peakRssKiB?fmt(last.peakRssKiB/1024)+' MiB':'—']])}
async function renderEvaluation(){const published=models.filter(m=>m.digest).map(m=>[m.id,m.name+' · v'+m.revision]);v5Select('experiment-left',published,'Select first model');v5Select('experiment-right',published,'Select second model');v5Select('report-model',published,'Select model');const t=$('eval-models');t.replaceChildren();for(const m of models.filter(m=>m.digest).slice(0,15)){record(t,m.name,'Artifact '+m.digest.slice(0,12),m.status,async()=>{const x=await api('models/'+m.id),r=x.result.manifest.results;const info=els('div');detail(info,[['Model accuracy',pct(r.holdout.accuracy)],['Baseline accuracy',pct(r.baselineAccuracy)],['Holdout loss',r.holdout.loss],['Quantized accuracy',pct(r.quantizedHoldout?.accuracy)]]);t.append(info);t.append(button('Technical evidence',()=>technical(x.result.manifest)))})}if(!models.some(m=>m.digest))empty(t,'Train a model to obtain actual evaluation metrics.')}
function renderRegistry(){const q=$('search').value.toLowerCase(),release=$('release-filter').value,scope=$('scope-filter').value,items=registry.filter(c=>(!scope||c.deliveryScope===scope)&&(!release||c.release===release)&&[c.title,c.id,c.group].join(' ').toLowerCase().includes(q));page=Math.min(page,Math.max(0,Math.ceil(items.length/30)-1));$('registry-summary').textContent='350 priority · 650 backlog · '+items.length+' matches';const target=$('capabilities');target.replaceChildren();for(const c of items.slice(page*30,page*30+30))record(target,c.id+' · '+c.title,c.deliveryScope+' / '+c.release+' / '+c.group,c.status,()=>showCapability(c));$('page-info').textContent='Page '+(page+1)+' of '+Math.max(1,Math.ceil(items.length/30));$('prev-page').disabled=page===0;$('next-page').disabled=(page+1)*30>=items.length}
$('search').oninput=()=>{page=0;renderRegistry()};$('release-filter').onchange=()=>{page=0;renderRegistry()};$('scope-filter').onchange=()=>{page=0;renderRegistry()};$('prev-page').onclick=()=>{page--;renderRegistry()};$('next-page').onclick=()=>{page++;renderRegistry()}
function palette(){if(privacy)return;const d=$('palette');if(!d.open){d.showModal();$('palette-search').value='';renderPalette();$('palette-search').focus()}}
function renderPalette(){const q=$('palette-search').value.toLowerCase(),target=$('palette-results');target.replaceChildren();const entries=[...centers.filter(c=>user?.role!=='employee'||c[2]==='enterprise').map(c=>[c[1],c[4]?'Workspace':'Specified · pending',()=>navigate(c)]),...models.map(m=>[m.name,'Model · '+m.status,()=>{navigate(centers[1]);return openModel(m.id)}]),...jobs.map(j=>[j.kind+' '+j.id.slice(0,8),'Job · '+j.status,()=>{navigate(centers[4]);return openJob(j.id)}]),...registry.map(c=>[c.id+' '+c.title,c.deliveryScope+' · '+c.status,()=>{navigate(centers.find(x=>x[2]==='registry'));$('scope-filter').value=c.deliveryScope;$('search').value=c.id;$('release-filter').value='';page=0;renderRegistry();showCapability(c)}])].filter(([name,sub])=>(name+' '+sub).toLowerCase().includes(q)).slice(0,35)
 for(const [name,sub,fn] of entries)record(target,name,sub,null,async()=>{$('palette').close();await fn()})}
$('command').onclick=palette;$('palette-search').oninput=renderPalette;document.addEventListener('keydown',e=>{if(token&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();palette()}})
$('favorite').onclick=()=>{const title=selectedCenter[1];if(prefs.favorites.has(title))prefs.favorites.delete(title);else prefs.favorites.add(title);localStorage.setItem('titan-ui-favorites',JSON.stringify([...prefs.favorites]));navigate(selectedCenter)}
$('favorites').onclick=()=>{palette();$('palette-results').replaceChildren();for(const name of [...new Set([...prefs.favorites,...prefs.recent])]){const c=centers.find(c=>c[1]===name);if(c)record($('palette-results'),name,prefs.favorites.has(name)?'Favorite':'Recent',null,()=>{$('palette').close();navigate(c)})}}
$('collapse').onclick=()=>app.classList.toggle('collapsed');$('menu-toggle').onclick=()=>{if(innerWidth<=700)app.classList.toggle('mobile-open');else app.classList.toggle('collapsed')}
$('theme').onclick=()=>{const e=document.documentElement;e.dataset.theme=e.dataset.theme==='dark'?'light':'dark';localStorage.setItem('titan-theme',e.dataset.theme);graph.draw();drawModel()}
document.documentElement.dataset.theme=localStorage.getItem('titan-theme')==='light'?'light':'dark'
$('documentation').onclick=()=>$('docs').showModal();$('showcase').onclick=async()=>{if(!privacy&&!confirm('Showcase hides identity and technical details. Use only an isolated synthetic demonstration tenant. Continue?'))return;privacy=!privacy;if(privacy)navigate(centers[0]);app.classList.toggle('showcase-mode',privacy);$('showcase').textContent=privacy?'Exit Showcase':'Showcase';$('identity').textContent=privacy?'Private workspace':user.tenant+' / '+user.role;if(privacy&&document.documentElement.requestFullscreen)try{await document.documentElement.requestFullscreen()}catch{}if(!privacy&&document.fullscreenElement)await document.exitFullscreen();renderOverview()}
$('close-technical').onclick=()=>$('technical').hidden=true;$('export-json').onclick=()=>download(lastTechnical,'titan-evidence.json')
$('refresh').onclick=action(async()=>{await refresh();if(selectedModel)await openModel(selectedModel.id)})
$('go-registry').onclick=()=>navigate(centers.find(c=>c[2]==='registry'));$('find-spec').onclick=()=>{navigate(centers.find(c=>c[2]==='registry'));$('search').value='';renderRegistry()}
$('evidence-files').append(...['tests/foundation.test.mjs','tests/v2.test.mjs','ml/test_engine.py','tests/v21.test.mjs','evidence/v21/capability-audit.json','evidence/v21/node-tests.txt','evidence/v21/python-tests.txt','evidence/v21/flagship-run.json','docs/capabilities.json'].map(s=>els('p',s)))
$('login-form').onsubmit=action(async e=>{const result=await api('login',Object.fromEntries(new FormData(e.target)));token=result.token;user=result.user;e.target.reset();$('login').hidden=true;app.hidden=false;$('identity').textContent=user.tenant+' / '+user.role;if(user.role==='employee'){navigate(centers[8]);return}registry=await api('registry');navigate(centers[0]);await refresh();startPoll()})
$('logout').onclick=action(async()=>{cancelGeneration();stopLive();await api('logout',{});clearInterval(timer);stopReplay();location.reload()})

$('optimize').onclick=action(async()=>{if(!config)throw Error('Load or edit an authorized, disjoint dataset in the architecture studio first.');const mode=selectedModel.configuration.architecture.kind==='transformer'?'lora':'distill';const r=await api('models/'+selectedModel.id+'/optimize',{mode,rank:2,name:selectedModel.name+' optimized',config});await refresh();navigate(centers[2]);await openJob(r.jobId)})
let knowledgeDocs=[],knowledgePrevious=null,twinState=null
async function loadKnowledge(){knowledgeDocs=await api('knowledge/documents');const t=$('knowledge-list');t.replaceChildren();for(const d of knowledgeDocs)record(t,d.title,'Revision '+d.revision+' · '+d.digest.slice(0,12),null,async()=>{const x=await api('knowledge/documents/'+d.id);const f=$('knowledge-ingest');for(const k of ['title','source','license','text'])f.elements[k].value=x[k];f.elements.authorized.checked=false;knowledgePrevious=x.id;status('Editing a new revision of '+x.title)});for(const s of $('knowledge-link').querySelectorAll('select')){s.replaceChildren();for(const d of knowledgeDocs){const o=els('option',d.title+' v'+d.revision);o.value=d.id;s.append(o)}}await loadMemory()}
$('knowledge-ingest').onsubmit=action(async e=>{const f=new FormData(e.target);await api('knowledge/documents',{...Object.fromEntries(f),authorized:f.has('authorized'),previous:knowledgePrevious});knowledgePrevious=null;e.target.reset();await loadKnowledge()})
$('knowledge-link').onsubmit=action(async e=>{await api('knowledge/link',Object.fromEntries(new FormData(e.target)));status('Relationship saved')})
$('knowledge-search').onsubmit=action(async e=>{const r=await api('knowledge/search',Object.fromEntries(new FormData(e.target))),t=$('knowledge-results');t.replaceChildren(els('p',r.scope));if(!r.results.length)t.append(els('p','No matching documents.'));for(const d of r.results){const a=els('article',undefined,'record');const b=els('div');b.append(els('strong',d.title),els('p',d.excerpt),els('small',d.source+' · '+d.license+' · revision '+d.revision+' · score '+fmt(d.score)));a.append(b);const controls=els('div',undefined,'actions');controls.append(button('Verify excerpt',async()=>{const v=await api('knowledge/verify-chunk',{documentId:d.id,documentDigest:d.digest,offset:d.offset,length:d.excerpt.length,chunkDigest:d.chunkDigest});b.append(els('p',v.verified?(v.current?'Verified current excerpt':'Verified historical excerpt'):'Excerpt did not match its digest'));controls.append(button('Verification receipt',()=>technical(v)))}));if(user.role==='manager')controls.append(button('Export document',async()=>{if(!window.confirm('Export this authorized document revision to your device?'))return;const v=await api('knowledge/export',{id:d.id,confirm:true});download(v,'titan-document-'+d.id+'.json')}));a.append(controls);t.append(a)}for(const link of r.edges){const name=id=>r.related.find(x=>x.id===id)?.title||id;t.append(els('p',name(link.source)+' → '+link.relation+' → '+name(link.target)))}t.append(button('Evidence receipt',()=>technical(r)))})
$('knowledge-freshness').onclick=action(async()=>{const r=await api('knowledge/freshness'),t=$('knowledge-freshness-result');t.replaceChildren(els('p',r.scope));detail(t,[['Current documents',r.currentDocuments],['Historical revisions',r.priorRevisions],['Stale indexes',r.staleIndexes]]);for(const i of r.indexes)record(t,'Index v'+i.revision,i.id,i.current?'Current':'Stale');t.append(button('Freshness receipt',()=>technical(r)))})
async function loadMemory(){const t=$('memory-list'),r=await api('memory',{op:'list'});t.replaceChildren();for(const m of r){const row=record(t,m.text,'Expires '+time(m.expires));row.append(button('Delete',async()=>{await api('memory',{op:'delete',id:m.id});await loadMemory()}))}}
$('memory-save').onsubmit=action(async e=>{const f=new FormData(e.target);await api('memory',{op:'save',text:f.get('text'),ttlHours:+f.get('ttlHours'),consent:f.has('consent')});e.target.reset();await loadMemory()})
const dollars=x=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(x/100)
function showTwin(t,r){t.replaceChildren();const s=r.state;detail(t,[['Cash',dollars(s.cashCents)],['Inventory',s.inventory],['Employees',s.employees],['Orders',s.orders],['Revenue',dollars(s.revenueCents)],['Expenses',dollars(s.expenseCents)]]);t.append(els('p',r.assumptions||'Recorded synthetic state · revision '+r.revision))}
async function loadTwin(rev){const r=await api('twin'+(rev===undefined?'':'?revision='+rev));if(rev===undefined)twinState=r;showTwin($('twin-state'),r);const s=$('twin-revision');s.replaceChildren();for(const h of r.history){const o=els('option','Revision '+h.revision);o.value=h.revision;s.append(o)}s.value=r.revision;const t=$('twin-proposals');t.replaceChildren();for(const p of r.proposals)record(t,'Proposal · revision '+p.base_revision,time(p.created),p.status,async()=>{const v=await api('twin/proposals/'+p.id),out=$('twin-preview');showTwin(out,v);out.append(els('p','Proposal · '+p.status+' · profit '+dollars(v.profitCents)));if(v.status==='pending'&&user.role==='manager')for(const op of ['approve','reject'])out.append(button(op,async()=>{await api('twin/proposals/'+p.id+'/'+op,{});out.replaceChildren(els('p','Decision recorded.'));await loadTwin()}))})}
$('twin-revision').onchange=action(()=>loadTwin(+$('twin-revision').value))
$('twin-current').onclick=action(()=>loadTwin())
$('twin-scenario').onsubmit=action(async e=>{const b=Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,+v]));b.baseRevision=twinState.revision;const r=await api('twin/scenario',b),out=$('twin-preview');showTwin(out,r);out.prepend(els('h3','Hypothetical preview'));out.append(els('p','Scenario profit '+dollars(r.profitCents)+' · no state change'),button('Submit for approval',async()=>{await api('twin/scenario',{...b,submit:true});out.replaceChildren(els('p','Pending manager approval.'));await loadTwin()}))})

$('audit-verify').onclick=action(async()=>{const r=await api('audit/verify'),t=$('audit-receipt');t.replaceChildren();detail(t,[['Verified',r.verified],['Legacy unsigned',r.legacy],['Invalid',r.invalid]]);t.append(els('p',r.scope))})

function showCapability(c){const t=$('capability-inspector');t.replaceChildren(els('h3',c.id+' · '+c.title),els('p',c.specification));detail(t,[['Delivery scope',c.deliveryScope],['Release',c.release],['Implementation evidence',c.status],['Release eligibility',c.releaseEligibility||'Not accepted']]);t.append(els('h4','Acceptance criteria'),els('p',c.acceptance),els('h4','Limitations'),els('p',c.acceptanceReview?.limitations||'No release validation established.'));for(const e of c.evidence){t.append(els('h4',e.test),els('p',e.observedCriterion||e.scope),els('small',e.source+' · '+e.result))}t.append(button('Technical details',()=>technical(c)))}

let researchOps=[],researchBundle=null
async function loadResearch(){const [ops,providers]=await Promise.all([api('research'),api('providers')]);researchOps=ops;const select=$('research-op'),prev=select.value;select.replaceChildren();const groups=new Map();for(const op of ops){const n=Number(op.id.slice(6)),key=n>=321&&n<=329?'AutoML · actual training and model evaluation':n<=59||n>=303&&n<=309?'Dataset preparation and model quality':n>=501?'Scientific computing':n>=116&&n<=130?'Formal verification and data quality':'Knowledge and reasoning';if(!groups.has(key)){const g=els('optgroup');g.label=key;groups.set(key,g);select.append(g)}const o=els('option',op.id+' · '+op.title);o.value=op.id;groups.get(key).append(o)}if(ops.some(o=>o.id===prev))select.value=prev;researchExample();const p=providers.ollama;$('provider-model').value=p.model||'';$('provider-status').textContent=p.configured?'Operator configured · connection not yet tested · local peer only':'Ollama is not configured. '+(p.reason||'');$('provider-run').disabled=!p.configured;const g=providers.gemini;$('gemini-model').value=g.model||'';$('gemini-status').textContent=g.configured?'Operator configured · not yet verified · daily request ceiling '+g.dailyRequestLimit:'Disabled: operator authorization, API key, model and daily ceiling required.';$('gemini-run').disabled=!g.configured||user.role!=='manager'}
function researchExample(){const op=researchOps.find(x=>x.id===$('research-op').value);if(!op)return;$('research-limit').textContent=op.limit;$('research-input').value=JSON.stringify(op.example,null,2);$('research-output').replaceChildren(els('p','Ready to run '+op.title));$('research-chart').hidden=true;$('research-export').hidden=true;researchBundle=null}
$('research-op').addEventListener('change',researchExample);$('research-example').onclick=researchExample
function researchValue(v){if(v===null)return '—';if(typeof v==='number')return Number.isInteger(v)?String(v):v.toPrecision(8);if(typeof v==='object')return JSON.stringify(v);return String(v)}
function outputTable(target,key,rows){if(!rows.length)return;const tab=els('table'),head=els('thead'),body=els('tbody'),tr=els('tr');const keys=typeof rows[0]==='object'&&rows[0]!==null?Object.keys(rows[0]):['index','value'];for(const k of keys)tr.append(els('th',k));head.append(tr);for(const [i,row] of rows.entries()){const r=els('tr');for(const k of keys){const v=typeof row==='object'&&row!==null?row[k]:k==='index'?i:row;r.append(els('td',researchValue(v)))}body.append(r)}tab.append(head,body);const wrap=els('div',undefined,'research-table');wrap.append(els('h3',key),tab);target.append(wrap)}
function researchChart(rows){const c=$('research-chart');c.hidden=true;if(!Array.isArray(rows)||rows.length<2)return;const ks=Object.keys(rows[0]).filter(k=>rows.every(v=>typeof v[k]==='number'&&Number.isFinite(v[k])));if(ks.length<2)return;const xk=ks[0],yk=ks.includes('error')?'error':ks.includes('survival')?'survival':ks.includes('y')?'y':ks.includes('magnitude')?'magnitude':ks.includes('correlation')?'correlation':ks.at(-1);const xs=rows.map(r=>r[xk]),ys=rows.map(r=>r[yk]),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);const ctx=c.getContext('2d');if(!ctx)return;c.hidden=false;ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#0c1522';ctx.fillRect(0,0,c.width,c.height);ctx.font='13px system-ui';ctx.fillStyle='#d6e8f8';ctx.fillText(yk+' by '+xk,16,20);ctx.fillText(researchValue(ymax),16,40);ctx.fillText(researchValue(ymin),16,210);ctx.strokeStyle='#56d8e8';ctx.beginPath();for(let i=0;i<rows.length;i++){const x=100+(xs[i]-xmin)/(xmax-xmin||1)*510,y=202-(ys[i]-ymin)/(ymax-ymin||1)*162;i?ctx.lineTo(x,y):ctx.moveTo(x,y)}ctx.stroke();ctx.fillText(researchValue(xmin),100,230);ctx.fillText(researchValue(xmax),520,230);c.setAttribute('aria-label',yk+' by '+xk+'; numeric values in table above.')}
function showAutoml(t,o){const metrics=[];if(o.fitCount!==undefined)metrics.push(['Model fits',o.fitCount]);if(o.accuracy!==undefined)metrics.push(['Fold accuracy',(100*o.accuracy).toFixed(1)+'%'],['Fold loss',fmt(o.loss)]);if(o.holdout)metrics.push(['Holdout accuracy',(100*o.holdout.accuracy).toFixed(1)+'%'],['Holdout log loss',fmt(o.holdout.loss)],['Holdout Brier score',fmt(o.holdout.brier)]);if(o.winner)metrics.push(['Selected algorithm',o.winner.config.kind],['Selected features',o.winner.features.join(', ')]);if(o.budget!==undefined)metrics.push(['Fit ceiling',o.budget],['Untried candidates',o.skippedCandidates]);detail(t,metrics);if(o.candidates)outputTable(t,'Training-fold candidate ranking',o.candidates.map(c=>({algorithm:c.config.kind,features:c.features.join(', '),accuracy:c.accuracy,loss:c.loss})));if(o.folds)outputTable(t,'Stratified folds',o.folds.map(({fold,trainingCount,accuracy,loss,class0,class1})=>({fold,trainingCount,accuracy,loss,class0,class1})));if(o.rounds)outputTable(t,'Successive halving rounds',o.rounds.map(r=>({epochs:r.epochs,candidates:r.ranking.length,bestLoss:r.ranking[0].loss})));if(o.holdout)outputTable(t,'Holdout predictions',o.holdout.predictions);if(o.artifact)t.append(els('p','Trained artifact available for export. Not published or promoted.'),button('Export trained artifact',()=>download({artifact:o.artifact,digest:o.artifactDigest,datasetFingerprint:o.datasetFingerprint},'titan-automl-artifact.json')));t.append(button('Technical details',()=>technical(o)))}
$('research-form').onsubmit=action(async()=>{const id=$('research-op').value,input=JSON.parse($('research-input').value),r=await api('research/run',{id,input}),t=$('research-output');t.replaceChildren(els('h3',r.title),els('p',r.methodLimitations));if(r.output.fitCount!==undefined){showAutoml(t,r.output);if(r.output.artifact&&['TITAN-0322','TITAN-0323','TITAN-0324','TITAN-0325','TITAN-0327','TITAN-0328'].includes(id))t.append(button('Queue model for registry',async()=>{const name=prompt('Model name','AutoML '+r.title);if(!name)return;const queued=await api('models',{name,input:{engine:'titan.automl.v1',operation:id,dataset:input}});await refresh();navigate(centers[2]);await openJob(queued.jobId)}));$('research-chart').hidden=true;researchBundle={input,receipt:r};$('research-export').hidden=false;return}const fixed=Object.entries(r.output).filter(([,v])=>!Array.isArray(v));detail(t,[...fixed.map(([k,v])=>[k,researchValue(v)]),['CPU execution',r.durationMs.toFixed(3)+' ms']]);for(const [k,v] of Object.entries(r.output))if(Array.isArray(v))outputTable(t,k,v);researchChart(r.output.series);researchBundle={input,receipt:r};$('research-export').hidden=false})
$('research-export').onclick=()=>{if(researchBundle)download(researchBundle,researchBundle.receipt.capabilityId+'-result.json')}
$('provider-form').onsubmit=action(async()=>{const r=await api('providers/infer',{provider:'ollama',model:$('provider-model').value,prompt:$('provider-prompt').value,maxTokens:Number($('provider-tokens').value),confirm:$('provider-consent').checked}),out=$('provider-output');out.replaceChildren(els('h3','Local provider output'),els('p',r.text),els('p',r.scope));detail(out,[['Generated tokens',r.generatedTokens],['Elapsed',r.latencyMs.toFixed(1)+' ms'],['Direct external requests',r.directExternalRequests],['Peer billing','Not verified']]);$('provider-consent').checked=false})

$('recovery-form').onsubmit=action(async e=>{await api('recovery/reset',Object.fromEntries(new FormData(e.target)));e.target.reset();$('login-status').textContent='Password reset. Sign in with the new password and existing MFA.'})

// Governed workflow editor and actual persisted execution receipts.
let chosenAgent=null,chosenRun=null,chosenAgentGrounded=false,chosenAgentMemory=false,latestMediaTrace=null
const agentExample={toolGrants:['research','synthesis'],maxCalls:3,timeoutMs:5000,nodes:[{id:'forecast',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0542',input:{values:[10,12,14,16],alpha:.5,horizon:3}}},{id:'coverage',tool:'research',dependsOn:['forecast'],args:{capabilityId:'TITAN-0545',input:{actual:[14,14,14],lower:[13,13,13],upper:[15,15,15]}},bindings:{'input.actual':{from:'forecast',path:['output','forecast']}}},{id:'report',tool:'synthesis',dependsOn:['forecast','coverage'],args:{}}]}
$('agent-config').value=JSON.stringify(agentExample,null,2)
$('agent-plan-tasks').value=JSON.stringify([{id:'convert',capabilityId:'TITAN-0116',input:{value:2.5,from:'km',to:'m'},requires:[]},{id:'check',capabilityId:'TITAN-0118',input:{domains:{x:[1,2,3]},constraints:[{left:{var:'x'},op:'eq',right:{value:2}}]},requires:['convert']}],null,2)
$('agent-plan-form').onsubmit=action(async()=>{const t=$('agent-plan-result');t.replaceChildren(els('p','Requesting a bounded local proposal…'));try{const r=await api('agents/plan',{goal:$('agent-plan-goal').value,tasks:JSON.parse($('agent-plan-tasks').value),confirm:$('agent-plan-consent').checked});t.replaceChildren(els('h4','Proposal only'),els('p',r.scope));detail(t,[['Model',r.model],['Order',r.proposedOrder.join(' → ')],['Latency',r.latencyMs+' ms'],['Configuration digest',r.configDigest]]);t.append(button('Use proposal as draft',()=>{$('agent-config').value=JSON.stringify(r.config,null,2);$('agent-name').focus()}),button('Export proposal receipt',()=>download(r,'agent-proposal.json')))}catch(e){t.replaceChildren(els('p','Proposal unavailable: '+e.message));throw e}finally{$('agent-plan-consent').checked=false}})

$('agent-example').onclick=()=>{$('agent-config').value=JSON.stringify(agentExample,null,2)}
$('agent-parallel-example').onclick=()=>{$('agent-name').value='Parallel feasibility review';$('agent-config').value=JSON.stringify({execution:'parallel',parallelism:2,toolGrants:['research','synthesis'],maxCalls:4,timeoutMs:15000,nodes:[{id:'baseline',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[3],x:[2],tolerance:1e-9}}},{id:'alternative',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[2],tolerance:1e-9}}},{id:'mitigation',tool:'research',dependsOn:['alternative'],when:{from:'alternative',path:['output','feasible'],equals:false},args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[1],tolerance:1e-9}}},{id:'report',tool:'synthesis',dependsOn:['baseline','alternative','mitigation'],args:{}}]},null,2)}
$('agent-grounded-example').onclick=action(async()=>{const list=await api('nomic/indexes');if(!list.length)throw Error('Build a Nomic index in Semantic Research Studio first.');const i=list[0];$('agent-name').value='Local grounded research';$('agent-config').value=JSON.stringify({toolGrants:['grounded','synthesis'],maxCalls:2,timeoutMs:20000,nodes:[{id:'answer',tool:'grounded',args:{confirm:true,indexId:i.id,query:'What does the available knowledge establish?',topK:2,depth:1},dependsOn:[],bindings:{query:{from:'input',path:['question']}}},{id:'report',tool:'synthesis',args:{},dependsOn:['answer']}]},null,2);$('agent-input').value=JSON.stringify({question:'What does the available knowledge establish?'},null,2)})
async function loadAgents(){
 const c=await api('agents'),parent=$('agent-parent'),old=parent.value;parent.replaceChildren(new Option('New workflow',''));for(const a of c.definitions)if(a.status!=='revoked')parent.append(new Option(a.name+' v'+a.revision,a.id));parent.value=old
 const tools=$('agent-tools');tools.replaceChildren();for(const t of c.tools)record(tools,t.tool,t.scope)
 const defs=$('agent-definitions');defs.replaceChildren();for(const a of c.definitions)record(defs,a.name,'Version '+a.revision,a.status,()=>openAgent(a.id));if(!c.definitions.length)empty(defs,'No workflows yet.')
 const runs=$('agent-runs');runs.replaceChildren();for(const r of c.runs)record(runs,r.id.slice(0,8),'Attempts '+r.attempts+' · '+time(r.updated),r.status,()=>openAgentRun(r.id));if(!c.runs.length)empty(runs,'No runs yet.')
 if(chosenAgent&&c.definitions.some(a=>a.id===chosenAgent))await openAgent(chosenAgent);else{chosenAgent=null;chosenAgentGrounded=false;$('agent-local-consent-row').hidden=true;$('agent-run').disabled=true;$('agent-inspect').replaceChildren()}
 if(chosenRun&&c.runs.some(r=>r.id===chosenRun))await openAgentRun(chosenRun);else $('agent-run-detail').replaceChildren()
}
async function openAgent(id){
 const d=await api('agents/'+id);chosenAgent=id;const e=$('agent-inspect');e.replaceChildren(els('h3',d.name));detail(e,[['Version',d.revision],['Status',d.status],['Call budget',d.config.maxCalls],['Timeout (ms)',d.config.timeoutMs]])
 for(const n of d.config.nodes)record(e,n.id,n.tool+' · '+(n.dependsOn.length?'Depends on '+n.dependsOn.join(', '):'Entry node'))
 const controls=els('div',undefined,'actions');controls.append(button('Inspect configuration',()=>technical(d)),button('Use as new version',()=>{$('agent-parent').value=d.id;$('agent-config').value=JSON.stringify(d.config,null,2);$('agent-name').value=d.name}))
 if(user.role==='manager'&&d.status==='draft')controls.append(button('Approve & publish',async()=>{if(confirm('Approve these bounded tools and workflow version?')){await api('agents/'+id+'/publish',{});await loadAgents()}}))
 if(user.role==='manager'&&d.status!=='revoked')controls.append(button('Revoke',async()=>{if(confirm('Revoke this version and cancel its pending runs?')){await api('agents/'+id+'/revoke',{});await loadAgents()}},'danger'))
 e.append(controls);chosenAgentMemory=d.config.nodes.some(n=>n.tool==='memory');$('agent-memory-consent').checked=false;chosenAgentGrounded=d.config.nodes.some(n=>n.tool==='grounded');$('agent-local-consent-row').hidden=!chosenAgentGrounded;$('agent-local-consent').checked=false;$('agent-run').disabled=d.status!=='published'
}
async function openAgentRun(id){
 chosenRun=id;const r=await api('agent-runs/'+id),e=$('agent-run-detail');e.replaceChildren(els('h3','Execution receipt'));detail(e,[['Run status',r.status],['Attempts',r.attempts],['Persisted steps',r.steps.length],['Error',r.error??'None']])
 for(const s of r.steps){const row=record(e,s.node_id,'Step '+(s.sequence+1)+' · '+s.digest.slice(0,12),'completed',()=>technical(s.result));if(s.result?.output)for(const [key,val] of Object.entries(s.result.output))if(typeof val==='number')row.firstChild.append(els('small',key+': '+fmt(val)))}
 if(r.report)e.append(els('p',r.report.mode),button('Export execution receipt',()=>download(r,'titan-agent-'+id+'.json')))
 if(['queued','running'].includes(r.status))e.append(button('Cancel run',async()=>{await api('agent-runs/'+id+'/cancel',{});await loadAgents()},'danger'))
}
$('agent-create').onsubmit=action(async()=>{const d=await api('agents',{name:$('agent-name').value,previous:$('agent-parent').value||undefined,config:JSON.parse($('agent-config').value)});chosenAgent=d.id;await loadAgents()})
$('agent-refresh').onclick=action(loadAgents)
$('agent-run').onclick=action(async()=>{if(!chosenAgent)return;const input=JSON.parse($('agent-input').value);if(chosenAgentMemory){if(!$('agent-memory-consent').checked)throw Error('Authorize owner-only memory first.');input.memoryConsent=true;$('agent-memory-consent').checked=false}if(chosenAgentGrounded){if(!$('agent-local-consent').checked)throw Error('Authorize this local inference run first.');input.localInferenceConsent=true;$('agent-local-consent').checked=false}const r=await api('agents/'+chosenAgent+'/run',{requestId:crypto.randomUUID(),input});chosenRun=r.id;await loadAgents()})
async function loadSemantic(){
 const list=await api('semantic/indexes'),t=$('semantic-indexes'),sel=$('semantic-index'),old=sel.value;sel.replaceChildren();t.replaceChildren()
 for(const i of list){sel.append(new Option('Version '+i.revision+' · '+i.id.slice(0,8),i.id));record(t,'Version '+i.revision,'Corpus '+i.corpus_digest.slice(0,12),null,async()=>{sel.value=i.id;const a=await api('semantic/indexes/'+i.id);const e=$('semantic-training-result');e.replaceChildren();detail(e,Object.entries(a.model.training).filter(([,v])=>typeof v==='number'));e.append(button('Export trained weights',()=>download(a,'titan-embedding-'+i.id+'.json')))})}
 if(list.some(i=>i.id===old))sel.value=old;if(!list.length)empty(t,'Ingest at least two authorized documents in Knowledge Intelligence first.')
 $('semantic-start').disabled=user.role!=='manager'
}
$('semantic-refresh').onclick=action(loadSemantic)
$('semantic-train').onsubmit=action(async()=>{const a=await api('semantic/indexes',{seed:+$('semantic-seed').value,dimensions:+$('semantic-dim').value,epochs:+$('semantic-epochs').value,confirm:$('semantic-confirm').checked});const e=$('semantic-training-result');e.replaceChildren(els('h3','Completed CPU training'));detail(e,[['Vocabulary',a.vocabularySize],...Object.entries(a.training).filter(([,v])=>typeof v==='number')]);await loadSemantic();$('semantic-index').value=a.id})
$('semantic-search').onsubmit=action(async()=>{const r=await api('semantic/search',{indexId:$('semantic-index').value,query:$('semantic-query').value,topK:+$('semantic-top').value,depth:+$('semantic-depth').value}),e=$('semantic-results');e.replaceChildren(els('h3','Ranked documents'));for(const d of r.results){record(e,d.title,'Score '+fmt(d.score)+' · Semantic '+fmt(d.similarity)+' · Lexical '+fmt(d.lexical));e.append(els('p',d.excerpt),els('small',d.source+' · '+d.license+' · '+d.digest.slice(0,12)))}e.append(els('h3','Related citation paths'));for(const d of r.related){record(e,d.title,d.depth+' hops · '+d.path.map(p=>p.relation).join(' → '));e.append(els('p',d.excerpt))}if(!r.related.length)e.append(els('p','No additional connected current document versions.'));e.append(button('Export evidence',()=>download(r,'titan-semantic-evidence.json')),button('Technical details',()=>technical(r)))})

$('gemini-form').onsubmit=action(async()=>{const consent=$('gemini-consent').checked;$('gemini-consent').checked=false;const r=await api('providers/infer',{provider:'gemini',model:$('gemini-model').value,prompt:$('gemini-prompt').value,maxTokens:+$('gemini-tokens').value,confirm:consent,acceptPotentialCharges:consent}),e=$('gemini-output');e.replaceChildren(els('h3','Gemini response'),els('p',r.text),els('p',r.scope));detail(e,[['Output tokens',r.generatedTokens],['Prompt tokens',r.promptTokens],['Latency (ms)',r.latencyMs],['Cost','Not measured']]);e.append(button('Export receipt',()=>download(r,'titan-gemini-receipt.json')))})

// Local intelligence: capture only after explicit user action; no automatic cloud fallback.
let playbackEpoch=0,activeStreamingId=null
let liveStream=null,liveFile=null,liveKind=null,mediaEpoch=0,visionRequest=null,voiceRequest=null,chatRequest=null,chatUsesFrame=false,liveConfig={},voiceSession=null,turns=[]
const liveTalk=new LiveConversation()
let talkDeadline=null,talkRearm=null
const talkContext=()=>({mode:$('turn-mode').value,epoch:mediaEpoch,visible:!document.hidden&&selectedCenter[2]==='live'})
function talkControls(){const active=!!liveTalk.active;$('talk-start').disabled=active;$('talk-stop').disabled=!active;$('talk-consent').disabled=active}
function stopConversation(message='Conversation stopped.'){
 if(!liveTalk.stop())return
 clearTimeout(talkDeadline);clearTimeout(talkRearm);talkDeadline=talkRearm=null
 $('talk-consent').checked=false;$('voice-consent').checked=false;$('voice-direct-turn').checked=false;$('chat-consent').checked=false
 cancelVoice(true);cancelChat(true);talkControls();$('talk-state').textContent=message
}
function talkMove(session,from,to){
 if(!session)return true
 if(liveTalk.active!==session)return false
 if(!liveTalk.move(session,from,to,talkContext())){stopConversation('Conversation authorization ended. Start again to continue.');return false}
 return true
}
function nextTalkTurn(session){
 if(liveTalk.active!==session)return
 if(session.turns>=TALK_MAX_TURNS){stopConversation('Six turns completed. Start a new session to continue.');return}
 if(voiceSession||voiceRequest||chatRequest||visionRequest){stopConversation('Conversation could not safely resume. Start again.');return}
 if(!talkMove(session,'ready','listening'))return
 $('talk-state').textContent='Live conversation · turn '+session.turns+' / '+TALK_MAX_TURNS+' · listening'
 startVoice(session)
}
function talkPlaybackDone(session){
 if(!session||liveTalk.active!==session)return
 if(!talkMove(session,'speaking','ready'))return
 // Acoustic tail: never open the microphone during the assistant's playback.
 talkRearm=setTimeout(()=>nextTalkTurn(session),300)
}
$('talk-start').onclick=()=>{
 if(liveTalk.active)return
 if(!$('talk-consent').checked){$('talk-state').textContent='Authorize a local conversation first.';return}
 const context=talkContext()
 if(!context.visible||voiceSession||voiceRequest||chatRequest||visionRequest||!liveConfig.speech?.configured||
    (context.mode==='vision'?(!liveKind||!liveConfig.vision?.configured):!liveConfig.text?.configured)){
  $('talk-state').textContent='Select an available local model and capture source; finish pending requests first.';return
 }
 const session=liveTalk.begin(context);$('talk-consent').checked=false;talkControls()
 talkDeadline=setTimeout(()=>stopConversation('Three-minute authorization expired. Start again to continue.'),TALK_MAX_MS)
 nextTalkTurn(session)
}
$('talk-stop').onclick=()=>stopConversation()
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopConversation('Conversation stopped when the tab became hidden.')})
for(const id of ['voice-language','voice-echo','voice-stream','voice-endpoint','auto-speak','voice-early-speak']){
 $(id).addEventListener('change',()=>stopConversation('Conversation settings changed. Authorize a new session.'))
}
const liveState=t=>{$('live-media-state').textContent=t}
const voiceState=t=>{$('voice-state').textContent=t}
const stopTracks=s=>s?.getTracks().forEach(t=>t.stop())
function resetCapture(){stopConversation('Capture source changed. Start a new conversation.');$('talk-consent').checked=false;mediaEpoch++;if(chatUsesFrame)cancelChat();if($('turn-mode').value==='vision')$('chat-consent').checked=false;stopTracks(liveStream);liveStream=null;liveFile?.close();liveFile=null;liveKind=null;$('live-video').srcObject=null;$('live-video').hidden=true;$('live-file-preview').hidden=true;$('live-file-preview').width=0;$('live-file-preview').height=0;$('live-file-preview').setAttribute('aria-label','Selected image preview');$('live-file').value='';$('vision-consent').checked=false;visionRequest?.abort();visionRequest=null;$('vision-run').disabled=!liveConfig.vision?.configured;liveState('No camera or screen active.')}
function stopLive(){stopConversation();$('talk-consent').checked=false;latestMediaTrace=null;$('media-trace-output').replaceChildren();resetCapture();cancelVoice();chatRequest?.abort();chatRequest=null;interruptPlayback();turns=[];$('chat-results').replaceChildren();$('vision-result').replaceChildren();$('voice-text').value='';$('vision-consent').checked=false;$('voice-consent').checked=false;$('chat-consent').checked=false;$('voice-speak').disabled=true;$('turn-mode').value='text';$('auto-speak').checked=false;$('voice-early-speak').checked=false;$('voice-direct-turn').checked=false;updateChatButton()}
async function localApi(path,body,signal){const r=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal});const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data}
const replyStreaming=()=>liveConfig.replyStreaming?.configured===true
const voiceConfigured=()=>!!($('voice-stream').checked?liveConfig.streamingSpeech?.configured:liveConfig.speech?.configured)
$('voice-stream').onchange=()=>{cancelVoice();$('voice-consent').checked=false;voiceState('Select and authorize a new microphone turn.')}
async function loadLive(){liveConfig=await api('live/status');$('voice-early-speak').disabled=!replyStreaming();if(!replyStreaming())$('voice-early-speak').checked=false;else $('voice-endpoint').checked=true;$('voice-stream').disabled=!liveConfig.streamingSpeech?.configured;if($('voice-stream').disabled)$('voice-stream').checked=false;$('vision-provider').textContent=liveConfig.vision.configured?liveConfig.vision.model:'Vision not configured';$('voice-provider').textContent=liveConfig.speech.configured?liveConfig.speech.model:'Speech service not configured';$('vision-run').disabled=!liveConfig.vision.configured;$('voice-start').disabled=!liveConfig.speech.configured;updateChatButton()}
async function startCapture(kind){
 resetCapture();const epoch=mediaEpoch;liveState('Requesting '+kind+' permission…')
 try{const stream=kind==='camera'?await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480}},audio:false}):await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
 if(epoch!==mediaEpoch||selectedCenter[2]!=='live'){stopTracks(stream);return}liveStream=stream;liveKind=kind;$('live-video').srcObject=stream;$('live-video').hidden=false;await $('live-video').play();liveState(kind==='camera'?'Camera preview active; nothing transmitted.':'Screen preview active; nothing transmitted.');stream.getVideoTracks()[0].addEventListener('ended',()=>{if(liveStream===stream)resetCapture()},{once:true})
 }catch(e){if(epoch===mediaEpoch){resetCapture();liveState('Capture unavailable: '+e.message)}}
}
$('live-camera').onclick=()=>startCapture('camera')
$('live-screen').onclick=()=>startCapture('screen')
$('live-stop').onclick=resetCapture
$('live-file').onchange=async e=>{const f=e.target.files[0];resetCapture();if(!f)return;const epoch=mediaEpoch;try{if(f.size>8_000_000||!['image/png','image/jpeg'].includes(f.type))throw Error('Choose JPEG or PNG under 8 MB.');const bitmap=await createImageBitmap(f);if(epoch!==mediaEpoch){bitmap.close();return}liveFile=bitmap;liveKind='file';const c=$('live-file-preview'),scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height));c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);c.hidden=false;liveState('Image selected. No media transmitted.')}catch(err){liveState(err.message)}}
const base64=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(blob)})
$('vision-cancel').onclick=()=>{visionRequest?.abort();visionRequest=null;$('vision-run').disabled=!liveConfig.vision?.configured;liveState('Analysis cancelled; capture preview remains local.')}
$('vision-run').onclick=async()=>{
 if(visionRequest||liveTalk.active)return
 if(!$('vision-consent').checked||!liveKind){liveState('Select a source and explicitly authorize this frame.');return}
 const epoch=mediaEpoch,controller=new AbortController();visionRequest=controller;$('vision-consent').checked=false;$('vision-run').disabled=true;liveState('Analyzing captured frame…')
 try{const frame=await currentFrame(controller.signal);if(epoch!==mediaEpoch||controller.signal.aborted)return;const r=await localApi('live/vision',{confirm:true,...frame,prompt:$('vision-prompt').value},controller.signal);if(epoch!==mediaEpoch||visionRequest!==controller||r.frameId!==frame.frameId)return;latestMediaTrace=r.traceId??null;const out=$('vision-result');out.replaceChildren(els('h3','Analysis of captured frame'),els('p',r.text),els('p','Captured '+time(r.capturedAt)+' · '+r.source));detail(out,[['Model',r.model],['Latency (ms)',r.latencyMs],['Dimensions',r.width+' × '+r.height],['Frame receipt',r.frameDigest.slice(0,12)]]);out.append(button('Export frame receipt',()=>download(r,'titan-vision-receipt.json')));liveState('Analysis complete. Result refers to the captured frame, not the moving preview.')}catch(e){if(!controller.signal.aborted)liveState(e.message)}finally{if(visionRequest===controller){visionRequest=null;$('vision-run').disabled=!liveConfig.vision?.configured}}
}
let localPlayback=null,localPlaybackUrl=null,localPlaybackRequest=null
function interruptPlayback(){playbackEpoch++;localPlaybackRequest?.abort();localPlaybackRequest=null;if(localPlayback){localPlayback.pause();localPlayback.removeAttribute('src');localPlayback=null}if(localPlaybackUrl){URL.revokeObjectURL(localPlaybackUrl);localPlaybackUrl=null}window.speechSynthesis?.cancel();$('voice-interrupt').disabled=true;$('voice-synthesis-status').textContent='Playback stopped.'}
$('voice-interrupt').onclick=()=>{if(liveTalk.active)stopConversation();else interruptPlayback()}
function releaseVoice(session){if(!session)return;clearTimeout(session.timer);session.processor?.disconnect();session.source?.disconnect();session.gain?.disconnect();stopTracks(session.stream);session.context?.close().catch(()=>{})}
function cancelVoice(internal=false){if(!internal&&liveTalk.active){stopConversation();return}voiceRequest?.abort();voiceRequest=null;const session=voiceSession;voiceSession=null;if(session){session.controller?.abort();releaseVoice(session);if(session.streamId)localApi('live/stream/cancel',{id:session.streamId}).catch(()=>{})}if(activeStreamingId){localApi('live/stream/cancel',{id:activeStreamingId}).catch(()=>{});activeStreamingId=null}$('voice-partial').textContent='';$('voice-start').disabled=!voiceConfigured();$('voice-stop').disabled=true;interruptPlayback();$('voice-device-status').textContent='Microphone not active.';voiceState('Microphone off.')}
function wavFrom(samples,rate){
 const len=Math.min(240000,Math.floor(samples.length*16000/rate));const b=new ArrayBuffer(44+len*2),v=new DataView(b),write=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))}
 write(0,'RIFF');v.setUint32(4,b.byteLength-8,true);write(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);write(36,'data');v.setUint32(40,len*2,true)
 for(let i=0;i<len;i++){const start=Math.floor(i*rate/16000),end=Math.min(samples.length,Math.max(start+1,Math.floor((i+1)*rate/16000)));let sum=0;for(let j=start;j<end;j++)sum+=samples[j];v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sum/(end-start)))*32767),true)}return new Blob([b],{type:'audio/wav'})
}
$('voice-start').onclick=()=>{if(!liveTalk.active)startVoice()}
async function startVoice(talk=null){
 if(talk&&(!liveTalk.valid(talk,talkContext())||talk.phase!=='listening')){stopConversation();return}
 if(voiceSession||voiceRequest||!(talk?liveConfig.speech?.configured:voiceConfigured())){if(talk)stopConversation('Local microphone service unavailable.');return}
 if(!talk&&!$('voice-consent').checked){voiceState('Authorize this microphone turn first.');return}
 $('voice-consent').checked=false;if(chatRequest)cancelChat();interruptPlayback();const mode=$('turn-mode').value,direct=!!talk||$('voice-direct-turn').checked
 if(direct&&(mode==='vision'?!liveKind||!liveConfig.vision?.configured:!liveConfig.text?.configured)){if(talk)stopConversation('Conversation source unavailable.');voiceState('Select a configured conversation model and source before direct send.');$('voice-direct-turn').checked=false;return}
 $('voice-direct-turn').checked=false
 const session={samples:[],count:0,direct,mode,talk,epoch:mediaEpoch,streaming:!talk&&$('voice-stream').checked,controller:new AbortController(),pending:Promise.resolve(),sent:0,sequence:0,endpoint:talk||$('voice-endpoint').checked?new VoiceEndpoint():null};voiceSession=session;$('voice-start').disabled=true;voiceState('Requesting microphone permission…')
 try{const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:$('voice-echo').checked,noiseSuppression:true,channelCount:1},video:false});if(voiceSession!==session){stopTracks(stream);return}session.stream=stream
 if(session.streaming){
  const r=await localApi('live/stream/start',{confirm:true,language:'auto'},session.controller.signal)
  if(voiceSession!==session){localApi('live/stream/cancel',{id:r.id}).catch(()=>{});return}
  session.streamId=r.id;activeStreamingId=r.id
 }
 const track=stream.getAudioTracks()[0],echo=track.getSettings().echoCancellation
 $('voice-device-status').textContent='Microphone active · echo cancellation: '+(typeof echo==='boolean'?(echo?'enabled':'disabled'):'not reported by browser')
 track.addEventListener('ended',()=>{if(voiceSession===session){cancelVoice();voiceState('Microphone disconnected. Authorize a new turn to recover.')}},{once:true})
 const context=new AudioContext();session.context=context;await context.resume();if(voiceSession!==session){context.close().catch(()=>{});return}
 session.source=context.createMediaStreamSource(stream);session.processor=context.createScriptProcessor(4096,1,1);session.gain=context.createGain();session.gain.gain.value=0;session.source.connect(session.processor);session.processor.connect(session.gain);session.gain.connect(context.destination)
 session.processor.onaudioprocess=e=>{if(voiceSession!==session)return;const a=e.inputBuffer.getChannelData(0),remaining=Math.max(0,Math.floor(context.sampleRate*15)-session.count),chunk=a.slice(0,remaining);session.samples.push(chunk);session.count+=chunk.length;if(session.streaming&&session.count-session.sent>=context.sampleRate*.7)queueStreamChunk(session);if(session.endpoint&&chunk.length){const state=session.endpoint.push(chunk,context.sampleRate);if(state.ended){finishVoice(state.reason);return}}if(remaining<=a.length)finishVoice('duration-limit')}
 session.timer=setTimeout(finishVoice,15000);$('voice-stop').disabled=false;voiceState(session.streaming?'Listening · streaming to local ASR (maximum 15 seconds).':'Listening · recording locally (maximum 15 seconds).')
 }catch(e){if(voiceSession===session){cancelVoice();voiceState('Microphone unavailable: '+e.message)}}
}
function queueStreamChunk(session,flush=false){
 const rate=session.context.sampleRate,length=session.count-session.sent
 if(length<rate*.02||(!flush&&length<rate*.7))return
 if(session.queued>=3){cancelVoice();voiceState('Streaming ASR too slow; audio stopped. Reset and authorize a new turn.');return}
 const flat=new Float32Array(session.count);let at=0;for(const x of session.samples){flat.set(x,at);at+=x.length}
 const n=Math.min(length,Math.floor(rate*.95)),audio=flat.slice(session.sent,session.sent+n);session.sent+=n;session.queued=(session.queued||0)+1
 session.pending=session.pending.then(async()=>{
  if(session.controller.signal.aborted)return
  const wav=await wavFrom(audio,rate).arrayBuffer(),raw=new Blob([wav.slice(44)])
  const r=await localApi('live/stream/chunk',{id:session.streamId,sequence:session.sequence++,audio:await base64(raw)},session.controller.signal)
  if(!session.controller.signal.aborted)$('voice-partial').textContent=r.text?'Partial: '+r.text:'Listening…'
 }).catch(e=>{if(!session.controller.signal.aborted){session.failed=true;cancelVoice();voiceState(e.message)}}).finally(()=>{session.queued--})
}
async function finishVoice(reason='manual'){
 const session=voiceSession;if(!session||!session.context)return
 if(session.talk){
  if(!session.endpoint?.started){stopConversation('No speech detected. Start again when ready.');return}
  if(!talkMove(session.talk,'listening','transcribing'))return
  $('talk-state').textContent='Transcribing locally…'
 }
 if(session.streaming){
  const rate=session.context.sampleRate
  voiceSession=null;releaseVoice(session);$('voice-stop').disabled=true;$('voice-start').disabled=true
  voiceRequest=session.controller;voiceState('Finalizing local streaming transcript…')
  try{
   while(session.count-session.sent>=rate*.02&&!session.controller.signal.aborted){await session.pending;queueStreamChunk(session,true)}
   await session.pending
   if(session.failed||session.controller.signal.aborted)return
   const r=await localApi('live/stream/finish',{id:session.streamId,sequence:session.sequence},session.controller.signal)
   if(voiceRequest!==session.controller)return
   activeStreamingId=null;$('voice-partial').textContent='';$('voice-text').value=r.text
   voiceState('Streaming transcript finalized. Review before sending.')
   if(session.direct&&r.text&&selectedCenter[2]==='live'&&session.mode===$('turn-mode').value&&(session.mode!=='vision'||session.epoch===mediaEpoch)&&r.text.length<=(session.mode==='vision'?1000:3500)&&!$('chat-run').disabled){$('chat-consent').checked=true;$('chat-run').click()}
  }catch(e){if(!session.controller.signal.aborted){cancelVoice();voiceState(e.message)}}finally{if(voiceRequest===session.controller){voiceRequest=null;$('voice-start').disabled=!voiceConfigured();$('voice-device-status').textContent='Microphone not active.'}}
  return
 }
 const rate=session.context.sampleRate,flat=new Float32Array(session.count);let at=0;for(const x of session.samples){flat.set(x,at);at+=x.length}cancelVoice(true);if(flat.length/rate<.2){if(session.talk)stopConversation('Recording too short. Start again.');voiceState('Recording too short. Try again.');return}
 const controller=new AbortController();voiceRequest=controller;$('voice-start').disabled=true;voiceState((reason==='speech-end'?'Speech endpoint detected · ':'')+'Transcribing with local speech service…')
 try{const r=await localApi('live/transcribe',{confirm:true,language:$('voice-language').value,audio:await base64(wavFrom(flat,rate))},controller.signal);if(voiceRequest!==controller)return;latestMediaTrace=r.traceId??null;$('voice-text').value=r.text;voiceState((reason==='speech-end'?'Speech endpoint detected · ':'')+'Transcript ready · '+fmt(r.latencyMs)+' ms. Review before sending.')
 if(session.talk){
  if(typeof r.text!=='string'||!r.text.trim()||r.text.length>(session.mode==='vision'?1000:3500)||$('chat-run').disabled){stopConversation('No usable transcript or model unavailable. Start again.');return}
  if(!talkMove(session.talk,'transcribing','thinking'))return
  $('chat-consent').checked=true;sendChatTurn(session.talk)
 }else if(session.direct&&selectedCenter[2]==='live'&&session.mode===$('turn-mode').value&&(session.mode!=='vision'||session.epoch===mediaEpoch)&&r.text.length<= (session.mode==='vision'?1000:3500)&&!$('chat-run').disabled){
  $('chat-consent').checked=true;$('chat-run').click()
 }}catch(e){if(!controller.signal.aborted){if(session.talk)stopConversation('Transcription failed. Start again.');voiceState(e.message)}}finally{if(voiceRequest===controller){voiceRequest=null;$('voice-start').disabled=!voiceConfigured()}}
}
$('voice-stop').onclick=()=>finishVoice()
$('voice-recover').onclick=()=>{cancelVoice();cancelChat();$('voice-consent').checked=false;$('chat-consent').checked=false;$('voice-direct-turn').checked=false;voiceState('Audio session reset. Authorize a new turn; conversation retained.')}
$('voice-cancel').onclick=()=>{cancelVoice();cancelChat()}
function updateChatButton(){
 const vision=$('turn-mode').value==='vision'
 $('chat-run').disabled=!!chatRequest||!(vision?liveConfig.vision?.configured:liveConfig.text?.configured)
 $('chat-run').textContent=vision?'Ask about current view':'Send turn'
 $('voice-text').maxLength=vision?1000:3500
}
function cancelChat(internal=false){if(!internal&&liveTalk.active){stopConversation();return}chatRequest?.abort();chatRequest=null;chatUsesFrame=false;clearPendingReply();updateChatButton();interruptPlayback()}
$('turn-mode').onchange=()=>{cancelChat();$('talk-consent').checked=false;$('chat-consent').checked=false;updateChatButton()}
let pendingReply=null
function clearPendingReply(){pendingReply?.remove();pendingReply=null}
function renderTurns(){clearPendingReply();const t=$('chat-results');t.replaceChildren();for(const turn of turns){const e=els('article');e.append(els('strong','You'),els('p',turn.prompt),els('strong',turn.model),els('p',turn.text),els('small',fmt(turn.latencyMs)+' ms'+(turn.streamed?' · First text '+fmt(turn.phasesMs?.firstChunkMs)+' ms':'')));if(turn.doneReason==='length')e.append(els('small','Output reached the response limit. Ask a follow-up for more detail.'));if(turn.frameDigest){e.append(els('small','Visual turn · '+turn.source+' · '+time(turn.capturedAt)+' · '+turn.frameDigest.slice(0,12)),button('Export frame receipt',()=>download(turn,'titan-conversation-frame.json')))}t.append(e)}$('voice-speak').disabled=!turns.length}
async function currentFrame(signal){
 const epoch=mediaEpoch,source=liveKind,src=liveFile||$('live-video')
 if(!source)throw Error('Start camera, share screen or select an image first.')
 if(replyStreaming()&&source!=='file'){
  const track=liveStream?.getVideoTracks()[0]
  if(!track||track.readyState!=='live'||!track.enabled||track.muted)throw Error('Camera or screen track is not active.')
  await waitForFreshFrame(src,signal)
 }
 if(signal.aborted||epoch!==mediaEpoch)throw Error('Capture cancelled.')
 const w=liveFile?.width||src.videoWidth,h=liveFile?.height||src.videoHeight
 if(!w||!h)throw Error('No current frame available yet.')
 const c=document.createElement('canvas'),scale=Math.min(1,640/Math.max(w,h));c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(src,0,0,c.width,c.height)
 if(replyStreaming()&&source==='camera'){
  if(frameTooDark(ctx.getImageData(0,0,c.width,c.height).data))throw Error('Camera frame is nearly black. Check lighting or camera selection.')
 }
 const capturedAt=Date.now(),frameId=crypto.randomUUID(),blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.8))
 if(!blob)throw Error('Frame encoding failed')
 if(signal.aborted||epoch!==mediaEpoch)throw Error('Capture cancelled.')
 const image=await base64(blob)
 if(signal.aborted||epoch!==mediaEpoch)throw Error('Capture cancelled.')
 if(replyStreaming()&&source!=='file'){
  const still=$('live-file-preview');still.width=c.width;still.height=c.height;still.getContext('2d').drawImage(c,0,0);still.setAttribute('aria-label','Captured still for this authorized turn');still.hidden=false
  liveState('Captured still shown below live preview. This turn uses only that frame.')
 }
 return {source,capturedAt,frameId,image}
}
function earlyVoice(){
 if(!$('auto-speak').checked||!$('voice-early-speak').checked)return null
 const language=$('voice-language').value,voices=(window.speechSynthesis?.getVoices()||[]).filter(v=>v.localService)
 const voice=voices.find(v=>language!=='auto'&&v.lang.toLowerCase().startsWith(language))||(language==='auto'?voices[0]:null)
 if(!voice)return null
 const epoch=playbackEpoch
 let pending=0,finished=false,spokenChars=0
 const queue=sentenceQueue(sentence=>{
  if(epoch!==playbackEpoch||spokenChars+sentence.length>4000)return;spokenChars+=sentence.length
  const utterance=new SpeechSynthesisUtterance(sentence);utterance.voice=voice;utterance.lang=voice.lang
  pending++;$('voice-interrupt').disabled=false
  utterance.onstart=()=>{if(epoch===playbackEpoch)$('voice-synthesis-status').textContent='Local voice: '+voice.name+' · provisional streamed reply'}
  let settled=false;const ended=()=>{if(settled||epoch!==playbackEpoch)return;settled=true;pending--;if(finished&&!pending){$('voice-interrupt').disabled=true;$('voice-synthesis-status').textContent='Playback complete.'}}
  utterance.onend=ended;utterance.onerror=ended;window.speechSynthesis.speak(utterance)
 })
 return {push:delta=>{if(epoch===playbackEpoch)queue.push(delta)},finish(){if(epoch!==playbackEpoch)return;finished=true;queue.finish();if(!pending)$('voice-interrupt').disabled=true}}
}
async function liveReply(path,body,controller,question){
 if(!replyStreaming())return localApi(path,body,controller.signal)
 const speech=liveTalk.active?null:earlyVoice()
 const article=els('article');const progress=els('p','Waiting for first text…')
 article.append(els('strong','You'),els('p',question),els('strong','Streaming · provisional'),progress)
 pendingReply=article;$('chat-results').append(article)
 try{
  const response=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({...body,stream:true}),signal:controller.signal})
  const result=await readReplyEvents(response,{signal:controller.signal,onDelta:(delta,text)=>{
   if(chatRequest!==controller||controller.signal.aborted)return
   progress.textContent=text;speech?.push(delta)
  }})
  if(chatRequest!==controller||controller.signal.aborted)throw Error('Reply cancelled.')
  speech?.finish()
  return {...result,earlySpeech:!!speech}
 }catch(e){if(chatRequest===controller)interruptPlayback();throw e}
 finally{if(pendingReply===article){clearPendingReply()}}
}

async function speakLatest(talk=null){
 if(!turns.length)return
 if(talk&&(!liveTalk.valid(talk,talkContext())||talk.phase!=='speaking')){if(liveTalk.active===talk)stopConversation();return}
 const language=$('voice-language').value,voices=(window.speechSynthesis?.getVoices()||[]).filter(v=>v.localService),voice=voices.find(v=>language!=='auto'&&v.lang.toLowerCase().startsWith(language))||(language==='auto'?voices[0]:null)
 if(!voice){
  if(!liveConfig.tts?.configured){if(talk)stopConversation('No local voice available. Text reply retained.');$('voice-synthesis-status').textContent='No matching local device voice available; no remote voice used.';return}
  interruptPlayback();const epoch=playbackEpoch,controller=new AbortController();localPlaybackRequest=controller;$('voice-interrupt').disabled=false;$('voice-synthesis-status').textContent='Synthesizing locally…'
  try{
   const r=await localApi('live/synthesize',{confirm:true,text:turns.at(-1).text.slice(0,500),language},controller.signal)
   if(epoch!==playbackEpoch)return
   const bytes=Uint8Array.from(atob(r.audio),c=>c.charCodeAt(0));localPlaybackUrl=URL.createObjectURL(new Blob([bytes],{type:r.mime}));const a=new Audio(localPlaybackUrl);localPlayback=a
   a.onplaying=()=>{if(epoch===playbackEpoch){voiceState('Speaking with local synthesis…');$('voice-synthesis-status').textContent='Local eSpeak NG voice playing.'}}
   a.onended=()=>{if(epoch===playbackEpoch){interruptPlayback();voiceState('Playback complete.');talkPlaybackDone(talk)}}
   a.onerror=()=>{if(epoch===playbackEpoch&&talk)stopConversation('Local playback failed. Start again.')}
   await a.play()
  }catch(e){if(epoch===playbackEpoch){if(talk)stopConversation('Local playback unavailable.');interruptPlayback();voiceState('Local playback unavailable: '+e.message)}}finally{if(localPlaybackRequest===controller)localPlaybackRequest=null}
  return
 }
 interruptPlayback();const epoch=playbackEpoch;const u=new SpeechSynthesisUtterance(turns.at(-1).text);u.voice=voice;u.lang=voice.lang
 u.onstart=()=>{if(epoch===playbackEpoch){$('voice-interrupt').disabled=false;voiceState('Speaking with a local device voice…')}};u.onend=()=>{if(epoch===playbackEpoch){$('voice-interrupt').disabled=true;voiceState('Playback complete.');talkPlaybackDone(talk)}};u.onerror=()=>{if(epoch===playbackEpoch){if(talk)stopConversation('Local voice stopped or unavailable.');$('voice-interrupt').disabled=true;voiceState('Local voice stopped or unavailable.')}}
 speechSynthesis.speak(u);$('voice-interrupt').disabled=false;$('voice-synthesis-status').textContent='Local voice: '+voice.name
}
$('chat-run').onclick=()=>{if(!liveTalk.active)sendChatTurn()}
async function sendChatTurn(talk=null){
 if(talk&&(!liveTalk.valid(talk,talkContext())||talk.phase!=='thinking')){if(liveTalk.active===talk)stopConversation();return}
 if(chatRequest){if(talk)stopConversation('Another response is pending.');return}
 const question=$('voice-text').value.trim(),visual=$('turn-mode').value==='vision'
 if(!question||!$('chat-consent').checked){if(talk)stopConversation();voiceState('Enter a turn and explicitly authorize local inference.');return}
 if(question.length>(visual?1000:3500)){if(talk)stopConversation();voiceState('Question exceeds the selected model input limit.');return}
 if(visual&&!liveKind){if(talk)stopConversation();voiceState('Select a camera, screen or image first.');return}
 if(visual&&visionRequest){if(talk)stopConversation();voiceState('Wait for the current visual analysis or cancel it.');return}
 $('chat-consent').checked=false;interruptPlayback()
 if(talk)$('talk-state').textContent='Thinking locally…'
 const controller=new AbortController();chatRequest=controller;chatUsesFrame=visual;updateChatButton();voiceState(visual?'Analyzing the current frame…':'Processing with local text model…')
 try{
  let r
  if(visual){
   const frame=await currentFrame(controller.signal)
   if(talk&&!liveTalk.valid(talk,talkContext())){if(liveTalk.active===talk)stopConversation();return}
   r=await liveReply('live/vision',{confirm:true,...frame,prompt:talk?naturalLivePrompt(question,{visual:true,history:turns}):question,maxTokens:talk?96:replyStreaming()?128:256},controller,question)
   if(r.frameId!==frame.frameId)throw Error('Frame receipt mismatch.')
  }else{
   const context=conversationPrompt(question,turns),prompt=talk?naturalLivePrompt(question,{textContext:context}):context
   r=await liveReply('live/chat',{confirm:true,prompt,maxTokens:talk?128:replyStreaming()?192:256},controller,question)
  }
  if(chatRequest!==controller||controller.signal.aborted)return
  if(r.traceId)latestMediaTrace=r.traceId;turns.push({prompt:question,...r});turns=turns.slice(-20);renderTurns();$('voice-text').value='';voiceState(visual?'Visual response ready. Refers to one captured frame.':'Response ready. Speak or start another turn.')
  if(talk){if(talkMove(talk,'thinking','speaking')){$('talk-state').textContent='Speaking locally · microphone off';await speakLatest(talk)}}else if($('auto-speak').checked&&!r.earlySpeech)speakLatest()
 }catch(e){if(!controller.signal.aborted){if(talk)stopConversation('Local response failed. Start again.');voiceState(e.message)}}
 finally{if(chatRequest===controller){chatRequest=null;chatUsesFrame=false;updateChatButton()}}
}
$('voice-speak').onclick=()=>{if(!liveTalk.active)speakLatest()}
$('voice-clear').onclick=()=>{cancelVoice();cancelChat();turns=[];renderTurns();$('voice-text').value='';$('chat-consent').checked=false;voiceState('Conversation cleared. No pending response.')}
window.addEventListener('pagehide',stopLive)

let nomicConfig={}
async function loadNomic(){const [list,c]=await Promise.all([api('nomic/indexes'),api('live/status')]);nomicConfig=c;const old=$('nomic-index').value,oldParent=$('nomic-parent').value;$('nomic-index').replaceChildren();$('nomic-parent').replaceChildren(new Option('New index',''));for(const i of list){const name='v'+i.revision+' · '+i.model+' · '+i.chunkCount+' chunks';$('nomic-index').append(new Option(name,i.id));$('nomic-parent').append(new Option(name,i.id))}if(list.some(i=>i.id===old))$('nomic-index').value=old;if(list.some(i=>i.id===oldParent))$('nomic-parent').value=oldParent;$('nomic-provider').textContent=c.embedding.configured?c.embedding.model:'Embedding model not configured';$('nomic-build').disabled=!c.embedding.configured||user.role!=='manager';$('nomic-search').disabled=!c.embedding.configured||!list.length;$('nomic-answer').disabled=!c.embedding.configured||!c.text.configured||!list.length}
$('nomic-refresh').onclick=action(loadNomic)
$('nomic-build').onclick=action(async()=>{if(!$('nomic-index-consent').checked)throw Error('Authorize local document embedding first.');$('nomic-index-consent').checked=false;const r=await api('nomic/indexes',{confirm:true,previous:$('nomic-parent').value||undefined}),e=$('nomic-build-result');e.replaceChildren(els('h3','Index committed'));detail(e,[['Dimensions',r.dimensions],['New chunks',r.embeddedChunks],['Reused chunks',r.reusedChunks],['Latency (ms)',r.latencyMs]]);await loadNomic();$('nomic-index').value=r.id})
async function runNomic(answer){
 if(!$('nomic-search-consent').checked)throw Error('Authorize local query first.');$('nomic-search-consent').checked=false
 const r=await api('nomic/'+(answer?'answer':'search'),{confirm:true,indexId:$('nomic-index').value,query:$('nomic-query').value,topK:+$('nomic-top').value,depth:+$('nomic-depth').value}),e=$('nomic-results');e.replaceChildren(els('h3',answer?'Grounded model response':'Ranked evidence'))
 if(answer){e.append(els('p',r.answer),els('p',r.citationStatus));for(const d of r.citations){record(e,d.ref+' · '+d.title,d.digest.slice(0,12));e.append(els('p',d.quote))}}
 else{for(const d of r.results){record(e,d.title,'Cosine '+fmt(d.similarity)+' · Lexical '+fmt(d.lexical));e.append(els('p',d.excerpt),els('small',d.source+' · '+d.digest.slice(0,12)),button('Verify excerpt',async()=>{const v=await api('knowledge/verify-chunk',{documentId:d.id,documentDigest:d.digest,offset:d.offset,length:d.excerpt.length,chunkDigest:d.chunkDigest});e.append(els('p',v.verified?'Verified excerpt · '+(v.current?'current':'historical'):'Excerpt mismatch'))}))}for(const d of r.related){record(e,d.title,d.depth+' graph hops');e.append(els('p',d.excerpt))}}
 e.append(button('Export evidence receipt',()=>download(r,'titan-nomic-evidence.json')),button('Technical details',()=>technical(r)))
}
$('nomic-search').onclick=action(()=>runNomic(false))
$('nomic-answer').onclick=action(()=>runNomic(true))

async function loadOperations(){
 const t=$('operations-output'),r=await api('operations?minutes='+encodeURIComponent($('ops-window').value)+'&target='+encodeURIComponent($('ops-target').value)),i=r.inference,j=r.jobs
 t.replaceChildren();detail(t,[['Inference calls',i.calls],['Successful calls',i.succeeded],['Failed calls',i.failed],['Inference error rate',pct(i.errorRate)],['SLO target',i.slo.targetSuccessPercent+'%'],['Remaining error budget',i.slo.remainingFailureBudget],['Completed jobs',j.completed],['Mean job completion (ms)',j.meanCompletionMs],['Completed missions',j.completedMissions],['Review required',pct(j.reviewRequiredRate)]]);t.append(els('h3','Measured latency histogram'));outputTable(t,'Request latency',i.latencyHistogram);t.append(els('h3','Dependency status'));for(const [k,v]of Object.entries(r.dependencies))record(t,k,v)
 if(r.host){t.append(els('h3','Host and process snapshot'));detail(t,[['Architecture',r.host.architecture],['Available CPU threads',r.host.availableParallelism],['Total RAM (MiB)',fmt(r.host.totalMemoryBytes/1048576)],['Free RAM (MiB)',fmt(r.host.freeMemoryBytes/1048576)],['Process RSS (MiB)',fmt(r.host.processRssBytes/1048576)],['Process uptime (seconds)',r.host.processUptimeSeconds]]);t.append(els('p',r.host.scope))}
 t.append(els('p',r.scope),button('Export metrics receipt',()=>download(r,'titan-operations.json')))
}
$('ops-refresh').onclick=action(loadOperations)

// Enterprise V5: real persisted model evaluations, routing and schedule controls.
let v5Catalog=null,v5Prediction=null
function v5Select(id,items,placeholder){
 const t=$(id),prior=t.value;t.replaceChildren(new Option(placeholder,''))
 for(const [value,label] of items)t.append(new Option(label,value))
 if(items.some(x=>x[0]===prior))t.value=prior
}
function v5Manager(){return user?.role==='manager'}
function v5GovernanceLink(t){t.append(button('Open administrative step-up',()=>navigate(centers.find(c=>c[2]==='access-v5'))))}
function v5EvalResult(r){
 const t=$('v5-evaluation-result');t.replaceChildren(els('h3','Paired evaluation'));
 detail(t,[['Examples',r.rows],['Champion accuracy',pct(r.champion.accuracy)],['Challenger accuracy',pct(r.challenger.accuracy)],['Agreement',pct(r.agreement)],['Champion mean latency',fmt(r.champion.meanLatencyMs)+' ms'],['Challenger mean latency',fmt(r.challenger.meanLatencyMs)+' ms']])
 t.append(els('p',r.scope),button('Evidence receipt',()=>download(r,'titan-paired-evaluation.json')))
 if(v5Manager())t.append(button('Export labeled dataset',async()=>{if(confirm('Export the authorized evaluation examples?'))download(await api('v5/evaluation/export',{id:r.id,confirm:true}),'titan-evaluation-data.json')}))
}
async function loadV5(){
 const [c,m]=await Promise.all([api('v5/catalog'),api('models')]);v5Catalog=c
 const choices=m.filter(x=>x.status==='published').map(x=>[x.id,x.name+' · v'+x.revision])
 v5Select('v5-champion',choices,'Select champion');v5Select('v5-challenger',choices,'Select challenger')
 v5Select('v5-evaluation',c.evaluations.map(x=>[x.id,(m.find(y=>y.id===x.championId)?.name||x.championId)+' vs '+(m.find(y=>y.id===x.challengerId)?.name||x.challengerId)+' · '+time(x.created)]),'Select evaluation')
 v5Select('v5-parent',c.deployments.filter(x=>x.status==='active').map(x=>[x.id,x.name+' · r'+x.revision]),'New deployment')
 v5Select('v5-deployment',c.deployments.map(x=>[x.id,x.name+' · r'+x.revision+' · '+x.status]),'Select deployment')
 const approvals=$('v5-approvals');approvals.replaceChildren()
 if(!c.proposals.length)approvals.append(els('p','No deployment proposals.'))
 if(v5Manager())v5GovernanceLink(approvals)
 for(const p of c.proposals.slice(0,30)){
  const d=record(approvals,p.name,p.canaryPercent+'% challenger · '+(p.shadow?'shadow on':'shadow off'),p.state,undefined)
  if(v5Manager()&&p.state==='pending')for(const decision of ['approve','reject'])d.append(button(decision,async()=>{if(confirm(decision+' this deployment proposal?')){await api('v5/decide',{id:p.id,decision,confirm:true});await loadV5()}}))
 }
 $('v5-rollback').disabled=!v5Manager();$('v5-retire').disabled=!v5Manager();$('v5-retrain').hidden=!v5Manager()
 if($('v5-deployment').value)await loadV5Monitor()
}
$('v5-refresh').onclick=action(loadV5)
$('v5-evaluate').onsubmit=action(async()=>{
 const rows=$('v5-rows').value.trim().split(/\r?\n/).filter(x=>x.trim()).map(line=>{const cells=line.split(',').map(x=>x.trim());if(cells.some(x=>!x))throw Error('Empty CSV field');const nums=cells.map(Number);return {x:nums.slice(0,-1),y:nums.at(-1)}})
 const r=await api('v5/evaluate',{championId:$('v5-champion').value,challengerId:$('v5-challenger').value,source:$('v5-source').value,license:$('v5-license').value,rows,authorized:$('v5-rights').checked,confirm:true});await loadV5();$('v5-evaluation').value=r.id;v5EvalResult(r)
})
$('v5-evaluation').onchange=()=>{const r=v5Catalog?.evaluations.find(x=>x.id===$('v5-evaluation').value);if(r)v5EvalResult(r)}
$('v5-propose').onsubmit=action(async()=>{await api('v5/propose',{name:$('v5-name').value,evaluationId:$('v5-evaluation').value,deploymentId:$('v5-parent').value||null,canaryPercent:Number($('v5-canary').value),shadow:$('v5-shadow').checked,confirm:true});await loadV5()})
async function loadV5Monitor(){
 const id=$('v5-deployment').value,t=$('v5-monitor-output');t.replaceChildren()
 if(!id){t.append(els('p','Select an approved deployment.'));$('v5-policy-output').replaceChildren();$('v5-policy-form').hidden=true;return}
 const r=await api('v5/monitor?id='+encodeURIComponent(id))
 detail(t,[['Revision',r.revision],['Recorded requests',r.requests],['Challenger served',r.challengerServed],['Shadow agreement',pct(r.shadowAgreement)],['Feedback labels',r.feedbackCount],['Feedback accuracy',pct(r.feedbackAccuracy)]])
 outputTable(t,'Prediction monitoring',r.models.map(x=>({Model:x.role,Samples:x.samples,'Positive rate':pct(x.positiveRate),Baseline:pct(x.baseline),Drift:x.drift===null?'Insufficient samples':x.drift?'Detected':'Not detected','Mean latency (ms)':fmt(x.meanLatencyMs)})))
 if(r.timeline.length)outputTable(t,'Recent execution timeline',r.timeline.map(x=>({Time:time(x.time),Model:x.modelId.slice(0,8),'Latency (ms)':fmt(x.latencyMs)})))
 t.append(els('p',r.scope),button('Export measurement receipt',()=>download(r,'titan-deployment-measurements.json')))
 const status=await api('v5/policy?id='+encodeURIComponent(id)),policy=status.policy,out=$('v5-policy-output')
 out.replaceChildren()
 $('v5-policy-form').hidden=!v5Manager()
 $('v5-policy-form').dataset.revision=String(status.deploymentRevision)
 $('v5-policy-cancel').disabled=policy?.state!=='armed'
 if(policy){detail(out,[['Policy state',policy.state],['Revision',policy.revision],['Encrypted samples retained',policy.sampleCount],['Trigger',policy.reason||'Not triggered'],['Champion routing',policy.rollback?'Applied':'Not applied'],['Training job',policy.queued?.jobId||'None']]);if(policy.measurement)out.append(els('pre',JSON.stringify(policy.measurement,null,2)))}else out.append(els('p','No policy armed.'))

}
$('v5-monitor').onclick=action(loadV5Monitor)
$('v5-deployment').onchange=action(async()=>{v5Prediction=null;$('v5-feedback').hidden=true;$('v5-prediction').replaceChildren();await loadV5Monitor()})
for(const op of ['rollback','retire'])$('v5-'+op).onclick=action(async()=>{const d=v5Catalog?.deployments.find(x=>x.id===$('v5-deployment').value);if(!d)throw Error('Select a deployment');if(confirm(op+' revision '+d.revision+'?')){await api('v5/deployment/change',{id:d.id,action:op,expectedRevision:d.revision,confirm:true});await loadV5()}})
$('v5-infer').onsubmit=action(async()=>{
 const features=$('v5-features').value.split(',').map(x=>{if(!x.trim())throw Error('Empty feature');return Number(x)})
 const r=await api('v5/predict',{id:$('v5-deployment').value,requestId:crypto.randomUUID(),features});v5Prediction=r.id;const t=$('v5-prediction');t.replaceChildren();detail(t,[['Predicted label',r.result.class],['Probability',pct(r.result.probability)],['Model',r.modelId.slice(0,8)],['Actual latency',fmt(r.result.latencyMs)+' ms'],['Shadow agreement',r.shadow?r.shadow.agrees?'Yes':'No':'Not executed']]);$('v5-feedback').hidden=false;await loadV5Monitor()
})
$('v5-feedback').onsubmit=action(async()=>{if(!v5Prediction)throw Error('Run inference first');await api('v5/feedback',{requestId:v5Prediction,label:Number($('v5-label').value),confirm:true});$('v5-feedback').hidden=true;await loadV5Monitor()})
$('v5-retrain').onsubmit=action(async()=>{if(!confirm('Queue authorized local training?'))return;const q=await api('v5/retrain',{id:$('v5-deployment').value,name:$('v5-retrain-name').value,input:JSON.parse($('v5-retrain-config').value),confirm:true});navigate(centers.find(c=>c[2]==='training'));await openJob(q.jobId)})
$('v5-policy-form').onsubmit=action(async()=>{
 const id=$('v5-deployment').value,config=$('v5-policy-training').value.trim()
 const training=config?{name:'Policy retraining',input:JSON.parse(config),authorized:$('v5-policy-training-consent').checked}:undefined
 if(!confirm('Authorize this one-shot automation for the selected deployment revision?'))return
 await api('v5/policy',{id,action:'arm',expectedRevision:Number($('v5-policy-form').dataset.revision),minSamples:Number($('v5-policy-samples').value),minLabels:Number($('v5-policy-labels').value),maxKS:Number($('v5-policy-ks').value),minAccuracy:Number($('v5-policy-accuracy').value),autoRollback:$('v5-policy-rollback').checked,retainEncryptedFeatures:$('v5-policy-features').checked,training,confirm:true})
 $('v5-policy-training').value='';$('v5-policy-features').checked=false;$('v5-policy-training-consent').checked=false;await loadV5Monitor()
})
$('v5-policy-cancel').onclick=action(async()=>{
 if(!confirm('Cancel this policy and clear its retained feature samples?'))return
 await api('v5/policy',{id:$('v5-deployment').value,expectedRevision:Number($('v5-policy-form').dataset.revision),action:'cancel',confirm:true});await loadV5Monitor()
})
async function loadSchedules(){
 const [c,agents]=await Promise.all([api('v5/catalog'),api('agents')]);v5Select('v5-agent',agents.definitions.filter(a=>a.status==='published').map(a=>[a.id,a.name+' · v'+a.revision]),'Select workflow')
 const t=$('v5-schedules');t.replaceChildren();$('v5-schedule').hidden=!v5Manager();if(v5Manager())v5GovernanceLink(t)
 if(!c.schedules.length)t.append(els('p','No recurring schedules.'))
 for(const s of c.schedules){const row=record(t,agents.definitions.find(a=>a.id===s.definitionId)?.name||s.definitionId,s.runs+'/'+s.maxRuns+' runs · '+(s.status==='active'?time(s.nextAt):s.lastError||'No pending dispatch'),s.status,undefined)
 if(v5Manager()&&['active','paused'].includes(s.status))for(const a of [s.status==='active'?'pause':'resume','cancel'])row.append(button(a,async()=>{if(confirm(a+' future occurrences?')){await api('v5/schedule/change',{id:s.id,action:a,confirm:true});await loadSchedules()}}))
 if(s.lastRun)row.append(button('Last run receipt',async()=>download(await api('agent-runs/'+s.lastRun),'titan-agent-run.json')))
 }
}
$('v5-schedule-refresh').onclick=action(loadSchedules)
$('v5-schedule').onsubmit=action(async()=>{await api('v5/schedule',{definitionId:$('v5-agent').value,intervalMinutes:Number($('v5-interval').value),maxRuns:Number($('v5-runs').value),input:JSON.parse($('v5-agent-input').value),confirm:true});await loadSchedules()})
async function loadAccess(){
 const [sessions,step]=await Promise.all([api('v5/sessions'),api('v5/stepup')]);$('v5-step').hidden=!v5Manager();$('v5-step-state').textContent=step.active?'Step-up active for this session':'No current step-up';const t=$('v5-sessions');t.replaceChildren()
 for(const s of sessions){const d=record(t,s.current?'Current session':'Session '+s.id.slice(0,8),'Expires '+time(s.expires),undefined,undefined);if(!s.current)d.append(button('Revoke',async()=>{if(confirm('Revoke this session?')){await api('v5/sessions/revoke',{id:s.id,confirm:true});await loadAccess()}}))}
 await loadPasskeys()
}
async function loadPasskeys(){
 const t=$('v5-passkeys'),status=$('v5-passkey-status');t.replaceChildren()
 let r={configured:false}
 if(v5Manager())r=await api('v5/passkeys')
 const supported=!!(window.PublicKeyCredential?.parseCreationOptionsFromJSON&&window.PublicKeyCredential?.parseRequestOptionsFromJSON&&location.origin===r.origin)
 $('v5-passkey-register').disabled=!r.configured||!supported
 $('v5-passkey-authenticate').disabled=!r.configured||!supported||!r.credentials?.length
 status.textContent=r.configured?(supported?'Local passkeys available.':'Open the configured localhost origin with a compatible browser.'):'Local passkeys not configured.'
 for(const c of r.credentials??[]){const row=record(t,'Passkey '+c.id.slice(0,8),c.deviceType||'Authenticator','Enrolled',undefined);row.append(button('Revoke',async()=>{if(confirm('Revoke this passkey?')){await api('v5/passkeys/revoke',{id:c.id,confirm:true});await loadAccess()}}))}
}
for(const kind of ['register','authenticate'])$('v5-passkey-'+kind).onclick=action(async()=>{
 const options=await api('v5/passkeys/'+kind+'/options',{confirm:true})
 const result=kind==='register'?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)}):await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)})
 if(!result||typeof result.toJSON!=='function')throw Error('Passkey response unavailable')
 const r=await api('v5/passkeys/'+kind+'/verify',{confirm:true,response:result.toJSON()});await loadAccess()
 $('v5-passkey-status').textContent=kind==='register'?'Passkey enrolled':'Passkey verified until '+time(r.expires)
})
$('v5-step').onsubmit=action(async()=>{try{const r=await api('v5/stepup',{password:$('v5-password').value,totp:$('v5-totp').value});$('v5-step-state').textContent='Verified until '+time(r.expires)}finally{$('v5-password').value='';$('v5-totp').value=''}})
$('v5-session-refresh').onclick=action(loadAccess)
async function loadV5Ops(){
 const r=await api('v5/operations'),t=$('v5-ops-output');t.replaceChildren()
 detail(t,[['Database',r.database],['Backend',r.backend],['Authenticated HTTP responses',r.http.count],['Mean response (ms)',r.http.count?fmt(1000*r.http.sum/r.http.count):'Not measured'],['Worker heartbeats',r.workers.length]])
 if(r.workers.length)outputTable(t,'Actual worker observations',r.workers.map(w=>({Worker:w.id.slice(0,8),Status:w.status,'Last seen':time(w.lastSeen),'Age (s)':fmt(w.ageSeconds)})))
 else t.append(els('p','No worker heartbeat recorded.'))
 t.append(els('p',r.http.scope),button('Export observations',()=>download(r,'titan-v5-observations.json')))
}
$('v5-ops-refresh').onclick=action(loadV5Ops)

// Priority enterprise workflows: persisted data, not simulated counters.
let priorityModels=[]
async function loadPriorityBatches(){
 const [m,r]=await Promise.all([api('models'),api('v5/batches')])
 priorityModels=m.filter(x=>x.status==='published'&&x.digest)
 v5Select('priority-batch-model',priorityModels.map(x=>[x.id,x.name+' · v'+x.revision]),'Select a published model')
 const t=$('priority-batches');t.replaceChildren()
 if(!r.length)empty(t,'No batches queued.')
 for(const b of r){
  const e=record(t,priorityModels.find(x=>x.id===b.modelId)?.name||b.modelId,b.cursor+' / '+b.total+' processed',b.state)
  if(['queued','running','paused'].includes(b.state))e.append(button('Cancel',async()=>{if(confirm('Cancel remaining batch items?')){await api('v5/batch/change',{id:b.id,action:'cancel',confirm:true});await loadPriorityBatches()}}))
  if(b.state==='paused'&&v5Manager())e.append(button('Resume',async()=>{if(confirm('Resume this restored batch?')){await api('v5/batch/change',{id:b.id,action:'resume',confirm:true});await loadPriorityBatches()}}))
  if(b.results.length)e.append(button('Inspect results',()=>{const output=els('div');for(const row of b.results)record(output,'Row '+(row.index+1),row.ok?('Class '+fmt(row.result.class)+' · '+fmt(row.result.latencyMs)+' ms'):row.error,row.ok?'completed':'failed');output.append(button('Export receipt',()=>download(b,'titan-batch.json')));t.append(output)}))
  if(b.reason)e.append(els('small',b.reason))
 }
}
$('priority-batch-refresh').onclick=action(loadPriorityBatches)
$('priority-batch-form').onsubmit=action(async()=>{
 const m=priorityModels.find(x=>x.id===$('priority-batch-model').value)
 if(!m||!$('priority-batch-confirm').checked)throw Error('Choose a published model and authorize the batch.')
 const rows=$('priority-batch-input').value.trim().split(/\r?\n/).map(row=>row.split(',').map(v=>v.trim()===''?NaN:Number(v)))
 if(rows.some(row=>row.some(v=>!Number.isFinite(v))))throw Error('Each feature must be a finite number.')
 await api('v5/batch/create',{requestId:crypto.randomUUID(),modelId:m.id,expectedDigest:m.digest,inputs:rows,confirm:true})
 $('priority-batch-confirm').checked=false;await loadPriorityBatches()
})
$('priority-health').onclick=action(async()=>{
 const id=$('v5-deployment').value;if(!id)throw Error('Select a deployment.')
 const r=await api('v5/deployment-health?id='+encodeURIComponent(id)),t=$('v5-monitor-output')
 const e=els('div');e.append(els('h3',r.ready?'Artifacts ready':'Artifacts not ready'),els('p',r.scope))
 for(const m of r.models)record(e,m.id,m.status,m.artifactValid?'verified':'invalid')
 t.append(e)
})
async function loadPriorityOps(){
 const [c,s,i]=await Promise.all([api('v5/capacity',{maxQueuedPerWorker:Number($('priority-capacity').value)}),api('v5/storage'),api('v5/incidents')])
 const t=$('priority-ops-output');t.replaceChildren();detail(t,[['Queued tasks',c.queued],['Observed workers',c.observedWorkers],['Recommended workers',c.recommendedWorkers],['Encoded tenant storage (bytes)',s.encodedBytes]])
 t.append(els('p',c.action.replaceAll('_',' ')),els('p',c.scope),els('p',s.scope),button('Export operational evidence',()=>download({capacity:c,storage:s},'titan-capacity.json')))
 const out=$('priority-incidents');out.replaceChildren()
 if(!i.length)empty(out,'No incidents recorded.')
 for(const r of i){const e=record(out,'Inference SLO · '+r.target+'%',r.failed+' failed of '+r.calls+' · '+time(r.opened),r.state)
  if(r.state==='open'&&v5Manager())e.append(button('Acknowledge',async()=>{const note=prompt('Incident acknowledgment note (100 characters max)');if(note?.trim()){await api('v5/incident/ack',{id:r.id,note,confirm:true});await loadPriorityOps()}}))
  if(r.note)e.append(els('small',r.note))
 }
}
$('priority-ops-refresh').onclick=action(loadPriorityOps)
$('priority-slo-check').onclick=action(async()=>{
 if(!confirm('Evaluate measured inference and record any SLO breach?'))return
 const r=await api('v5/slo/check',{minutes:Number($('ops-window').value),target:Number($('ops-target').value),confirm:true})
 await loadPriorityOps();$('priority-ops-output').append(els('p',r.breach?'Measured breach recorded.':r.calls?'No breach detected.':'No inference measurements in this window.'))
})

$('mcp-discover').onclick=action(async()=>{
 if(!confirm('Query the configured local peer for approved read-only tools?'))return
 const r=await api('integrations/mcp/discover',{confirm:true}),t=$('mcp-tool-list');t.replaceChildren()
 if(!r.tools.length)empty(t,'No approved tools with supported schemas.')
 for(const tool of r.tools){const e=record(t,tool.name,Object.entries(tool.inputSchema.properties).map(([k,v])=>k+': '+v.type).join(', ')||'No arguments');e.append(button('Select',()=>{$('mcp-form').elements.tool.value=tool.name}))}
})
async function loadExchanges(){
 const r=await api('integrations/a2a/exchanges'),t=$('a2a-exchanges');t.replaceChildren()
 if(!r.length)empty(t,'No recorded exchanges.')
 for(const e of r){const row=record(t,e.agent||'A2A request',e.taskId||time(e.created),e.lastStatus||e.state)
  if(e.taskId&&e.state==='returned')row.append(button('Check task status',async()=>{if(!confirm('Query this authorized task on the configured local peer?'))return;const x=await api('integrations/a2a/status',{id:e.id,confirm:true});$('integration-result').replaceChildren(els('p','Task '+x.result.status.state),button('Inspect receipt',()=>technical(x)));await loadExchanges()}))
 }
}
$('a2a-refresh').onclick=action(loadExchanges)

$('experiment-compare').onsubmit=action(async()=>{
 const r=await api('v5/experiment-compare',{left:$('experiment-left').value,right:$('experiment-right').value}),t=$('experiment-output');t.replaceChildren()
 for(const m of r.rows){const e=els('div');e.append(els('h3',m.name+' · v'+m.revision));detail(e,[['Holdout accuracy',pct(m.accuracy)],['Holdout loss',m.loss],['Parameters',m.parameters],['Training time (ms)',m.elapsedMs]]);t.append(e)}
 t.append(els('p',r.scope),button('Export comparison',()=>download(r,'titan-experiment-comparison.json')))
})
$('compute-profile').onclick=action(async()=>{
 const r=await api('v5/compute-profile'),t=$('compute-output');t.replaceChildren();detail(t,[['CPU probe',r.cpu.available?'Passed':r.cpu.reason],['Machine',r.architecture],['CPU threads',r.logicalCpus],['MPS runtime',r.gpu.mps.available?'Available':r.gpu.mps.reason||'Not available'],['CUDA runtime',r.gpu.cuda.available?'Available':r.gpu.cuda.reason||'Not available']]);t.append(els('p',r.scope),button('Export compatibility receipt',()=>download(r,'titan-compute-profile.json')))
})
$('serving-memory').onclick=action(async()=>{
 const id=$('priority-batch-model').value;if(!id)throw Error('Select a published model.')
 const inputs=$('priority-batch-input').value.trim().split(/\r?\n/).map(row=>row.split(',').map(v=>v.trim()===''?NaN:Number(v)))
 if(inputs.length>8||inputs.some(r=>r.some(v=>!Number.isFinite(v))))throw Error('Enter at most eight numeric feature rows.')
 if(!confirm('Authorize local serving memory probe?'))return
 const r=await api('v5/serving-memory',{id,inputs,confirm:true}),t=$('serving-memory-output');t.replaceChildren();detail(t,[['Successful calls',r.succeeded],['Attempted',r.attempted],['RSS before (MiB)',fmt(r.rssBeforeBytes/1048576)],['Peak sampled RSS (MiB)',fmt(r.peakSampledRssBytes/1048576)],['Elapsed (ms)',r.elapsedMs]]);t.append(els('p',r.scope),button('Export memory receipt',()=>download(r,'titan-serving-memory.json')))
})

$('secret-scan').onsubmit=action(async()=>{
 const r=await api('v5/secret-scan',{text:$('secret-source').value,confirm:$('secret-confirm').checked}),t=$('secret-output');$('secret-source').value='';$('secret-confirm').checked=false;t.replaceChildren();detail(t,[['Lines scanned',r.lines],['Potential matches',r.findings.length]]);for(const f of r.findings)record(t,f.kind,'Line '+f.line);t.append(els('p',r.scope))
})
$('certificate-form').onsubmit=action(async()=>{
 if(!confirm('Inspect the supplied public X.509 certificate?'))return
 const r=await api('v5/certificate-expiry',{pem:$('certificate-pem').value,warningDays:Number($('certificate-warning').value),confirm:true}),t=$('certificate-output');t.replaceChildren();detail(t,[['State',r.state],['Days remaining',r.remainingDays],['Valid from',r.validFrom],['Valid to',r.validTo]]);t.append(els('p',r.scope),button('Export certificate receipt',()=>download(r,'titan-certificate-expiry.json')))
})
$('wer-use-transcript').onclick=()=>{$('wer-observed').value=$('voice-text').value}
$('wer-form').onsubmit=action(async()=>{
 const r=await api('v5/speech-wer',{reference:$('wer-reference').value,hypothesis:$('wer-observed').value,confirm:$('wer-consent').checked}),t=$('wer-output');$('wer-consent').checked=false;t.replaceChildren();detail(t,[['Word error rate',pct(r.wer)],['Reference words',r.referenceWords],['Substitutions',r.substitutions],['Deletions',r.deletions],['Insertions',r.insertions]]);t.append(els('p',r.scope),button('Export speech evaluation',()=>download(r,'titan-wer.json')))
})

let budgetConfig=null,budgetRequest=null
$('compute-fixture').onclick=action(async()=>{budgetConfig=await api('fixture?kind=dense');budgetRequest=null;$('compute-admission-output').replaceChildren(els('p','Synthetic dense configuration loaded.'))})
$('compute-estimate').onclick=action(async()=>{const input=budgetConfig||config;if(!input)throw Error('Load dense configuration or synthetic fixture.');const r=await api('v5/compute-estimate',{input}),t=$('compute-admission-output');t.replaceChildren();detail(t,[['Parameters',r.parameters],['Training visits',r.trainVisits],['Validation visits',r.validationVisits],['Work units',r.workUnits]]);t.append(els('p',r.scope))})
$('compute-submit').onclick=action(async()=>{const input=budgetConfig||config;if(!input)throw Error('Load dense configuration or synthetic fixture.');if(!$('compute-consent').checked)throw Error('Authorize this CPU queue item.');const payload={name:'Budgeted CPU experiment',input,device:'cpu',costCeilingCents:0,maxWorkUnits:Number($('compute-max').value),maxActive:Number($('compute-active').value),confirm:true};const fingerprint=JSON.stringify(payload);if(!budgetRequest||budgetRequest.fingerprint!==fingerprint)budgetRequest={fingerprint,id:crypto.randomUUID()};const r=await api('v5/compute-queue',{...payload,id:budgetRequest.id});budgetRequest=null;$('compute-consent').checked=false;$('compute-admission-output').replaceChildren(els('p','Queued job '+r.jobId),els('p',r.scope));await refresh()})
$('agent-decompose').onclick=action(async()=>{const r=await api('agents/decompose',{scenarios:JSON.parse($('agent-decompose-input').value),confirm:true});$('agent-config').value=JSON.stringify(r.config,null,2);$('agent-name').value='Scenario feasibility comparison';$('agent-delegations-output').replaceChildren(els('p','Draft prepared. Review and publish before execution.'))})
async function loadDelegations(){const rows=await api('agents/delegations'),t=$('agent-delegations-output');t.replaceChildren();if(!rows.length)empty(t,'No delegation requests.');for(const r of rows){const e=record(t,r.id,'Workflow '+r.definitionId,r.state);e.append(button('Inspect input and version',async()=>technical(await api('agents/delegations/detail?id='+encodeURIComponent(r.id)))));if(user.role==='manager'&&r.state==='pending')for(const decision of ['approve','reject'])e.append(button(decision,async()=>{if(!confirm(decision+' this exact workflow request?'))return;await api('agents/delegations/decide',{id:r.id,decision,confirm:true});await loadDelegations();await loadAgents()}))}}
$('agent-delegations-refresh').onclick=action(loadDelegations)
$('agent-delegate').onclick=action(async()=>{if(!chosenAgent)throw Error('Select a published workflow.');if(!confirm('Request manager approval and allow tenant managers to review the exact workflow and input?'))return;await api('agents/delegations',{id:crypto.randomUUID(),definitionId:chosenAgent,input:JSON.parse($('agent-input').value),confirm:true});await loadDelegations()})
$('media-trace-inspect').onclick=action(async()=>{if(!latestMediaTrace)throw Error('No session trace.');const r=await api('live/trace?id='+encodeURIComponent(latestMediaTrace)),t=$('media-trace-output');t.replaceChildren();detail(t,[['Kind',r.trace.kind],['Provider round trip (ms)',fmt(r.trace.providerMs)],['Digest',r.traceDigest],['Raw media persisted',String(r.trace.mediaPersisted)]]);t.append(button('Export metadata',()=>download(r,'titan-media-trace.json')))})
$('media-trace-remove').onclick=action(async()=>{if(!latestMediaTrace)throw Error('No session trace.');if(!confirm('Delete this live metadata receipt? Historical audit digests and backups remain.'))return;await api('live/trace/delete',{id:latestMediaTrace,confirm:true});latestMediaTrace=null;$('media-trace-output').replaceChildren(els('p','Metadata receipt deleted.'))})

let selectedReport=null
$('report-create').onclick=action(async()=>{if(!$('report-confirm').checked)throw Error('Authorize this deterministic report.');const r=await api('v5/generated-report/create',{modelId:$('report-model').value,ttlHours:Number($('report-ttl').value),confirm:true});selectedReport=r.id;$('report-confirm').checked=false;const t=$('report-output');t.replaceChildren();detail(t,r.labels.map((l,i)=>[l,pct(r.values[i])]));detail(t,[['PNG bytes',r.bytes],['SHA-256',r.sha256],['Expires',time(r.expires)]]);t.append(els('p',r.scope))})
$('report-download').onclick=action(async()=>{if(!selectedReport)throw Error('Create a report first.');const r=await api('v5/generated-report?id='+encodeURIComponent(selectedReport));const raw=Uint8Array.from(atob(r.image),c=>c.charCodeAt(0));const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');if(h!==r.sha256)throw Error('Report digest mismatch.');const url=URL.createObjectURL(new Blob([raw],{type:'image/png'})),a=els('a');a.href=url;a.download='titan-measured-report.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)})
$('report-delete').onclick=action(async()=>{if(!selectedReport)throw Error('Create a report first.');if(!confirm('Delete live report? Historical audit and backups may remain.'))return;await api('v5/generated-report/delete',{id:selectedReport,confirm:true});selectedReport=null;$('report-output').replaceChildren(els('p','Live report deleted.'))})

$('mutation-propose').onclick=action(async()=>{if(!confirm('Create a request for manager review? No mutation executes now.'))return;await api('integrations/mutations',{id:crypto.randomUUID(),tool:$('mutation-tool').value,args:JSON.parse($('mutation-args').value),confirm:true});await loadMutationRequests()})
async function loadMutationRequests(){const rows=await api('integrations/mutations'),t=$('mutation-output');t.replaceChildren();if(!rows.length)empty(t,'No mutation requests.');for(const r of rows){const e=record(t,r.tool,r.id,r.state);e.append(button('Inspect exact arguments',()=>technical(r.args)));if(user.role==='manager'&&r.state==='pending'){for(const decision of ['approve','reject'])e.append(button(decision,async()=>{if(!confirm(decision+' this exact local tool mutation? Approval requires a separate manager and fresh step-up.'))return;const out=await api('integrations/mutations/decide',{id:r.id,decision,confirm:true});await loadMutationRequests();technical(out)}))}}}
$('mutation-refresh').onclick=action(loadMutationRequests)

let generationRequest=null,generationUrl=null,generationConfig={}
function clearGenerationPreview(){if(generationUrl)URL.revokeObjectURL(generationUrl);generationUrl=null;$('generation-preview').replaceChildren()}
function cancelGeneration(){generationRequest?.abort();generationRequest=null;clearGenerationPreview();$('generation-consent').checked=false;$('generation-result').textContent='No active generation.';updateGeneration()}
function updateGeneration(){$('generation-start').disabled=!!generationRequest||user?.role!=='manager'||!generationConfig[$('generation-kind').value]?.configured}
async function loadGeneration(){
 generationConfig=await api('v5/generation-status');const t=$('generation-status');t.replaceChildren()
 for(const [k,c] of Object.entries(generationConfig))detail(t,[[k,c.configured?'Configured · '+c.device+' · '+(c.engine==='synthetic-gaussian'?'trained synthetic shapes (circle / square)':c.engine||'local model'):'Not configured']])
 updateGeneration();const assets=await api('v5/ai-media'),list=$('generation-assets');list.replaceChildren()
 for(const a of assets){const row=record(list,a.kind+' · '+a.sha256.slice(0,12),fmt(a.bytes)+' bytes · expires '+time(a.expires),null,async()=>{
  const r=await api('v5/ai-media/get?id='+encodeURIComponent(a.id)),bytes=Uint8Array.from(atob(r.data),x=>x.charCodeAt(0)),blob=new Blob([bytes],{type:r.mime})
  clearGenerationPreview();generationUrl=URL.createObjectURL(blob);const target=$('generation-preview')
  const view=els(r.kind==='image'?'img':'video');view.src=generationUrl;view.alt='Locally generated asset';view.controls=r.kind==='video';view.setAttribute('width','320');target.append(view)
  const link=els('a','Download verified asset');link.href=generationUrl;link.download=r.kind==='image'?'titan-generated.png':'titan-generated.mp4';target.append(link)
 });row.append(button('Delete',async()=>{if(confirm('Delete live generated artifact?')){await api('v5/ai-media/delete',{id:a.id,confirm:true});clearGenerationPreview();await loadGeneration()}}))}
 if(!assets.length)empty(list,'No retained generated assets.')
}
$('generation-kind').onchange=updateGeneration
$('generation-cancel').onclick=cancelGeneration
$('generation-form').onsubmit=async e=>{
 e.preventDefault();if(generationRequest||!$('generation-consent').checked)return
 const controller=new AbortController();generationRequest=controller;$('generation-consent').checked=false;updateGeneration();$('generation-result').textContent='Running configured local model…'
 try{const r=await localApi('v5/ai-media/create',{kind:$('generation-kind').value,prompt:$('generation-prompt').value,seed:Number($('generation-seed').value),ttlHours:Number($('generation-ttl').value),localOnly:true,maxCostCents:0,confirm:true},controller.signal);if(generationRequest!==controller)return;$('generation-result').textContent='Generated and verified: '+r.sha256.slice(0,16);await loadGeneration()}catch(e){if(!controller.signal.aborted)$('generation-result').textContent=e.message}finally{if(generationRequest===controller){generationRequest=null;updateGeneration()}}
}
window.addEventListener('pagehide',cancelGeneration)

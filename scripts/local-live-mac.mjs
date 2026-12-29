// On-demand local launcher. No downloads, cloud calls, migration or automatic login service.
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,lstatSync,openSync,fstatSync,closeSync,constants,accessSync,existsSync,ftruncateSync,writeFileSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {connect} from 'node:net';
const repo=dirname(dirname(fileURLToPath(import.meta.url)));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const origin=port=>`http://127.0.0.1:${port}`;
export async function readHealth(url,{timeout=2000,body}={}){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(timeout),...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error(`Unexpected HTTP response (${r.status})`);
 const reader=r.body.getReader();let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000)throw Error('Response exceeds limit');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function validHealth(name,data){
 if(name==='ollama')return Array.isArray(data?.models);
 if(name==='whisper')return data?.status==='configured'&&data.model==='whisper-local';
 if(name==='titan')return data?.status==='ok'&&data.database==='postgresql'&&data.schema===5;
 return false;
}
export async function checkService(service,read=readHealth){try{return validHealth(service.name,await read(service.url))}catch{return false}}
function portOccupied(port){return new Promise(resolve=>{const s=connect({host:'127.0.0.1',port});const finish=v=>{s.destroy();resolve(v)};s.setTimeout(1000,()=>finish(true));s.once('connect',()=>finish(true));s.once('error',e=>finish(e.code!=='ECONNREFUSED'))})}
export async function ensureService(service,{probe=checkService,occupied=portOccupied,launch,wait=delay,attempts=60}={}){
 if(await probe(service))return {service:service.name,state:'already-running'};
 if(await occupied(service.port))throw Error(`${service.name}: port ${service.port} is occupied but expected health check failed. Existing process left untouched.`);
 const child=await launch(service);
 for(let n=0;n<attempts;n++){
  if(await probe(service))return {service:service.name,state:'started',pid:child.pid};
  if(child.exitCode!==null||child.signalCode!==null)throw Error(`${service.name} exited during startup. See private log.`);
  await wait(500);
 }
 throw Error(`${service.name} did not become healthy; inspect private log. No duplicate process started.`);
}
function fingerprint(pid){try{return execFileSync('ps',['-p',String(pid),'-o','lstart=','-o','pgid=','-o','comm='],{encoding:'utf8',timeout:2000}).trim()}catch{return ''}}
function privateDirectory(path){mkdirSync(path,{recursive:true,mode:0o700});const s=lstatSync(path);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)!==0)throw Error(`Unsafe private directory: ${path}`)}
function privateLog(path){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_APPEND|constants.O_NOFOLLOW,0o600);const s=fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)!==0){closeSync(fd);throw Error('Unsafe log file')};return fd}
async function launchDetached(service,dir){
 const path=join(dir,service.name+'.log'),fd=privateLog(path);let child;
 try{child=spawn(service.command,service.args,{cwd:repo,env:service.env,detached:true,stdio:['ignore',fd,fd]});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)})}finally{closeSync(fd)}
 const identity=fingerprint(child.pid);if(!identity)throw Error(`${service.name} exited; log: ${path}`);
 const statePath=join(dir,service.name+'.json');const stateFd=openSync(statePath,constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW,0o600);try{const state=fstatSync(stateFd);if(!state.isFile()||state.uid!==process.getuid()||(state.mode&0o077)!==0)throw Error('Unsafe process receipt');ftruncateSync(stateFd,0);writeFileSync(stateFd,JSON.stringify({pid:child.pid,identity,repo,service:service.name})+'\n');}finally{closeSync(stateFd)}child.unref();console.log(`${service.name}: started PID ${child.pid}; private log ${path}`);return child;
}
export async function warmModel(model,read=readHealth){
 const tags=await read(origin(11435)+'/api/tags');if(!Array.isArray(tags.models)||!tags.models.some(m=>m.name===model||m.model===model))throw Error(`Model ${model} is not installed. No model was downloaded.`);
 const ps=await read(origin(11435)+'/api/ps');if(Array.isArray(ps.models)&&ps.models.some(m=>m.name===model||m.model===model))return {model,resident:true,loadedByLauncher:false};
 const result=await read(origin(11435)+'/api/generate',{timeout:90000,body:{model,stream:false,keep_alive:'15m'}});
 if(result.model!==model||result.done!==true||result.done_reason!=='load')throw Error('Model warmup did not return a confirmed load receipt.');
 return {model,resident:true,loadedByLauncher:true};
}
const model='qwen3-vl:2b-instruct';
function definitions(){
 const env={...process.env,TITAN_PYTHON:join(repo,'.venv','bin','python'),TITAN_OLLAMA_URL:origin(11435),TITAN_OLLAMA_LOCAL_ONLY:'YES',TITAN_OLLAMA_MODEL:model,TITAN_OLLAMA_VISION_MODEL:model,TITAN_OLLAMA_EMBED_MODEL:'nomic-embed-text:latest',TITAN_ASR_URL:origin(11436),TITAN_ASR_MODEL:'whisper-local',TITAN_ASR_LOCAL_ONLY:'YES',TITAN_LIVE_STREAM_REPLY:'YES_LOCAL_STREAM'};
 return [
 {name:'ollama',port:11435,url:origin(11435)+'/api/tags',command:'ollama',args:['serve'],env:{...env,OLLAMA_HOST:'127.0.0.1:11435',OLLAMA_NO_CLOUD:'1'}},
 {name:'whisper',port:11436,url:origin(11436)+'/health',command:process.execPath,args:['scripts/local-speech.mjs'],env:{...env,TITAN_LOCAL_SPEECH_PORT:'11436',TITAN_WHISPER_BIN:'/opt/homebrew/bin/whisper-cli',TITAN_WHISPER_MODEL_FILE:join(homedir(),'.nexus-models','ggml-base.bin'),TITAN_LOCAL_SPEECH_CONFIRM:'YES_LOCAL_MODEL_ONLY'}},
 {name:'titan',port:8083,url:origin(8083)+'/health',command:process.execPath,args:['scripts/local-postgres-workspace.mjs','start'],env}
 ];
}
async function main(){
 if(process.platform!=='darwin')throw Error('This launcher is for the existing macOS local TITAN workspace.');
 const op=process.argv[2]||'status';if(!['start','status','stop'].includes(op)||process.argv.length>3)throw Error('Usage: node scripts/local-live-mac.mjs start|status|stop');
 const dir=join(homedir(),'.nexus-titan-live-launcher');privateDirectory(dir);const lock=join(dir,'operation.lock');
 const services=definitions();
 if(op==='status'){for(const s of services)console.log(JSON.stringify({service:s.name,port:s.port,online:await checkService(s)}));return}
 try{mkdirSync(lock,{mode:0o700})}catch{throw Error(`Another launcher operation may be active. Inspect ${lock}; never delete an active lock.`)}
 try{
  if(op==='stop'){
   for(const s of [...services].reverse()){
    const path=join(dir,s.name+'.json');if(!existsSync(path))continue;
    const r=JSON.parse(readFileSync(path,'utf8'));
    if(r.repo!==repo||r.service!==s.name||!Number.isInteger(r.pid)||r.pid<=1||!r.identity||fingerprint(r.pid)!==r.identity){console.log(`${s.name}: not stopped; ownership no longer verified`);continue}
    // A detached child is group leader; only signal a group whose fingerprint is unchanged.
    const pgid=execFileSync('ps',['-p',String(r.pid),'-o','pgid='],{encoding:'utf8'}).trim();if(Number(pgid)!==r.pid)throw Error('Process group identity does not match');
    process.kill(-r.pid,'SIGTERM');unlinkSync(path);console.log(`${s.name}: termination requested for launcher-owned process`);
   }
   return;
  }
  for(const s of services){
   const result=await ensureService(s,{launch:async x=>{
    if(x.name==='whisper'){accessSync(x.env.TITAN_WHISPER_BIN,constants.X_OK);accessSync(x.env.TITAN_WHISPER_MODEL_FILE,constants.R_OK)}
    if(x.name==='titan'){accessSync(x.env.TITAN_PYTHON,constants.X_OK);x.env.TITAN_PG_BIN=join(execFileSync('brew',['--prefix','postgresql@17'],{encoding:'utf8',timeout:15000}).trim(),'bin');accessSync(join(x.env.TITAN_PG_BIN,'pg_ctl'),constants.X_OK)}
    return launchDetached(x,dir);
   }});console.log(JSON.stringify(result));
   if(s.name==='ollama')console.log(JSON.stringify(await warmModel(model)));
   if(s.name==='titan'&&result.state==='already-running')console.log('Existing TITAN reused; its model environment was not changed.');
  }
  console.log('TITAN local workspace ready: http://127.0.0.1:8083');console.log('Services remain running after this terminal closes. Application health is not hardware or production acceptance.');
 }finally{rmdirSync(lock)}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1});

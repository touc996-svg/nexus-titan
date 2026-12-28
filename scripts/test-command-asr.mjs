// Opt-in actual generated speech corpus, independent speeds, live HTTP streaming through TITAN adapter.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {streamingSpeech} from '../src/streaming-speech.mjs'
import {openStore,createUser} from '../src/store.mjs'
const entry=process.env.TITAN_TTS_ESPEAK_ENTRY;assert.ok(entry)
const dir=mkdtempSync(join(tmpdir(),'titan-command-asr-')),py=process.env.TITAN_PYTHON||'python3',labels=['start','cancel','report'],train=[],hold=[]
let server,s
function run(cmd,args){const r=spawnSync(cmd,args,{encoding:'utf8',timeout:30000});assert.equal(r.status,0,r.stderr);return r.stdout}
try{
 for(const text of labels)for(const speed of [125,150,180,205]){
  const file=join(dir,text+speed+'.wav')
  const code=`import E from ${JSON.stringify('file://'+entry)};import{writeFileSync}from'node:fs';const e=await E({arguments:['-w','out.wav','-v','en-us','-s',${JSON.stringify(String(speed))},${JSON.stringify(text)}],print:()=>{},printErr:()=>{}});writeFileSync(${JSON.stringify(file)},e.FS.readFile('out.wav'))`
  run(process.execPath,['--input-type=module','-e',code]);(speed===180?hold:train).push({text,file})
 }
 const manifest=join(dir,'train.json'),model=join(dir,'model.npz');writeFileSync(manifest,JSON.stringify(train));console.log(run(py,['-m','ml.command_asr','train',manifest,model]).trim())
 Object.assign(process.env,{TITAN_STREAM_ASR_ENABLE:'YES_LOCAL_COMMAND_ASR',TITAN_COMMAND_ASR_MODEL:model,TITAN_STREAM_ASR_MODEL:'titan-command-asr',TITAN_STREAM_ASR_PORT:'55466',TITAN_STREAM_ASR_URL:'http://127.0.0.1:55466'})
 server=spawn(py,['-m','ml.stream_asr'],{stdio:'ignore'})
 s=openStore(':memory:',randomBytes(32).toString('hex'));const actor={id:createUser(s,{tenant:'alpha',username:'manager',password:'Test only fixture password'}),tenant:'alpha',role:'manager'}
 const runStream=(op,b)=>streamingSpeech(s,actor,'fixture-session',op,b)
 for(let i=0;i<40;i++){try{const r=await fetch(process.env.TITAN_STREAM_ASR_URL);if(r.status===501)break}catch{}await new Promise(r=>setTimeout(r,100))}
 let matches=0,partialSeen=0;const results=[]
 for(const row of hold){
  const path=row.file+'.raw';run(py,['-m','ml.command_asr','pcm',row.file,path]);const pcm=readFileSync(path);const {id}=await runStream('start',{confirm:true,language:'auto'});let sequence=0
  for(let at=0;at<pcm.length;at+=8000){const chunk=pcm.subarray(at,Math.min(at+8000,pcm.length));if(chunk.length<320)break;const r=await runStream('chunk',{id,sequence:sequence++,audio:chunk.toString('base64')});assert.equal(r.final,false);if(r.text)partialSeen++}
  const r=await runStream('finish',{id,sequence});matches+=Number(r.text===row.text);results.push({expected:row.text,observed:r.text})
 }
 assert.equal(matches,hold.length,JSON.stringify(results));assert.ok(partialSeen>0)
 const {id}=await runStream('start',{confirm:true,language:'auto'});await runStream('chunk',{id,sequence:0,audio:Buffer.alloc(16000).toString('base64')});const silent=await runStream('finish',{id,sequence:1});assert.equal(silent.text,'')
 console.log(JSON.stringify({capabilityId:'TITAN-0142',trainingExamples:train.length,holdout:hold.length,matches,partialSeen,silenceRejected:true,results,scope:'Real narrow-vocabulary learned acoustic recognizer, actual speech waveform over HTTP chunks; held-out synthesized speed; not Vosk or human speech/general ASR'}))
}finally{server?.kill();s?.close();rmSync(dir,{recursive:true,force:true})}

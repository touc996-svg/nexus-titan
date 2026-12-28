import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {speechServer,whisperTranscriber} from '../scripts/local-speech.mjs'
import {transcribeLocal} from '../src/local-intelligence.mjs'
function wav(){const v=Buffer.alloc(16044);v.write('RIFF');v.writeUInt32LE(v.length-8,4);v.write('WAVEfmt ',8);v.writeUInt32LE(16,16);v.writeUInt16LE(1,20);v.writeUInt16LE(1,22);v.writeUInt32LE(16000,24);v.writeUInt32LE(32000,28);v.writeUInt16LE(2,32);v.writeUInt16LE(16,34);v.write('data',36);v.writeUInt32LE(v.length-44,40);return v}
test('Speech bridge: actual multipart gateway, WAV validation, browser denial and bounded subprocess contract',async()=>{
 const d=await mkdtemp(join(tmpdir(),'titan-cli-test-')),binary=join(d,'fixture-cli'),model=join(d,'fixture-model')
 // Executed test CLI, not a real speech recognizer. Deliberately validates argument use.
 await writeFile(binary,`#!/usr/bin/env node
 const fs=require('node:fs'),a=process.argv.slice(2);
 const file=a[a.indexOf('-f')+1],out=a[a.indexOf('-of')+1];
 if(fs.readFileSync(file).toString('ascii',0,4)!=='RIFF'||a[a.indexOf('-l')+1]!=='ht'||!a.includes('-otxt'))process.exit(7);
 fs.writeFileSync(out+'.txt','fixture transcript');
 `,{mode:0o700});await writeFile(model,'fixture only')
 const transcribe=await whisperTranscriber({binary,model})
 let dispatch=0;const peer=speechServer({transcribe:args=>{dispatch++;return transcribe(args)}})
 peer.listen(0,'127.0.0.1');await once(peer,'listening')
 const url='http://127.0.0.1:'+peer.address().port,env={TITAN_ASR_URL:url,TITAN_ASR_MODEL:'whisper-local',TITAN_ASR_LOCAL_ONLY:'YES'},old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
 Object.assign(process.env,env)
 const bytes=wav(),audit=[]
 try{
  const r=await transcribeLocal({audit:(...x)=>audit.push(x)},{tenant:'t',id:'u'},{confirm:true,language:'ht',audio:bytes.toString('base64')})
  assert.equal(r.text,'fixture transcript');assert.equal(r.durationMs,500);assert.equal(dispatch,1);assert.equal(audit.length,1)
  const form=new FormData();form.append('file',new Blob([bytes]),'audio.wav');form.append('model','whisper-local');form.append('response_format','json');form.append('language','ht')
  const blocked=await fetch(url+'/v1/audio/transcriptions',{method:'POST',body:form,headers:{origin:'https://example.invalid'}});assert.equal(blocked.status,403);assert.equal(dispatch,1)
  const invalid=new FormData();invalid.append('file',new Blob(['not wav']),'bad.wav');invalid.append('model','whisper-local');invalid.append('response_format','json')
  assert.equal((await fetch(url+'/v1/audio/transcriptions',{method:'POST',body:invalid})).status,400);assert.equal(dispatch,1)
  assert.equal((await fetch(url+'/health')).status,200)
 }finally{for(const k in old)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];peer.close();await once(peer,'close');await rm(d,{recursive:true,force:true})}
})

// Loopback-only adapter for an operator-installed whisper.cpp CLI and model.
// Never downloads models, starts external connections, or accepts caller paths.
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,readFile,rm,stat,access} from 'node:fs/promises'
import {constants} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {validateWav} from '../src/local-intelligence.mjs'
const exec=promisify(execFile)
const MAX_BODY=510000
const failure=(status,message)=>Object.assign(new Error(message),{status})
export async function whisperTranscriber({binary,model,modelName='whisper-local',timeoutMs=15000}){
 if(!binary||!model||!isAbsolute(binary)||!isAbsolute(model))throw Error('Absolute local executable and model paths required')
 await access(binary,constants.X_OK);await access(model,constants.R_OK)
 if(!(await stat(binary)).isFile()||!(await stat(model)).isFile()||!(await stat(model)).size)throw Error('Invalid executable or model file')
 return async({audio,language,signal})=>{
  const dir=await mkdtemp(join(tmpdir(),'titan-speech-'))
  const input=join(dir,'turn.wav'),prefix=join(dir,'transcript')
  try{
   await writeFile(input,audio,{mode:0o600,flag:'wx'})
   // whisper.cpp CLI writes a plain-text transcript using -otxt/-of.
   await exec(binary,['-m',model,'-f',input,'-l',language,'-otxt','-of',prefix,'-nt'],{timeout:timeoutMs,maxBuffer:256000,signal,windowsHide:true})
   const output=prefix+'.txt',info=await stat(output)
   if(!info.isFile()||info.size>16000)throw Error('Invalid transcript output')
   const text=(await readFile(output,'utf8')).trim()
   if(!text||text.length>4000)throw Error('Empty or oversized transcript')
   return {text,model:modelName}
  }finally{await rm(dir,{recursive:true,force:true})}
 }
}
export function speechServer({transcribe,modelName='whisper-local'}){
 let busy=false
 const server=createServer(async(req,res)=>{
  const send=(status,value)=>{if(res.destroyed)return;res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(value))}
  const controller=new AbortController()
  res.once('close',()=>{if(!res.writableEnded)controller.abort()})
  let owned=false
  try{
   if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.origin||req.headers['sec-fetch-site'])throw failure(403,'local_process_only')
   if(req.method==='GET'&&req.url==='/health')return send(200,{status:'configured',model:modelName,scope:'CLI and model configured; inference not yet verified'})
   if(req.method!=='POST'||req.url!=='/v1/audio/transcriptions')throw failure(404,'not_found')
   if(busy)throw failure(429,'speech_busy')
   const type=req.headers['content-type']||''
   if(!/^multipart\/form-data;/i.test(type)||Number(req.headers['content-length']||0)>MAX_BODY)throw failure(400,'multipart_required_or_oversized')
   busy=true;owned=true
   const chunks=[];let length=0
   for await(const chunk of req){length+=chunk.length;if(length>MAX_BODY)throw failure(413,'body_limit');chunks.push(chunk)}
   let form;try{form=await new Response(Buffer.concat(chunks),{headers:{'content-type':type}}).formData()}catch{throw failure(400,'invalid_multipart')}
   if(form.getAll('file').length!==1||form.getAll('model').length!==1||form.getAll('language').length>1||form.get('model')!==modelName||form.get('response_format')!=='json')throw failure(400,'invalid_fields')
   const file=form.get('file'),language=form.get('language')||'auto'
   if(!(file instanceof File)||file.size>480044||!(language==='auto'||/^[a-z]{2}$/.test(language)))throw failure(400,'invalid_audio_or_language')
   const wav=validateWav(Buffer.from(await file.arrayBuffer()).toString('base64'))
   const result=await transcribe({audio:wav.bytes,language,signal:controller.signal})
   if(typeof result?.text!=='string'||!result.text.trim()||result.text.length>4000)throw failure(502,'transcript_invalid')
   send(200,{text:result.text})
  }catch(e){send(e.status||502,{error:e.status?e.message:'local_transcription_failed'})}
  finally{if(owned)busy=false}
 })
 server.requestTimeout=8000;server.headersTimeout=5000
 return server
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.env.TITAN_LOCAL_SPEECH_CONFIRM!=='YES_LOCAL_MODEL_ONLY')throw Error('Explicit local-only authorization required')
 const modelName=process.env.TITAN_ASR_MODEL||'whisper-local'
 const port=Number(process.env.TITAN_LOCAL_SPEECH_PORT||11436)
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port')
 const transcribe=await whisperTranscriber({binary:process.env.TITAN_WHISPER_BIN,model:process.env.TITAN_WHISPER_MODEL_FILE,modelName})
 const server=speechServer({transcribe,modelName})
 server.listen(port,'127.0.0.1',()=>console.log('TITAN local speech listening on 127.0.0.1:'+port))
}

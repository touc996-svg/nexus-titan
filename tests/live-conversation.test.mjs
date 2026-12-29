import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {setTimeout as delay} from 'node:timers/promises'
import {VoiceEndpoint,LiveConversation,naturalLivePrompt,TALK_MAX_TURNS,TALK_MAX_MS} from '../public/voice-endpoint.js'
const context={mode:'vision',epoch:1,visible:true}
test('live session has a strict phase order, six-turn ceiling and three-minute expiry',()=>{
 let now=0;const state=new LiveConversation({now:()=>now}),s=state.begin(context)
 assert.throws(()=>state.begin(context))
 assert.equal(state.move(s,'ready','speaking',context),false)
 for(let i=0;i<TALK_MAX_TURNS;i++){
  assert.equal(state.move(s,'ready','listening',context),true)
  assert.equal(state.move(s,'listening','transcribing',context),true)
  assert.equal(state.move(s,'transcribing','thinking',context),true)
  assert.equal(state.move(s,'thinking','speaking',context),true)
  assert.equal(state.move(s,'speaking','listening',context),false)
  assert.equal(state.move(s,'speaking','ready',context),true)
 }
 assert.equal(state.move(s,'ready','listening',context),false)
 state.stop();const fresh=state.begin(context)
 assert.equal(state.valid(s,context),false)
 assert.equal(state.valid(fresh,{...context,visible:false}),false)
 assert.equal(state.valid(fresh,{...context,epoch:2}),false)
 assert.equal(state.valid(fresh,{...context,mode:'text'}),false)
 now=TALK_MAX_MS;assert.equal(state.valid(fresh,context),false)
})
test('natural prompt is bounded, keeps original question, treats visual history as past',()=>{
 const question='Can you see me now?',history=[{prompt:'Earlier question',text:'Earlier reply'}]
 const prompt=naturalLivePrompt(question,{visual:true,history})
 assert.match(prompt,/one or two short sentences/);assert.match(prompt,/current frame/);assert.match(prompt,/Earlier question/);assert.match(prompt,/Can you see me now\?/)
 assert.ok(prompt.length<=1000)
 const long='x'.repeat(1000);assert.equal(naturalLivePrompt(long,{visual:true,history}),long)
 const textContext='c'.repeat(4000);assert.equal(naturalLivePrompt(question,{textContext}),textContext)
})
// Execute the actual Live Center browser handlers in a controlled DOM/media fixture.
// No browser, physical microphone, speaker, or model accuracy claim.
function fixture({deferMic=false,emptyTranscript=false,visual=false}={}){
 const elements=new Map(),listeners=new Map(),requests=[],tracks=[],contexts=[],utterances=[]
 const element=()=>({value:'',checked:false,disabled:false,textContent:'',children:[],append(...v){this.children.push(...v)},replaceChildren(...v){this.children=v},remove(){},setAttribute(){},addEventListener(){},click(){this.onclick?.()}})
 const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)}
 $('turn-mode').value=visual?'vision':'text';$('live-video').videoWidth=640;$('live-video').videoHeight=480;$('voice-language').value='en';$('voice-echo').checked=true
 let releaseMic;const speechSynthesis={getVoices:()=>[{localService:true,lang:'en-US',name:'Fixture'}],cancel(){},speak(u){utterances.push(u);u.onstart?.()}}
 const doc={hidden:false,addEventListener:(name,fn)=>listeners.set(name,fn),createElement:()=>({getContext:()=>({drawImage(){}}),toBlob:cb=>cb(new Blob(['fixture frame'],{type:'image/jpeg'}))})}
 class AudioContext {
  constructor(){this.sampleRate=16000;this.destination={};contexts.push(this)}
  async resume(){} async close(){}
  createMediaStreamSource(){return {connect(){},disconnect(){}}}
  createScriptProcessor(){return this.processor={connect(){},disconnect(){}}}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}}}
 }
 class FileReader{async readAsDataURL(b){this.result='data:audio/wav;base64,'+Buffer.from(await b.arrayBuffer()).toString('base64');this.onload?.()}}
 const sandbox={$,LiveConversation,naturalLivePrompt,TALK_MAX_MS,TALK_MAX_TURNS,VoiceEndpoint,AudioContext,FileReader,Blob,AbortController,window:{speechSynthesis,addEventListener(){}},speechSynthesis,SpeechSynthesisUtterance:class{constructor(text){this.text=text}},document:doc,crypto:globalThis.crypto,selectedCenter:['','','live'],token:'fixture',setTimeout,clearTimeout,fmt:String,time:String,button:element,els:(tag,text)=>({...element(),tag,textContent:text}),conversationPrompt:(q)=>q,
  navigator:{mediaDevices:{async getUserMedia(){if(deferMic)await new Promise(r=>releaseMic=r);const track={stopped:false,stop(){this.stopped=true},getSettings(){return {echoCancellation:true}},addEventListener(){}};tracks.push(track);return {getTracks:()=>[track],getAudioTracks:()=>[track]}}}},
  fetch:async(url,options)=>{assert.equal(options.signal?.aborted,false);requests.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>url.endsWith('/transcribe')?{text:emptyTranscript?'':'Hello there',latencyMs:1}:{text:'Hey! How are you?',model:'fixture',latencyMs:1,frameId:JSON.parse(options.body).frameId}}}
 }
 vm.createContext(sandbox)
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8')
 const section=app.slice(app.indexOf('// Local intelligence: capture'),app.indexOf('let nomicConfig='))
 vm.runInContext(section+"\nliveConfig={speech:{configured:true},text:{configured:true},vision:{configured:true}};updateChatButton()"+(visual?";liveKind='camera'":""),sandbox)
 const waitFor=async(predicate)=>{for(let i=0;i<100;i++){if(predicate())return;await delay(10)}assert.fail('fixture timed out')}
 const start=async()=>{$('talk-consent').checked=true;$('talk-start').click();await waitFor(()=>contexts.at(-1)?.processor)}
 const speak=()=>{
  const p=contexts.at(-1).processor
  for(let i=0;i<2;i++)p.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(4096).fill(.1)}})
  for(let i=0;i<4;i++)p.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(4096)}})
 }
 return {$,start,speak,waitFor,tracks,contexts,utterances,requests,doc,listeners,releaseMic:()=>releaseMic?.(),stop:()=>$('talk-stop').click()}
}
test('browser handlers: explicit consent, two hands-free turns, mic closed during playback, Stop fences stale onend',async()=>{
 const f=fixture()
 try{
  f.$('talk-start').click();assert.equal(f.tracks.length,0);assert.match(f.$('talk-state').textContent,/Authorize/)
  await f.start();assert.equal(f.tracks.length,1);assert.equal(f.$('talk-consent').checked,false)
  f.speak();await f.waitFor(()=>f.utterances.length===1)
  assert.equal(f.tracks[0].stopped,true);assert.equal(f.requests.length,2);assert.equal(f.requests[0].body.confirm,true);assert.match(f.requests[1].body.prompt,/Speak naturally/)
  await delay(350);assert.equal(f.tracks.length,1)
  f.utterances[0].onend();await f.waitFor(()=>f.contexts.length===2&&f.contexts[1].processor)
  f.speak();await f.waitFor(()=>f.utterances.length===2);assert.equal(f.tracks[1].stopped,true)
  f.stop();f.utterances[1].onend();await delay(350);assert.equal(f.tracks.length,2);assert.equal(f.$('talk-stop').disabled,true)
 }finally{f.stop()}
})
test('browser handlers: stop during pending mic permission closes late-arriving track',async()=>{
 const f=fixture({deferMic:true})
 f.$('talk-consent').checked=true;f.$('talk-start').click();f.stop();f.releaseMic()
 await f.waitFor(()=>f.tracks.length===1);assert.equal(f.tracks[0].stopped,true);assert.equal(f.requests.length,0)
})
test('browser handlers: empty transcript stops; hidden tab closes mic immediately',async()=>{
 const f=fixture({emptyTranscript:true})
 try{
  await f.start();f.speak();await f.waitFor(()=>f.$('talk-stop').disabled);assert.equal(f.requests.length,1);assert.equal(f.utterances.length,0)
  f.$('talk-consent').checked=true;f.$('talk-start').click();await f.waitFor(()=>f.tracks.length===2)
  f.doc.hidden=true;f.listeners.get('visibilitychange')();await f.waitFor(()=>f.tracks[1].stopped);assert.equal(f.tracks[1].stopped,true);assert.equal(f.$('talk-stop').disabled,true)
 }finally{f.stop()}
})

test('browser handlers: visual turns use different frame receipts and carry bounded past context; mode change ends session',async()=>{
 const f=fixture({visual:true})
 try{
  await f.start();f.speak();await f.waitFor(()=>f.utterances.length===1)
  const first=f.requests[1];assert.match(first.url,/live\/vision$/);assert.ok(first.body.frameId);assert.equal(first.body.confirm,true);assert.match(first.body.prompt,/current frame/)
  f.utterances[0].onend();await f.waitFor(()=>f.contexts.length===2&&f.contexts[1].processor)
  f.speak();await f.waitFor(()=>f.utterances.length===2)
  const second=f.requests[3];assert.notEqual(second.body.frameId,first.body.frameId);assert.match(second.body.prompt,/Earlier user: Hello there/);assert.match(second.body.prompt,/Earlier reply: Hey!/);assert.equal(f.tracks[1].stopped,true)
  f.$('turn-mode').value='text';f.$('turn-mode').onchange();f.utterances[1].onend();await delay(350);assert.equal(f.tracks.length,2);assert.equal(f.$('talk-stop').disabled,true)
 }finally{f.stop()}
})

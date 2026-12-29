// Bounded, signal-based end-of-turn detection. Energy is not a speech classifier.
export class VoiceEndpoint {
 constructor({threshold=.018,minSpeechMs=220,endSilenceMs=850,maxMs=15000}={}){
  if(!Number.isFinite(threshold)||threshold<=0||threshold>=1||!Number.isFinite(minSpeechMs)||minSpeechMs<100||!Number.isFinite(endSilenceMs)||endSilenceMs<300||!Number.isFinite(maxMs)||maxMs<1000||maxMs>15000)throw Error('invalid_endpoint_configuration')
  Object.assign(this,{threshold,minSpeechMs,endSilenceMs,maxMs,elapsedMs:0,voicedMs:0,silenceMs:0,started:false,finished:false})
 }
 push(samples,rate){
  if(this.finished)return {ended:true,reason:'already-ended'}
  if(!samples.length||!Number.isFinite(rate)||rate<8000||rate>192000)throw Error('invalid_audio_chunk')
  let energy=0;for(const x of samples){if(!Number.isFinite(x)||Math.abs(x)>1.001)throw Error('invalid_audio_sample');energy+=x*x}
  const rms=Math.sqrt(energy/samples.length),duration=samples.length/rate*1000;this.elapsedMs+=duration
  if(rms>=this.threshold){this.voicedMs+=duration;this.silenceMs=0;if(this.voicedMs>=this.minSpeechMs)this.started=true}
  else{this.silenceMs+=duration;if(!this.started)this.voicedMs=0}
  const reason=this.elapsedMs>=this.maxMs?'duration-limit':this.started&&this.silenceMs>=this.endSilenceMs?'speech-end':null
  this.finished=!!reason
  return {rms,started:this.started,ended:this.finished,reason,elapsedMs:this.elapsedMs,silenceMs:this.silenceMs}
 }
}
// A browser-local, explicitly authorized, bounded half-duplex conversation.
export const TALK_MAX_TURNS=6,TALK_MAX_MS=180000

export class LiveConversation {
 constructor({now=()=>performance.now()}={}){this.now=now;this.active=null}
 begin({mode,epoch}){
  if(this.active||!['text','vision'].includes(mode))throw Error('Conversation already active or invalid mode.')
  const session={mode,epoch,deadline:this.now()+TALK_MAX_MS,turns:0,phase:'ready'}
  this.active=session;return session
 }
 valid(session,{mode,epoch,visible}){
  return !!session&&this.active===session&&visible===true&&session.mode===mode&&session.epoch===epoch&&this.now()<session.deadline
 }
 move(session,from,to,context){
  if(!this.valid(session,context)||session.phase!==from||({ready:'listening',listening:'transcribing',transcribing:'thinking',thinking:'speaking',speaking:'ready'})[from]!==to)return false
  if(to==='listening'){if(session.turns>=TALK_MAX_TURNS)return false;session.turns++}
  session.phase=to;return true
 }
 stop(){const prior=this.active;this.active=null;return prior}
}

// Use the ordinary endpoint limits; keep the user's full question intact.
const STYLE='Speak naturally, as a friendly person in a live conversation. Answer the question directly in the user’s language, usually in one or two short sentences. Avoid report-style phrases, repetition, disclaimers about audio, and lists unless requested. Be honest about uncertainty.'
export function naturalLivePrompt(question,{visual=false,history=[],textContext=question}={}){
 const max=visual?1000:4000
 const intro=STYLE+(visual?' Use only the current frame for visual facts. Prior turns are context, not the current view.':'')
 const current='\nUser: '+question+'\nReply:'
 if(visual){
  if(intro.length+current.length>max)return question
  let previous=''
  for(const turn of history.slice(-2).reverse()){
   const line='\nEarlier user: '+String(turn.prompt??'').slice(0,150)+'\nEarlier reply: '+String(turn.text??'').slice(0,180)
   if(intro.length+previous.length+line.length+current.length<=max)previous=line+previous
  }
  return intro+previous+current
 }
 if(intro.length+1+textContext.length<=max)return intro+'\n'+textContext
 return textContext
}

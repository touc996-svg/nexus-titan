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

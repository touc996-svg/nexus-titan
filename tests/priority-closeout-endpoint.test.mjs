import test from 'node:test'
import assert from 'node:assert/strict'
import {VoiceEndpoint} from '../public/voice-endpoint.js'
test('TITAN-0141 actual energy endpoint detects speech followed by silence and caps duration',()=>{
 const detector=new VoiceEndpoint(),silence=new Float32Array(1600),speech=new Float32Array(1600).map((_,i)=>.1*Math.sin(i/3))
 for(let i=0;i<15;i++)assert.equal(detector.push(silence,16000).ended,false)
 for(let i=0;i<4;i++)assert.equal(detector.push(speech,16000).ended,false)
 for(let i=0;i<8;i++)assert.equal(detector.push(silence,16000).ended,false)
 const final=detector.push(silence,16000);assert.equal(final.reason,'speech-end');assert.equal(final.elapsedMs,2800)
 const empty=new VoiceEndpoint({maxMs:1000});for(let i=0;i<9;i++)assert.equal(empty.push(silence,16000).ended,false)
 assert.equal(empty.push(silence,16000).reason,'duration-limit')
 assert.throws(()=>new VoiceEndpoint({threshold:0}),/invalid_endpoint/)
 assert.throws(()=>new VoiceEndpoint().push([NaN],16000),/invalid_audio_sample/)
 console.log(JSON.stringify({capabilityId:'TITAN-0141',output:{endpoint:final.reason,elapsedMs:final.elapsedMs,initialSilenceIgnored:true,boundedSilence:true,scope:'Deterministic energy endpoint on generated PCM; not semantic voice activity or physical microphone accuracy.'}}))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {conversationPrompt} from '../public/live-context.js'
test('Live context preserves current question and labels previous visual observations',()=>{
 const history=Array.from({length:5},(_,i)=>({prompt:'turn '+i,text:'response '+i,frameDigest:i===4?'digest':null}))
 const prompt=conversationPrompt('What did we see?',history)
 assert.ok(prompt.endsWith('Current question: What did we see?'))
 assert.ok(prompt.includes('previous captured frame, not current vision'))
 assert.ok(!prompt.includes('turn 0'));assert.ok(!prompt.includes('turn 1'));assert.ok(prompt.includes('turn 2'))
 const long='x'.repeat(3500),large=history.map(t=>({...t,text:'y'.repeat(50000),prompt:'z'.repeat(5000)}))
 const bounded=conversationPrompt(long,large);assert.ok(bounded.length<=4000);assert.ok(bounded.endsWith(long))
 assert.equal(conversationPrompt('Fresh turn',[]),'Fresh turn')
 assert.throws(()=>conversationPrompt('x'.repeat(3501),[]))
})

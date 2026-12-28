import {requireAccess} from './errors.mjs'
import {sha} from './store.mjs'
// Unicode normalization and whitespace tokenization; WER may exceed 100%.
const words=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}'’-]+/gu,' ').trim().split(/\s+/u).filter(Boolean)
export function wordErrorRate(reference,hypothesis){
 requireAccess(typeof reference==='string'&&typeof hypothesis==='string'&&reference.length<=12000&&hypothesis.length<=12000,'wer_input')
 const a=words(reference),b=words(hypothesis);requireAccess(a.length>0&&a.length<=512&&b.length<=512,'wer_token_limit')
 const m=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1))
 for(let i=0;i<=a.length;i++)m[i][0]=i
 for(let j=0;j<=b.length;j++)m[0][j]=j
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)m[i][j]=Math.min(m[i-1][j]+1,m[i][j-1]+1,m[i-1][j-1]+Number(a[i-1]!==b[j-1]))
 let i=a.length,j=b.length,sub=0,del=0,ins=0
 while(i||j){
  if(i&&j&&m[i][j]===m[i-1][j-1]+Number(a[i-1]!==b[j-1])){sub+=Number(a[i-1]!==b[j-1]);i--;j--}
  else if(i&&m[i][j]===m[i-1][j]+1){del++;i--}
  else{ins++;j--}
 }
 return {referenceWords:a.length,hypothesisWords:b.length,substitutions:sub,deletions:del,insertions:ins,errors:m[a.length][b.length],wer:m[a.length][b.length]/a.length,scope:'Normalized word edit distance for supplied reference and observed transcript. No independent ASR corpus, translation score or real-time provider accuracy claim.'}
}
export function evaluateSpeech(s,u,b){
 requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403);requireAccess(b.confirm===true,'confirmation_required',403)
 const result=wordErrorRate(b.reference,b.hypothesis)
 const receipt={...result,referenceDigest:sha(b.reference),hypothesisDigest:sha(b.hypothesis)};s.audit(u.tenant,u.id,'speech.wer_evaluated',sha(receipt));return receipt
}

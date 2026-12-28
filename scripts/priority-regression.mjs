import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readdirSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
// Known test files only. No user-provided shell, commands, or external services.
export function testFiles(){
 return readdirSync('tests').filter(f=>/^[a-z0-9-]+\.test\.mjs$/.test(f)).sort().map(f=>'tests/'+f)
}
export async function runAcceptance({mode='all',unitFile=null,output=console.log}={}){
 const files=testFiles()
 if(!['unit','all'].includes(mode)||mode==='unit'&&!files.includes(unitFile)||mode==='all'&&unitFile!==null)throw Error('invalid_regression_selection')
 const commands=mode==='unit'?[{name:'node-unit',bin:process.execPath,args:['--test','--test-concurrency=1',unitFile]}]:[
 {name:'node-regression',bin:process.execPath,args:['--test','--test-concurrency=1',...files]},
 {name:'python-ml',bin:process.env.TITAN_PYTHON||'python3',args:['-m','unittest','ml.test_engine','-v']},
 {name:'registry',bin:process.execPath,args:['scripts/check-registry.mjs']}
 ]
 const runs=[]
 for(const c of commands){
  const env={...process.env};delete env.NODE_TEST_CONTEXT
  const started=Date.now(),child=spawn(c.bin,c.args,{env,stdio:['ignore','pipe','pipe'],signal:AbortSignal.timeout(c.name==='registry'?15000:180000)})
  child.stdout.on('data',b=>output(b.toString()));child.stderr.on('data',b=>output(b.toString()))
  let code
  try{[code]=await once(child,'close')}catch{code=null}
  runs.push({name:c.name,exitCode:code,elapsedMs:Date.now()-started,passed:code===0})
 }
 return {mode,files:mode==='unit'?[unitFile]:files,runs,passed:runs.every(c=>c.passed),scope:'Actual local process exit status; does not certify external acceptance.'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode='all',unitFile=null]=process.argv.slice(2)
 const r=await runAcceptance({mode,unitFile,output:text=>process.stdout.write(text)})
 console.log(JSON.stringify({regression:r}))
 if(!r.passed)process.exitCode=1
}

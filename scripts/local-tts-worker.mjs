// Operator-installed optional eSpeak NG WASM, separate process; not bundled.
import {pathToFileURL} from 'node:url'
import {isAbsolute} from 'node:path'
let input='';for await(const c of process.stdin){input+=c;if(input.length>4096)throw Error('tts_input_limit')}
const {entry,text,language}=JSON.parse(input)
if(!isAbsolute(entry)||!/^([a-z]{2})(-[a-z]{2})?$/.test(language)||typeof text!=='string'||!text.trim()||text.length>500)throw Error('tts_config')
const {default:ESpeak}=await import(pathToFileURL(entry))
const engine=await ESpeak({arguments:['-w','output.wav','-v',language,'--',text],print:()=>{},printErr:()=>{}})
const bytes=Buffer.from(engine.FS.readFile('output.wav'))
if(bytes.length<100||bytes.length>1_500_000||bytes.subarray(0,4).toString()!=='RIFF'||bytes.subarray(8,12).toString()!=='WAVE')throw Error('tts_output')
process.stdout.write(bytes.toString('base64'))

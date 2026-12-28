import {readFileSync} from 'node:fs'
import {titanPredict} from '../src/model.ts'
const [path,features,format]=process.argv.slice(2)
if(!path||!features)throw Error('Usage: node scripts/infer-offline.mjs model.json "[1,0.1]" [quantized]')
console.log(JSON.stringify(titanPredict(JSON.parse(readFileSync(path,'utf8')),JSON.parse(features),format==='quantized'),null,2))

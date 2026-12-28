import {readFileSync} from 'node:fs'
import {predictAny} from '../src/advanced-model.mjs'
const [path,features,format]=process.argv.slice(2)
if(!path||!features)throw Error('Usage: node scripts/infer-offline.mjs model.json input-json [quantized]')
console.log(JSON.stringify(predictAny(JSON.parse(readFileSync(path,'utf8')),JSON.parse(features),format==='quantized'),null,2))

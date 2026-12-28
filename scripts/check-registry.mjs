import {loadRegistry,scopeSummary} from '../src/release-scope.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const items=JSON.parse(readFileSync(new URL('../docs/capabilities.json',import.meta.url),'utf8'))
assert.equal(items.length,1000);assert.equal(new Set(items.map(x=>x.id)).size,1000);assert.equal(new Set(items.map(x=>x.title.toLowerCase())).size,1000)
const distribution=Object.fromEntries(['V1','V2','V3'].map(r=>[r,items.filter(x=>x.release===r).length]));assert.deepEqual(distribution,{V1:300,V2:200,V3:500})
const groups=Object.values(items.filter(x=>x.release==='V1').reduce((g,x)=>(g[x.group]=(g[x.group]||0)+1,g),{}));assert.deepEqual(groups,[60,40,35,35,40,35,30,25])
for(const c of items)assert.ok(c.specification&&c.acceptance&&(c.status==='specified'||c.evidence.length))
console.log(JSON.stringify({total:items.length,distribution,v1Groups:groups,deliveryScope:scopeSummary(loadRegistry()),byStatus:items.reduce((g,x)=>(g[x.status]=(g[x.status]||0)+1,g),{})},null,2))

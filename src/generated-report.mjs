import {createHash,randomUUID} from 'node:crypto'
import {deflateSync} from 'node:zlib'
import {requireAccess} from './errors.mjs'
import {read,put,remove,count,list} from './enterprise-records.mjs'
import {modelResult} from './runtime.mjs'
const digest=b=>createHash('sha256').update(b).digest('hex')
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const engineering=u=>requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
// Deterministic PNG chart of observed holdout metrics, not generative AI.
function crc32(b){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(name,data){const n=Buffer.from(name),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([n,data])));return Buffer.concat([head,n,data,tail])}
function chart(values){
 const w=480,h=240,raw=Buffer.alloc(h*(1+w*3)),header=Buffer.alloc(13)
 header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const offset=y*(1+w*3)+1+x*3;let rgb=[17,25,38]
  if(y>=36&&y<=210&&(y===210||x===34))rgb=[138,151,172]
  for(let i=0;i<values.length;i++){const x0=65+i*140;if(x>=x0&&x<x0+90&&y>=210-Math.round(values[i]*170)&&y<210)rgb=[[63,204,219],[159,135,244],[142,206,160]][i]}
  raw.set(rgb,offset)
 }
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
export function generateReport(s,u,b){
 engineering(u);requireAccess(b.confirm===true,'confirmation_required',403)
 requireAccess(idOk(b.modelId)&&Number.isInteger(b.ttlHours)&&b.ttlHours>=1&&b.ttlHours<=168,'report_config')
 const r=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,b.modelId);requireAccess(r,'not_found',404)
 const m=modelResult(s,r).manifest.results,values=[m.holdout.accuracy,m.baselineAccuracy,m.quantizedHoldout?.accuracy].filter(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)
 requireAccess(values.length===3,'report_metrics_unavailable',409)
 const png=chart(values),id=randomUUID(),created=Date.now()
 const data={owner:u.id,modelId:r.id,modelDigest:r.digest,mime:'image/png',image:png.toString('base64'),sha256:digest(png),bytes:png.length,labels:['Holdout accuracy','Baseline accuracy','Quantized holdout accuracy'],values,created,expires:created+b.ttlHours*3600000,scope:'Deterministic visual report from measured model metrics; not AI-generated media.'}
 return s.tx(()=>{
  for(const row of list(s,u.tenant,'generated_report',100))if(row.data.expires<=created)remove(s,u.tenant,'generated_report',row.id)
  requireAccess(count(s,u.tenant,'generated_report')<100,'report_quota',429)
  put(s,u.tenant,'generated_report',id,data);s.audit(u.tenant,u.id,'report.generated',data.sha256);return {id,...data}
 })
}
export function reportGet(s,u,id){
 engineering(u);requireAccess(idOk(id),'report_id')
 const r=read(s,u.tenant,'generated_report',id);requireAccess(r?.data.owner===u.id&&r.data.expires>Date.now(),'not_found',404)
 const raw=Buffer.from(r.data.image,'base64');requireAccess(raw.length===r.data.bytes&&digest(raw)===r.data.sha256,'report_integrity',409)
 return {id,...r.data}
}
export function reportDelete(s,u,b){
 engineering(u);requireAccess(b.confirm===true,'confirmation_required',403)
 return s.tx(()=>{
  const r=read(s,u.tenant,'generated_report',b.id);requireAccess(r?.data.owner===u.id,'not_found',404)
  remove(s,u.tenant,'generated_report',b.id);s.audit(u.tenant,u.id,'report.deleted',r.data.sha256);return {id:b.id,deleted:true,scope:'Live encrypted asset removed; historical audit digests, database free pages and backups not guaranteed erased.'}
 })
}

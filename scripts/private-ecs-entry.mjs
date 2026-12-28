// Dedicated private staging entrypoint. Never used by the default local/runtime command.
// ECS task stays single-tenant and TITAN's PostgreSQL-TLS loopback guard stays enforced.
import {createServer,request} from 'node:http'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
if(process.env.TITAN_ECS_PRIVATE_STAGING!=='YES_PRIVATE_ALB_ONLY'||process.env.TITAN_DB_BACKEND!=='postgresql-tls'||process.env.TITAN_HOST!=='127.0.0.1'||process.env.TITAN_REQUIRE_MFA!=='1'||process.env.NODE_ENV!=='staging')throw Error('private_ecs_confirmation_required')
const ca=process.env.TITAN_RDS_CA_PEM
if(typeof ca!=='string'||!ca.includes('BEGIN CERTIFICATE')||ca.length>1024*1024)throw Error('approved_ca_required')
const dir=mkdtempSync(join(tmpdir(),'titan-ecs-')),file=join(dir,'rds-ca.pem')
writeFileSync(file,ca,{mode:0o600,flag:'wx'});delete process.env.TITAN_RDS_CA_PEM
const child=spawn(process.execPath,['src/server.mjs'],{stdio:'inherit',env:{...process.env,TITAN_PG_CA_FILE:file,PORT:'8080'}})
const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade','forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','x-real-ip','host'])
function filtered(headers){return Object.fromEntries(Object.entries(headers).filter(([k])=>!hop.has(k.toLowerCase())))}
const proxy=createServer((req,res)=>{
 if(typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(400);return res.end()}
 const upstream=request({hostname:'127.0.0.1',port:8080,path:req.url,method:req.method,headers:{...filtered(req.headers),host:'127.0.0.1:8080'},timeout:110000},r=>{res.writeHead(r.statusCode??502,filtered(r.headers));r.pipe(res)})
 upstream.on('timeout',()=>upstream.destroy());upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});res.end('{"status":"unavailable"}')})
 req.on('aborted',()=>upstream.destroy());res.on('close',()=>{if(!res.writableEnded)upstream.destroy()})
 req.pipe(upstream)
})
proxy.requestTimeout=15000;proxy.headersTimeout=10000
let stopping=false
const stop=()=>{if(stopping)return;stopping=true;proxy.close();proxy.closeAllConnections();child.kill('SIGTERM')}
process.on('SIGTERM',stop);process.on('SIGINT',stop)
child.once('error',()=>{stop();rmSync(dir,{recursive:true,force:true});process.exitCode=1})
child.once('exit',code=>{proxy.close();proxy.closeAllConnections();rmSync(dir,{recursive:true,force:true});process.exitCode=stopping?0:code||1})
proxy.listen(8081,'0.0.0.0');await once(proxy,'listening')

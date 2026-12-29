// A separate, explicitly authorized, synthetic-data-only profile. No overrides to
// the private Neon staging profile, DB role/RLS checks, or TLS verification.
import {requireAccess} from './errors.mjs'
export const RENDER_BACKEND='postgresql-neon-render-demo'
export function renderDemoGuard(env=process.env){
 const host=env.RENDER_EXTERNAL_HOSTNAME
 requireAccess(env.TITAN_DB_BACKEND===RENDER_BACKEND&&env.RENDER==='true'&&
  env.TITAN_RENDER_DEMO_CONFIRM==='YES_SYNTHETIC_RENDER_DEMO'&&
  env.NODE_ENV==='production'&&env.TITAN_HOST==='0.0.0.0'&&env.TITAN_REQUIRE_MFA==='1'&&
  env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'&&!env.TITAN_PRIVATE_TLS&&
  env.IS_PULL_REQUEST!=='true'&&typeof host==='string'&&
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com$/.test(host)&&
  env.RENDER_EXTERNAL_URL==='https://'+host,
  'render_demo_configuration_required',500)
 // Allow only the settings needed for this single-tenant demo. New provider
 // flags cannot inadvertently enable remote or metered work.
 const allowed=new Set(['TITAN_DB_BACKEND','TITAN_RENDER_DEMO_CONFIRM','TITAN_REQUIRE_MFA','TITAN_HOST','TITAN_NEON_RUNTIME_PASSWORD','TITAN_KEY','TITAN_PYTHON','TITAN_INLINE_WORKER','TITAN_DB'])
 requireAccess(!Object.keys(env).some(k=>k.startsWith('TITAN_')&&!allowed.has(k)&&env[k]),
  'render_demo_external_provider_forbidden',500)
 return {host,origin:'https://'+host}
}
export function renderProfile(env=process.env){
 return env.TITAN_DB_BACKEND===RENDER_BACKEND||env.RENDER==='true'?renderDemoGuard(env):null
}
export function renderRequest(profile,req,path){
 if(!profile)return
 // Docker's own internal health probe stays available, but not the API.
 if(path==='/health'&&req.method==='GET'&&
   ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&
   /^127\.0\.0\.1:\d+$/.test(req.headers.host||''))return
 requireAccess(req.headers.host===profile.host,'render_host_rejected',403)
 if(path==='/health'&&req.method==='GET')return
 requireAccess(req.headers['x-forwarded-proto']==='https','render_https_required',403)
 requireAccess(!req.headers.origin||req.headers.origin===profile.origin,'render_origin_rejected',403)
 if(req.method==='POST')requireAccess(req.headers.origin===profile.origin,'render_origin_required',403)
}

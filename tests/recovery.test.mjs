import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {issueRecovery,resetPassword} from '../src/recovery.mjs'
import {enrollAdmin,totp} from '../src/mfa.mjs'
test('operator-issued password recovery: one use, hash-only storage, tenant binding, expiration, session revocation',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s),password='Old password long enough!',newPassword='New password long enough!'
 try{const uid=createUser(s,{tenant:'alpha',username:'engineer',password,role:'engineer'});createUser(s,{tenant:'beta',username:'engineer',password,role:'engineer'});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 const req=async(path,body,token,expected)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j}
 const old=(await req('login',{tenant:'alpha',username:'engineer',password},null,200)).token
 const expired=issueRecovery(s,'alpha','engineer',Date.now()-16*60000);await req('recovery/reset',{tenant:'alpha',username:'engineer',code:expired.code,password:newPassword},null,401)
 const replaced=issueRecovery(s,'alpha','engineer'),fresh=issueRecovery(s,'alpha','engineer');assert.equal(s.get('SELECT digest FROM password_recovery WHERE user_id=?',uid).digest,sha(fresh.code))
 const body={tenant:'alpha',username:'engineer',code:fresh.code,password:newPassword}
 await req('recovery/reset',{...body,code:replaced.code},null,401);await req('recovery/reset',{...body,tenant:'beta'},null,401)
 assert.equal((await req('recovery/reset',body,null,200)).reset,true);await req('recovery/reset',body,null,401);await req('overview',undefined,old,401)
 await req('login',{tenant:'alpha',username:'engineer',password},null,401);assert.ok((await req('login',{tenant:'alpha',username:'engineer',password:newPassword},null,200)).token)
 assert.equal(s.get('SELECT count(*) n FROM password_recovery').n,0)
 assert.ok(s.get('SELECT id FROM audit WHERE event=? AND target=?','recovery.password_reset',uid));assert.ok(!JSON.stringify(s.all('SELECT * FROM audit')).includes(fresh.code))
 }finally{server.close();await once(server,'close');s.close()}
})
test('manager password recovery cannot bypass enrolled MFA; wrong code preserves token; replay denied',()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),password='Old password long enough!',secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000),now=step*30000
 try{const uid=createUser(s,{tenant:'alpha',username:'manager',password});enrollAdmin(s,'alpha','manager',secret,totp(secret,step-1),(step-1)*30000);const r=issueRecovery(s,'alpha','manager',now),b={tenant:'alpha',username:'manager',code:r.code,password:'New password long enough!'};assert.throws(()=>resetPassword(s,b,now),/mfa_required/);assert.throws(()=>resetPassword(s,{...b,totp:totp(secret,step-1)},now),/invalid_or_replayed_totp/);assert.ok(s.get('SELECT user_id FROM password_recovery WHERE user_id=?',uid));assert.equal(resetPassword(s,{...b,totp:totp(secret,step)},now).reset,true);assert.ok(s.get('SELECT user_id FROM admin_mfa WHERE user_id=?',uid));assert.throws(()=>resetPassword(s,{...b,totp:totp(secret,step)},now),/invalid_recovery/)
 }finally{s.close()}
})
test('TITAN-0172 password length verification: boundary acceptance and rejection',async()=>{
 const {passwordHash,passwordMatches}=await import('../src/store.mjs');for(const n of [14,128]){const p='x'.repeat(n);assert.equal(passwordMatches(p,passwordHash(p)),true)}for(const n of [0,13,129])assert.throws(()=>passwordHash('x'.repeat(n)),/password_length/)
})
test('TITAN-0173 salted scrypt password hashing: independent salts, correct match and denied wrong password',async()=>{
 const {passwordHash,passwordMatches}=await import('../src/store.mjs');const p='Original test password!';const a=passwordHash(p),b=passwordHash(p);assert.match(a,/^[0-9a-f]{32}:[0-9a-f]{128}$/);assert.notEqual(a.split(':')[0],b.split(':')[0]);assert.notEqual(a,b);assert.equal(passwordMatches(p,a),true);assert.equal(passwordMatches(p,b),true);assert.equal(passwordMatches('Incorrect test password!',a),false);assert.equal(passwordMatches(null,a),false)
})

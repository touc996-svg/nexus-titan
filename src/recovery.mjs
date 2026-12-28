import {randomBytes} from 'node:crypto'
import {sha,passwordHash} from './store.mjs'
import {checkAdmin} from './mfa.mjs'
import {requireAccess} from './errors.mjs'
// Trusted local operator must verify account ownership out of band before issuing.
// Secret is returned once, never written to audit or plaintext storage.
export function issueRecovery(s,tenant,username,now=Date.now()){
 const code=randomBytes(32).toString('hex')
 return s.tx(()=>{const u=s.get('SELECT id FROM users WHERE tenant=? AND username=? AND active=1',tenant,username);requireAccess(u,'account_not_found',404)
 s.run('INSERT INTO password_recovery VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,created=excluded.created',u.id,sha(code),now+15*60000,now)
 s.audit(tenant,u.id,'recovery.issued',u.id);return {code,expires:now+15*60000}})
}
export function resetPassword(s,b,now=Date.now()){
 requireAccess(typeof b.code==='string'&&/^[0-9a-f]{64}$/.test(b.code)&&typeof b.tenant==='string'&&typeof b.username==='string','invalid_recovery',401)
 const u=s.get('SELECT u.* FROM password_recovery r JOIN users u ON u.id=r.user_id WHERE r.digest=? AND r.expires>? AND u.active=1 AND u.tenant=? AND u.username=?',sha(b.code),now,b.tenant,b.username)
 requireAccess(u,'invalid_recovery',401)
 const hash=passwordHash(b.password)
 return s.tx(()=>{
 // Recheck under write lock. MFA remains enrolled and replay protected, even after a reset.
 const current=s.get('SELECT u.* FROM password_recovery r JOIN users u ON u.id=r.user_id WHERE r.digest=? AND r.expires>? AND u.active=1 AND u.tenant=? AND u.username=?',sha(b.code),now,b.tenant,b.username)
 requireAccess(current&&current.id===u.id,'invalid_recovery',401)
 checkAdmin(s,current,b.totp,process.env.TITAN_REQUIRE_MFA==='1'||process.env.NODE_ENV==='production',now)
 requireAccess(s.run('DELETE FROM password_recovery WHERE user_id=? AND digest=?',u.id,sha(b.code)).changes===1,'invalid_recovery',401)
 s.run('UPDATE users SET password=? WHERE id=?',hash,u.id);s.run('DELETE FROM sessions WHERE user_id=?',u.id)
 s.audit(u.tenant,u.id,'recovery.password_reset',u.id);return {reset:true}
 })
}

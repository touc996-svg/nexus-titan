import {X509Certificate,createHash} from 'node:crypto'
import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
// Only positive matches are reported. No matched substring or surrounding line is emitted.
const rules=[
 ['private_key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
 ['aws_access_key_id',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['github_token',/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
 ['api_secret_assignment',/\b(?:API_KEY|ACCESS_TOKEN|SECRET_KEY|PRIVATE_KEY|CLIENT_SECRET)\s*[:=]\s*["']([A-Za-z0-9_+\/=-]{24,})["']/i]
]
export function scanSecrets(text){
 requireAccess(typeof text==='string'&&Buffer.byteLength(text)<=512000,'scan_input_limit')
 const findings=[]
 for(const [index,line] of text.split(/\r?\n/).entries()){
  for(const [kind,rule] of rules){const hit=rule.exec(line);if(hit&&!(kind==='api_secret_assignment'&&/^(?:example|placeholder|synthetic|test|changeme|dummy|your[_-])/i.test(hit[1])))findings.push({line:index+1,kind})}
  requireAccess(findings.length<=500,'scan_findings_limit',413)
 }
 return {findings,lines:text.split(/\r?\n/).length,scope:'Bounded pattern detector; no secret values returned. False positives/negatives possible; no credential validation or comprehensive leak guarantee.'}
}
export function dependencyInventory(lock){
 requireAccess(lock?.lockfileVersion===3&&lock.packages&&typeof lock.packages==='object'&&!Array.isArray(lock.packages),'lockfile_v3_required')
 const entries=Object.entries(lock.packages);requireAccess(entries.length<=10000,'dependency_inventory_limit')
 const packages=entries.filter(([path])=>path!=='').map(([path,p])=>{
  requireAccess(typeof p.version==='string'&&path.startsWith('node_modules/'),'invalid_dependency_entry')
  const integrity=p.integrity??null,declared=typeof integrity==='string'&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)&&Buffer.from(integrity.slice(7),'base64').length===64
  return {path,version:p.version,integrity:declared?integrity:null,integrityDeclared:declared}
 })
 return {packages,missingIntegrity:packages.filter(x=>!x.integrityDeclared).length,scope:'Declared npm lockfile SHA-512 inventory; no installed-file integrity or vulnerability assessment.'}
}
export function verifyPackageBytes(bytes,integrity){
 requireAccess(Buffer.isBuffer(bytes)&&bytes.length<=16*1024*1024&&typeof integrity==='string'&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity),'package_integrity_input')
 return {verified:'sha512-'+createHash('sha512').update(bytes).digest('base64')===integrity,bytes:bytes.length}
}
export function certificateExpiry(pem,warningDays,now=Date.now()){
 requireAccess(typeof pem==='string'&&pem.length<=24000&&/^\s*-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(pem)&&(pem.match(/BEGIN CERTIFICATE/g)||[]).length===1,'certificate_input')
 requireAccess(Number.isInteger(warningDays)&&warningDays>=1&&warningDays<=365,'certificate_warning_days')
 let cert;try{cert=new X509Certificate(pem)}catch{throw new ApiError('certificate_invalid')}
 const end=Date.parse(cert.validTo),start=Date.parse(cert.validFrom);requireAccess(Number.isFinite(end)&&Number.isFinite(start),'certificate_date_invalid')
 const remainingDays=(end-now)/86400000,state=now<start?'not_yet_valid':now>=end?'expired':remainingDays<=warningDays?'expiring':'valid'
 return {fingerprint256:cert.fingerprint256,validFrom:cert.validFrom,validTo:cert.validTo,remainingDays,state,warningDays,scope:'Supplied X.509 leaf certificate validity dates; no network connection, chain trust or hostname validation.'}
}
export function securityCheck(s,u,kind,b){
 requireAccess(u.role==='manager','manager_required',403);requireAccess(b.confirm===true,'confirmation_required',403)
 const r=kind==='secret-scan'?scanSecrets(b.text):kind==='certificate-expiry'?certificateExpiry(b.pem,b.warningDays):null
 requireAccess(r,'unknown_security_check',404);s.audit(u.tenant,u.id,'security.'+kind,sha(r));return r
}

import {readFileSync,lstatSync} from 'node:fs'
import {X509Certificate,createPrivateKey} from 'node:crypto'
import {requireAccess} from './errors.mjs'
export function privateTLS(env=process.env){
 if(!env.TITAN_PRIVATE_TLS)return null
 requireAccess(env.TITAN_PRIVATE_TLS==='YES_LOCAL_TLS'&&(!env.TITAN_HOST||env.TITAN_HOST==='127.0.0.1'),'private_tls_loopback_only',500)
 requireAccess(env.TITAN_TLS_CERT_FILE&&env.TITAN_TLS_KEY_FILE,'tls_files_required',500)
 const certStat=lstatSync(env.TITAN_TLS_CERT_FILE),keyStat=lstatSync(env.TITAN_TLS_KEY_FILE)
 requireAccess(certStat.isFile()&&!certStat.isSymbolicLink()&&certStat.size<=64000&&keyStat.isFile()&&!keyStat.isSymbolicLink()&&keyStat.size<=64000&&(keyStat.mode&0o077)===0,'tls_file_permissions',500)
 const cert=readFileSync(env.TITAN_TLS_CERT_FILE),key=readFileSync(env.TITAN_TLS_KEY_FILE),x=new X509Certificate(cert)
 requireAccess(x.checkIP('127.0.0.1')&&Date.parse(x.validFrom)<=Date.now()&&Date.parse(x.validTo)>Date.now()&&x.checkPrivateKey(createPrivateKey(key)),'tls_certificate_invalid',500)
 return {cert,key,minVersion:'TLSv1.2'}
}

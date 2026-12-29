// Executed in the actual candidate image, without credentials or network.
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const os=Object.fromEntries(readFileSync('/etc/os-release','utf8').split('\n').filter(l=>/^[A-Z_]+=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^"|"$/g,'')]}))
assert.equal(process.getuid(),1000)
assert.equal(process.getgid(),1000)
assert.equal(os.ID,'ubuntu');assert.equal(os.VERSION_ID,'24.04')
assert.ok(!existsSync('/usr/local/bin/npm'))
const system=execFileSync('dpkg-query',['-W','-f=${Package}\\t${Version}\\t${db:Status-Abbrev}\\n'],{encoding:'utf8'}).split('\n').filter(Boolean).map(l=>l.split('\t')).filter(p=>p[2]==='ii ').map(([name,version])=>({name,version}))
assert.ok(system.length>10)
const python=JSON.parse(execFileSync(process.env.TITAN_PYTHON, ['-c', 'import json,sys,sqlite3,ssl,importlib.metadata as m,importlib.util as u; assert u.find_spec("pip") is None and u.find_spec("setuptools") is None; print(json.dumps({"version":sys.version.split()[0],"sqlite":sqlite3.sqlite_version,"openssl":ssl.OPENSSL_VERSION,"packages":[{"name":x,"version":m.version(x)} for x in ("numpy","Pillow")]}))'],{encoding:'utf8'}))
const node=['pg','@simplewebauthn/server'].map(name=>({name,version:JSON.parse(readFileSync('/app/node_modules/'+name+'/package.json','utf8')).version}))
await import('pg'); await import('@simplewebauthn/server'); await import('node:sqlite')
const removalEvidence=JSON.parse(execFileSync('sh',['/usr/local/share/titan/runtime-absence.sh'],{encoding:'utf8'}))
console.log(JSON.stringify({removalEvidence,os:{id:os.ID,version:os.VERSION_ID},uid:process.getuid(),gid:process.getgid(),architecture:process.arch,system,node,python,runtime:process.versions}))

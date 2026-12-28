import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

test('functional container receipt checks reject wrong image, missing phase, changed digests and false receipts without overriding scan gate',()=>{
 const code = `
import json,runpy
m=runpy.run_path('scripts/record-container-functional-evidence.py')
image='sha256:'+'a'*64
base='sha256:'+'b'*64
rows=[{'candidateImageId':image,'baselineImageId':base}]
rows += [dict(capabilityId=k,**m['SPECS'][k][0]) for k in list(m['SPECS'])[2:]]
rows += [dict(phase=p,artifact='c'*64,classification=1,auditInvalid=0) for p in ['seed','candidate','rollback']]
def log(rows): return '\\n'.join(json.dumps(r,separators=(',',':')) for r in rows)+'\\nPASS: real local image rollback, same persisted trained model and verified inference/audit; synthetic volume only.'
m['validate_rollback'](log(rows),image)
def deny(rows, image=image):
    try: m['validate_rollback'](log(rows),image)
    except ValueError: return
    raise AssertionError('invalid receipt accepted')
deny(rows,'sha256:'+'d'*64)
deny(rows[:-1])
deny(rows[:-1]+[dict(rows[-1],artifact='d'*64)])
deny([rows[0],dict(rows[1],persistedModelAndAudit=False),*rows[2:]])
deny(rows+[rows[1]])
report={'ArtifactType':'container_image','CreatedAt':'2026-12-28','Metadata':{'ImageID':image,'OS':{'Family':'debian'}},'Results':[{'Class':'os-pkgs','Vulnerabilities':[{'VulnerabilityID':'TEST-ONLY','PkgName':'fixture','Severity':'HIGH'}]}]}
assert not runpy.run_path('scripts/vulnerability-gate.py')['evaluate'](report,image)['passed']
print('PASS: receipt parser unit fixtures (not Docker acceptance); HIGH gate remains closed')
`
 const r=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',code],{encoding:'utf8'})
 assert.equal(r.status,0,r.stderr)
 console.log(r.stdout.trim())
})

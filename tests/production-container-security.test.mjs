import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

test('production security gate retains actual baseline and rejects lower-severity historic findings, vendor holds, omitted packages and image mismatches',()=>{
 const code=`
import copy,json,runpy
m=runpy.run_path('scripts/production-container-gate.py')
old=json.load(open('evidence/priority-closeout/security/trivy-after-inventory.json'))
assert len(old['blockingFindings']) == 78
image='sha256:'+'d'*64
system=[dict(name=x,version='1') for x in ['libc6','dpkg','util-linux','libsqlite3-0','libexpat1','python3.12-minimal','libpython3.12-stdlib','libstdc++6','mount','libmount1','libtinfo6','base-files']]
node=[dict(name='pg',version='8.16.3'),dict(name='@simplewebauthn/server',version='13.3.3')]
python=[dict(name='numpy',version='2.3.5'),dict(name='Pillow',version='13.0.0')]
inv=dict(imageId=image,os=dict(id='ubuntu',version='24.04'),uid=1000,gid=1000,architecture='arm64',system=system,node=node,python=dict(packages=python))
def result(kind,items): return dict(Type=kind,Class='os-pkgs' if kind=='ubuntu' else 'lang-pkgs',Packages=[dict(Name=p['name'].lower(),Version=p['version']) for p in items],Vulnerabilities=[])
report=dict(ArtifactType='container_image',CreatedAt='2026-12-28',Metadata=dict(ImageID=image,OS=dict(Family='ubuntu',Name='24.04')),Results=[result('ubuntu',system),result('node-pkg',node),result('python-pkg',python)])
run=lambda r,i=inv:m['evaluate'](r,i,old,image)
clean=run(report)
assert clean['originalTrivyGatePassed'] and not clean['passed'] and len(clean['vendorHolds'])==4
assert not clean['coverageErrors']
assert len(clean['historicalComparison'])==26
assert all(r['status']=='not_reported_not_independently_proven_fixed' for r in clean['historicalComparison'])
r=copy.deepcopy(report);r['Results'][0]['Packages'].pop()
assert 'ubuntu' in run(r)['coverageErrors']
r=copy.deepcopy(report);r['Results'][1]['Packages']=[]
assert 'node-pkg' in run(r)['coverageErrors']
r=copy.deepcopy(report);r['Results'][2]['Packages'][0]['Version']='0'
assert 'python-pkg' in run(r)['coverageErrors']
r=copy.deepcopy(report);r['Results'][0]['Vulnerabilities']=[dict(VulnerabilityID=old['blockingFindings'][0]['VulnerabilityID'],PkgName='util-linux',Severity='LOW',InstalledVersion='1')]
assert run(r)['originalTrivyGatePassed'] and len(run(r)['additionalSeverityOrHistoricalBlocks'])==1
r=copy.deepcopy(report);r['Results'][0]['Vulnerabilities']=[dict(VulnerabilityID='TEST-OTHER',PkgName='dpkg',Severity='MEDIUM',VendorSeverity={'nvd':3})]
assert len(run(r)['additionalSeverityOrHistoricalBlocks'])==1
r['Results'][0]['Vulnerabilities'][0]['Severity']='HIGH'
assert not run(r)['originalTrivyGatePassed']
def deny(r,i):
    try: run(r,i)
    except ValueError:return
    raise AssertionError('invalid input was accepted')
deny(report,dict(inv,imageId='sha256:'+'a'*64))
deny(report,dict(inv,uid=0))
r=copy.deepcopy(report);r['Results'][0]['ModifiedFindings']=[{'id':'suppressed'}]
deny(r,inv)
print('PASS: 78 real prior findings, 26 CVEs, synthetic candidate coverage and blocking controls; no image scan claimed')
`
 const r=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',code],{encoding:'utf8'})
 assert.equal(r.status,0,r.stderr);console.log(r.stdout.trim())
})

test('production image keeps package metadata, old security floors plus vendor backports, nonroot and strict CI gate wiring',()=>{
 const docker=readFileSync('Dockerfile','utf8'),scan=readFileSync('scripts/scan-container.sh','utf8'),ci=readFileSync('.github/workflows/titan-ci.yml','utf8'),floors=readFileSync('scripts/ubuntu-security-floors.sh','utf8')
 assert.match(docker,/ARG OS_IMAGE=ubuntu:24\.04/)
 assert.match(docker,/FROM os-runtime AS python-deps/)
 assert.match(docker,/FROM os-runtime AS runtime/)
 assert.match(docker,/USER 1000:1000/)
 assert.match(docker,/find \/ -xdev -type f -perm \/6000/)
 assert.doesNotMatch(docker,/rm[^\n]*\/var\/lib\/dpkg/)
 for(const term of ['2.39.3-9ubuntu6.7','2.6.1-2ubuntu0.8','3.45.1-1ubuntu2.12','2.39-0ubuntu8.14','3.12.3-1ubuntu0.18'])assert.ok(floors.includes(term))
 assert.match(scan,/--ignore-unfixed=false/)
 assert.match(scan,/--list-all-pkgs/)
 assert.match(scan,/--severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL/)
 assert.match(scan,/vulnerability-gate\.py/)
 assert.match(scan,/production-container-gate\.py/)
 assert.match(scan,/test "\$raw_status" -eq 0 && test "\$strict_status" -eq 0/)
 assert.match(ci,/sh scripts\/scan-container\.sh/)
 assert.match(ci,/if: always\(\)/)
 console.log('PASS: static security wiring assertions only; actual Docker/Trivy required')
})

test('actual Mac Ubuntu scan projection matches all 109 packages; reviewed dpkg fix requires exact coverage and no reported CVE',()=>{
 const code=`
import copy,hashlib,json,runpy
from pathlib import Path
m=runpy.run_path('scripts/production-container-gate.py')
root=Path('evidence/production-security')
invpath=root/'ubuntu-mac-runtime-inventory.json'
assert hashlib.sha256(invpath.read_bytes()).hexdigest()=='547c929e1f78e93cf4f963d723d82671f6be994a758089e53c4a99c4c99c84c2'
inv=json.loads(invpath.read_text())
report=json.loads((root/'ubuntu-mac-scan-projection.json').read_text())
old=json.load(open('evidence/priority-closeout/security/trivy-after-inventory.json'))
run=lambda r=report,i=inv:m['evaluate'](r,i,old,inv['imageId'])
out=run()
assert out['originalTrivyGatePassed'] and not out['passed']
assert out['coverage']['ubuntu']['runtimePackages']==109
assert out['coverage']['ubuntu']['scannerPackages']==109
assert not out['coverageErrors']
assert len(out['additionalSeverityOrHistoricalBlocks'])==7
assert len(out['vendorHolds'])==3
assert [v['id'] for v in out['vendorFixesVerified']]==['CVE-2026-91094']
os=next(r for r in report['Results'] if r['Type']=='ubuntu')
def osresult(r): return next(x for x in r['Results'] if x['Type']=='ubuntu')
for field,value in [('Epoch',999),('Release','999')]:
    r=copy.deepcopy(report)
    next(p for p in osresult(r)['Packages'] if p['Name']=='dpkg')[field]=value
    assert 'ubuntu' in run(r)['coverageErrors'] and not run(r)['vendorFixesVerified']
r=copy.deepcopy(report); osresult(r)['Packages'].pop()
assert 'ubuntu' in run(r)['coverageErrors']
r=copy.deepcopy(report); i=copy.deepcopy(inv)
p=next(p for p in osresult(r)['Packages'] if p['Name']=='dpkg')
p.update(Version='1.22.6ubuntu6.6',Epoch=0,Release='')
next(p for p in i['system'] if p['name']=='dpkg')['version']='1.22.6ubuntu6.6'
assert not run(r,i)['coverageErrors']
assert not run(r,i)['vendorFixesVerified'] and len(run(r,i)['vendorHolds'])==4
r=copy.deepcopy(report)
osresult(r)['Vulnerabilities'].append(dict(VulnerabilityID='CVE-2026-91094',PkgName='dpkg',Severity='MEDIUM',InstalledVersion='1.22.6ubuntu6.7'))
assert not run(r)['vendorFixesVerified'] and len(run(r)['vendorHolds'])==4
print('PASS: real Mac scan projection, 109 exact package versions, dpkg vendor fix, retained supplemental findings and holds; mutation denials passed')
`
 const r=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',code],{encoding:'utf8'})
 assert.equal(r.status,0,r.stderr);console.log(r.stdout.trim())
})

test('GnuTLS removal requires clean two-way package coverage, live file checks and no reported CVE; other CVEs stay blocked',()=>{
 const code=`
import copy,json,runpy
from pathlib import Path
m=runpy.run_path('scripts/production-container-gate.py')
root=Path('evidence/production-security')
i=json.loads((root/'ubuntu-mac-runtime-inventory.json').read_text())
r=json.loads((root/'ubuntu-mac-scan-projection.json').read_text())
old=json.load(open('evidence/priority-closeout/security/trivy-after-inventory.json'))
run=lambda r,i:m['evaluate'](r,i,old,i['imageId'])
assert len(run(r,i)['closeoutHolds'])==7
# Counterfactual mutations exercise gate logic ONLY; not new image evidence.
rm={'apt','libapt-pkg6.0t64','libgnutls30t64'}
i['system']=[p for p in i['system'] if p['name'] not in rm]
os=next(x for x in r['Results'] if x['Type']=='ubuntu')
os['Packages']=[p for p in os['Packages'] if p['Name'] not in rm]
os['Vulnerabilities']=[p for p in os['Vulnerabilities'] if p['PkgName'] not in rm]
assert not run(r,i)['componentRemovalsVerified']
i['removalEvidence']={key:True for key in m['REMOVAL_FLAGS']}
out=run(r,i)
assert len(out['componentRemovalsVerified'])==2 and len(out['closeoutHolds'])==5 and not out['passed']
fake=copy.deepcopy(i);fake['removalEvidence']['gnutlsLibraryFilesAbsent']=False
assert not run(r,fake)['componentRemovalsVerified']
fake=copy.deepcopy(r);next(x for x in fake['Results'] if x['Type']=='ubuntu')['Packages'].append({'Name':'libgnutls30t64','Version':'3.8.3','Release':'1.1ubuntu3.6'})
assert 'ubuntu' in run(fake,i)['coverageErrors'] and not run(fake,i)['componentRemovalsVerified']
os['Vulnerabilities'].append({'VulnerabilityID':'CVE-2026-88647','PkgName':'libgnutls30t64','Severity':'MEDIUM'})
assert len(run(r,i)['componentRemovalsVerified'])==1 and not run(r,i)['passed']
print('PASS: removal evidence logic only; actual image purge and scan still required')
`
 const r=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',code],{encoding:'utf8'})
 assert.equal(r.status,0,r.stderr);console.log(r.stdout.trim())
})

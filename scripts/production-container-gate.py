"""Additional release gate: real package coverage and historical CVE continuity.
Trivy's unfiltered original HIGH/CRITICAL check remains mandatory.
"""
import argparse
import collections
import hashlib
import json
import re
import runpy
from pathlib import Path

# Canonical status reviewed 2026-12-28. This is a supplementary deny list,
# never an exception list. Remove a hold only with reviewed vendor fix evidence.
HOLDS = {
    'CVE-2026-78410': {'source': 'util-linux', 'packages': ['util-linux','mount','libmount1'], 'status': 'vendor ignored, changes too intrusive'},
    'CVE-2026-91094': {'source': 'dpkg', 'packages': ['dpkg'], 'status': 'vendor vulnerable'},
    'CVE-2026-154739': {'source': 'sqlite3', 'packages': ['libsqlite3-0','sqlite3'], 'status': 'vendor vulnerable'},
    'CVE-2026-154740': {'source': 'sqlite3', 'packages': ['libsqlite3-0','sqlite3'], 'status': 'vendor vulnerable'},
}

def require(condition, message):
    if not condition:
        raise ValueError(message)

def pair(p):
    return (p['name'].lower(), p['version'])

def scanner_pair(p, kind):
    """Trivy's dpkg analyzer may emit upstream, epoch and revision separately.
    Reconstruct the precise installed version; never match on name alone.
    Node/Python versions are deliberately left untouched.
    """
    name, version = p['Name'], p['Version']
    require(isinstance(name,str) and name and isinstance(version,str) and version and not any(c.isspace() for c in version), 'Invalid scanner package identity')
    if kind == 'ubuntu':
        epoch, release = p.get('Epoch',0), p.get('Release','')
        require(type(epoch) is int and epoch >= 0, 'Invalid Debian epoch')
        require(isinstance(release,str) and (not release or re.fullmatch(r'[a-zA-Z0-9.+~]+',release)), 'Invalid Debian revision')
        if epoch:
            version = str(epoch)+':'+version
        if release:
            version += '-'+release
    return name.lower(), version


# Canonical USN-9815-1 / OSV USN-9815-1 explicitly names both the CVE and
# Noble fixed binary version. Require exact installed/scanned version plus
# absence of the CVE, with full coverage. Unknown newer versions retain the
# explicit hold until their vendor lineage is reviewed.
REVIEWED_FIXES = {
    'CVE-2026-91094': {'package':'dpkg','version':'1.22.6ubuntu6.7',
                     'advisory':'https://ubuntu.com/security/notices/USN-9815-1',
                     'corroboration':'https://osv.dev/vulnerability/USN-9815-1'},
}


# All seven closeout CVEs stay explicit even if scanner data changes.
# GnuTLS can be resolved by actual removal of the affected OS component.
# The SQLite/DTLS issues also require embedded-library review; absence of a
# distro package alone cannot establish a fix for these runtimes.
CLOSEOUT = {
    'CVE-2026-78410': 'util-linux',
    'CVE-2026-154739': 'sqlite',
    'CVE-2026-154740': 'sqlite',
    'CVE-2026-145577': 'sqlite',
    'CVE-2026-88647': 'gnutls',
    'CVE-2026-95184': 'gnutls',
    'CVE-2026-95690': 'openssl',
}
REMOVAL_FLAGS = ('aptAndGnutlsPackagesAbsent','aptExecutablesAbsent',
                 'gnutlsLibraryFilesAbsent','gnutlsLinkerCacheAbsent')

def evaluate(report, inv, old, expected):
    base = runpy.run_path('scripts/vulnerability-gate.py')['evaluate'](report, expected)
    require(re.fullmatch('sha256:[0-9a-f]{64}', expected), 'Invalid image ID')
    require(inv.get('imageId') == expected, 'Runtime inventory image mismatch')
    require(report['Metadata']['OS']['Family'] == 'ubuntu' and str(report['Metadata']['OS']['Name']).startswith('24.04'), 'Unsupported or undetected OS')
    require(inv.get('os') == {'id':'ubuntu','version':'24.04'} and inv.get('uid') == 1000 and inv.get('gid') == 1000, 'Runtime identity mismatch')
    require(inv.get('architecture') in ('arm64','x64'), 'Unsupported runtime architecture')
    prior = old['blockingFindings']
    require(old['summary']['passed'] is False and len(prior)==78 and len({p['VulnerabilityID'] for p in prior})==26, 'Historical evidence incomplete')
    require(all(p['Severity']=='HIGH' for p in prior), 'Historical severity mismatch')
    required = {'ubuntu':inv['system'], 'node-pkg':inv['node'], 'python-pkg':inv['python']['packages']}
    require(len(required['ubuntu']) > 10 and {'libc6','dpkg','util-linux','libsqlite3-0','libexpat1','python3.12-minimal'} <= {p['name'] for p in required['ubuntu']}, 'Incomplete system inventory')
    require({p['name'] for p in required['node-pkg']} == {'pg','@simplewebauthn/server'}, 'Incomplete Node inventory')
    require({p['name'].lower() for p in required['python-pkg']} == {'numpy','pillow'}, 'Incomplete Python inventory')
    coverage = {}
    os_detected = set()
    for kind, packages in required.items():
        detected = {scanner_pair(p,kind) for result in report['Results'] if result['Type']==kind for p in result.get('Packages',[])}
        # Every actual installed OS package/version must appear in the scan.
        missing = sorted({pair(p) for p in packages}-detected)
        coverage[kind]={'runtimePackages':len(packages),'scannerPackages':len(detected),'missing':missing}
        if kind == 'ubuntu':
            os_detected = detected
            coverage[kind]['unexpected'] = sorted(detected-{pair(p) for p in packages})
    errors = [k for k,v in coverage.items() if v['missing'] or v.get('unexpected') or not v['scannerPackages']]
    previous = {p['VulnerabilityID'] for p in prior}
    current = collections.defaultdict(list)
    additional = []
    for result in report['Results']:
        require(not result.get('ModifiedFindings') and not result.get('SuppressedFindings'), 'Suppressed or modified findings are prohibited')
        for v in result.get('Vulnerabilities',[]) or []:
            cid = v['VulnerabilityID']
            row = {'id':cid,'package':v['PkgName'],'installedVersion':v.get('InstalledVersion',''),'severity':v['Severity'],'fixedVersion':v.get('FixedVersion',''),'status':v.get('Status','')}
            current[cid].append(row)
            # A reported previous HIGH still blocks even when selected vendor
            # severity is lower. Also honor NVD/source HIGH/CRITICAL in any
            # reported finding without altering the original scanner count.
            vendor = v.get('VendorSeverity') or {}
            if cid in previous or any(isinstance(x,int) and x >= 3 for x in vendor.values()):
                if v['Severity'] not in ('HIGH','CRITICAL'):
                    additional.append(row)
    installed_versions = {pair(p) for p in required['ubuntu']}
    installed = {name for name,_ in installed_versions}
    verified_fixes = []
    for cid, fix in REVIEWED_FIXES.items():
        if not errors and not current.get(cid) and (fix['package'],fix['version']) in installed_versions:
            # A complete scanner identity match is already required above.
            verified_fixes.append(dict(id=cid, **fix, evidence='exact runtime and scanner package version; CVE absent in actual report'))
    cleared = {f['id'] for f in verified_fixes}
    vendor_holds = [dict(id=cid, **data, installed=sorted(installed.intersection(data['packages'])), advisory='https://ubuntu.com/security/'+cid)
                    for cid,data in HOLDS.items() if installed.intersection(data['packages']) and cid not in cleared]
    # Both live package inventory and scanner must independently agree.
    # Actual file/linker checks are captured from the exact candidate image.
    # Presence of any GnuTLS-named OS package or a CVE in the scan vetoes removal.
    absence = inv.get('removalEvidence') or {}
    removed_names = installed | {name for name,_ in os_detected}
    gnutls_absent = (not errors
                     and not any('gnutls' in n or n in ('apt','libapt-pkg6.0t64') for n in removed_names)
                     and all(absence.get(f) is True for f in REMOVAL_FLAGS))
    verified_removals = []
    closeout_holds = []
    for cid, component in CLOSEOUT.items():
        if component == 'gnutls' and gnutls_absent and not current.get(cid):
            verified_removals.append({'id':cid,'component':component,'evidence':'affected OS package absent in both inventories; runtime native filename and linker cache checks passed; CVE absent in full scan','scope':'OS component removal, not a statement about unenumerated static library code'})
        else:
            closeout_holds.append({'id':cid,'component':component,'advisory':'https://ubuntu.com/security/'+cid,'status':'reviewed vendor fix or verified component removal still required'})
    comparison = [{'id':cid,'priorFindings':sum(v['VulnerabilityID']==cid for v in prior),
                   'candidateFindings':current[cid],
                   'status':'reported' if current[cid] else ('vendor_fixed_version_verified' if cid in cleared else 'not_reported_not_independently_proven_fixed')} for cid in sorted(previous)]
    return {**base,'originalTrivyGatePassed':base['passed'],'coverage':coverage,'coverageErrors':errors,
            'previousHigh':78,'previousUniqueCVEs':26,'baselineImageId':old['summary']['imageId'],
            'historicalComparison':comparison,'additionalSeverityOrHistoricalBlocks':additional,
            'vendorHolds':vendor_holds,'vendorFixesVerified':verified_fixes,'closeoutHolds':closeout_holds,'componentRemovalsVerified':verified_removals,'passed':base['passed'] and not errors and not additional and not vendor_holds and not closeout_holds,
            'productionReady':False,
            'scope':'Unfiltered actual image scan, runtime coverage, historical CVE continuity and reviewed vendor holds; not independent production acceptance.'}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('report','inventory','baseline','sbom','out'):
        p.add_argument('--'+key,type=Path,required=True)
    p.add_argument('--image-id',required=True)
    a=p.parse_args()
    try:
        read=lambda f:json.loads(f.read_text())
        sbom=read(a.sbom)
        require(sbom.get('bomFormat')=='CycloneDX' and isinstance(sbom.get('components'),list) and len(sbom['components'])>10, 'SBOM missing or incomplete')
        result=evaluate(read(a.report),read(a.inventory),read(a.baseline),a.image_id)
        result['sbomComponents']=len(sbom['components'])
        if result['componentRemovalsVerified']:
            names = {str(c.get('name','')).lower() for c in sbom['components']}
            require(not any('gnutls' in n or n in ('apt','libapt-pkg6.0t64') for n in names),
                    'SBOM contradicts GnuTLS component removal')
        result['sourceSha256']={k:hashlib.sha256(getattr(a,k).read_bytes()).hexdigest() for k in ('report','inventory','baseline','sbom')}
    except (ValueError, KeyError, TypeError, OSError) as e:
        result={'passed':False,'productionReady':False,'imageId':a.image_id,'validationError':str(e)}
    a.out.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k not in ('historicalComparison','additionalSeverityOrHistoricalBlocks')},indent=2))
    return 0 if result['passed'] else 1

if __name__=='__main__':
    raise SystemExit(main())

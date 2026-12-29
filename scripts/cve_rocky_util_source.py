#!/usr/bin/env python3
"""Review the exact signed Rocky util-linux SRPM and its fully patched tree.

Caller must verify RPM signatures before extracting the RPM. The exact reviewed
SRPM digest is pinned here; an update requires a new source review.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

SRPM='util-linux-2.37.4-28.el9_9.1.src.rpm'
SRPM_SHA='a6e9e0a5163a2e74f11f7c49f89d8a1c0d44bb4566f7fcf1af57bcba16cf8713'
NOTE_PATCH='0094-libmount-pin-the-mount-target-for-non-root-users-CVE.patch'
NOTE_SHA='2f0ba59a854860bcdc40474b7726cc5b51302da7010d01be38ccb8349aba5452'
MARKERS=(b'X-mount.owner',b'X-mount.group',b'X-mount.mode',b'hook_owner.c')
PATCH_COUNT=96
TREE_SHA='62a4d870cb97014348651d28722dce539e710048c2258c1d97fd0e3080646fce'


def require(condition,message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check_file(p,data):
    require(p.name!='hook_owner.c' and not any(m in data for m in MARKERS),
            'Unreviewed mount owner-hook source present: '+str(p))


def scan_tree(root):
    rows=[]
    for p in sorted(root.rglob('*'),key=lambda p:p.relative_to(root).as_posix()):
        rel=p.relative_to(root)
        if '.git' in rel.parts:
            continue
        if p.is_symlink():
            data=os.readlink(p).encode()
            check_file(p,data)
            rows.append([rel.as_posix(),'symlink',sha(data)])
        elif p.is_file():
            data=p.read_bytes()
            check_file(p,data)
            rows.append([rel.as_posix(),'file',sha(data)])
    require(len(rows)>500,'incomplete util-linux source tree')
    return len(rows),sha(json.dumps(rows,separators=(',',':')).encode())


def review_payloads(rpm_dir):
    for p in sorted(rpm_dir.iterdir()):
        if not p.is_file() or p.is_symlink() or '.tar.' in p.name:
            continue
        data=p.read_bytes()
        if p.name==NOTE_PATCH:
            # Only this exact inspected, signed patch has marker references
            # in its pre-diff backport notes. No hunk content is exempt.
            require(sha(data)==NOTE_SHA,'reviewed vendor note patch changed')
            head,sep,diff=data.partition(b'\ndiff --git ')
            require(sep and all(m in head for m in MARKERS),'reviewed note context changed')
            check_file(p,sep+diff)
        else:
            check_file(p,data)
    require((rpm_dir/NOTE_PATCH).is_file(),'reviewed vendor note missing')


def source_review(srpm,rpm_dir,root):
    require(srpm.name==SRPM and sha(srpm.read_bytes())==SRPM_SHA,
            'unreviewed util-linux source RPM identity')
    before_count,before_sha=scan_tree(root)
    review_payloads(rpm_dir)
    spec=(rpm_dir/'util-linux.spec').read_text()
    prep=spec.split('\n%prep\n',1)[1].split('\n%build\n',1)[0].strip()
    require(prep=='%autosetup -p1 -Sgit -n %{name}-%{upstream_version}',
            'unreviewed vendor source preparation')
    patches=re.findall(r'^Patch(\d+):[ \t]+([^\s]+)[ \t]*$',spec,re.M)
    require([int(n) for n,_ in patches]==list(range(PATCH_COUNT)),
            'incomplete or reordered vendor patch list')
    require(len({p for _,p in patches})==PATCH_COUNT and
            all(Path(p).name==p and (rpm_dir/p).is_file() for _,p in patches),
            'missing or duplicate vendor patch')
    env={**os.environ,'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null'}
    def git(*args):
        subprocess.run(['git','-c','core.autocrlf=false',*args],cwd=root,env=env,
                       check=True,stdout=subprocess.DEVNULL)
    git('init','-q')
    git('add','-A')
    git('-c','user.name=TITAN source review','-c','user.email=review@invalid',
        'commit','-qm','Signed vendor source archive')
    for _,p in patches:
        git('apply','--index','--binary','--whitespace=nowarn',str((rpm_dir/p).resolve()))
    count,tree_sha=scan_tree(root)
    evidence={'sourceRpm':SRPM,'sourceSha256':SRPM_SHA,
              'ownerHookMarkersAbsent':True,'filesChecked':count,
              'baseFilesChecked':before_count,'baseTreeSha256':before_sha,
              'vendorPatchesApplied':len(patches),'patchedTreeSha256':tree_sha,
              'reviewedNotePatch':NOTE_PATCH,'reviewedNotePatchSha256':NOTE_SHA}
    validate_proof(evidence)
    return evidence


def validate_proof(evidence):
    require(evidence['sourceRpm']==SRPM and evidence['sourceSha256']==SRPM_SHA
            and evidence['ownerHookMarkersAbsent'] is True
            and evidence['filesChecked']>500 and evidence['baseFilesChecked']>500
            and re.fullmatch(r'[0-9a-f]{64}',evidence['baseTreeSha256'])
            and evidence['vendorPatchesApplied']==PATCH_COUNT
            and evidence['patchedTreeSha256']==TREE_SHA
            and evidence['reviewedNotePatch']==NOTE_PATCH
            and evidence['reviewedNotePatchSha256']==NOTE_SHA,
            'fully applied util-linux source review missing')


if __name__=='__main__':
    srpm,rpm_dir,root,out=map(Path,sys.argv[1:])
    result=source_review(srpm,rpm_dir,root)
    out.write_text(json.dumps(result,indent=2,sort_keys=True)+'\n')
    print('PASS: all signed vendor patches applied and owner-hook markers absent')

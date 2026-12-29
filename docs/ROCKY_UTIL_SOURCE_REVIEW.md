# Rocky util-linux source verification correction

The previous literal-marker scan stopped at the explanatory pre-diff notes of
vendor patch 0094. The downloaded Rocky source RPM
`util-linux-2.37.4-28.el9_9.1.src.rpm` was inspected directly: its RPM header
signature passed GPG verification using Rocky Linux 9's published key
fingerprint 21CB256AE16FC54C6E652949702D426D350D275D, and the SHA-256 of the
compressed payload matched the signed header. The package's SHA-256 is pinned
in the review helper. Rocky key reference:
https://rockylinux.org/resources/gpg-key-info

The review applied all 96 patches in the signed spec's declared order using
Git, as the spec does. It checked the base source (2,749 files/links), every
patch payload, and the fully patched tree (2,753 files/links). The exact patch
0094's pre-diff notes explicitly describe absent features; its actual diff
does not contain the markers. No other patch's prose is exempt. The final
source tree contains none of the four owner-hook markers. The exact reviewed
SRPM, note patch, final tree digest and patch count are mandatory. The binary
and RPM checks and unfiltered Trivy / historical continuity gates still run.

This is source review, not a successful Docker image build or an assertion
that CVE-2026-78410 or any other CVE is closed in a production image. The
candidate must still pass full runtime, regression, scanner and rollback
acceptance. The currently deployed application, original Ubuntu Dockerfile,
registry and production gate are unchanged.

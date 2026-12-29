# Local Render-profile acceptance

Baseline commit 36a95f8; tested on the workspace Linux environment using Node
24.24.0 and Python 3.13 with NumPy 2.3.5. Full Node regression: 360/360.
Python ML: 12/12. The four new tests cover profile fail-closed configuration,
private staging guard preservation, exact host/HTTPS/origin policy, and actual
HTTP authentication and authorization against a disposable SQLite fixture
adapter. This is NOT actual Neon or Render execution. Registry: 350 evidence
links, 650 backlog, 1,000 identifiers unchanged. Historical Mac Rocky gate
report, runtime inventory and SBOM digests verified against the supplied bundle.
The original Mac evidence is unmodified. No new Docker build/scan, AMD64
runtime, GitHub Actions execution, cloud health, public deploy or paid
infrastructure executed in this workspace. The CI workflow is provided but
not yet executed. Gate unit test output is not a scan.

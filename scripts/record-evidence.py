"""Record only bounded, locally observed acceptance assertions. Never marks release validation."""
import json
from pathlib import Path
p=Path('docs/capabilities.json')
rows=json.loads(p.read_text())
catalog={
'Authorized dataset attestation':('T02','Reject training when authorizedForTraining is false; a boolean is an attestation, not rights verification.'),
'Numeric tensor schema validation':('T02','Reject a three-feature architecture for two-feature samples and reject a one-feature inference request.'),
'Disjoint split duplicate detection':('T02','Reject a holdout feature vector copied from training.'),
'Dataset fingerprinting':('T01','Two repeated seeded runs must have identical split fingerprints.'),
'Dense binary architecture definition':('T01','Instantiate a two-input six-hidden-unit sigmoid binary network and complete training.'),
'Layer dimension estimation':('T01','Assert the expected 25 trainable parameters for the fixture architecture.'),
'Learning-rate candidate selection':('T01','Execute two learning-rate experiments and record both results.'),
'Training cancellation':('T02','An already aborted signal must reject training; T03 separately cancels queued training.'),
'Training job persistence':('T03','Queue via HTTP, complete via a second database connection and reopen the database.'),
'Model artifact digest verification':('T01','Modify a checkpoint weight and reject inference due to digest mismatch.'),
'Reproducibility manifest':('T01','Repeated dataset splits and checkpoint-derived artifact hashes match for fixed seeds.'),
'Holdout accuracy computation':('T01','Use 24 disjoint holdout examples and assert accuracy exceeds 0.8.'),
'Majority baseline comparison':('T01','Holdout accuracy must exceed the majority-label baseline learned from training.'),
'Manager model review':('T03','Engineer review denied; manager review succeeds on draft model.'),
'Manager model publication':('T03','Publication before review denied; reviewed model publication succeeds.'),
'Model revocation enforcement':('T03','Published model revoked; later inference denied and queued mission cancelled.'),
'CPU prediction':('T01','Predict class 1 for [1,0.1] and class 0 for [-1,0.1] using quantized artifact.'),
'Quantized weight artifact':('T01','Actual prediction from quantized weights produces class 0 for negative sample.'),
'Quantized holdout comparison':('T01','Quantized holdout accuracy must be at least 0.8; evidence includes full and quantized metrics.'),
'Model inference integration with agent':('T03','Published model is used by inference agent and its result is recorded in completed mission.'),
'Programmatic training endpoint':('T03','Authenticated HTTP POST creates training job; independent worker completes it.'),
'Durable mission submission':('T03','HTTP submission persists a job consumed by separate database connection.'),
'Mission request idempotency':('T03','Identical request ID and payload returns original job; changed payload conflicts.'),
'Expired lease recovery':('T05','Force expired running lease; worker reclaims and records attempt 2.'),
'Retry exhaustion':('T05','Expired job at attempt 3 becomes failed; model state becomes failed.'),
'Mission cancellation':('T03','Revoking model cancels its queued mission.'),
'Inference agent execution':('T03','Completed mission has three persisted steps including actual model inference.'),
'Verification agent replay':('T03','Completed mission reports exact deterministic replay matched; no external verification claim.'),
'Report agent execution':('T03','Completed mission returns report with inference and verification.'),
'Persisted step results':('T03','Read all three step results via authenticated job endpoint.'),
'Human review creation':('T03','Completed mission creates pending review task.'),
'Manager review approval':('T03','Engineer and other tenant are denied approval; tenant manager approves.'),
'Model revocation cancels queued missions':('T03','A queued mission changes to cancelled when its source model is revoked.'),
'Tenant account authentication':('T03','Valid scoped accounts receive sessions; unauthenticated model listing returns 401.'),
'Session logout revocation':('T03','Logged-out token is denied subsequent model requests.'),
'Manager role enforcement':('T03','Engineer cannot review a model or approve enterprise review task.'),
'Engineer role enforcement':('T03','Employee cannot access engineering model listing; engineer can submit training.'),
'Tenant-scoped model queries':('T03','Other tenant receives 404 for model and empty model listing.'),
'Tenant-scoped job queries':('T03','Other tenant gets 404 for a mission in alpha.'),
'Tenant-scoped review queries':('T03','Other tenant cannot approve alpha review.'),
'Ciphertext context binding':('T04','Identical ciphertext cannot be opened with a different tenant or record AAD.'),
'Artifact integrity recheck':('T01','Checkpoint tampering fails digest verification before inference.'),
'Security response headers':('T06','HTTP document returns frame denial and restrictive self-only script CSP.'),
'Review decision persistence':('T03','Manager approval remains approved after closing and reopening database.'),
'Approved review task audit':('T03','Audit contains review.approved after approved internal task.'),
'Migration version guard':('T03','Reopened database has user_version 1; wrong encrypted-store key is rejected.'),
'Persistent database startup':('T03','Close then reopen SQLite database and verify revoked artifact and approved review.'),
'HTTP integration test execution':('T03','Execute actual local HTTP lifecycle with separate durable worker connection.'),
'Database migration reopen test':('T03','Database successfully reopens and persisted state is verified.'),
'Node runtime startup health':('DEMO','Separate process starts on ephemeral loopback port; health endpoint responds before training.')
}
for r in rows:
 if r['title'] in catalog:
  test,criterion=catalog[r['title']]
  r['status']='locally_tested'
  r['acceptance']=criterion
  r['evidence']=[{'test':test,'source':'scripts/demo.mjs' if test=='DEMO' else 'tests/foundation.test.mjs','result':'evidence/flagship-run.json' if test=='DEMO' else 'evidence/tests.log','scope':'local fixture only; not independent release acceptance'}]
p.write_text(json.dumps(rows,indent=2)+'\n')
print('Locally tested:',len(catalog))

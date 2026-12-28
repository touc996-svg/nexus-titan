# Boundaries of observed acceptance

The test references below are discrete observed executable checks. They do not imply that unrelated capabilities are individually validated. The existing V1 local-evidence records remain retained. New evidence associations are limited to matching IDs in the first 500; V3 untouched.

| Test | Positive observation | Negative/limitation |
|---|---|---|
| A01 | MLP multilayer training >90% fixture accuracy | Zero hidden width rejected |
| A02 | CNN actual 4×3×3 filters >90% fixture accuracy | Oversize kernel rejected |
| A03 | Transformer next-token learning beats initial and unigram loss | Invalid head divisibility rejected |
| A04 | Train-only vocabulary maps unseen symbol to UNK | Invalid vocabulary rejected |
| A05 | Split fingerprints distinct | Normalized train/holdout duplicate rejected |
| A06 | Optimizer and RNG restart reproduce exact trained weights | Altered config rejected |
| A07 | Actual attention rows sum to 1 and causal future probabilities 0 | MLP attention request rejected |
| A08 | Quantized CNN output matches full output on selected fixture | Wrong input shape denied |
| A09 | Finite-difference independent derivative on every weight tensor | Deliberately erroneous derivative exceeds tolerance |
| A10 | Authorized fixture accepted in training paths | False attestation/nonfinite tensor rejected |
| A11 | Low-rank frozen-base adaptation lowers shifted corpus holdout loss | Original corpus reuse rejected |
| A12 | Distilled model fewer parameters, >80% fixture accuracy | Mismatched teacher architecture rejected |
| B01 | Actual current model-job graph edges and perspective pan/rotation | Orphan job omitted, count disclosed |
| B02 | Layer parameter counts, actual CNN shapes, Transformer output | Invalid head count denied by preflight |
| B03 | Actual HTTP model lifecycle, persisted checkpoints, dataset version, gateway, attention, generated mission, counters | Cross-tenant, incorrect role, invalid shape, external cost request denied |
| B04 | Existing V1 database row survives additive migration | Unknown schema rejected |
| B05 | Manager API entry checks exercised | Nonmanager, anonymous and unconfirmed calls denied before dispatch |
| C01 | Actual HTTP MCP negotiation/list/read and sum result | Non-readonly, wrong type, missing confirmation, non-loopback denied |
| C02 | Actual HTTP A2A card and message response | Endpoint mismatch and missing confirmation denied |
| T01–T06 | Original V1 regression preserved | Includes original tenant denials, failed digest, key and job tests |

Browser: attempted Playwright launch; executable missing; no screenshot/real browser assertion passed. PostgreSQL: no server/client executable, no credentials; no RLS runtime claim. Docker: executable absent. See logs and artifact scope.

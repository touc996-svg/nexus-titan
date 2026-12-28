# TITAN HTTP API (local engineering build)

Authenticate with POST /api/login JSON `{tenant,username,password}`, then supply `Authorization: Bearer <token>`. All protected resources derive tenant from authenticated session, never from request body. Engineer/manager for model facilities; manager only for review/publish/revoke, integrations and review-task decisions. No external billable services.

| Method and route | Contract |
|---|---|
| GET /health | Runtime/schema startup |
| GET /api/overview | Counts by recorded status, direct inference latency/cost/calls, actual DB status, registry evidence |
| GET /api/timeline | Up to 300 ordered tenant audit events |
| GET /api/fixture?kind=mlp\|cnn\|transformer\|dense | Editable synthetic configuration |
| POST /api/datasets | {name,config,previous?}; validation, encrypted version |
| GET /api/datasets; GET /api/datasets/:id | Tenant-scoped dataset metadata or actual configuration |
| POST /api/models | {name,input,previous?}; queues real training |
| GET /api/models; GET /api/models/:id | Scoped list and exact configuration/artifact/manifest |
| GET /api/jobs; GET /api/jobs/:id | Durable execution results, actual checkpoint history |
| POST /api/jobs/:id/cancel | Cancel queued/running job |
| POST /api/models/:id/review; /publish; /revoke | Manager lifecycle |
| POST /api/models/:id/predict | {features,quantized?}; numeric vector, image matrix or {prompt,maxNewTokens} |
| POST /api/models/:id/attention | {prompt}; published Transformer learned causal attention |
| POST /api/models/:id/mission | {features,requestId}; persistent inference/replay/report chain |
| POST /api/gateway/infer | {kind,preference,privacy:"local-only",maxCost:0,input,datasetFingerprint?,quantized?} |
| GET /api/reviews; POST /api/reviews/:id/approve or /reject | Scoped internal decision |
| GET /api/integrations | Configured local peer status |
| POST /api/integrations/mcp | {tool,args,confirm:true}; manager, approved read-only tool |
| POST /api/integrations/a2a | {text,confirm:true}; manager, configured literal loopback agent |
| GET /api/registry | All 1,000 capability specifications with evidence status |
| POST /api/logout | Revoke session |

Peer configuration (administrator only, optional): TITAN_MCP_PEER_URL, TITAN_MCP_READ_TOOLS (comma-separated allowlist), TITAN_A2A_PEER_URL. Each URL must be explicit http://127.0.0.1:<port>/<path>. Do not point at third-party or mutating services. No automatic provider activation.

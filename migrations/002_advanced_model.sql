-- Keep existing model, job and tenant identifiers intact.
CREATE TABLE model_checkpoints(
 tenant TEXT NOT NULL REFERENCES tenants(id),
 model_id TEXT NOT NULL,
 job_id TEXT NOT NULL REFERENCES jobs(id),
 epoch INTEGER NOT NULL CHECK(epoch>=1),
 state_box TEXT NOT NULL,
 digest TEXT NOT NULL,
 updated INTEGER NOT NULL,
 PRIMARY KEY(tenant,model_id),
 FOREIGN KEY(tenant,model_id) REFERENCES models(tenant,id)
);
CREATE TABLE dataset_versions(
 id TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES tenants(id),name TEXT NOT NULL,
 parent TEXT, revision INTEGER NOT NULL,owner TEXT NOT NULL REFERENCES users(id),
 data_box TEXT NOT NULL,digest TEXT NOT NULL,created INTEGER NOT NULL,
 UNIQUE(tenant,id),FOREIGN KEY(tenant,parent) REFERENCES dataset_versions(tenant,id)
);
CREATE TABLE inference_events(
 id TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES tenants(id),model_id TEXT NOT NULL,
 actor TEXT NOT NULL,kind TEXT NOT NULL,latency_ms REAL NOT NULL,success INTEGER NOT NULL,
 external_cost REAL NOT NULL CHECK(external_cost>=0),created INTEGER NOT NULL,
 FOREIGN KEY(tenant,model_id) REFERENCES models(tenant,id)
);
CREATE INDEX inference_events_scope ON inference_events(tenant,created);
PRAGMA user_version=2;

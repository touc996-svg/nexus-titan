CREATE TABLE semantic_indexes (
 id TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants(id), owner TEXT NOT NULL REFERENCES users(id),
 revision INTEGER NOT NULL, corpus_digest TEXT NOT NULL, artifact_digest TEXT NOT NULL, artifact_box TEXT NOT NULL,
 created INTEGER NOT NULL, UNIQUE(tenant,id), UNIQUE(tenant,revision)
);
CREATE TABLE agent_definitions (
 id TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants(id), owner TEXT NOT NULL REFERENCES users(id),
 name TEXT NOT NULL, previous TEXT, revision INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','published','revoked')),
 config_box TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(tenant,id),
 FOREIGN KEY(tenant,previous) REFERENCES agent_definitions(tenant,id)
);
CREATE TABLE agent_runs (
 id TEXT PRIMARY KEY, tenant TEXT NOT NULL REFERENCES tenants(id), definition_id TEXT NOT NULL, owner TEXT NOT NULL REFERENCES users(id),
 status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed','cancelled')),
 config_digest TEXT NOT NULL, input_box TEXT NOT NULL, result_box TEXT, lease TEXT, lease_until INTEGER,
 attempts INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL, error TEXT,
 UNIQUE(tenant,id), FOREIGN KEY(tenant,definition_id) REFERENCES agent_definitions(tenant,id)
);
CREATE INDEX agent_run_claim ON agent_runs(status,created);
CREATE TABLE agent_run_steps (
 tenant TEXT NOT NULL, run_id TEXT NOT NULL, node_id TEXT NOT NULL, sequence INTEGER NOT NULL,
 result_box TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(tenant,run_id,node_id), FOREIGN KEY(tenant,run_id) REFERENCES agent_runs(tenant,id)
);
PRAGMA user_version=5;

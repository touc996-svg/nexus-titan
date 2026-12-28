-- Additive extension of schema 5. Separate revision to preserve legacy schema-5 backup tooling.
CREATE TABLE IF NOT EXISTS enterprise_records (
 tenant TEXT NOT NULL REFERENCES tenants(id), kind TEXT NOT NULL, id TEXT NOT NULL,
 body_box TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
 PRIMARY KEY(tenant,kind,id)
);
CREATE INDEX IF NOT EXISTS enterprise_records_recent ON enterprise_records(tenant,kind,updated);

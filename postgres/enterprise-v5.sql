-- Run once as the existing TITAN schema administrator, not a tenant login.
BEGIN;
CREATE TABLE titan.enterprise_records (
 tenant TEXT NOT NULL REFERENCES titan.tenants(id), kind TEXT NOT NULL, id TEXT NOT NULL,
 body_box TEXT NOT NULL, digest TEXT NOT NULL, created BIGINT NOT NULL, updated BIGINT NOT NULL,
 PRIMARY KEY(tenant,kind,id)
);
CREATE INDEX enterprise_records_recent ON titan.enterprise_records(tenant,kind,updated);
ALTER TABLE titan.enterprise_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE titan.enterprise_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON titan.enterprise_records
 USING (tenant=titan.current_tenant()) WITH CHECK (tenant=titan.current_tenant());
REVOKE ALL ON titan.enterprise_records FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON titan.enterprise_records TO titan_tenant_access_no_login;
COMMIT;

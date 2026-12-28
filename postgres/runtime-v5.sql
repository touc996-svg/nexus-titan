-- Add only to the already provisioned TITAN schema, by its administrator.
-- The global imported encrypted sentinel is readable only by mapped tenant logins.
BEGIN;
CREATE FUNCTION titan.runtime_key_sentinel() RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path=pg_catalog,titan
AS $$ SELECT value FROM titan.store_meta WHERE key='encryption_sentinel' AND titan.current_tenant() IS NOT NULL $$;
REVOKE ALL ON FUNCTION titan.runtime_key_sentinel() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION titan.runtime_key_sentinel() TO titan_tenant_access_no_login;
COMMIT;

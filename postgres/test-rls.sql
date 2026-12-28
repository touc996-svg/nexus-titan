-- Run only against a fresh disposable PostgreSQL database with schema-v5.sql installed.
-- Provisioning connection requires superuser to SET SESSION AUTHORIZATION for the two test logins.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE titan_fixture_alpha LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
CREATE ROLE titan_fixture_beta LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOBYPASSRLS;
GRANT titan_tenant_access_no_login TO titan_fixture_alpha,titan_fixture_beta;
INSERT INTO titan.tenants VALUES('fixture-alpha','Synthetic alpha'),('fixture-beta','Synthetic beta');
INSERT INTO titan.tenant_role_map VALUES('titan_fixture_alpha','fixture-alpha'),('titan_fixture_beta','fixture-beta');
INSERT INTO titan.users(id,tenant,username,password,role) VALUES('alpha-owner','fixture-alpha','manager','fixture','manager'),('beta-owner','fixture-beta','manager','fixture','manager');
INSERT INTO titan.knowledge_documents VALUES('alpha-doc','fixture-alpha','alpha-owner','alpha',1,NULL,'d1','encrypted-fixture',1),('beta-doc','fixture-beta','beta-owner','beta',1,NULL,'d2','encrypted-fixture',1);
INSERT INTO titan.sessions VALUES('alpha-session','alpha-owner',9999999999999),('beta-session','beta-owner',9999999999999);
SET SESSION AUTHORIZATION titan_fixture_alpha;
DO $$ BEGIN
 IF titan.current_tenant() <> 'fixture-alpha' THEN RAISE EXCEPTION 'wrong tenant'; END IF;
 IF (SELECT count(*) FROM titan.knowledge_documents) <> 1 THEN RAISE EXCEPTION 'cross-tenant read'; END IF;
 IF (SELECT count(*) FROM titan.sessions) <> 1 THEN RAISE EXCEPTION 'session cross-tenant read'; END IF;
 UPDATE titan.knowledge_documents SET title='tampered' WHERE id='beta-doc'; IF FOUND THEN RAISE EXCEPTION 'cross-tenant update'; END IF;
 DELETE FROM titan.knowledge_documents WHERE id='beta-doc'; IF FOUND THEN RAISE EXCEPTION 'cross-tenant delete'; END IF;
 BEGIN
 INSERT INTO titan.knowledge_documents VALUES('forged','fixture-beta','beta-owner','foreign',1,NULL,'d3','cipher',1); RAISE EXCEPTION 'cross-tenant insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO titan.knowledge_documents VALUES('bad-owner','fixture-alpha','beta-owner','foreign owner',1,NULL,'d4','cipher',1); RAISE EXCEPTION 'foreign owner accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
 INSERT INTO titan.sessions VALUES('foreign-session','beta-owner',999); RAISE EXCEPTION 'foreign session accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 UPDATE titan.tenant_role_map SET tenant='fixture-beta' WHERE role_name=session_user; RAISE EXCEPTION 'role map writable';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('titan.tenant_id','fixture-beta',true);
 IF titan.current_tenant() <> 'fixture-alpha' OR (SELECT count(*) FROM titan.knowledge_documents WHERE tenant='fixture-beta')<>0 THEN RAISE EXCEPTION 'spoofed tenant'; END IF;
 INSERT INTO titan.knowledge_documents VALUES('alpha-new','fixture-alpha','alpha-owner','positive',1,NULL,'d5','cipher',1);
 IF (SELECT count(*) FROM titan.knowledge_documents)<>2 THEN RAISE EXCEPTION 'same tenant operation failed'; END IF;
 INSERT INTO titan.audit(tenant,actor,event,target,created) VALUES('fixture-alpha','alpha-owner','test','alpha-doc',1);
 BEGIN DELETE FROM titan.audit; RAISE EXCEPTION 'audit deletion allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET SESSION AUTHORIZATION;
SET SESSION AUTHORIZATION titan_fixture_beta;
DO $$ BEGIN IF (SELECT count(*) FROM titan.knowledge_documents)<>1 OR (SELECT count(*) FROM titan.sessions)<>1 THEN RAISE EXCEPTION 'beta isolation failed'; END IF; END $$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SELECT 'RLS test completed successfully (transaction rolled back)' AS result;

-- Run as the migration owner or authorised database administrator after
-- creating the no-DDL archie_runtime role for the application connection.
GRANT USAGE ON SCHEMA public TO archie_runtime;
GRANT SELECT, INSERT, DELETE ON archie_login_flows TO archie_runtime;
GRANT SELECT, INSERT, DELETE ON archie_web_sessions TO archie_runtime;
-- PostgreSQL requires an UPDATE column grant for the session row-lock clause.
GRANT UPDATE (expires_at) ON archie_web_sessions TO archie_runtime;
GRANT SELECT, INSERT ON archie_owners TO archie_runtime;
GRANT UPDATE (subject) ON archie_owners TO archie_runtime;
GRANT SELECT (id, owner_id, name, created_at) ON archie_hosted_models TO archie_runtime;

GRANT SELECT (revision, schema_version, snapshot) ON archie_hosted_models TO archie_runtime;
GRANT INSERT (id, owner_id, name, snapshot) ON archie_hosted_models TO archie_runtime;
GRANT UPDATE (name, revision, snapshot) ON archie_hosted_models TO archie_runtime;
GRANT SELECT, INSERT ON archie_editor_branches TO archie_runtime;
GRANT SELECT, INSERT ON archie_model_receipts TO archie_runtime;

GRANT DELETE ON archie_hosted_models TO archie_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON archie_hosted_deletion_reviews TO archie_runtime;

GRANT SELECT, INSERT ON archie_recovery_save_stops, archie_recovery_copy_outcomes TO archie_runtime;

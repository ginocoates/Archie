BEGIN;

ALTER TABLE archie_hosted_models
  ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),
  ADD COLUMN schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  ADD COLUMN snapshot jsonb;

UPDATE archie_hosted_models
SET snapshot = jsonb_build_object(
  'format','archie-model','version',1,'name',name,'theme','archie-light-1',
  'focalSystem',NULL,'elements','[]'::jsonb,'relationships','[]'::jsonb,
  'diagrams', jsonb_build_array(jsonb_build_object(
    'id','context','kind','context','title','System context',
    'placements','[]'::jsonb,'relationships','[]'::jsonb
  ))
);

ALTER TABLE archie_hosted_models ALTER COLUMN snapshot SET NOT NULL;

CREATE TABLE archie_editor_branches (
  id uuid PRIMARY KEY,
  session_hash text NOT NULL REFERENCES archie_web_sessions (token_hash) ON DELETE CASCADE,
  model_id uuid NOT NULL REFERENCES archie_hosted_models (id) ON DELETE CASCADE
);

CREATE INDEX archie_editor_branches_session ON archie_editor_branches (session_hash);

-- Model ownership must be checked before reading a save receipt. Keep create
-- receipts after model removal so an old request cannot recreate its result.
CREATE TABLE archie_model_receipts (
  owner_id uuid NOT NULL REFERENCES archie_owners (id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('create','save')),
  scope_id uuid NOT NULL,
  request_id uuid NOT NULL,
  payload_hash text NOT NULL,
  model_id uuid NOT NULL,
  revision bigint NOT NULL,
  branch_id uuid,
  before_hash text,
  after_hash text NOT NULL,
  PRIMARY KEY (owner_id, operation, scope_id, request_id)
);

COMMIT;

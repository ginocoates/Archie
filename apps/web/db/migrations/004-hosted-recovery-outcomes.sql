BEGIN;

-- This row and the ordinary receipt share the same model writer lock.
CREATE TABLE archie_recovery_save_stops (
  owner_id uuid NOT NULL REFERENCES archie_owners(id) ON DELETE CASCADE,
  model_id uuid NOT NULL,
  request_id uuid NOT NULL,
  payload_hash text NOT NULL,
  branch_id uuid NOT NULL,
  observed_revision bigint NOT NULL,
  PRIMARY KEY (owner_id, model_id, request_id)
);

-- No destination FK: the outcome remains authoritative after deletion.
CREATE TABLE archie_recovery_copy_outcomes (
  owner_id uuid NOT NULL REFERENCES archie_owners(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  payload_hash text NOT NULL,
  source_id uuid,
  branch_id uuid NOT NULL,
  copied_through bigint NOT NULL,
  destination_id uuid NOT NULL,
  after_hash text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('created','stopped')),
  PRIMARY KEY (owner_id, request_id)
);

CREATE UNIQUE INDEX archie_created_copy_destination
  ON archie_recovery_copy_outcomes(destination_id) WHERE outcome='created';

COMMIT;

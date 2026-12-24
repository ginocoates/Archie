BEGIN;

-- No model foreign key: only the reviewed identity, revision, digest and
-- result survive a deletion, as short-lived proof for an exact retry.
CREATE TABLE archie_hosted_deletion_reviews (
  session_hash text NOT NULL REFERENCES archie_web_sessions (token_hash) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES archie_owners (id) ON DELETE CASCADE,
  model_id uuid NOT NULL,
  token_hash text NOT NULL,
  revision bigint NOT NULL,
  impact_hash text NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (session_hash, model_id)
);

CREATE INDEX archie_hosted_deletion_expiry ON archie_hosted_deletion_reviews (expires_at);

COMMIT;

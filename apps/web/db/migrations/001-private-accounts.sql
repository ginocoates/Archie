BEGIN;

CREATE TABLE archie_owners (
  id uuid PRIMARY KEY,
  issuer text NOT NULL,
  subject text NOT NULL,
  UNIQUE (issuer, subject)
);

CREATE TABLE archie_login_flows (
  binding_hash text NOT NULL,
  state text NOT NULL,
  nonce text NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (binding_hash, state)
);

CREATE INDEX archie_login_flows_expiry ON archie_login_flows (expires_at);

CREATE TABLE archie_web_sessions (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES archie_owners (id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX archie_web_sessions_expiry ON archie_web_sessions (expires_at);

-- Metadata for the private library. Model document lifecycle is a separate migration.
CREATE TABLE archie_hosted_models (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES archie_owners (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 140),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX archie_hosted_models_owner ON archie_hosted_models (owner_id, created_at, id);

COMMIT;

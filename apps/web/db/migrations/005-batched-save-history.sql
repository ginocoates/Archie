BEGIN;

-- Keep a before/after proof for each action in a multi-edit save. The existing
-- receipt still owns idempotency and is scoped by owner, model and branch.
ALTER TABLE archie_model_receipts
  ADD COLUMN action_hashes jsonb CHECK (
    action_hashes IS NULL OR jsonb_typeof(action_hashes) = 'array'
  );

COMMIT;

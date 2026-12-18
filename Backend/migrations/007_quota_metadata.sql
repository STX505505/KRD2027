ALTER TABLE quotas
    ADD COLUMN IF NOT EXISTS metadata jsonb;

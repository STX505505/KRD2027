-- KRD2027 already has this column; add it for databases created by 001.
ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS employee_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

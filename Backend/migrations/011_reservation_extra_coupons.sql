-- KRD2027 already has these columns; add them for databases created by 001.
ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS snack_status char(1),
    ADD COLUMN IF NOT EXISTS snack_redeemed_at timestamptz,
    ADD COLUMN IF NOT EXISTS crispy_status char(1),
    ADD COLUMN IF NOT EXISTS crispy_redeemed_at timestamptz,
    ADD COLUMN IF NOT EXISTS fun_status char(1),
    ADD COLUMN IF NOT EXISTS fun_redeemed_at timestamptz;

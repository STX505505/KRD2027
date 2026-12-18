BEGIN;

ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS travel_in_mode text,
    ADD COLUMN IF NOT EXISTS travel_out_mode text;

COMMIT;

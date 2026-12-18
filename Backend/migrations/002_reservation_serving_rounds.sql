-- Track whether a reservation contributed to serving-round counters so
-- cancellations of reservations created before this migration do not
-- decrement counters that were never incremented.
ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS serving_rounds_reserved boolean NOT NULL DEFAULT FALSE;

BEGIN;

ALTER TABLE reservations
    ADD COLUMN IF NOT EXISTS travel_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_attribute
        WHERE attrelid = 'reservations'::regclass
          AND attname = 'event_quotas_reserved'
          AND NOT attisdropped
    ) THEN
        ALTER TABLE reservations ADD COLUMN event_quotas_reserved boolean NOT NULL DEFAULT FALSE;

        -- API bookings with serving-round tracking also charged event quotas.
        -- The original 001 schema (text coupons) predates tracking and charged
        -- the selected event quotas. Imported event rows (UUID coupons) did not.
        UPDATE reservations
        SET event_quotas_reserved = TRUE
        WHERE status = 'CONFIRMED'
          AND (serving_rounds_reserved OR pg_typeof(coupon_token) = 'text'::regtype);
    END IF;
END;
$$;

COMMIT;

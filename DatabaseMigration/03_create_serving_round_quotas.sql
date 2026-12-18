-- =====================================================================
-- KRD2027 | 03_create_serving_round_quotas.sql
-- Capacity of each FOOD_SET in each PICKUP slot.
-- Typed FKs: quota_id must be FOOD_SET, pickup_id must be PICKUP.
-- Safe mode: stops if the table already exists.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regclass('icare.quotas') IS NULL THEN
        RAISE EXCEPTION 'Stopped: run 02_create_quotas.sql first';
    END IF;
    IF to_regclass('icare.serving_round_quotas') IS NOT NULL THEN
        RAISE EXCEPTION 'Stopped: icare.serving_round_quotas already exists';
    END IF;
END;
$guard$;

CREATE TABLE icare.serving_round_quotas (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_code  TEXT    NOT NULL,
    quota_id    BIGINT  NOT NULL,
    quota_type  TEXT    NOT NULL DEFAULT 'FOOD_SET',
    pickup_id   BIGINT  NOT NULL,
    pickup_type TEXT GENERATED ALWAYS AS ('PICKUP'::text) STORED,
    capacity    INTEGER NOT NULL,
    reserved    INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT serving_quota_pickup_unique
        UNIQUE (event_code, quota_id, pickup_id),

    CONSTRAINT serving_food_type_check
        CHECK (quota_type = 'FOOD_SET'),
    CONSTRAINT serving_capacity_check
        CHECK (capacity >= 0),
    CONSTRAINT serving_round_reserved_check
        CHECK (reserved >= 0 AND reserved <= capacity),

    CONSTRAINT serving_food_fk
        FOREIGN KEY (quota_id, event_code, quota_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT serving_pickup_fk
        FOREIGN KEY (pickup_id, event_code, pickup_type)
        REFERENCES icare.quotas (id, event_code, quota_type)
);

CREATE INDEX idx_serving_round_event_pickup
    ON icare.serving_round_quotas (event_code, pickup_id);

COMMIT;

-- =====================================================================
-- KRD2027 | 04_create_reservations.sql
-- Matches the CURRENT definition used by Backend (exported 18 Dec 2026).
-- Includes columns Backend still uses (travel_snapshot, *_reserved flags,
-- food_capacity_quota_ids) and the partial unique index that allows
-- re-registration after CANCELLED.
-- Safe mode: stops if the table already exists.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regclass('icare.serving_round_quotas') IS NULL THEN
        RAISE EXCEPTION 'Stopped: run 03_create_serving_round_quotas.sql first';
    END IF;
    IF to_regclass('icare.reservations') IS NOT NULL THEN
        RAISE EXCEPTION 'Stopped: icare.reservations already exists';
    END IF;
END;
$guard$;

CREATE TABLE icare.reservations (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY NOT NULL,
    event_code              TEXT  NOT NULL,
    employee_gid            TEXT  NOT NULL,
    employee_snapshot       JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Food
    restaurant_id           BIGINT NULL,
    main_id                 BIGINT NULL,   -- legacy (non-KRD2027 events)
    side_id                 BIGINT NULL,   -- legacy
    dessert_id              BIGINT NULL,   -- legacy
    pickup_id               BIGINT NULL,   -- food pickup slot
    food_set_id             BIGINT NULL,

    -- Travel
    travel_in_mode          TEXT NULL,
    travel_out_mode         TEXT NULL,
    travel_snapshot         JSONB NOT NULL DEFAULT '{}'::jsonb,
    bus_in_trip_code        TEXT NULL,
    bus_in_route_code       TEXT NULL,
    bus_in_stop_code        TEXT NULL,
    bus_out_trip_code       TEXT NULL,
    bus_out_route_code      TEXT NULL,
    bus_out_stop_code       TEXT NULL,

    -- PDPA
    photo_consent           BOOLEAN NULL,

    -- Status + main-meal coupon
    status                  TEXT NOT NULL DEFAULT 'CONFIRMED',
    coupon_token            UUID NULL,
    redeemed_at             TIMESTAMPTZ NULL,

    -- Backend quota bookkeeping
    serving_rounds_reserved BOOLEAN NOT NULL DEFAULT FALSE,
    event_quotas_reserved   BOOLEAN NOT NULL DEFAULT FALSE,
    food_capacity_quota_ids BIGINT[] NULL,

    -- Snack coupons: NULL = closed, R = ready, Y = scanned
    snack_status            CHAR(1) NULL,
    snack_redeemed_at       TIMESTAMPTZ NULL,
    crispy_status           CHAR(1) NULL,
    crispy_redeemed_at      TIMESTAMPTZ NULL,
    fun_status              CHAR(1) NULL,
    fun_redeemed_at         TIMESTAMPTZ NULL,

    "version"               INTEGER NOT NULL DEFAULT 1,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Constant types for typed FKs (never insert/update)
    restaurant_type   TEXT GENERATED ALWAYS AS ('RESTAURANT'::text) STORED,
    main_type         TEXT GENERATED ALWAYS AS ('MAIN'::text) STORED,
    side_type         TEXT GENERATED ALWAYS AS ('SIDE'::text) STORED,
    dessert_type      TEXT GENERATED ALWAYS AS ('DESSERT'::text) STORED,
    pickup_type       TEXT GENERATED ALWAYS AS ('PICKUP'::text) STORED,
    food_set_type     TEXT GENERATED ALWAYS AS ('FOOD_SET'::text) STORED,
    bus_route_type    TEXT GENERATED ALWAYS AS ('BUS'::text) STORED,
    bus_stop_type     TEXT GENERATED ALWAYS AS ('BUS_STOP'::text) STORED,
    bus_in_trip_type  TEXT GENERATED ALWAYS AS ('BUS_IN_TRIP'::text) STORED,
    bus_out_trip_type TEXT GENERATED ALWAYS AS ('BUS_OUT_TRIP'::text) STORED,

    CONSTRAINT reservations_pkey PRIMARY KEY (id),
    CONSTRAINT reservation_coupon_unique UNIQUE (coupon_token),

    CONSTRAINT reservations_employee_gid_check
        CHECK (btrim(employee_gid) <> ''),
    CONSTRAINT reservations_version_check
        CHECK ("version" >= 1),
    CONSTRAINT reservation_status_check
        CHECK (status IN ('CONFIRMED', 'CANCELLED', 'DECLINED')),
    CONSTRAINT reservation_travel_in_check
        CHECK (travel_in_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL', 'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING')),
    CONSTRAINT reservation_travel_out_check
        CHECK (travel_out_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL', 'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING')),
    CONSTRAINT reservation_travel_snapshot_object_check
        CHECK (jsonb_typeof(travel_snapshot) = 'object'),

    CONSTRAINT reservation_confirmed_check
        CHECK (status <> 'CONFIRMED' OR (
               restaurant_id IS NOT NULL AND pickup_id IS NOT NULL
               AND travel_in_mode IS NOT NULL AND travel_out_mode IS NOT NULL
               AND coupon_token IS NOT NULL
               AND CASE WHEN event_code = 'KRD2027'
                        THEN food_set_id IS NOT NULL
                        ELSE main_id IS NOT NULL AND side_id IS NOT NULL AND dessert_id IS NOT NULL
                   END)),
    CONSTRAINT reservation_declined_check
        CHECK (status <> 'DECLINED' OR (
               restaurant_id IS NULL AND main_id IS NULL AND side_id IS NULL
               AND dessert_id IS NULL AND pickup_id IS NULL
               AND travel_in_mode IS NULL AND travel_out_mode IS NULL
               AND coupon_token IS NULL)),
    CONSTRAINT reservation_declined_no_set_check
        CHECK (status <> 'DECLINED' OR food_set_id IS NULL),
    CONSTRAINT reservation_food_set_fields_check
        CHECK (food_set_id IS NULL OR (
               event_code = 'KRD2027' AND restaurant_id IS NOT NULL AND pickup_id IS NOT NULL
               AND main_id IS NULL AND side_id IS NULL AND dessert_id IS NULL)),
    CONSTRAINT reservation_redeemed_check
        CHECK (redeemed_at IS NULL OR status = 'CONFIRMED'),

    CONSTRAINT reservation_extra_redeemed_check
        CHECK (status = 'CONFIRMED'
               OR (snack_redeemed_at IS NULL AND crispy_redeemed_at IS NULL AND fun_redeemed_at IS NULL)),
    CONSTRAINT reservation_extra_status_confirmed_check
        CHECK (status = 'CONFIRMED'
               OR (snack_status IS NULL AND crispy_status IS NULL AND fun_status IS NULL)),
    CONSTRAINT reservation_extra_status_value_check
        CHECK ((snack_status  IS NULL OR snack_status  IN ('R', 'Y'))
           AND (crispy_status IS NULL OR crispy_status IN ('R', 'Y'))
           AND (fun_status    IS NULL OR fun_status    IN ('R', 'Y'))),
    CONSTRAINT reservation_extra_status_time_check
        CHECK ((snack_status  IS NOT DISTINCT FROM 'Y') = (snack_redeemed_at  IS NOT NULL)
           AND (crispy_status IS NOT DISTINCT FROM 'Y') = (crispy_redeemed_at IS NOT NULL)
           AND (fun_status    IS NOT DISTINCT FROM 'Y') = (fun_redeemed_at    IS NOT NULL)),

    CONSTRAINT reservation_restaurant_fk
        FOREIGN KEY (restaurant_id, event_code, restaurant_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT reservation_main_fk
        FOREIGN KEY (main_id, event_code, main_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT reservation_side_fk
        FOREIGN KEY (side_id, event_code, side_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT reservation_dessert_fk
        FOREIGN KEY (dessert_id, event_code, dessert_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT reservation_pickup_fk
        FOREIGN KEY (pickup_id, event_code, pickup_type)
        REFERENCES icare.quotas (id, event_code, quota_type),
    CONSTRAINT reservation_food_set_vendor_fk
        FOREIGN KEY (food_set_id, event_code, food_set_type, restaurant_id)
        REFERENCES icare.quotas (id, event_code, quota_type, parent_id),
    CONSTRAINT reservation_food_set_slot_fk
        FOREIGN KEY (event_code, food_set_id, pickup_id)
        REFERENCES icare.serving_round_quotas (event_code, quota_id, pickup_id)
);

CREATE INDEX idx_reservations_event_status
    ON icare.reservations (event_code, status);

-- One active (non-cancelled) reservation per employee per event.
CREATE UNIQUE INDEX reservations_one_active_per_employee
    ON icare.reservations (event_code, employee_gid)
    WHERE status <> 'CANCELLED';

COMMENT ON COLUMN icare.reservations.coupon_token IS 'UUID v4 generated by Backend. Keep the same token on edit.';
COMMENT ON COLUMN icare.reservations.snack_status  IS 'ของว่างรองท้อง: NULL=ยังไม่เปิด, R=เปิดแล้ว, Y=สแกนแล้ว';
COMMENT ON COLUMN icare.reservations.crispy_status IS 'ของว่างกรุบกรอบ: NULL=ยังไม่เปิด, R=เปิดแล้ว, Y=สแกนแล้ว';
COMMENT ON COLUMN icare.reservations.fun_status    IS 'เกม & ไอศกรีม: NULL=ยังไม่เปิด, R=เปิดแล้ว, Y=สแกนแล้ว';

COMMIT;

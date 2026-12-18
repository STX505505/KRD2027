-- =====================================================================
-- KRD2027 | 02_create_quotas.sql
-- Catalog + event-level counters: RESTAURANT, FOOD_SET, PICKUP.
-- Safe mode: stops if the table already exists.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF to_regclass('icare.quotas') IS NOT NULL THEN
        RAISE EXCEPTION 'Stopped: icare.quotas already exists';
    END IF;
END;
$guard$;

CREATE TABLE icare.quotas (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_code  TEXT    NOT NULL,
    code        TEXT    NOT NULL,          -- business key used by the API
    quota_type  TEXT    NOT NULL,
    parent_id   BIGINT,                    -- FOOD_SET -> its RESTAURANT
    name        TEXT    NOT NULL,
    total       INTEGER NOT NULL,          -- event-level capacity
    reserved    INTEGER NOT NULL DEFAULT 0,
    metadata    JSONB   NOT NULL DEFAULT '{}'::jsonb,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,

    CONSTRAINT quotas_event_code_unique
        UNIQUE (event_code, code),
    CONSTRAINT quotas_id_event_unique
        UNIQUE (id, event_code),
    CONSTRAINT quotas_id_event_type_unique
        UNIQUE (id, event_code, quota_type),
    CONSTRAINT quotas_id_event_type_parent_unique
        UNIQUE (id, event_code, quota_type, parent_id),

    CONSTRAINT quotas_type_check
        CHECK (quota_type IN ('RESTAURANT', 'FOOD_SET', 'PICKUP')),
    CONSTRAINT quotas_parent_required_check
        CHECK ((parent_id IS NOT NULL) = (quota_type = 'FOOD_SET')),
    CONSTRAINT quotas_no_self_reference_check
        CHECK (parent_id IS DISTINCT FROM id),
    CONSTRAINT quotas_total_check
        CHECK (total >= 0),
    CONSTRAINT quotas_reserved_check
        CHECK (reserved BETWEEN 0 AND total),

    CONSTRAINT quotas_parent_fk
        FOREIGN KEY (parent_id, event_code)
        REFERENCES icare.quotas (id, event_code)
);

CREATE INDEX idx_quotas_event_type ON icare.quotas (event_code, quota_type);
CREATE INDEX idx_quotas_parent     ON icare.quotas (event_code, parent_id);

COMMENT ON COLUMN icare.quotas.code     IS 'Stable business key. Resolve numeric IDs by event_code + code.';
COMMENT ON COLUMN icare.quotas.metadata IS 'FOOD_SET: main/side/dessert. PICKUP: start_time/end_time/display_order/allowed_employee_groups.';

COMMIT;

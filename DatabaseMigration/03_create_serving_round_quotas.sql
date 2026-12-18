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
  id int8 GENERATED ALWAYS AS IDENTITY( INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 1 CACHE 1 NO CYCLE) NOT NULL,
  event_code text NOT NULL,
  quota_id int8 NOT NULL,
  quota_type text NOT NULL,
  pickup_id int8 NOT NULL,
  pickup_type text GENERATED ALWAYS AS ('PICKUP'::text) STORED NOT NULL,
  capacity int4 NOT NULL,
  is_provisional bool DEFAULT true NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  reserved int4 NULL,
  CONSTRAINT serving_capacity_check CHECK ((capacity >= 0)),
  CONSTRAINT serving_food_type_check CHECK ((quota_type = ANY (ARRAY['MAIN'::text, 'SIDE'::text, 'DESSERT'::text, 'CAPACITY_POOL'::text, 'FOOD_SET'::text]))),
  CONSTRAINT serving_quota_pickup_unique UNIQUE (event_code, quota_id, pickup_id),
  CONSTRAINT serving_round_quotas_pkey PRIMARY KEY (id),
  CONSTRAINT serving_round_reserved_check CHECK (((reserved >= 0) AND (reserved <= capacity))),
  CONSTRAINT serving_food_fk FOREIGN KEY (quota_id,event_code,quota_type) REFERENCES icare.quotas(id,event_code,quota_type),
  CONSTRAINT serving_pickup_fk FOREIGN KEY (pickup_id,event_code,pickup_type) REFERENCES icare.quotas(id,event_code,quota_type)
);
CREATE INDEX idx_serving_round_event_pickup ON icare.serving_round_quotas USING btree (event_code, pickup_id);

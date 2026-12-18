-- =====================================================================
-- KRD2027 | 04_create_reservations.sql
-- One row per employee per event: set, pickup slot, travel, PDPA,
-- QR token, main-meal redeem, and 3 snack coupons.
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

-- icare.reservations definition

-- Drop table

-- DROP TABLE icare.reservations;

CREATE TABLE icare.reservations (
  id int8 GENERATED ALWAYS AS IDENTITY( INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 1 CACHE 1 NO CYCLE) NOT NULL,
  event_code text NOT NULL,
  employee_gid text NOT NULL,
  employee_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
  restaurant_id int8 NULL,
  main_id int8 NULL,
  side_id int8 NULL,
  dessert_id int8 NULL,
  pickup_id int8 NULL,
  travel_in_mode text NULL,
  travel_out_mode text NULL,
  status text DEFAULT 'CONFIRMED'::text NOT NULL,
  coupon_token uuid NULL,
  redeemed_at timestamptz NULL,
  "version" int4 DEFAULT 1 NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  restaurant_type text GENERATED ALWAYS AS ('RESTAURANT'::text) STORED NULL,
  main_type text GENERATED ALWAYS AS ('MAIN'::text) STORED NULL,
  side_type text GENERATED ALWAYS AS ('SIDE'::text) STORED NULL,
  dessert_type text GENERATED ALWAYS AS ('DESSERT'::text) STORED NULL,
  pickup_type text GENERATED ALWAYS AS ('PICKUP'::text) STORED NULL,
  bus_route_type text GENERATED ALWAYS AS ('BUS'::text) STORED NULL,
  bus_stop_type text GENERATED ALWAYS AS ('BUS_STOP'::text) STORED NULL,
  bus_in_trip_type text GENERATED ALWAYS AS ('BUS_IN_TRIP'::text) STORED NULL,
  bus_out_trip_type text GENERATED ALWAYS AS ('BUS_OUT_TRIP'::text) STORED NULL,
  travel_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
  serving_rounds_reserved bool DEFAULT false NOT NULL,
  food_capacity_quota_ids _int8 NULL,
  event_quotas_reserved bool DEFAULT false NOT NULL,
  bus_in_trip_code text NULL,
  bus_in_route_code text NULL,
  bus_in_stop_code text NULL,
  bus_out_trip_code text NULL,
  bus_out_route_code text NULL,
  bus_out_stop_code text NULL,
  photo_consent bool NULL,
  food_set_id int8 NULL,
  food_set_type text GENERATED ALWAYS AS ('FOOD_SET'::text) STORED NULL,
  snack_redeemed_at timestamptz NULL,
  crispy_redeemed_at timestamptz NULL,
  fun_redeemed_at timestamptz NULL,
  snack_status bpchar(1) NULL,
  crispy_status bpchar(1) NULL,
  fun_status bpchar(1) NULL,
  CONSTRAINT reservation_confirmed_check CHECK (((status <> 'CONFIRMED'::text) OR ((restaurant_id IS NOT NULL) AND (pickup_id IS NOT NULL) AND (travel_in_mode IS NOT NULL) AND (travel_out_mode IS NOT NULL) AND (coupon_token IS NOT NULL) AND
CASE
    WHEN (event_code = 'KRD2027'::text) THEN (food_set_id IS NOT NULL)
    ELSE ((main_id IS NOT NULL) AND (side_id IS NOT NULL) AND (dessert_id IS NOT NULL))
END))),
  CONSTRAINT reservation_coupon_unique UNIQUE (coupon_token),
  CONSTRAINT reservation_declined_check CHECK (((status <> 'DECLINED'::text) OR ((restaurant_id IS NULL) AND (main_id IS NULL) AND (side_id IS NULL) AND (dessert_id IS NULL) AND (pickup_id IS NULL) AND (travel_in_mode IS NULL) AND (travel_out_mode IS NULL) AND (coupon_token IS NULL)))),
  CONSTRAINT reservation_declined_no_set_check CHECK (((status <> 'DECLINED'::text) OR (food_set_id IS NULL))),
  CONSTRAINT reservation_extra_redeemed_check CHECK (((status = 'CONFIRMED'::text) OR ((snack_redeemed_at IS NULL) AND (crispy_redeemed_at IS NULL) AND (fun_redeemed_at IS NULL)))),
  CONSTRAINT reservation_extra_status_confirmed_check CHECK (((status = 'CONFIRMED'::text) OR ((snack_status IS NULL) AND (crispy_status IS NULL) AND (fun_status IS NULL)))),
  CONSTRAINT reservation_extra_status_time_check CHECK ((((NOT (snack_status IS DISTINCT FROM 'Y'::bpchar)) = (snack_redeemed_at IS NOT NULL)) AND ((NOT (crispy_status IS DISTINCT FROM 'Y'::bpchar)) = (crispy_redeemed_at IS NOT NULL)) AND ((NOT (fun_status IS DISTINCT FROM 'Y'::bpchar)) = (fun_redeemed_at IS NOT NULL)))),
  CONSTRAINT reservation_extra_status_value_check CHECK ((((snack_status IS NULL) OR (snack_status = ANY (ARRAY['R'::bpchar, 'Y'::bpchar]))) AND ((crispy_status IS NULL) OR (crispy_status = ANY (ARRAY['R'::bpchar, 'Y'::bpchar]))) AND ((fun_status IS NULL) OR (fun_status = ANY (ARRAY['R'::bpchar, 'Y'::bpchar]))))),
  CONSTRAINT reservation_food_set_fields_check CHECK (((food_set_id IS NULL) OR ((event_code = 'KRD2027'::text) AND (restaurant_id IS NOT NULL) AND (pickup_id IS NOT NULL) AND (main_id IS NULL) AND (side_id IS NULL) AND (dessert_id IS NULL)))),
  CONSTRAINT reservation_redeemed_check CHECK (((redeemed_at IS NULL) OR (status = 'CONFIRMED'::text))),
  CONSTRAINT reservation_status_check CHECK ((status = ANY (ARRAY['CONFIRMED'::text, 'CANCELLED'::text, 'DECLINED'::text]))),
  CONSTRAINT reservation_travel_in_check CHECK ((travel_in_mode = ANY (ARRAY['SELF'::text, 'PRIVATE_CAR'::text, 'MOTORCYCLE_OR_BICYCLE'::text, 'CARPOOL'::text, 'COMPANY_BUS'::text]))),
  CONSTRAINT reservation_travel_out_check CHECK ((travel_out_mode = ANY (ARRAY['SELF'::text, 'PRIVATE_CAR'::text, 'MOTORCYCLE_OR_BICYCLE'::text, 'CARPOOL'::text, 'COMPANY_BUS'::text]))),
  CONSTRAINT reservation_travel_snapshot_object_check CHECK ((jsonb_typeof(travel_snapshot) = 'object'::text)),
  CONSTRAINT reservations_employee_gid_check CHECK ((btrim(employee_gid) <> ''::text)),
  CONSTRAINT reservations_pkey PRIMARY KEY (id),
  CONSTRAINT reservations_version_check CHECK ((version >= 1)),
  CONSTRAINT reservation_dessert_fk FOREIGN KEY (dessert_id,event_code,dessert_type) REFERENCES icare.quotas(id,event_code,quota_type),
  CONSTRAINT reservation_food_set_slot_fk FOREIGN KEY (event_code,food_set_id,pickup_id) REFERENCES icare.serving_round_quotas(event_code,quota_id,pickup_id),
  CONSTRAINT reservation_food_set_vendor_fk FOREIGN KEY (food_set_id,event_code,food_set_type,restaurant_id) REFERENCES icare.quotas(id,event_code,quota_type,parent_id),
  CONSTRAINT reservation_main_fk FOREIGN KEY (main_id,event_code,main_type) REFERENCES icare.quotas(id,event_code,quota_type),
  CONSTRAINT reservation_pickup_fk FOREIGN KEY (pickup_id,event_code,pickup_type) REFERENCES icare.quotas(id,event_code,quota_type),
  CONSTRAINT reservation_restaurant_fk FOREIGN KEY (restaurant_id,event_code,restaurant_type) REFERENCES icare.quotas(id,event_code,quota_type),
  CONSTRAINT reservation_side_fk FOREIGN KEY (side_id,event_code,side_type) REFERENCES icare.quotas(id,event_code,quota_type)
);
CREATE INDEX idx_reservations_event_status ON icare.reservations USING btree (event_code, status);
CREATE UNIQUE INDEX reservations_one_active_per_employee ON icare.reservations USING btree (event_code, employee_gid) WHERE (status <> 'CANCELLED'::text);



-- Allow UNSPECIFIED as a travel mode. Used by admin auto-assigned meals, where the
-- employee has not chosen travel yet. The column stays NOT NULL for CONFIRMED rows,
-- so reservation_confirmed_check is unchanged.
BEGIN;

DO $$
DECLARE
    column_name text;
    constraint_name text;
BEGIN
    FOREACH column_name IN ARRAY ARRAY['travel_in_mode', 'travel_out_mode']
    LOOP
        -- Drop whichever single-column CHECK currently guards this column,
        -- whatever it is named in this database.
        FOR constraint_name IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = column_name
            WHERE t.relname = 'reservations'
              AND n.nspname = current_schema()
              AND c.contype = 'c'
              AND c.conkey = ARRAY[a.attnum]
        LOOP
            EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', constraint_name);
        END LOOP;
    END LOOP;
END;
$$;

ALTER TABLE reservations
    ADD CONSTRAINT reservation_travel_in_check
        CHECK (travel_in_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL', 'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING', 'UNSPECIFIED')),
    ADD CONSTRAINT reservation_travel_out_check
        CHECK (travel_out_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL', 'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING', 'UNSPECIFIED'));

COMMIT;

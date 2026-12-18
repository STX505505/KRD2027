-- Upgrade existing reservations tables to allow unspecified travel modes.
-- New databases already get these constraints from 04_create_reservations.sql.
BEGIN;

ALTER TABLE icare.reservations
    DROP CONSTRAINT IF EXISTS reservation_travel_in_check;
ALTER TABLE icare.reservations
    ADD CONSTRAINT reservation_travel_in_check
    CHECK (travel_in_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL',
                              'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING', 'UNSPECIFIED'));

ALTER TABLE icare.reservations
    DROP CONSTRAINT IF EXISTS reservation_travel_out_check;
ALTER TABLE icare.reservations
    ADD CONSTRAINT reservation_travel_out_check
    CHECK (travel_out_mode IN ('SELF', 'PRIVATE_CAR', 'MOTORCYCLE_OR_BICYCLE', 'CARPOOL',
                               'COMPANY_BUS', 'WALKING', 'NOT_TRAVELING', 'UNSPECIFIED'));

COMMIT;

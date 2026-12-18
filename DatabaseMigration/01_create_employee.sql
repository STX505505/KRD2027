-- =====================================================================
-- KRD2027 | 01_create_employee.sql
-- Creates schema icare and table icare.employee (login accounts).
-- Matches the current definition (gid, password, team, shift_type).
-- Safe mode: stops if the table already exists.
-- =====================================================================
BEGIN;

CREATE SCHEMA IF NOT EXISTS icare;

DO $guard$
BEGIN
    IF to_regclass('icare.employee') IS NOT NULL THEN
        RAISE EXCEPTION 'Stopped: icare.employee already exists';
    END IF;
END;
$guard$;

CREATE TABLE icare.employee (
    gid        TEXT        NOT NULL,
    "password" TEXT        NULL,
    team       VARCHAR(10) NULL,
    shift_type VARCHAR(5)  NOT NULL DEFAULT 'NA',

    CONSTRAINT employee_pkey PRIMARY KEY (gid),
    CONSTRAINT employee_gid_check
        CHECK (gid <> '' AND gid = btrim(gid)),
    CONSTRAINT employee_password_check
        CHECK (btrim("password") <> '')
);

COMMIT;

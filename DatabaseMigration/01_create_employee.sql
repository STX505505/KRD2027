-- =====================================================================
-- KRD2027 | 01_create_employee.sql
-- Creates schema icare and table icare.employee (login accounts).
-- Matches the current production definition (gid, password, team, shift_type).
-- Safe mode: stops if the table already exists. Never drops anything.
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

COMMENT ON TABLE  icare.employee IS 'Employee login list. Real data is imported separately (not in Git).';
COMMENT ON COLUMN icare.employee."password" IS 'Password hash (bcrypt). Never store plain text.';

COMMIT;

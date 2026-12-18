-- =====================================================================
-- KRD2027 | 00_run_all.sql
-- Creates a NEW empty database structure + seed data in order.
-- Usage (psql):
--   psql -h <HOST> -U <USER> -d <DB> -f 00_run_all.sql
-- Do NOT run on a database restored from the .backup file.
-- =====================================================================
\set ON_ERROR_STOP on

\ir 01_create_employee.sql
\ir 02_create_quotas.sql
\ir 03_create_serving_round_quotas.sql
\ir 04_create_reservations.sql
\ir 05_insert_quotas.sql
\ir 06_insert_serving_round_quotas.sql
\ir 07_verify.sql

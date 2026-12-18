-- =====================================================================
-- KRD2027 | 00_run_all.sql
-- Builds a NEW empty database: tables + event data + employees + verify.
-- Usage (psql, run from this folder):
--   psql -h <HOST> -U <USER> -d <DB> -f 00_run_all.sql
-- DBeaver: open and run files 01 -> 07 in order (Execute SQL Script).
-- =====================================================================
\set ON_ERROR_STOP on

\ir 01_create_employee.sql
\ir 02_create_quotas.sql
\ir 03_create_serving_round_quotas.sql
\ir 04_create_reservations.sql
\ir 05_seed_krd2027.sql
\ir 06_insert_employee.sql
\ir 07_verify.sql

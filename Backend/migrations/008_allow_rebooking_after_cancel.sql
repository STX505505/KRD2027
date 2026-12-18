-- Allow one re-booking after a cancellation by replacing the full
-- (event_code, employee_gid) uniqueness constraint with a partial unique
-- index covering only non-cancelled reservations.
BEGIN;

DO $$
DECLARE
    constraint_name text;
    index_name text;
BEGIN
    FOR constraint_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE t.relname = 'reservations'
          AND n.nspname = current_schema()
          AND c.contype = 'u'
          AND (
              SELECT array_agg(a.attname ORDER BY u.ord)
              FROM unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
          ) = ARRAY['event_code', 'employee_gid']::name[]
    LOOP
        EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', constraint_name);
    END LOOP;

    FOR index_name IN
        SELECT idx.relname
        FROM pg_index i
        JOIN pg_class t ON t.oid = i.indrelid
        JOIN pg_class idx ON idx.oid = i.indexrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE t.relname = 'reservations'
          AND n.nspname = current_schema()
          AND i.indisunique
          AND NOT i.indisprimary
          AND i.indpred IS NULL
          AND (
              SELECT array_agg(a.attname ORDER BY u.ord)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
          ) = ARRAY['event_code', 'employee_gid']::name[]
    LOOP
        EXECUTE format('DROP INDEX %I', index_name);
    END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS reservations_one_active_per_employee
    ON reservations (event_code, employee_gid)
    WHERE status <> 'CANCELLED';

COMMIT;

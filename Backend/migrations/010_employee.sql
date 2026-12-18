-- Employee lookup table for database-backed authentication.
CREATE TABLE IF NOT EXISTS employee (
    gid text PRIMARY KEY CHECK (gid ~ '^[A-Za-z0-9._-]{1,64}$'),
    password text NOT NULL,
    team text,
    shift_type text
);

CREATE UNIQUE INDEX IF NOT EXISTS employee_lower_gid_idx
    ON employee (LOWER(gid));

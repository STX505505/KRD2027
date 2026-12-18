-- =====================================================================
-- KRD2027 | 06_insert_serving_round_quotas.sql
-- Seed: 24 sets x 8 pickup slots = 192 rows, total 12,500.
-- quota_type, is_provisional and reserved are set explicitly
-- (real table has no default for quota_type and reserved defaults to NULL).
-- Safe mode: stops if KRD2027 rows already exist.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') THEN
        RAISE EXCEPTION 'Stopped: KRD2027 already has rows in icare.serving_round_quotas';
    END IF;
    IF (SELECT count(*) FROM icare.quotas
        WHERE event_code = 'KRD2027' AND quota_type = 'FOOD_SET') <> 24
       OR (SELECT count(*) FROM icare.quotas
           WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP') <> 8 THEN
        RAISE EXCEPTION 'Stopped: run 05_insert_quotas.sql first (expected 24 sets and 8 pickups)';
    END IF;
END;
$guard$;

-- caps order: PICKUP-01 .. PICKUP-08
INSERT INTO icare.serving_round_quotas
    (event_code, quota_id, quota_type, pickup_id, capacity, is_provisional, reserved)
SELECT 'KRD2027', s.id, 'FOOD_SET', p.id, x.caps[n.slot_no], FALSE, 0
FROM (VALUES
    ('A1', ARRAY[48,48,48,48,48,56,101,103]),
    ('A2', ARRAY[73,73,73,73,73,85,151,149]),
    ('B1', ARRAY[48,48,48,48,48,56,101,103]),
    ('B2', ARRAY[48,48,48,48,48,56,101,103]),
    ('C1', ARRAY[48,48,48,48,48,56,101,103]),
    ('C2', ARRAY[48,48,48,48,48,56,101,103]),
    ('D1', ARRAY[48,48,48,48,48,56,101,103]),
    ('D2', ARRAY[48,48,48,48,48,56,101,103]),
    ('E1', ARRAY[48,48,48,48,48,56,101,103]),
    ('E2', ARRAY[48,48,48,48,48,56,101,103]),
    ('F1', ARRAY[48,48,48,48,48,56,101,103]),
    ('F2', ARRAY[48,48,48,48,48,56,101,103]),
    ('G1', ARRAY[97,97,97,97,97,202,202,111]),
    ('G2', ARRAY[97,97,97,97,97,202,202,111]),
    ('H1', ARRAY[121,121,121,121,121,252,252,141]),
    ('H2', ARRAY[97,97,97,97,97,202,202,111]),
    ('I1', ARRAY[24,24,24,24,24,50,50,30]),
    ('I2', ARRAY[24,24,24,24,24,50,50,30]),
    ('J1', ARRAY[24,24,24,24,24,50,50,30]),
    ('J2', ARRAY[24,24,24,24,24,50,50,30]),
    ('K1', ARRAY[24,24,24,24,24,50,50,30]),
    ('K2', ARRAY[24,24,24,24,24,50,50,30]),
    ('L1', ARRAY[24,24,24,24,24,50,50,30]),
    ('L2', ARRAY[24,24,24,24,24,50,50,30])
) AS x(set_code, caps)
CROSS JOIN generate_series(1, 8) AS n(slot_no)
JOIN icare.quotas s
  ON s.event_code = 'KRD2027' AND s.code = x.set_code AND s.quota_type = 'FOOD_SET'
JOIN icare.quotas p
  ON p.event_code = 'KRD2027' AND p.quota_type = 'PICKUP'
 AND p.code = 'PICKUP-' || lpad(n.slot_no::text, 2, '0');

DO $verify$
BEGIN
    IF (SELECT count(*) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') <> 192
       OR (SELECT sum(capacity) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') <> 12500
       OR EXISTS (SELECT 1 FROM icare.serving_round_quotas
                  WHERE event_code = 'KRD2027' AND reserved IS DISTINCT FROM 0) THEN
        RAISE EXCEPTION 'Verify failed: expected 192 rows, total 12500, reserved = 0';
    END IF;
END;
$verify$;

COMMIT;

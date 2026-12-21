-- =====================================================================
-- KRD2027 | 07_verify.sql   (READ ONLY)
-- All checks must return PASS.
-- =====================================================================
DROP TABLE IF EXISTS pg_temp.krd2027_verify_checks;
CREATE TEMP TABLE krd2027_verify_checks AS
WITH checks AS (
    SELECT '01 Quotas rows = 34' AS check_name,
           count(*) = 34 AS passed, count(*)::text AS actual
    FROM icare.quotas WHERE event_code = 'KRD2027'

    UNION ALL
    SELECT '02 Serving rows = 192', count(*) = 192, count(*)::text
    FROM icare.serving_round_quotas WHERE event_code = 'KRD2027'

    UNION ALL
    SELECT '03 Total capacity = 12500', sum(capacity) = 12500, sum(capacity)::text
    FROM icare.serving_round_quotas WHERE event_code = 'KRD2027'

    UNION ALL
    SELECT '04 RISING 6500 / BEYOND 6000', count(*) = 2, count(*)::text || ' of 2 match'
    FROM (
        SELECT v.code
        FROM icare.quotas v
        JOIN icare.quotas s ON s.event_code = v.event_code AND s.parent_id = v.id
        WHERE v.event_code = 'KRD2027' AND v.quota_type = 'RESTAURANT'
        GROUP BY v.code, v.total
        HAVING v.total = CASE v.code WHEN 'RISING' THEN 6500 WHEN 'BEYOND' THEN 6000 END
           AND sum(s.total) = v.total
    ) t

    UNION ALL
    SELECT '05 Each set: 8 slots = set total', count(*) = 0, count(*)::text || ' mismatched'
    FROM (
        SELECT s.id
        FROM icare.quotas s
        LEFT JOIN icare.serving_round_quotas sr
          ON sr.event_code = s.event_code AND sr.quota_id = s.id
        WHERE s.event_code = 'KRD2027' AND s.quota_type = 'FOOD_SET'
        GROUP BY s.id, s.total
        HAVING count(sr.id) <> 8 OR coalesce(sum(sr.capacity), 0) <> s.total
    ) t

    UNION ALL
    SELECT '06 Pickup capacities 1200x5/1400/2550/2550', count(*) = 8, count(*)::text || ' of 8 match'
    FROM icare.quotas p
    WHERE p.event_code = 'KRD2027' AND p.quota_type = 'PICKUP'
      AND p.total = CASE p.code WHEN 'PICKUP-06' THEN 1400
                                WHEN 'PICKUP-07' THEN 2550
                                WHEN 'PICKUP-08' THEN 2550
                                ELSE 1200 END
      AND p.total = (SELECT sum(sr.capacity) FROM icare.serving_round_quotas sr
                     WHERE sr.event_code = p.event_code AND sr.pickup_id = p.id)

    UNION ALL
    SELECT '07 OFFICE only in PICKUP-05 (12:00-13:00)', count(*) = 1
           AND bool_and(metadata->>'start_time' = '12:00' AND metadata->>'end_time' = '13:00'),
           coalesce(string_agg(code || ' ' || name, ', '), 'none')
    FROM icare.quotas
    WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP'
      AND metadata->'allowed_employee_groups' ? 'OFFICE'
      AND code = 'PICKUP-05' AND name = '12:00-13:00'

    UNION ALL
    SELECT '08 PICKUP-04 C only; no OFFICE elsewhere', count(*) = 0
           AND (SELECT count(*) = 1 FROM icare.quotas
                WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP'
                  AND code = 'PICKUP-04'
                  AND metadata->'allowed_employee_groups' = '["C"]'::jsonb),
           count(*)::text || ' OFFICE pickups elsewhere; PICKUP-04 groups=' ||
           coalesce((SELECT (metadata->'allowed_employee_groups')::text FROM icare.quotas
                     WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP'
                       AND code = 'PICKUP-04'), 'missing')
    FROM icare.quotas
    WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP'
      AND metadata->'allowed_employee_groups' ? 'OFFICE'
      AND code <> 'PICKUP-05'

    UNION ALL
    SELECT '09 Croissant in A1/B1/C1/D1/E1/F1 only', count(*) = 6
           AND count(*) FILTER (WHERE code IN ('A1', 'B1', 'C1', 'D1', 'E1', 'F1')) = 6
           AND NOT EXISTS (SELECT 1 FROM icare.quotas x
                           WHERE x.event_code = 'KRD2027'
                             AND x.metadata->>'dessert' LIKE '%แซนวิช%'),
           count(*)::text || ' croissant rows'
    FROM icare.quotas
    WHERE event_code = 'KRD2027' AND quota_type = 'FOOD_SET'
      AND metadata->>'dessert' = 'ครัวซองต์'

    UNION ALL
    SELECT '10 Counters valid (0 when no active reservations)',
           CASE
               WHEN EXISTS (
                   SELECT 1 FROM icare.reservations
                   WHERE event_code = 'KRD2027' AND status IN ('CONFIRMED', 'REDEEMED')
               ) THEN
                   (SELECT count(*) FROM icare.quotas
                    WHERE event_code = 'KRD2027' AND (reserved < 0 OR reserved > total))
                 + (SELECT count(*) FROM icare.serving_round_quotas
                    WHERE event_code = 'KRD2027' AND (reserved IS NULL OR reserved < 0 OR reserved > capacity)) = 0
               ELSE
                   (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027' AND reserved <> 0)
                 + (SELECT count(*) FROM icare.serving_round_quotas
                    WHERE event_code = 'KRD2027' AND reserved IS DISTINCT FROM 0) = 0
           END,
           'quotas_reserved=' || coalesce((SELECT sum(reserved) FROM icare.quotas WHERE event_code = 'KRD2027'), 0)::text
           || ', serving_reserved=' || coalesce((SELECT sum(reserved) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027'), 0)::text

    UNION ALL
    SELECT '11 Employees (info)', TRUE, count(*)::text FROM icare.employee

    UNION ALL
    SELECT '12 Reservations (info)', TRUE, count(*)::text
    FROM icare.reservations WHERE event_code = 'KRD2027'
)
SELECT check_name, passed, actual FROM checks;

SELECT check_name,
       CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result,
       actual
FROM pg_temp.krd2027_verify_checks
ORDER BY check_name;

DO $assert_all_pass$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_temp.krd2027_verify_checks WHERE NOT passed) THEN
        RAISE EXCEPTION 'KRD2027 verification failed; see FAIL rows above';
    END IF;
END;
$assert_all_pass$;

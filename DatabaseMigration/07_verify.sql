-- =====================================================================
-- KRD2027 | 07_verify.sql   (READ ONLY)
-- All checks must return PASS.
-- =====================================================================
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
    SELECT '04 Each restaurant = 6250', count(*) = 2, count(*)::text || ' of 2 match'
    FROM (
        SELECT v.code
        FROM icare.quotas v
        JOIN icare.quotas s ON s.event_code = v.event_code AND s.parent_id = v.id
        WHERE v.event_code = 'KRD2027' AND v.quota_type = 'RESTAURANT'
        GROUP BY v.code, v.total
        HAVING v.total = 6250 AND sum(s.total) = 6250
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
    SELECT '06 Each pickup total = sum of sets', count(*) = 0, count(*)::text || ' mismatched'
    FROM (
        SELECT p.id
        FROM icare.quotas p
        LEFT JOIN icare.serving_round_quotas sr
          ON sr.event_code = p.event_code AND sr.pickup_id = p.id
        WHERE p.event_code = 'KRD2027' AND p.quota_type = 'PICKUP'
        GROUP BY p.id, p.total
        HAVING coalesce(sum(sr.capacity), 0) <> p.total
    ) t

    UNION ALL
    SELECT '07 Pickups have allowed groups', count(*) = 0, count(*)::text || ' missing'
    FROM icare.quotas
    WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP'
      AND jsonb_array_length(coalesce(metadata->'allowed_employee_groups', '[]'::jsonb)) = 0

    UNION ALL
    SELECT '08 All counters reserved = 0',
           (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027' AND reserved <> 0)
         + (SELECT count(*) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027' AND reserved <> 0) = 0,
           'see counters'

    UNION ALL
    SELECT '09 Reservations rows (info)', TRUE, count(*)::text
    FROM icare.reservations WHERE event_code = 'KRD2027'

    UNION ALL
    SELECT '10 Employee rows (info)', TRUE, count(*)::text
    FROM icare.employee

    UNION ALL
    SELECT '11 No legacy columns', count(*) = 0, coalesce(string_agg(table_name || '.' || column_name, ', '), 'none')
    FROM information_schema.columns
    WHERE table_schema = 'icare'
      AND column_name IN ('main_id', 'side_id', 'dessert_id', 'travel_snapshot',
                          'capacity_pool_id', 'bus_route_type', 'bus_stop_type',
                          'bus_in_trip_type', 'bus_out_trip_type', 'is_provisional')
)
SELECT check_name,
       CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result,
       actual
FROM checks
ORDER BY check_name;

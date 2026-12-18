-- =====================================================================
-- KRD2027 | 05_insert_quotas.sql
-- Seed: 2 restaurants + 24 food sets + 8 pickup slots = 34 rows.
-- Restaurants are inserted in separate statements so IDs match the old DB
-- on an empty table: RISING = 1, BEYOND = 2.
-- Sets: BEYOND = A1-F2, RISING = G1-L2 (corrected vendor mapping).
-- Backend should resolve by code, not by numeric ID.
-- Safe mode: stops if KRD2027 rows already exist.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM icare.quotas WHERE event_code = 'KRD2027') THEN
        RAISE EXCEPTION 'Stopped: KRD2027 already has rows in icare.quotas';
    END IF;
END;
$guard$;

-- 1. Restaurants (6,250 sets each). Order matters: RISING first.
INSERT INTO icare.quotas (event_code, code, quota_type, name, total, reserved, metadata, is_active)
VALUES ('KRD2027', 'RISING', 'RESTAURANT', 'Rising Together', 6250, 0, '{}'::jsonb, TRUE);

INSERT INTO icare.quotas (event_code, code, quota_type, name, total, reserved, metadata, is_active)
VALUES ('KRD2027', 'BEYOND', 'RESTAURANT', 'Beyond Zettabyte', 6250, 0, '{}'::jsonb, TRUE);

-- 2. Food sets (24): BEYOND A1-F2, RISING G1-L2
INSERT INTO icare.quotas (event_code, code, quota_type, parent_id, name, total, reserved, metadata, is_active)
SELECT
    v.event_code, s.code, 'FOOD_SET', v.id, 'SET ' || s.code, s.total, 0,
    jsonb_build_object('main', s.main_name, 'side', s.side_name, 'dessert', s.dessert_name),
    TRUE
FROM (VALUES
    ('A1','BEYOND','ข้าวเฉโป (เป็ดย่าง หมูแดง หมูกรอบ)','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('A2','BEYOND','ข้าวเฉโป (เป็ดย่าง หมูแดง หมูกรอบ)','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',750),
    ('B1','BEYOND','ยากิโซบะไก่+เบคอน','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('B2','BEYOND','ยากิโซบะไก่+เบคอน','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500),
    ('C1','BEYOND','ข้าวหน้าเนื้อซอสเกาหลี','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('C2','BEYOND','ข้าวหน้าเนื้อซอสเกาหลี','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500),
    ('D1','BEYOND','ข้าวหน้าเนื้อผัดกิมจิ','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('D2','BEYOND','ข้าวหน้าเนื้อผัดกิมจิ','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500),
    ('E1','BEYOND','ข้าวไก่ทอดคลุกซอสเกาหลีเผ็ด','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('E2','BEYOND','ข้าวไก่ทอดคลุกซอสเกาหลีเผ็ด','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500),
    ('F1','BEYOND','ข้าวไก่ทอดคลุกซอสทรัฟเฟิล','เบอร์เกอร์หมู','แซนวิชครีมญี่ปุ่น',500),
    ('F2','BEYOND','ข้าวไก่ทอดคลุกซอสทรัฟเฟิล','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500),
    ('G1','RISING','ข้าวหน้าเนื้อ','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',1000),
    ('G2','RISING','ข้าวหน้าเนื้อ','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',1000),
    ('H1','RISING','ข้าวหมูอบเทอเรสซ์','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',1250),
    ('H2','RISING','ข้าวหมูอบเทอเรสซ์','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',1000),
    ('I1','RISING','ทงคัตสึหมูทอดราดซอส','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',250),
    ('I2','RISING','ทงคัตสึหมูทอดราดซอส','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250),
    ('J1','RISING','ทงคัตสึหมูทอดราดไข่','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',250),
    ('J2','RISING','ทงคัตสึหมูทอดราดไข่','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250),
    ('K1','RISING','ทงคัตสึไก่ทอดราดซอส','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',250),
    ('K2','RISING','ทงคัตสึไก่ทอดราดซอส','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250),
    ('L1','RISING','ทงคัตสึไก่ทอดราดไข่','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',250),
    ('L2','RISING','ทงคัตสึไก่ทอดราดไข่','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250)
) AS s(code, vendor_code, main_name, side_name, dessert_name, total)
JOIN icare.quotas v
  ON v.event_code = 'KRD2027'
 AND v.code = s.vendor_code
 AND v.quota_type = 'RESTAURANT'
ORDER BY s.code;

-- 3. Pickup slots (8). total = sum of set capacities in that slot.
INSERT INTO icare.quotas (event_code, code, quota_type, name, total, reserved, metadata, is_active)
SELECT
    'KRD2027', p.code, 'PICKUP', p.start_time || '-' || p.end_time, p.total, 0,
    jsonb_build_object(
        'start_time', p.start_time,
        'end_time', p.end_time,
        'display_order', p.slot_no,
        'allowed_employee_groups', p.groups
    ),
    TRUE
FROM (VALUES
    (1, 'PICKUP-01', '08:30', '09:30', 1205, '["C"]'::jsonb),
    (2, 'PICKUP-02', '09:30', '10:30', 1205, '["C"]'::jsonb),
    (3, 'PICKUP-03', '10:30', '11:30', 1205, '["C"]'::jsonb),
    (4, 'PICKUP-04', '11:30', '12:30', 1205, '["C","OFFICE"]'::jsonb),
    (5, 'PICKUP-05', '12:30', '13:30', 1205, '["OFFICE"]'::jsonb),
    (6, 'PICKUP-06', '14:00', '15:00', 1959, '["A","B"]'::jsonb),
    (7, 'PICKUP-07', '15:00', '16:00', 2520, '["A","B"]'::jsonb),
    (8, 'PICKUP-08', '17:30', '18:30', 1996, '["A","B"]'::jsonb)
) AS p(slot_no, code, start_time, end_time, total, groups)
ORDER BY p.slot_no;

-- 4. Verify counts and vendor mapping
DO $verify$
BEGIN
    IF (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027') <> 34
       OR (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027' AND quota_type = 'FOOD_SET') <> 24
       OR (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027' AND quota_type = 'PICKUP') <> 8 THEN
        RAISE EXCEPTION 'Verify failed: expected 34 rows (2 restaurants, 24 sets, 8 pickups)';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM icare.quotas s
        JOIN icare.quotas v ON v.event_code = s.event_code AND v.id = s.parent_id
        WHERE s.event_code = 'KRD2027' AND s.quota_type = 'FOOD_SET'
          AND v.code <> CASE WHEN left(s.code, 1) IN ('A','B','C','D','E','F')
                             THEN 'BEYOND' ELSE 'RISING' END
    ) THEN
        RAISE EXCEPTION 'Verify failed: a set is under the wrong restaurant';
    END IF;

    IF (SELECT sum(s.total) FROM icare.quotas s JOIN icare.quotas v ON v.id = s.parent_id
        WHERE s.event_code = 'KRD2027' AND v.code = 'BEYOND') <> 6250
       OR (SELECT sum(s.total) FROM icare.quotas s JOIN icare.quotas v ON v.id = s.parent_id
           WHERE s.event_code = 'KRD2027' AND v.code = 'RISING') <> 6250 THEN
        RAISE EXCEPTION 'Verify failed: each restaurant must total 6250';
    END IF;
END;
$verify$;

COMMIT;

-- 5. Review (read only)
SELECT v.id AS vendor_id, v.code AS vendor, s.code AS set_code,
       s.metadata->>'main' AS main, s.total
FROM icare.quotas v
JOIN icare.quotas s ON s.event_code = v.event_code AND s.parent_id = v.id
WHERE v.event_code = 'KRD2027' AND v.quota_type = 'RESTAURANT'
ORDER BY v.id, s.code;

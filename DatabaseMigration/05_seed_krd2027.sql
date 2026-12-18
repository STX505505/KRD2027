-- =====================================================================
-- KRD2027 | 05_seed_krd2027.sql   (replaces old 05 + 06)
-- Event data from the iCare table (Dec 2026):
--   * 2 restaurants: RISING 6,500 (id 1), BEYOND 6,000 (id 2)
--   * 24 food sets (BEYOND A1-F2, RISING G1-L2), ครัวซองต์ in A1,B1,C1,D1,E1,F1
--   * 8 pickup slots; PICKUP-04 = C only, PICKUP-05 = OFFICE only (12:00-13:00)
--   * 192 Set x slot rows, total 12,500, reserved = 0
-- All numbers come from ONE seed block, so quotas and serving rows never drift.
-- Safe mode: stops if KRD2027 data already exists.
-- =====================================================================
BEGIN;

DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM icare.quotas WHERE event_code = 'KRD2027')
       OR EXISTS (SELECT 1 FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') THEN
        RAISE EXCEPTION 'Stopped: KRD2027 data already exists';
    END IF;
END;
$guard$;

-- ---------------------------------------------------------------------
-- 1. Seed data (edit numbers here only)
--    caps order: PICKUP-01 .. PICKUP-08
-- ---------------------------------------------------------------------
CREATE TEMP TABLE krd_set_seed (
    code text PRIMARY KEY, vendor_code text NOT NULL,
    main_name text NOT NULL, side_name text NOT NULL, dessert_name text NOT NULL,
    total integer NOT NULL, caps integer[] NOT NULL
) ON COMMIT DROP;

INSERT INTO krd_set_seed VALUES
    ('A1','BEYOND','ข้าวเฉโป (เป็ดย่าง หมูแดง หมูกรอบ)','เบอร์เกอร์หมู','ครัวซองต์',502,ARRAY[50,50,50,50,50,60,96,96]),
    ('A2','BEYOND','ข้าวเฉโป (เป็ดย่าง หมูแดง หมูกรอบ)','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',502,ARRAY[50,50,50,50,50,60,96,96]),
    ('B1','BEYOND','ยากิโซบะไก่+เบคอน','เบอร์เกอร์หมู','ครัวซองต์',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('B2','BEYOND','ยากิโซบะไก่+เบคอน','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('C1','BEYOND','ข้าวหน้าเนื้อซอสเกาหลี','เบอร์เกอร์หมู','ครัวซองต์',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('C2','BEYOND','ข้าวหน้าเนื้อซอสเกาหลี','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('D1','BEYOND','ข้าวหน้าเนื้อผัดกิมจิ','เบอร์เกอร์หมู','ครัวซองต์',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('D2','BEYOND','ข้าวหน้าเนื้อผัดกิมจิ','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('E1','BEYOND','ข้าวไก่ทอดคลุกซอสเกาหลีเผ็ด','เบอร์เกอร์หมู','ครัวซองต์',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('E2','BEYOND','ข้าวไก่ทอดคลุกซอสเกาหลีเผ็ด','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',500,ARRAY[50,50,50,50,50,58,96,96]),
    ('F1','BEYOND','ข้าวไก่ทอดคลุกซอสทรัฟเฟิล','เบอร์เกอร์หมู','ครัวซองต์',498,ARRAY[50,50,50,50,50,58,95,95]),
    ('F2','BEYOND','ข้าวไก่ทอดคลุกซอสทรัฟเฟิล','ฮอทดอกหมูผัดซอส','ครอฟเฟิล',498,ARRAY[50,50,50,50,50,58,95,95]),
    ('G1','RISING','ข้าวหน้าเนื้อ','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',1000,ARRAY[100,100,100,100,100,100,200,200]),
    ('G2','RISING','ข้าวหน้าเนื้อ','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',1000,ARRAY[100,100,100,100,100,100,200,200]),
    ('H1','RISING','ข้าวหมูอบเทอเรสซ์','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',1150,ARRAY[100,100,100,100,100,130,260,260]),
    ('H2','RISING','ข้าวหมูอบเทอเรสซ์','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',1150,ARRAY[100,100,100,100,100,130,260,260]),
    ('I1','RISING','ทงคัตสึหมูทอดราดซอส','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',350,ARRAY[25,25,25,25,25,45,90,90]),
    ('I2','RISING','ทงคัตสึหมูทอดราดซอส','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250,ARRAY[25,25,25,25,25,25,50,50]),
    ('J1','RISING','ทงคัตสึหมูทอดราดไข่','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',250,ARRAY[25,25,25,25,25,25,50,50]),
    ('J2','RISING','ทงคัตสึหมูทอดราดไข่','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250,ARRAY[25,25,25,25,25,25,50,50]),
    ('K1','RISING','ทงคัตสึไก่ทอดราดซอส','สลัดแร๊ป (หมูหรือไก่)','ไก่ไบต์',350,ARRAY[25,25,25,25,25,45,90,90]),
    ('K2','RISING','ทงคัตสึไก่ทอดราดซอส','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250,ARRAY[25,25,25,25,25,25,50,50]),
    ('L1','RISING','ทงคัตสึไก่ทอดราดไข่','สลัดแร๊ป (หมูหรือไก่)','ช็อกโกบอล',250,ARRAY[25,25,25,25,25,25,50,50]),
    ('L2','RISING','ทงคัตสึไก่ทอดราดไข่','ซูชิ (ปรุงสุก มีส่วนประกอบอาหารทะเล)','ชีสเค้ก หรือ ไดฟุกุ',250,ARRAY[25,25,25,25,25,25,50,50]);

CREATE TEMP TABLE krd_slot_seed (
    slot_no integer PRIMARY KEY, code text NOT NULL, start_time text NOT NULL,
    end_time text NOT NULL, total integer NOT NULL, groups jsonb NOT NULL
) ON COMMIT DROP;

INSERT INTO krd_slot_seed VALUES
    (1,'PICKUP-01','08:30','09:30',1200,'["C"]'::jsonb),
    (2,'PICKUP-02','09:30','10:30',1200,'["C"]'::jsonb),
    (3,'PICKUP-03','10:30','11:30',1200,'["C"]'::jsonb),
    (4,'PICKUP-04','11:30','12:30',1200,'["C"]'::jsonb),
    (5,'PICKUP-05','12:00','13:00',1200,'["OFFICE"]'::jsonb),
    (6,'PICKUP-06','14:00','15:00',1400,'["A","B"]'::jsonb),
    (7,'PICKUP-07','15:00','16:00',2550,'["A","B"]'::jsonb),
    (8,'PICKUP-08','17:30','18:30',2550,'["A","B"]'::jsonb);

DO $seed_check$
BEGIN
    IF EXISTS (SELECT 1 FROM krd_set_seed s
               WHERE cardinality(s.caps) <> 8
                  OR s.total <> (SELECT sum(c) FROM unnest(s.caps) a(c))) THEN
        RAISE EXCEPTION 'Seed error: a set total does not equal its 8 slots';
    END IF;
    IF (SELECT sum(total) FROM krd_set_seed WHERE vendor_code = 'BEYOND') <> 6000
       OR (SELECT sum(total) FROM krd_set_seed WHERE vendor_code = 'RISING') <> 6500 THEN
        RAISE EXCEPTION 'Seed error: BEYOND must be 6000 and RISING 6500';
    END IF;
    IF EXISTS (SELECT 1 FROM krd_slot_seed p
               WHERE p.total <> (SELECT sum(s.caps[p.slot_no]) FROM krd_set_seed s)) THEN
        RAISE EXCEPTION 'Seed error: a pickup total does not equal its set capacities';
    END IF;
END;
$seed_check$;

-- ---------------------------------------------------------------------
-- 2. Restaurants (RISING first -> id 1 on an empty table)
-- ---------------------------------------------------------------------
INSERT INTO icare.quotas (event_code, code, quota_type, name, total)
VALUES ('KRD2027', 'RISING', 'RESTAURANT', 'Rising Together', 6500);

INSERT INTO icare.quotas (event_code, code, quota_type, name, total)
VALUES ('KRD2027', 'BEYOND', 'RESTAURANT', 'Beyond Zettabyte', 6000);

-- ---------------------------------------------------------------------
-- 3. Food sets (24)
-- ---------------------------------------------------------------------
INSERT INTO icare.quotas (event_code, code, quota_type, parent_id, name, total, metadata)
SELECT 'KRD2027', s.code, 'FOOD_SET', v.id, 'SET ' || s.code, s.total,
       jsonb_build_object('main', s.main_name, 'side', s.side_name, 'dessert', s.dessert_name)
FROM krd_set_seed s
JOIN icare.quotas v
  ON v.event_code = 'KRD2027' AND v.code = s.vendor_code AND v.quota_type = 'RESTAURANT'
ORDER BY s.code;

-- ---------------------------------------------------------------------
-- 4. Pickup slots (8). name is what the app displays.
-- ---------------------------------------------------------------------
INSERT INTO icare.quotas (event_code, code, quota_type, name, total, metadata)
SELECT 'KRD2027', sl.code, 'PICKUP', sl.start_time || '-' || sl.end_time, sl.total,
       jsonb_build_object('start_time', sl.start_time, 'end_time', sl.end_time,
                          'display_order', sl.slot_no, 'allowed_employee_groups', sl.groups)
FROM krd_slot_seed sl
ORDER BY sl.slot_no;

-- ---------------------------------------------------------------------
-- 5. Set x slot capacities (192 rows)
-- ---------------------------------------------------------------------
INSERT INTO icare.serving_round_quotas
    (event_code, quota_id, quota_type, pickup_id, capacity, is_provisional, reserved)
SELECT 'KRD2027', q.id, 'FOOD_SET', p.id, s.caps[sl.slot_no], FALSE, 0
FROM krd_set_seed s
JOIN icare.quotas q ON q.event_code = 'KRD2027' AND q.code = s.code AND q.quota_type = 'FOOD_SET'
CROSS JOIN krd_slot_seed sl
JOIN icare.quotas p ON p.event_code = 'KRD2027' AND p.code = sl.code AND p.quota_type = 'PICKUP';

DO $verify$
BEGIN
    IF (SELECT count(*) FROM icare.quotas WHERE event_code = 'KRD2027') <> 34
       OR (SELECT count(*) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') <> 192
       OR (SELECT sum(capacity) FROM icare.serving_round_quotas WHERE event_code = 'KRD2027') <> 12500 THEN
        RAISE EXCEPTION 'Verify failed: expected 34 quota rows, 192 serving rows, total 12500';
    END IF;
END;
$verify$;

COMMIT;

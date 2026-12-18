// Menu names copied from "Food_E Coupon.pptx" slides 2–3 (spelling kept as in the PPT).
// Quotas follow the registration brief. These are MOCK seeds; the backend owns real quotas.
import type { Course, MenuItem } from './types';
import risingImg from '../assets/vendors/logo-rising-together-white.png';
import zettabyteImg from '../assets/vendors/logo-beyond-zettabyte-white.png';
import risingMenuImg from '../assets/vendors/Rising 2.2.jpg';
import zettabyteMenuImg from '../assets/vendors/Media (29) 1.jpg';

type Seed = Omit<MenuItem, 'remaining'>;
export interface VendorSeed { id: string; name: string; setName: string; image: string; menuImage: string; quota: number; menus: Record<Course, Seed[]> }

export const VENDOR_SEEDS: VendorSeed[] = [
  {
    id: 'rising', name: 'Rising Together', setName: 'Rising Set', image: risingImg, menuImage: risingMenuImg, quota: 6000,
    menus: {
      main: [
        { id: 'r-m1', nameTh: 'ข้าวหมูอบเทอเรสซ์', quota: 2000 },
        { id: 'r-m2', nameTh: 'ข้าวหน้าเนื้อ', quota: 2000 },
        { id: 'r-m3', nameTh: 'ข้าวคัตซึดงไก่ราดซอส', quota: 500 },
        { id: 'r-m4', nameTh: 'ข้าวคัตซึดงไก่ราดไข่', quota: 500 },
        { id: 'r-m5', nameTh: 'ข้าวคัตซึดงสันในหมูราดซอส', quota: 500 },
        { id: 'r-m6', nameTh: 'ข้าวคัตซึดงสันในหมูราดไข่', quota: 500 },
      ],
      side: [
        { id: 'r-s1', nameTh: 'Salad Wrap Set A', detailTh: 'หมูย่างงาคลาสสิก', quota: 1500 },
        { id: 'r-s2', nameTh: 'Salad Wrap Set B', detailTh: 'ซีซาร์ไก่และเบคอน', quota: 1500 },
        { id: 'r-s3', nameTh: 'ซูชิ Set A', detailTh: 'ไข่หวาน / ยำสาหร่าย / กุ้ง', quota: 1500 },
        { id: 'r-s4', nameTh: 'ซูชิ Set C', quota: 1500 },
      ],
      dessert: [
        { id: 'r-d1', nameTh: 'Cheesy chicken bite', quota: 1000 },
        { id: 'r-d2', nameTh: 'BBQ chicken bite', quota: 1000 },
        { id: 'r-d3', nameTh: 'Almond Choco ball', quota: 1000 },
        { id: 'r-d4', nameTh: 'Snow choco ball', quota: 1000 },
        { id: 'r-d5', nameTh: 'Cheescake', quota: 1000 },
        { id: 'r-d6', nameTh: 'Moji', quota: 1000 },
      ],
    },
  },
  {
    id: 'zettabyte', name: 'Beyond Zettabyte', setName: 'Zettabyte Set', image: zettabyteImg, menuImage: zettabyteMenuImg, quota: 6000,
    menus: {
      main: [
        { id: 'z-m1', nameTh: 'ข้าวเฉโป (เป็ด/หมู/หมูกรอบ)', quota: 1000 },
        { id: 'z-m2', nameTh: 'ข้าวไก่ทอดคลุกซอสทรัฟเฟิล', quota: 1000 },
        { id: 'z-m3', nameTh: 'ข้าวไก่ทอดคลุกซอสเกาหลีเผ็ด', quota: 1000 },
        { id: 'z-m4', nameTh: 'ข้าวหน้าเนื้อกิมจิ', quota: 1000 },
        { id: 'z-m5', nameTh: 'ข้าวหน้าเนื้อผัดซอสเกาหลี', quota: 1000 },
        { id: 'z-m6', nameTh: 'ยากิโซบะไก่+เบคอน', quota: 1000 },
      ],
      side: [
        { id: 'z-s1', nameTh: 'เบอร์เกอร์หมู', quota: 3000 },
        { id: 'z-s2', nameTh: 'Hot dog หมูผัดซอส', quota: 3000 },
      ],
      dessert: [
        { id: 'z-d1', nameTh: 'ครอฟเฟิล', quota: 3000 },
        { id: 'z-d2', nameTh: 'แซนวิชครีมญี่ปุ่น', quota: 3000 },
      ],
    },
  },
];

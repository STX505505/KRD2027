import type { Registration } from './types';
import mealImg from '../assets/coupons/meal.png';
import lightSnackImg from '../assets/coupons/light-snack.png';
import crispySnackImg from '../assets/coupons/crispy-snack.png';
import gameImg from '../assets/coupons/game-icecream.png';

/**
 * The four E-Coupons every registrant holds. "main" is the registered meal
 * (its QR is the existing reservation payload); the other three are snack / game coupons.
 */
export type CouponTypeId = 'main' | 'fill' | 'crisp' | 'game';

export interface CouponType {
  id: CouponTypeId;
  nameTh: string;
  nameEn: string;
  /** Short label for the chip; "\n" is a soft break. */
  shortTh: string;
  shortEn: string;
  /** Coupon number shown under the QR. */
  code: string;
  colorA: string;
  colorB: string;
  /** Illustration shown on the chip. */
  image: string;
  /** Local time (HH:mm) the coupon becomes usable. Undefined = always open. */
  opensAt?: string;
}

// PLACEHOLDER names / numbers / open times until the event team confirms them.
export const COUPON_TYPES: CouponType[] = [
  { id: 'main', nameTh: 'อาหารจานหลัก', nameEn: 'Meal', shortTh: 'อาหารจานหลัก', shortEn: 'Meal', code: '116', colorA: '#0f9bb0', colorB: '#d6336c', image: mealImg },
  { id: 'fill', nameTh: 'ของว่างรองท้อง', nameEn: 'Light snack', shortTh: 'ของว่างรองท้อง', shortEn: 'Light snack', code: '117', colorA: '#f59f00', colorB: '#f76707', image: lightSnackImg, opensAt: '14:00' },
  { id: 'crisp', nameTh: 'ของว่างกรุบกรอบ', nameEn: 'Crispy snack', shortTh: 'ของว่างกรุบกรอบ', shortEn: 'Crispy snack', code: '118', colorA: '#7048e8', colorB: '#be4bdb', image: crispySnackImg, opensAt: '14:00' },
  { id: 'game', nameTh: 'เกมและไอศกรีม', nameEn: 'Game & ice cream', shortTh: 'เกม & ไอศกรีม', shortEn: 'Game & ice cream', code: '119', colorA: '#e64980', colorB: '#ff8787', image: gameImg, opensAt: '15:00' },
];

export interface CouponState {
  used: boolean;
  /** ISO timestamp of redemption. */
  usedAt?: string;
  /** Not yet open for use. */
  locked: boolean;
  /** Hidden when the section status is null / not open. */
  hidden?: boolean;
  /** Set only for mock time-based states; API NULL means not open without a scheduled time. */
  opensAt?: string;
}

export type CouponStates = Record<CouponTypeId, CouponState>;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** API states are authoritative; URL helpers provide a fallback for local mock previews. */
export async function fetchCouponStates(reg: Registration): Promise<CouponStates> {
  const query = new URLSearchParams(window.location.search);
  const mockUsed = new Set((query.get('mockUsed') ?? '').split(',').map((s) => s.trim()));
  const mockNow = toMinutes(query.get('mockNow') ?? '16:00');
  const states = {} as CouponStates;
  for (const type of COUPON_TYPES) {
    const apiStatus = reg.couponStatuses?.[type.id];
    const usedAt = reg.couponRedeemedAt?.[type.id];
    if (apiStatus !== undefined) {
      const used = apiStatus === 'used';
      const locked = apiStatus === 'not_open';
      states[type.id] = {
        used,
        usedAt: used ? usedAt : undefined,
        locked,
        hidden: locked,
      };
      continue;
    }

    const used = mockUsed.has(type.id);
    const locked = !used && type.opensAt !== undefined && mockNow < toMinutes(type.opensAt);
    states[type.id] = {
      used,
      usedAt: used ? new Date().toISOString() : undefined,
      locked,
      hidden: locked,
      opensAt: locked ? type.opensAt : undefined,
    };
  }
  return states;
}

/** MOCK QR payload for the non-meal coupons until the backend issues real tokens. */
export function couponTypeQrPayload(reg: Registration, type: CouponType): string {
  return JSON.stringify({
    id: reg.reservationId == null ? null : Number(reg.reservationId),
    employee_gid: reg.employee?.gid ?? null,
    coupon: { type: type.id, code: type.code },
  });
}

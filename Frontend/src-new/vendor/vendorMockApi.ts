// MOCK vendor API. Swap these functions for real fetch() calls later; keep the same signatures.
import { VENDOR_SEEDS } from '../data/menu';
import { PICKUP_SLOTS } from '../data/schedule';
import type { Course } from '../data/types';
import { parseSlotRange, SLOT_NOW, SLOT_OTHER } from './pickupSlots';
import { VENDOR_CONFIG } from './vendorConfig';
import type { CouponView, MenuStat, ScanResult, VendorOverview, VendorSession } from './types';

const wait = (ms = 450) => new Promise((r) => setTimeout(r, ms));
const COURSES: Course[] = ['main', 'side', 'dessert'];
const SOLD_OUT = new Set(['r-m4', 'r-d6', 'z-m6']);

const ACCOUNTS: Record<string, { vendorId: string; role: 'staff' | 'lead' }> = {
  rising: { vendorId: 'rising', role: 'lead' },
  zettabyte: { vendorId: 'zettabyte', role: 'staff' },
};

export class ApiError extends Error { constructor(public code: string) { super(code); } }

function vendorName(id: string) { return VENDOR_SEEDS.find((v) => v.id === id)?.name ?? id; }
function firstItems(vendorId: string): Record<Course, string> {
  const v = VENDOR_SEEDS.find((x) => x.id === vendorId)!;
  return { main: v.menus.main[0].id, side: v.menus.side[0].id, dessert: v.menus.dessert[0].id };
}

// Mock coupons. Codes: KRD-0001 OK (rising) · 0002 used · 0003 zettabyte · 0004 other round · 0005 OK (zettabyte) · 9999 offline
const COUPONS: Record<string, CouponView> = {};
function add(code: string, vendorId: string, slot: string, name: string, gid: string, redeemedAt: string | null = null) {
  COUPONS[code] = { code, displayName: name, maskedGid: gid, vendorId, vendorName: vendorName(vendorId), pickupSlotId: slot,
    items: firstItems(vendorId), redeemedAt, redeemedPoint: redeemedAt ? 'จุดแจก 2' : null };
}
add('KRD-0001', 'rising', SLOT_NOW.id, 'สมชาย ก.', 'G12••567');
add('KRD-0002', 'rising', SLOT_NOW.id, 'สมหญิง ร.', 'G20••001', '2027-01-19T08:20:00Z');
add('KRD-0003', 'zettabyte', SLOT_NOW.id, 'วิชัย ส.', 'G20••002');
add('KRD-0004', 'rising', SLOT_OTHER.id, 'Anan P.', 'G20••003');
add('KRD-0005', 'zettabyte', SLOT_NOW.id, 'มาลี จ.', 'G30••001');

/** Deterministic pseudo-random so totals do not jump between renders. */
function seeded(id: string, max: number) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % (max + 1); }

export function nowHHmm(): string {
  if (VENDOR_CONFIG.mockNow) return VENDOR_CONFIG.mockNow;
  const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function toMin(hhmm: string) { const [h, m] = hhmm.split(/[:.]/).map(Number); return h * 60 + m; }
export function currentSlotId(): string | null {
  const n = toMin(nowHHmm());
  const s = PICKUP_SLOTS.find((p) => {
    const range = parseSlotRange(p.time);
    return range !== null && n >= range.start && n < range.end;
  });
  return s?.id ?? null;
}

export async function vendorLogin(username: string, pin: string): Promise<VendorSession> {
  await wait();
  const acc = ACCOUNTS[username.trim().toLowerCase()];
  if (!acc || pin !== '1234') throw new ApiError('INVALID_LOGIN');
  return { token: `mock-${acc.vendorId}`, vendorId: acc.vendorId, vendorName: vendorName(acc.vendorId), role: acc.role };
}

export async function getMenuStats(vendorId: string): Promise<MenuStat[]> {
  await wait(300);
  const v = VENDOR_SEEDS.find((x) => x.id === vendorId);
  if (!v) throw new ApiError('NOT_FOUND');
  return COURSES.flatMap((course) => v.menus[course].map((m) => {
    const reserved = SOLD_OUT.has(m.id) ? m.quota : Math.round(m.quota * (0.55 + seeded(m.id, 40) / 100));
    return { itemId: m.id, nameTh: m.nameTh, nameEn: m.nameEn, course, quota: m.quota, reserved, redeemed: Math.round(reserved * 0.21) };
  }));
}

export async function getOverview(vendorId: string): Promise<VendorOverview> {
  const stats = await getMenuStats(vendorId);
  const mains = stats.filter((s) => s.course === 'main');
  const reserved = mains.reduce((a, s) => a + s.reserved, 0);
  const redeemed = mains.reduce((a, s) => a + s.redeemed, 0);
  const slot = currentSlotId();
  return {
    vendorId, currentSlotId: slot, reserved, redeemed,
    prepThisSlot: slot ? mains.filter((m) => m.reserved > 0).slice(0, 4).map((m) => ({ itemId: m.itemId, nameTh: m.nameTh, nameEn: m.nameEn, count: Math.round(m.reserved * 0.16) })) : [],
    updatedAt: new Date().toISOString(),
  };
}

export async function lookupCoupon(code: string): Promise<CouponView | null> {
  await wait();
  const c = code.trim().toUpperCase();
  if (c === 'KRD-9999') throw new ApiError('OFFLINE');
  return COUPONS[c] ? { ...COUPONS[c] } : null;
}

/** Validate + redeem in one call (the backend must do this atomically). */
export async function scanCoupon(vendorId: string, raw: string): Promise<ScanResult> {
  const at = new Date().toISOString();
  let c: CouponView | null;
  try { c = await lookupCoupon(raw); } catch { return { code: 'OFFLINE', at }; }
  if (!c) return { code: 'INVALID', at };
  if (c.vendorId !== vendorId) return { code: 'WRONG_VENDOR', coupon: c, at };
  if (c.redeemedAt) return { code: 'ALREADY_REDEEMED', coupon: c, at };
  if (c.pickupSlotId !== currentSlotId()) return { code: 'WRONG_SLOT', coupon: c, at };
  COUPONS[c.code].redeemedAt = at;
  COUPONS[c.code].redeemedPoint = VENDOR_CONFIG.pointName;
  return { code: 'OK', coupon: { ...COUPONS[c.code] }, at };
}

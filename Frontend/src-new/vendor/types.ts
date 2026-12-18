import type { Course } from '../data/types';

export interface VendorSession { token: string; vendorId: string; vendorName: string; role: 'staff' | 'lead' }

export type ScanCode = 'OK' | 'ALREADY_REDEEMED' | 'NOT_READY' | 'AUTH_REQUIRED' | 'WRONG_VENDOR' | 'WRONG_SLOT' | 'INVALID' | 'OFFLINE';

export interface CouponSnapshot { id: number; name: string | null }
export interface RedemptionPayload {
  id: number;
  employee_gid: string;
  restaurant?: CouponSnapshot;
  food_set?: CouponSnapshot;
  pickup?: CouponSnapshot;
  coupon?: { type: 'fill' | 'crisp' | 'game'; code: '117' | '118' | '119' };
}

export interface CouponView {
  code: string;
  displayName: string;   // shortened, e.g. "สมชาย ก."
  maskedGid: string;     // e.g. "G12••567"
  vendorId: string;
  vendorName: string;
  pickupSlotId: string;
  items: Record<Course, string>; // menu item ids
  redeemedAt: string | null;     // ISO
  redeemedPoint: string | null;
}

export interface ScanResult {
  code: ScanCode;
  coupon?: CouponView;
  payload?: RedemptionPayload;
  redeemedAt?: string;
  at: string;
}

export interface MenuStat { itemId: string; nameTh: string; nameEn?: string; course: Course; quota: number; reserved: number; redeemed: number }

export interface VendorOverview {
  vendorId: string;
  currentSlotId: string | null;
  reserved: number;
  redeemed: number;
  prepThisSlot: { itemId: string; nameTh: string; nameEn?: string; count: number }[];
  updatedAt: string;
}

import { MOCK_NOW } from './pickupSlots';

/** Vendor portal settings. Replace mock values when the backend is ready. */
export const VENDOR_CONFIG = {
  /** true = use src/vendor/vendorMockApi.ts */
  useMock: true,
  /** Pretend "now" for the mock (HH:mm) so the current pickup round shows outside event day. null = real clock. */
  mockNow: MOCK_NOW as string | null,
  /** Point name shown when a coupon is redeemed on this device. [pending: real point/device setup] */
  pointName: 'จุดแจก 1',
  /** "Running low" threshold (share of quota remaining). */
  lowThreshold: 0.1,
};

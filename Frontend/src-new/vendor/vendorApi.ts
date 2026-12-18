import { VENDOR_SEEDS } from '../data/menu';
import type { RedemptionPayload, ScanResult, VendorSession } from './types';

const VENDOR_ACCOUNTS: Record<string, string> = {
  C001: 'rising',
  C002: 'zettabyte',
};

export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}

export async function vendorLogin(username: string, password: string): Promise<VendorSession> {
  const gid = username.trim().toUpperCase();
  const vendorId = VENDOR_ACCOUNTS[gid];
  if (!vendorId) throw new ApiError('INVALID_LOGIN');

  let response: Response;
  try {
    response = await fetch('/api/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: gid, password }),
    });
  } catch {
    throw new ApiError('API_UNAVAILABLE');
  }
  if (response.status === 401 || response.status === 404) throw new ApiError('INVALID_LOGIN');
  if (!response.ok) throw new ApiError('API_UNAVAILABLE');

  const result = await response.json() as { gid?: string; access_token?: string };
  if (!result.access_token || result.gid?.toUpperCase() !== gid) throw new ApiError('TOKEN_MISSING');
  const vendor = VENDOR_SEEDS.find((item) => item.id === vendorId);
  if (!vendor) throw new ApiError('VENDOR_NOT_FOUND');

  return { token: result.access_token, vendorId, vendorName: vendor.name, role: 'staff' };
}

function parsePayload(raw: string): RedemptionPayload | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object') return null;

  const payload = value as Record<string, unknown>;
  if (!Number.isSafeInteger(payload.id) || Number(payload.id) <= 0 || typeof payload.employee_gid !== 'string') return null;
  if (payload.coupon && typeof payload.coupon === 'object') {
    const coupon = payload.coupon as Record<string, unknown>;
    if (!['fill', 'crisp', 'game'].includes(String(coupon.type))) return null;
    if (!['117', '118', '119'].includes(String(coupon.code))) return null;
    return payload as unknown as RedemptionPayload;
  }

  const isSnapshot = (item: unknown) => {
    if (!item || typeof item !== 'object') return false;
    const snapshot = item as Record<string, unknown>;
    return Number.isSafeInteger(snapshot.id) && Number(snapshot.id) > 0;
  };
  if (!isSnapshot(payload.restaurant) || !isSnapshot(payload.food_set) || !isSnapshot(payload.pickup)) return null;
  return payload as unknown as RedemptionPayload;
}

export async function redeemCoupon(token: string, raw: string): Promise<ScanResult> {
  const payload = parsePayload(raw);
  const now = new Date().toISOString();
  if (!payload) return { code: 'INVALID', at: now };

  let response: Response;
  try {
    response = await fetch('/api/coupons/redeem?event_code=KRD2027', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return { code: 'OFFLINE', payload, at: now };
  }

  if (response.ok) {
    const result = await response.json().catch(() => ({})) as { redeemed_at?: string };
    const redeemedAt = result.redeemed_at ?? now;
    return { code: 'OK', payload, redeemedAt, at: redeemedAt };
  }
  if (response.status === 401) return { code: 'AUTH_REQUIRED', payload, at: now };
  if (response.status === 404 || response.status === 422) return { code: 'INVALID', payload, at: now };
  if (response.status === 409) {
    const body = await response.json().catch(() => ({})) as { detail?: string };
    const detail = body.detail?.toLowerCase() ?? '';
    return {
      code: detail.includes('redeemed') ? 'ALREADY_REDEEMED' : 'NOT_READY',
      payload,
      at: now,
    };
  }
  return { code: 'OFFLINE', payload, at: now };
}

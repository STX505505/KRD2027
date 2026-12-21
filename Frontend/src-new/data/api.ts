// Live employee registration, quota, and reservation APIs. Requests are sent
// through the Vite proxy to the Seagate API. Menu seeds are labels only;
// availability and registration status come from API responses.
import type { CouponAvailabilityStatus, CouponRedeemedAt, CouponStatuses, Employee, FoodSet, LoginResult, Registration, Vendor, BusRound } from './types';
import { VENDOR_SEEDS } from './menu';
import { parseStxShiftCode } from './shiftCode';
import { BUS_ROUTES, routeById } from './busRoutes';
import { INBOUND_ROUNDS, NO_BUS_ROUND, OUTBOUND_ROUNDS } from './schedule';

/** Authenticate against the real Seagate API and retain its reservation snapshot. */
export async function lookupGid(gid: string, password: string): Promise<LoginResult | null> {
  const key = gid.trim().toUpperCase();
  let response: Response;
  try {
    response = await fetch('/api/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: key, password }),
    });
  } catch {
    throw new Error('system');
  }

  if (response.status === 404) return null;
  if (response.status === 401) throw new Error('invalid-credentials');
  if (!response.ok) throw new Error('system');

  let result: Partial<Employee> & {
    employee?: Partial<Employee> & { manager?: string; l?: string; team?: string; shift_type?: string };
    reservation?: LoginResult['registration'];
    access_token?: string;
    token_type?: string;
    title?: string;
    manager?: string;
    manager_name?: string;
    l?: string;
    team?: string;
    shift_type?: string;
    registrationStatus?: LoginResult['registrationStatus'];
    registration_status?: LoginResult['registrationStatus'];
    registration?: LoginResult['registration'];
  };
  try {
    result = await response.json();
  } catch {
    throw new Error('system');
  }

  // Supports both the backend's { employee: {...} } shape and its legacy root-level employee fields.
  const record = result.employee ?? result;
  if (!record.gid) throw new Error('system');

  // Quotas are optional for viewing an existing registration. A quota outage
  // must not turn a successful login/reservation lookup into a page failure.
  let quotaSnapshot: unknown;
  if (result.access_token) {
    try {
      const quotaResponse = await fetch('/api/quotas?event_code=KRD2027', {
        headers: { Authorization: `Bearer ${result.access_token}` },
      });
      if (quotaResponse.ok) quotaSnapshot = await quotaResponse.json();
    } catch {
      // Continue with the API's registration snapshot if quota is unavailable.
    }
  }

  const team = record.team ?? result.team;
  const shiftType = record.shift_type ?? result.shift_type;
  const parsedShift = parseAuthenticationShift(team, shiftType)
    ?? parseStxShiftCode(record.stxshiftcode);
  const employee: Employee = {
    gid: record.gid,
    name: record.name,
    mail: record.mail ?? result.mail,
    department: record.department ?? undefined,
    team,
    shift_type: shiftType,
    location: record.location ?? record.l ?? result.l ?? undefined,
    role: record.role ?? result.title ?? undefined,
    stxshiftcode: parsedShift?.display ?? record.stxshiftcode ?? shiftType ?? undefined,
    shift: parsedShift?.shift,
    manager_name: record.manager_name ?? record.manager ?? result.manager_name ?? result.manager ?? undefined,
  };

  const rootResponse = result as Record<string, unknown>;
  const employeeResponse = record as Record<string, unknown>;
  const apiRegistrationStatus = result.registrationStatus ?? result.registration_status;
  let registration = result.registration ?? result.reservation
    ?? (employeeResponse.registration as LoginResult['registration'] | undefined)
    ?? (employeeResponse.reservation as LoginResult['registration'] | undefined);
  let registrationStatus = apiRegistrationStatus
    ?? (registration || rootResponse.is_registered === true || employeeResponse.is_registered === true ? 'registered' : 'not_registered');

  if (result.access_token) {
    const params = new URLSearchParams({ event_code: 'KRD2027', employee_gid: employee.gid });
    let reservationResponse: Response;
    try {
      reservationResponse = await fetch(`/api/reservations?${params.toString()}`, {
        headers: { Authorization: `Bearer ${result.access_token}`, Accept: 'application/json' },
      });
    } catch {
      throw new Error('system');
    }
    if (reservationResponse.status === 404) {
      registration = undefined;
      registrationStatus = 'not_registered';
    } else {
      if (!reservationResponse.ok) throw new Error('system');
      let reservationPayload: unknown;
      try {
        reservationPayload = await reservationResponse.json();
      } catch {
        throw new Error('system');
      }
      const foundReservation = findReservationRecord(reservationPayload);
      registration = foundReservation as LoginResult['registration'] | undefined;
      registrationStatus = foundReservation ? 'registered' : 'not_registered';
    }
  }
  const employeeSnapshot = {
    gid: employee.gid,
    name: employee.name,
    mail: employee.mail,
    department: employee.department,
    team: employee.team,
    shift_type: employee.shift_type,
    stxshiftcode: record.stxshiftcode ?? employee.stxshiftcode,
    role: employee.role,
    manager: record.manager ?? record.manager_name ?? result.manager_name ?? result.manager,
    l: record.l ?? employee.location,
  };

  const registrationWithEmployee = registration && registrationStatus === 'registered'
    ? normalizeRegistration(registration, employee)
    : undefined;
  return { employee, employeeSnapshot, registrationStatus, registration: registrationWithEmployee, quotaSnapshot, accessToken: result.access_token };
}

/** Map the newer authentication fields to the shift groups used by pickup assignment. */
function parseAuthenticationShift(team?: string, shiftType?: string) {
  const normalizedTeam = team?.trim().toUpperCase().replace(/[\s_-]+/g, '');
  const normalizedShift = shiftType?.trim().toUpperCase().replace(/[\s_-]+/g, '');

  // PG employees choose pickup rounds from the same pool as Team C.
  if (normalizedShift === 'PG') return { display: 'TEAM C', shift: 'C' as const };
  if (normalizedTeam === 'OFFICE') return { display: 'OFFICE', shift: 'OFFICE' as const };
  if (normalizedTeam === 'CONTRACTOR') return { display: 'CONTRACTOR', shift: 'CONTRACTOR' as const };

  const shiftLetter = normalizedShift?.match(/^(?:SHIFT)?([ABC])$/)?.[1]
    ?? normalizedTeam?.match(/^(?:TEAM)?([ABC])$/)?.[1];
  if (shiftLetter) {
    return { display: `TEAM ${shiftLetter}`, shift: shiftLetter as 'A' | 'B' | 'C' };
  }
  return undefined;
}

function findReservationRecord(value: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findReservationRecord(item);
      if (found) return found;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['reservation', 'data', 'reservations', 'items', 'results']) {
    if (record[key] !== undefined) {
      const found = findReservationRecord(record[key]);
      if (found) return found;
    }
  }
  const hasReservationFields = ['restaurant', 'food_set', 'food_set_id', 'main', 'side', 'dessert', 'pickup', 'restaurant_id', 'main_id']
    .some((key) => record[key] !== undefined);
  return hasReservationFields && (record.id !== undefined || record.reservation_id !== undefined)
    ? record
    : undefined;
}

function normalizeRegistration(
  registration: NonNullable<LoginResult['registration']>,
  employee: Employee,
): NonNullable<LoginResult['registration']> & { employee: Employee } {
  const raw = registration as Record<string, unknown>;
  const nested = (key: string): Record<string, unknown> => {
    const value = raw[key];
    return value && typeof value === 'object' ? value as Record<string, unknown> : {};
  };
  const restaurant = nested('restaurant');
  const foodSet = nested('food_set');
  const foodSetMeta = foodSet.metadata && typeof foodSet.metadata === 'object'
    ? foodSet.metadata as Record<string, unknown>
    : {};
  const main = nested('main');
  const side = nested('side');
  const dessert = nested('dessert');
  const pickup = nested('pickup');
  const travelSnapshot = nested('travel_snapshot');
  const inbound = nested('inbound');
  const outbound = nested('outbound');
  const text = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
  const id = (value: unknown): string | undefined => typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
  const mode = id(raw.travel_in_mode ?? raw.travel_out_mode)?.toUpperCase();
  const travel: Registration['travel'] = mode === 'COMPANY_BUS'
    ? 'bus'
    : mode === 'NOT_TRAVELING'
      ? 'not_traveling'
      : mode === 'WALKING'
        ? 'walk'
      : mode === 'MOTORCYCLE_OR_BICYCLE'
        ? 'motorbike'
        : mode === 'CARPOOL'
          ? 'friend'
          : mode === 'PRIVATE_CAR' || mode === 'SELF' ? 'car' : registration.travel;
  const routeCode = id(inbound.routeCode ?? outbound.routeCode ?? travelSnapshot.routeCode);
  const stopCode = id(inbound.stopCode ?? outbound.stopCode ?? travelSnapshot.stopCode);
  const inboundTrip = id(inbound.tripCode);
  const outboundTrip = id(outbound.tripCode);
  const roundId = (trip: string | undefined, prefix: 'in' | 'out') => {
    if (!trip) return undefined;
    const time = trip.match(/(\d{2})(\d{2})$/);
    return time ? `${prefix}-${time[1]}${time[2]}` : trip;
  };

  return {
    ...registration,
    employee,
    travel,
    photoConsent: typeof raw.photo_consent === 'boolean'
      ? (raw.photo_consent ? 'yes' : 'no')
      : registration.photoConsent,
    reservationId: registration.reservationId ?? (id(raw.id) ? (raw.id as string | number) : undefined),
    vendorId: registration.vendorId ?? (id(restaurant.id) === '1' ? 'rising' : id(restaurant.id) === '2' ? 'zettabyte' : undefined),
    vendorNameSnapshot: registration.vendorNameSnapshot ?? text(restaurant.name)
      ?? (id(restaurant.id) === '1' ? 'Rising Together' : id(restaurant.id) === '2' ? 'Beyond Zettabyte' : undefined),
    vendorSetNameSnapshot: registration.vendorSetNameSnapshot ?? text(restaurant.set_name ?? restaurant.setName),
    foodSetId: registration.foodSetId ?? id(foodSet.id) ?? id(raw.food_set_id) ?? id(raw.food_set),
    foodSetNameSnapshot: registration.foodSetNameSnapshot ?? text(foodSet.name),
    mainNameSnapshot: registration.mainNameSnapshot ?? text(foodSetMeta.main) ?? text(main.name),
    sideNameSnapshot: registration.sideNameSnapshot ?? text(foodSetMeta.side) ?? text(side.name),
    dessertNameSnapshot: registration.dessertNameSnapshot ?? text(foodSetMeta.dessert) ?? text(dessert.name),
    pickupId: registration.pickupId ?? id(pickup.id) ?? id(raw.pickup_id),
    pickupNameSnapshot: registration.pickupNameSnapshot ?? text(pickup.name),
    couponStatuses: registration.couponStatuses ?? couponStatusesFromReservation(raw),
    couponRedeemedAt: registration.couponRedeemedAt ?? couponRedeemedAtFromReservation(raw),
    routeId: registration.routeId ?? routeCode,
    stopId: registration.stopId ?? stopCode,
    inboundId: registration.inboundId ?? (travel === 'bus' && !inboundTrip ? NO_BUS_ROUND : roundId(inboundTrip, 'in')),
    outboundId: registration.outboundId ?? (travel === 'bus' && !outboundTrip ? NO_BUS_ROUND : roundId(outboundTrip, 'out')),
  };
}

function normalizeCouponAvailabilityStatus(value: unknown): CouponAvailabilityStatus {
  if (typeof value !== 'string') return 'not_open';
  switch (value.trim().toUpperCase()) {
    case 'R': return 'ready';
    case 'Y': return 'used';
    default: return 'not_open';
  }
}

function couponStatusesFromReservation(record: Record<string, unknown>): CouponStatuses {
  const mainUsed = String(record.status ?? '').trim().toUpperCase() === 'REDEEMED'
    || Boolean(record.redeemed_at);
  return {
    main: mainUsed ? 'used' : 'ready',
    fill: normalizeCouponAvailabilityStatus(record.snack_status),
    crisp: normalizeCouponAvailabilityStatus(record.crispy_status),
    game: normalizeCouponAvailabilityStatus(record.fun_status),
  };
}

function couponRedeemedAtFromReservation(record: Record<string, unknown>): CouponRedeemedAt {
  const iso = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value : undefined;
  return {
    main: iso(record.redeemed_at),
    fill: iso(record.snack_redeemed_at),
    crisp: iso(record.crispy_redeemed_at),
    game: iso(record.fun_redeemed_at),
  };
}

/** Refresh coupon states from the employee's current reservation. */
export async function fetchReservationCouponStatuses(
  reg: Registration,
): Promise<{ couponStatuses: CouponStatuses; couponRedeemedAt: CouponRedeemedAt }> {
  if (!reg.accessToken || !reg.employee?.gid) throw new Error('coupon-status-auth-missing');
  const params = new URLSearchParams({ event_code: 'KRD2027', employee_gid: reg.employee.gid });
  const response = await fetch(`/api/reservations?${params.toString()}`, {
    headers: { Authorization: `Bearer ${reg.accessToken}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('coupon-status-fetch-failed');
  const payload: unknown = await response.json();
  const reservation = findReservationRecord(payload);
  return reservation
    ? {
        couponStatuses: couponStatusesFromReservation(reservation),
        couponRedeemedAt: couponRedeemedAtFromReservation(reservation),
      }
    : { couponStatuses: {}, couponRedeemedAt: {} };
}

function normalizePickupName(value: string): string {
  return value.replace(/[–—]/g, '-').replace(/\s+/g, '').toLowerCase();
}

/** Look up the API quota ID for the selected pickup time using the login token. */
export async function getPickupQuotaId(time: string, accessToken?: string): Promise<string> {
  if (!accessToken) throw new Error('pickup-token-missing');
  const name = normalizePickupName(time);
  const params = new URLSearchParams({ event_code: 'KRD2027', name });
  const response = await fetch(`/api/quotas?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('pickup-quota-failed');
  const payload: unknown = await response.json();
  const findMatch = (value: unknown): string | undefined => {
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findMatch(item);
        if (found) return found;
      }
      return undefined;
    }
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    if (typeof record.name === 'string' && normalizePickupName(record.name) === name) {
      const id = record.id ?? record.ID;
      if (typeof id === 'string' || typeof id === 'number') return String(id);
    }
    for (const child of Object.values(record)) {
      const found = findMatch(child);
      if (found) return found;
    }
    return undefined;
  };
  const id = findMatch(payload);
  if (!id) throw new Error('pickup-quota-not-found');
  return id;
}

/** Fetch restaurant availability for the selected pickup quota ID. */
export async function getServingRoundQuotas(
  pickupId: string,
  parentId: 1 | 2,
  accessToken?: string,
): Promise<unknown> {
  if (!accessToken) throw new Error('serving-quota-token-missing');
  const params = new URLSearchParams({
    event_code: 'KRD2027',
    pickup_id: pickupId,
    parent_id: String(parentId),
  });
  const response = await fetch(`/api/serving-round-quotas?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('serving-quota-failed');
  return response.json();
}

function getRestaurantQuotas(snapshot: unknown): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    const nestedQuota = record.quota && typeof record.quota === 'object'
      ? record.quota as Record<string, unknown>
      : undefined;
    const effective = { ...(nestedQuota ?? {}), ...record };
    if (String(effective.quota_type ?? '').toUpperCase() === 'RESTAURANT') {
      records.push(effective);
      for (const [key, child] of Object.entries(record)) {
        if (key !== 'quota') visit(child);
      }
      return;
    }
    Object.values(record).forEach(visit);
  };
  visit(snapshot);
  return records;
}

function numericField(record: Record<string, unknown>, names: string[]): number | undefined {
  for (const name of names) {
    const value = record[name];
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

function remainingFromQuota(record: Record<string, unknown>): number | undefined {
  const direct = numericField(record, ['remaining', 'quota_remaining', 'remaining_count', 'available', 'available_count']);
  if (direct !== undefined) return direct;
  const total = numericField(record, ['quota', 'quota_limit', 'total_quota', 'capacity', 'total_count']);
  const usedCount = numericField(record, ['used', 'used_count', 'quota_used', 'consumed']);
  return total !== undefined && usedCount !== undefined ? Math.max(0, total - usedCount) : undefined;
}

function applyRestaurantQuotas(vendors: Vendor[], snapshot: unknown): Vendor[] {
  const quotas = getRestaurantQuotas(snapshot);
  if (!quotas.length) throw new Error('restaurant-quotas-not-found');

  return vendors.map((vendor) => {
    const parentId = vendor.id === 'rising' ? '1' : '2';
    const matched = quotas.find((quota) => {
      const idMatch = String(quota.parent_id ?? quota.parentId ?? '') === parentId;
      const identity = [quota.name, quota.restaurant_name, quota.vendor_name, quota.code]
        .map((value) => String(value ?? '').toLowerCase()).join(' ');
      const nameMatch = vendor.id === 'rising'
        ? /rising/.test(identity)
        : /beyond|zettabyte/.test(identity);
      return idMatch || nameMatch;
    });
    if (!matched) throw new Error(`restaurant-quota-not-found-${parentId}`);
    const remaining = remainingFromQuota(matched);
    if (remaining === undefined) throw new Error(`restaurant-quota-remaining-missing-${parentId}`);
    const quota = numericField(matched, ['quota', 'quota_limit', 'total_quota', 'capacity', 'total_count']);
    return { ...vendor, remaining, quota: quota ?? vendor.quota };
  });
}

export async function getVendors(quotaSnapshot?: unknown): Promise<Vendor[]> {
  if (quotaSnapshot === undefined) throw new Error('restaurant-quotas-unavailable');
  const vendors = VENDOR_SEEDS.map((v) => ({
    ...v,
    menus: {
      main: [],
      side: [],
      dessert: [],
    },
    foodSets: [],
    remaining: 0,
  }));
  return applyRestaurantQuotas(vendors, quotaSnapshot);
}

/** Populate the vendor's selectable food sets from live serving-round FOOD_SET quota records. */
export function applyServingQuotas(vendor: Vendor, servingSnapshot: unknown): Vendor {
  const foodSets = new Map<string, FoodSet>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    const quota = record.quota && typeof record.quota === 'object'
      ? record.quota as Record<string, unknown>
      : record;
    const quotaType = String(record.quota_type ?? quota.quota_type ?? '').toUpperCase().replace(/[ _-]/g, '');
    if (quotaType === 'FOODSET') {
      const nameValue = record.quota && typeof record.quota === 'object'
        ? quota.name ?? record.name
        : record.name ?? quota.name;
      const name = typeof nameValue === 'string' ? nameValue : undefined;
      const rawId = quota.id ?? quota.quota_id ?? record.quota_id ?? record.id;
      const remainingValue = record.remaining ?? record.quota_remaining ?? quota.remaining;
      const remaining = typeof remainingValue === 'number'
        ? remainingValue
        : typeof remainingValue === 'string' ? Number(remainingValue) : NaN;
      const capacityValue = record.capacity ?? quota.total ?? remaining;
      const capacity = typeof capacityValue === 'number'
        ? capacityValue
        : typeof capacityValue === 'string' ? Number(capacityValue) : remaining;
      const metadata = quota.metadata && typeof quota.metadata === 'object'
        ? quota.metadata as Record<string, unknown>
        : record.metadata && typeof record.metadata === 'object'
          ? record.metadata as Record<string, unknown>
          : {};
      if (name && (typeof rawId === 'string' || typeof rawId === 'number') && Number.isFinite(remaining)) {
        const id = String(rawId);
        foodSets.set(id, {
          id,
          name,
          main: typeof metadata.main === 'string' ? metadata.main : undefined,
          side: typeof metadata.side === 'string' ? metadata.side : undefined,
          dessert: typeof metadata.dessert === 'string' ? metadata.dessert : undefined,
          quota: Number.isFinite(capacity) ? Math.max(0, capacity) : Math.max(0, remaining),
          remaining: Math.max(0, remaining),
        });
      }
      for (const [key, child] of Object.entries(record)) {
        if (key !== 'quota') visit(child);
      }
      return;
    }
    Object.values(record).forEach(visit);
  };
  visit(servingSnapshot);
  return {
    ...vendor,
    foodSets: [...foodSets.values()],
  };
}

// ---------- Submissions ----------
export class SoldOutError extends Error { constructor(public itemId: string) { super('sold-out'); } }
export class PickupRoundConflictError extends Error {
  constructor(public suggestedPickupId?: string) { super('pickup-round-conflict'); }
}

function apiTravelMode(mode: Registration['travel']): string {
  switch (mode) {
    // Provisional API values; backend/Seagate must accept these before production.
    case 'not_traveling': return 'NOT_TRAVELING';
    case 'bus': return 'COMPANY_BUS';
    case 'car': return 'PRIVATE_CAR';
    case 'motorbike': return 'MOTORCYCLE_OR_BICYCLE';
    case 'friend': return 'CARPOOL';
    case 'walk': return 'WALKING';
    default: throw new Error('travel-mode-missing');
  }
}

function roundTime(rounds: BusRound[], id?: string): string | undefined {
  return rounds.find((round) => round.id === id)?.time;
}

function tripCode(direction: 'IN' | 'OUT', time?: string): string | undefined {
  return time ? `BUS-${direction}-${time.replace(':', '')}` : undefined;
}

/** Submit the user's final selections to the live Seagate reservations endpoint. */
export async function submitRegistration(reg: Registration): Promise<NonNullable<LoginResult['registration']>> {
  const employee = reg.employee;
  if (!employee || !reg.accessToken || !reg.vendorId || !reg.foodSetId || !reg.pickupId) {
    throw new Error('registration-data-missing');
  }

  const route = reg.travel === 'bus' ? routeById(reg.routeId) : undefined;
  const stop = route?.stops.find((item) => item.id === reg.stopId);
  const travelMode = apiTravelMode(reg.travel);
  const inboundTripCode = reg.inboundId !== NO_BUS_ROUND
    ? tripCode('IN', roundTime(INBOUND_ROUNDS, reg.inboundId))
    : undefined;
  const outboundTripCode = reg.outboundId !== NO_BUS_ROUND
    ? tripCode('OUT', roundTime(OUTBOUND_ROUNDS, reg.outboundId))
    : undefined;
  const invalidInbound = reg.inboundId !== NO_BUS_ROUND && !inboundTripCode;
  const invalidOutbound = reg.outboundId !== NO_BUS_ROUND && !outboundTripCode;
  const needsBoardingStop = reg.travel === 'bus' && reg.inboundId !== NO_BUS_ROUND;
  if (reg.travel === 'bus' && (invalidInbound || invalidOutbound || (needsBoardingStop && (!route || !stop)))) {
    throw new Error('bus-registration-data-missing');
  }

  const travelSnapshot = reg.travel === 'bus'
    ? {
        ...(inboundTripCode
          ? {
              inbound: {
                routeCode: route?.id,
                stopCode: stop?.id,
                tripCode: inboundTripCode,
              },
            }
          : {}),
        ...(outboundTripCode
          ? {
              outbound: {
                ...(route ? { routeCode: route.id } : {}),
                ...(stop ? { stopCode: stop.id } : {}),
                tripCode: outboundTripCode,
              },
            }
          : {}),
      }
    : {};

  const payload = {
    employee_gid: employee.gid,
    employee_snapshot: reg.employeeSnapshot ?? {
      gid: employee.gid,
      name: employee.name,
      mail: employee.mail,
      department: employee.department,
      stxshiftcode: employee.stxshiftcode,
      role: employee.role,
      manager: employee.manager_name,
      l: employee.location,
    },
    restaurant_id: Number(reg.vendorId === 'rising' ? 1 : 2),
    food_set_id: Number(reg.foodSetId),
    pickup_id: Number(reg.pickupId),
    photo_consent: reg.photoConsent === 'yes',
    travel_in_mode: travelMode,
    travel_out_mode: travelMode,
    travel_snapshot: travelSnapshot,
  };

  const response = await fetch('/api/reservations?event_code=KRD2027', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${reg.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`reservation-failed-${response.status}`);
    (error as Error & { status?: number; body?: string }).status = response.status;
    (error as Error & { status?: number; body?: string }).body = body;
    throw error;
  }

  const result: unknown = await response.json().catch(() => ({}));
  const record = result && typeof result === 'object' ? result as Record<string, unknown> : {};
  const data = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : undefined;
  const dataReservation = data?.reservation && typeof data.reservation === 'object'
    ? data.reservation as Record<string, unknown>
    : undefined;
  const reservation = record.reservation && typeof record.reservation === 'object'
    ? record.reservation as Record<string, unknown>
    : dataReservation ?? data ?? record;
  const reservationId = reservation.id ?? reservation.reservation_id ?? reservation.reservationId
    ?? record.reservation_id ?? record.reservationId;
  const qrToken = reservation.qr_token ?? reservation.qrToken ?? reservation.token ?? record.qr_token ?? record.qrToken;
  const confirmedAt = reservation.confirmed_at ?? reservation.confirmedAt ?? record.confirmed_at ?? record.confirmedAt;
  const registration = {
    reservationId: typeof reservationId === 'string' || typeof reservationId === 'number' ? reservationId : undefined,
    travel: reg.travel,
    routeId: reg.routeId,
    stopId: reg.stopId,
    inboundId: reg.inboundId,
    outboundId: reg.outboundId,
    vendorId: reg.vendorId,
    vendorNameSnapshot: reg.vendorNameSnapshot,
    foodSetId: reg.foodSetId,
    foodSetNameSnapshot: reg.foodSetNameSnapshot,
    mainNameSnapshot: reg.mainNameSnapshot,
    sideNameSnapshot: reg.sideNameSnapshot,
    dessertNameSnapshot: reg.dessertNameSnapshot,
    pickupId: reg.pickupId,
    pickupRoundId: reg.pickupRoundId,
    photoConsent: reg.photoConsent,
    qrToken: typeof qrToken === 'string' ? qrToken : undefined,
    confirmedAt: typeof confirmedAt === 'string' ? confirmedAt : new Date().toISOString(),
  };
  return registration;
}

export async function cancelRegistration(reg: Registration): Promise<void> {
  if (!reg.accessToken || !reg.employee?.gid || reg.reservationId === undefined) {
    throw new Error('reservation-cancel-data-missing');
  }
  const params = new URLSearchParams({ event_code: 'KRD2027', employee_gid: reg.employee.gid });
  const response = await fetch(`/api/reservations/${encodeURIComponent(String(reg.reservationId))}?${params.toString()}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${reg.accessToken}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`reservation-cancel-failed-${response.status}`);
    (error as Error & { status?: number; body?: string }).status = response.status;
    (error as Error & { status?: number; body?: string }).body = body;
    throw error;
  }
}

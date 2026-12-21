import { formatBusRoundTime, INBOUND_ROUNDS, NO_BUS_ROUND, OUTBOUND_ROUNDS, pickupSlotById } from './schedule';
import { routeById, stopById } from './busRoutes';
import type { Lang, Registration, Vendor } from './types';
import type { StringKey } from '../i18n/strings';

export function findServingMenuName(snapshot: unknown, selectedId?: string): string | undefined {
  if (!selectedId) return undefined;
  if (Array.isArray(snapshot)) {
    for (const item of snapshot) {
      const found = findServingMenuName(item, selectedId);
      if (found) return found;
    }
    return undefined;
  }
  if (!snapshot || typeof snapshot !== 'object') return undefined;

  const record = snapshot as Record<string, unknown>;
  const quota = record.quota && typeof record.quota === 'object'
    ? record.quota as Record<string, unknown>
    : undefined;
  const poolMembers = record.pool_members ?? record.Pool_members ?? quota?.pool_members ?? quota?.Pool_members;
  if (Array.isArray(poolMembers)) {
    for (const member of poolMembers) {
      if (!member || typeof member !== 'object') continue;
      const item = member as Record<string, unknown>;
      if (String(item.id ?? '') === String(selectedId) && typeof item.name === 'string') return item.name;
    }
  }

  const itemId = quota?.id ?? quota?.quota_id ?? record.quota_id ?? record.id;
  const itemName = quota?.name ?? record.name;
  if (String(itemId ?? '') === String(selectedId) && typeof itemName === 'string') return itemName;

  for (const [key, value] of Object.entries(record)) {
    if (key === 'pool_members' || key === 'Pool_members') continue;
    const found = findServingMenuName(value, selectedId);
    if (found) return found;
  }
  return undefined;
}

export function findQuotaName(snapshot: unknown, selectedId?: string): string | undefined {
  if (!selectedId) return undefined;
  if (Array.isArray(snapshot)) {
    for (const item of snapshot) {
      const found = findQuotaName(item, selectedId);
      if (found) return found;
    }
    return undefined;
  }
  if (!snapshot || typeof snapshot !== 'object') return undefined;
  const record = snapshot as Record<string, unknown>;
  if (String(record.id ?? '') === String(selectedId) && typeof record.name === 'string') return record.name;
  for (const value of Object.values(record)) {
    const found = findQuotaName(value, selectedId);
    if (found) return found;
  }
  return undefined;
}

export function couponRows(reg: Registration, vendor: Vendor | null, t: (key: StringKey) => string, lang: Lang = 'th'): [string, string][] {
  const selectedSet = vendor?.foodSets.find((item) => item.id === reg.foodSetId);
  const foodSetName = selectedSet?.name
    ?? reg.foodSetNameSnapshot
    ?? findServingMenuName(reg.servingRoundQuotaSnapshot, reg.foodSetId)
    ?? findServingMenuName(reg.quotaSnapshot, reg.foodSetId)
    ?? findQuotaName(reg.quotaSnapshot, reg.foodSetId)
    ?? '—';
  const mainName = selectedSet?.main ?? reg.mainNameSnapshot;
  const sideName = selectedSet?.side ?? reg.sideNameSnapshot;
  const dessertName = selectedSet?.dessert ?? reg.dessertNameSnapshot;
  const selectedRestaurantName = vendor?.name
    ?? reg.vendorNameSnapshot
    ?? (reg.vendorId === 'rising' ? 'Rising Together' : reg.vendorId === 'zettabyte' ? 'Beyond Zettabyte' : undefined)
    ?? '—';
  const pickupName = pickupSlotById(reg.pickupRoundId ?? reg.pickupId)?.time
    ?? reg.pickupNameSnapshot
    ?? findQuotaName(reg.quotaSnapshot, reg.pickupId)
    ?? '—';
  const rows: [string, string][] = [
    [t('vendor'), selectedRestaurantName],
    [t('foodSet'), foodSetName],
  ];
  if (mainName) rows.push([t('main'), mainName]);
  if (sideName) rows.push([t('side'), sideName]);
  if (dessertName) rows.push([t('dessert'), dessertName]);
  rows.push(
    [t('secPickup'), pickupName],
    [t('secTravel'), reg.travel ? t(`travel_${reg.travel}`) : '—'],
  );
  if (reg.travel === 'bus') {
    const route = routeById(reg.routeId);
    if (reg.inboundId !== NO_BUS_ROUND) {
      rows.push(
        [t('route'), route?.code ?? '—'],
        [t('stop'), stopById(route, reg.stopId)?.name ?? '—'],
      );
    }
    const inboundRound = INBOUND_ROUNDS.find((round) => round.id === reg.inboundId);
    const outboundRound = OUTBOUND_ROUNDS.find((round) => round.id === reg.outboundId);
    rows.push(
      [t('inbound'), reg.inboundId === NO_BUS_ROUND ? t('noInboundBus') : inboundRound ? formatBusRoundTime(inboundRound, lang) : '—'],
      [t('outbound'), reg.outboundId === NO_BUS_ROUND ? t('noOutboundBus') : outboundRound ? formatBusRoundTime(outboundRound, lang) : '—'],
    );
  }
  return rows;
}

function numericId(value?: string | number): number | string | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

/** JSON encoded into the scannable QR; reservation ID comes from the API response. */
export function couponQrPayload(reg: Registration, vendor: Vendor | null): string {
  const selectedSet = vendor?.foodSets.find((item) => item.id === reg.foodSetId);
  const foodSetName = selectedSet?.name
    ?? reg.foodSetNameSnapshot
    ?? findServingMenuName(reg.servingRoundQuotaSnapshot, reg.foodSetId)
    ?? findServingMenuName(reg.quotaSnapshot, reg.foodSetId)
    ?? findQuotaName(reg.quotaSnapshot, reg.foodSetId)
    ?? null;
  const pickup = pickupSlotById(reg.pickupRoundId ?? reg.pickupId);
  const pickupName = pickup?.time.replace(/[–—]/g, '-')
    ?? reg.pickupNameSnapshot?.replace(/[–—]/g, '-')
    ?? findQuotaName(reg.quotaSnapshot, reg.pickupId)
    ?? null;

  return JSON.stringify({
    id: numericId(reg.reservationId),
    employee_gid: reg.employee?.gid ?? null,
    restaurant: {
      id: numericId(reg.vendorId === 'rising' ? '1' : reg.vendorId === 'zettabyte' ? '2' : undefined),
      name: vendor?.name ?? reg.vendorNameSnapshot
        ?? (reg.vendorId === 'rising' ? 'Rising Together' : reg.vendorId === 'zettabyte' ? 'Beyond Zettabyte' : null),
    },
    food_set: { id: numericId(reg.foodSetId), name: foodSetName },
    pickup: {
      id: numericId(reg.pickupId),
      name: pickupName,
    },
  });
}

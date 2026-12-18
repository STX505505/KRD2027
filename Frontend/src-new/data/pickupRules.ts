import type { PickupGroup, ShiftCode } from './types';
import { PICKUP_SLOTS, pickupGroupOf, pickupSlotById } from './schedule';

export type PickupRoundId =
  | 'OFFICE-1' | 'OFFICE-2'
  | 'C-1' | 'C-2' | 'C-3' | 'C-4'
  | 'AB-1' | 'AB-2' | 'AB-3';
export type PickupMode = 'assigned' | 'choose';

export interface RoundCapacity {
  capacity: number;
  usedCount: number;
}

export type MockPickupAvailability = Record<PickupRoundId, RoundCapacity>;

/** Fallback availability when live quota snapshot is not present. */
export const MOCK_PICKUP_AVAILABILITY: MockPickupAvailability = {
  'OFFICE-1': { capacity: 2004, usedCount: 0 },
  'OFFICE-2': { capacity: 2004, usedCount: 0 },
  'C-1': { capacity: 2004, usedCount: 0 },
  'C-2': { capacity: 2004, usedCount: 0 },
  'C-3': { capacity: 2004, usedCount: 0 },
  'C-4': { capacity: 2004, usedCount: 0 },
  'AB-1': { capacity: 2004, usedCount: 0 },
  'AB-2': { capacity: 2004, usedCount: 0 },
  'AB-3': { capacity: 2004, usedCount: 0 },
};

const GROUP_ROUNDS: Record<PickupGroup, PickupRoundId[]> = {
  OFFICE: ['OFFICE-1', 'OFFICE-2'],
  C: ['C-1', 'C-2', 'C-3', 'C-4'],
  AB: ['AB-1', 'AB-2', 'AB-3'],
};

function normalizeTimeName(value: string): string {
  return value.replace(/[–—]/g, '-').replace(/\s+/g, '').toLowerCase();
}

/** Build pickup availability from the live /api/quotas snapshot when available. */
export function pickupAvailabilityFromQuotaSnapshot(snapshot: unknown): MockPickupAvailability {
  const result: MockPickupAvailability = {
    'OFFICE-1': { ...MOCK_PICKUP_AVAILABILITY['OFFICE-1'] },
    'OFFICE-2': { ...MOCK_PICKUP_AVAILABILITY['OFFICE-2'] },
    'C-1': { ...MOCK_PICKUP_AVAILABILITY['C-1'] },
    'C-2': { ...MOCK_PICKUP_AVAILABILITY['C-2'] },
    'C-3': { ...MOCK_PICKUP_AVAILABILITY['C-3'] },
    'C-4': { ...MOCK_PICKUP_AVAILABILITY['C-4'] },
    'AB-1': { ...MOCK_PICKUP_AVAILABILITY['AB-1'] },
    'AB-2': { ...MOCK_PICKUP_AVAILABILITY['AB-2'] },
    'AB-3': { ...MOCK_PICKUP_AVAILABILITY['AB-3'] },
  };
  if (!snapshot) return result;

  const slotsByTime = new Map<string, PickupRoundId[]>();
  PICKUP_SLOTS.forEach((slot) => {
    const time = normalizeTimeName(slot.time);
    const ids = slotsByTime.get(time) ?? [];
    ids.push(slot.id as PickupRoundId);
    slotsByTime.set(time, ids);
  });

  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (String(record.quota_type ?? '').toUpperCase() === 'PICKUP' && typeof record.name === 'string') {
      const roundIds = slotsByTime.get(normalizeTimeName(record.name));
      if (roundIds) {
        const total = typeof record.total === 'number' ? record.total : Number(record.total);
        const remaining = typeof record.remaining === 'number' ? record.remaining : Number(record.remaining);
        const reserved = typeof record.reserved === 'number' ? record.reserved : Number(record.reserved);
        if (Number.isFinite(total) && total >= 0) {
          const used = Number.isFinite(remaining)
            ? Math.max(0, total - Math.max(0, remaining))
            : Number.isFinite(reserved) ? Math.max(0, reserved) : 0;
          roundIds.forEach((roundId) => { result[roundId] = { capacity: total, usedCount: used }; });
        }
      }
      return;
    }
    Object.values(record).forEach(visit);
  };
  visit(snapshot);
  return result;
}

export interface PickupOption {
  id: PickupRoundId;
  time: string;
  capacity: number;
  usedCount: number;
  remaining: number;
  available: boolean;
  assignmentType: 'firstComeFirstServed';
}

export type PickupAssignment =
  | { kind: 'assigned'; group: PickupGroup; option: PickupOption; note: 'shift' }
  | { kind: 'choose'; group: PickupGroup; options: PickupOption[] }
  | { kind: 'unavailable'; group: PickupGroup };

export type MockPickupConfirmResult =
  | { ok: true }
  | { ok: false; suggestedPickupId?: PickupRoundId };

function roundOption(id: PickupRoundId, { capacity, usedCount }: RoundCapacity): PickupOption {
  const slot = pickupSlotById(id)!;
  const remaining = Math.max(0, capacity - usedCount);
  return { id, time: slot.time, capacity, usedCount, remaining, available: remaining > 0, assignmentType: 'firstComeFirstServed' };
}

/** Pure assignment/availability calculation; reading this does not consume capacity. */
export function getPickupAssignment(
  shift: ShiftCode,
  availability: MockPickupAvailability = MOCK_PICKUP_AVAILABILITY,
  pickupMode: PickupMode = 'choose',
): PickupAssignment {
  const group = pickupGroupOf(shift);
  const options = GROUP_ROUNDS[group].map((id) => roundOption(id, availability[id]));
  const firstAvailable = options.find((option) => option.available);
  if (!firstAvailable) return { kind: 'unavailable', group };
  if (pickupMode === 'assigned') return { kind: 'assigned', group, option: firstAvailable, note: 'shift' };
  return { kind: 'choose', group, options };
}

/** Mock final-confirm step: revalidate the selected round, then consume one seat. */
export function confirmMockPickup(
  shift: ShiftCode,
  pickupId: string | undefined,
  availability: MockPickupAvailability = MOCK_PICKUP_AVAILABILITY,
  pickupMode: PickupMode = 'choose',
): MockPickupConfirmResult {
  const assignment = getPickupAssignment(shift, availability, pickupMode);
  if (assignment.kind === 'unavailable') return { ok: false };

  if (assignment.kind === 'assigned') {
    if (pickupId !== assignment.option.id) return { ok: false, suggestedPickupId: assignment.option.id };
    availability[assignment.option.id].usedCount += 1;
    return { ok: true };
  }

  const selectedId = pickupSlotById(pickupId)?.id as PickupRoundId | undefined;
  const selected = assignment.options.find((option) => option.id === selectedId);
  if (!selected?.available) return { ok: false };

  availability[selected.id].usedCount += 1;
  return { ok: true };
}

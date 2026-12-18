import { PICKUP_SLOTS } from '../data/schedule';

export function parseSlotRange(time: string): { start: number; end: number } | null {
  const match = time.match(/^\s*(\d{1,2}[:.]\d{2})\s*[-–—]\s*(\d{1,2}[:.]\d{2})\s*$/);
  if (!match) return null;
  const parseTime = (value: string) => {
    const [hours, minutes] = value.split(/[:.]/).map(Number);
    return hours * 60 + minutes;
  };
  const start = parseTime(match[1]);
  const end = parseTime(match[2]);
  return start < 1440 && end < 1440 && start !== end ? { start, end } : null;
}

export const SLOT_NOW = PICKUP_SLOTS.find((slot) => slot.group === 'AB') ?? PICKUP_SLOTS[0];

if (!SLOT_NOW) throw new Error('PICKUP_SLOTS must contain at least one slot.');

function getOtherSlot() {
  const slot = PICKUP_SLOTS.find((candidate) => candidate.id !== SLOT_NOW.id);
  if (!slot) throw new Error('PICKUP_SLOTS must contain another slot for the mock coupon.');
  return slot;
}

export const SLOT_OTHER = getOtherSlot();

const nowRange = parseSlotRange(SLOT_NOW.time);
if (!nowRange) throw new Error(`Unsupported pickup slot time format: ${SLOT_NOW.time}`);

const mockNowMinutes = Math.min(nowRange.start + 30, nowRange.end - 1);
export const MOCK_NOW = `${String(Math.floor(mockNowMinutes / 60)).padStart(2, '0')}:${String(mockNowMinutes % 60).padStart(2, '0')}`;

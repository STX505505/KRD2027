import type { BusRound, Lang, PickupGroup, PickupSlot, ShiftCode } from './types';

export const NO_BUS_ROUND = 'no-bus';

/** Inbound bus rounds — every employee may choose any round. */
export const INBOUND_ROUNDS: BusRound[] = [
  { id: 'in-0445', time: '04:45', noteTh: 'รอบปกติทีม C', noteEn: 'Regular round – Team C' },
  { id: 'in-0700', time: '07:00', noteTh: 'รอบปกติออฟฟิศ 8 สาย', noteEn: 'Regular round – 8 office routes' },
  { id: 'in-1345', time: '13:45', noteTh: 'รอบเสริมสำหรับทีม A และ B', noteEn: 'Extra round for Teams A and B' },
  { id: 'in-1430', time: '14:30', noteTh: 'รอบสุดท้ายสำหรับทีม A และ B', noteEn: 'Last round for Teams A and B' },
  { id: 'in-1600', time: '16:00', noteTh: 'รอบสำหรับกะดึก', noteEn: 'Night shift round' },
];

/** Outbound bus rounds. No seat counts and no "full" state by design. */
export const OUTBOUND_ROUNDS: BusRound[] = [
  { id: 'out-1745', time: '17:45', noteTh: 'ได้สนุกกับวง Klear 15 นาที', noteEn: 'Enjoy 15 minutes with Klear' },
  { id: 'out-1930', time: '19:30', noteTh: 'ได้สนุกกับวง Klear จนจบ + สนุกกับจ๊ะ 30 นาที', noteEn: 'Enjoy Klear until the end + 30 minutes with Jah' },
  { id: 'out-2020', time: '20:20', noteTh: 'ได้ดู Klear และจ๊ะจนจบหากอยากดูวงระเบียงหน้าบ้าน หาที่พักหรือรถกลับเองนะจ๊ะ', noteEn: 'Open to everyone · full Klear and Jah sets\nWant to stay for the Rabiang Na Baan band? Please arrange your own ride or stay.' },
  { id: 'out-0600', time: '06:00', dateTagTh: '20 ม.ค.', dateTagEn: '20 Jan', nextDay: true, noteTh: 'รอบเช้าวันที่ 20 ม.ค.', noteEn: 'Morning round – 20 Jan' },
];

export function formatBusRoundTime(round: BusRound, lang: Lang = 'th'): string {
  const tag = lang === 'en' ? round.dateTagEn : round.dateTagTh;
  return tag ? `${round.time} (${tag})` : round.time;
}

/** Stage programme shown on the bus-rounds timeline. Times are local HH:mm on event day. */
export interface EventShow {
  id: string;
  from: string;
  to: string;
  /** Neon icon cropped from the event poster. */
  icon: 'drums' | 'mic' | 'guitar' | 'singer' | 'notes';
  nameTh: string;
  nameEn: string;
}

export const EVENT_SHOWS: EventShow[] = [
  { id: 'luk-thung', from: '14:30', to: '16:30', icon: 'drums', nameTh: 'วงดนตรีลูกทุ่ง\nโรงเรียนบัวใหญ่', nameEn: 'Bua Yai School\nluk thung band' },
  { id: 'opening', from: '16:30', to: '17:30', icon: 'mic', nameTh: 'พิธีเปิด', nameEn: 'Opening ceremony' },
  { id: 'klear', from: '17:30', to: '18:30', icon: 'guitar', nameTh: 'วง Klear', nameEn: 'Klear' },
  { id: 'jah', from: '19:00', to: '20:00', icon: 'singer', nameTh: 'จ๊ะ นงพณี', nameEn: 'Jah Nongpanee' },
  { id: 'rabiang', from: '20:00', to: '21:30', icon: 'notes', nameTh: 'วงระเบียงหน้าบ้าน', nameEn: 'Rabiang Na Baan band' },
];

/** Information-only outbound bus on the poster that is not a selectable round. */
export const SPECIAL_OUTBOUND_BUS = { time: '14:20', labelTh: 'รอบพนักงานตั้งครรภ์', labelEn: 'Pregnant employees' };

export const PICKUP_SLOTS: PickupSlot[] = [
  { id: 'OFFICE-1', group: 'OFFICE', time: '12:00–13:00' },
  { id: 'C-1', group: 'C', time: '08:30–09:30' },
  { id: 'C-2', group: 'C', time: '09:30–10:30' },
  { id: 'C-3', group: 'C', time: '10:30–11:30' },
  { id: 'C-4', group: 'C', time: '11:30–12:30' },
  { id: 'AB-1', group: 'AB', time: '14:00–15:00' },
  { id: 'AB-2', group: 'AB', time: '15:00–16:00' },
  { id: 'AB-3', group: 'AB', time: '17:30–18:30' },
];

const LEGACY_PICKUP_SLOTS: Record<string, PickupSlot> = {
  'p-office-1': { id: 'p-office-1', group: 'OFFICE', time: '12:00–13:00' },
  'p-c-1': { id: 'p-c-1', group: 'C', time: '09:00–10:00' },
  'p-c-2': { id: 'p-c-2', group: 'C', time: '10:00–12:00' },
  'p-ab-1': { id: 'p-ab-1', group: 'AB', time: '13:30–14:30' },
  'p-ab-2': { id: 'p-ab-2', group: 'AB', time: '14:30–15:30' },
  'p-ab-3': { id: 'p-ab-3', group: 'AB', time: '15:30–16:30' },
};

export function pickupSlotById(id?: string) {
  if (!id) return undefined;
  return PICKUP_SLOTS.find((slot) => slot.id === id) ?? LEGACY_PICKUP_SLOTS[id];
}

export function pickupGroupOf(shift: ShiftCode): PickupGroup {
  if (shift === 'A' || shift === 'B') return 'AB';
  if (shift === 'OFFICE') return 'OFFICE';
  return 'C';
}

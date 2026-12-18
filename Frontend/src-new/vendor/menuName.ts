import { VENDOR_SEEDS } from '../data/menu';
import type { Lang } from '../data/types';

/** Menu item display name from its id (falls back to Thai when no English name exists). */
export function menuName(id: string, lang: Lang): string {
  for (const v of VENDOR_SEEDS) for (const list of Object.values(v.menus)) {
    const m = list.find((x) => x.id === id);
    if (m) return lang === 'en' && m.nameEn ? m.nameEn : m.nameTh;
  }
  return id;
}
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

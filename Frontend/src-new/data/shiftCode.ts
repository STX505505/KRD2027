import type { ShiftCode } from './types';

export interface ParsedShiftCode {
  display: string;
  shift: ShiftCode;
}

/** Convert LDAP codes such as THAI-OMA / THAI-TMA to the UI label and app shift. */
export function parseStxShiftCode(value?: string | null): ParsedShiftCode | undefined {
  if (!value?.trim()) return undefined;

  const parts = value.trim().toUpperCase().split('-');
  const suffix = parts[parts.length - 1] ?? '';
  if (suffix.startsWith('O')) return { display: 'OFFICE', shift: 'OFFICE' };

  const shiftLetter = suffix[suffix.length - 1];
  if (suffix.startsWith('T') && ['A', 'B', 'C'].includes(shiftLetter ?? '')) {
    const shift = shiftLetter as 'A' | 'B' | 'C';
    return { display: `TEAM ${shift}`, shift };
  }

  return undefined;
}

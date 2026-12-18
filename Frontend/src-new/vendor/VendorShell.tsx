import type { ReactNode } from 'react';
import { useVT } from './useVT';

/** Vendor sheet and top navigation bar. */
export function VendorShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="v-sheet">
      <div className="v-body">
        {children}
      </div>
    </section>
  );
}

export function slotLabel(vt: ReturnType<typeof useVT>['vt'], slot?: { group: 'C_OFFICE' | 'OFFICE' | 'C' | 'AB'; time: string } | null) {
  if (!slot) return vt('noSlot');
  const g = slot.group === 'AB' ? vt('groupAB') : vt('groupCOFFICE');
  return `${slot.time} · ${g}`;
}

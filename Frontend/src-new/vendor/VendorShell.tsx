import type { ReactNode } from 'react';
import { useVendor } from './VendorContext';
import { useVT } from './useVT';

/** Vendor page frame: same top bar + rounded sheet as the employee pages. Sub-pages get a back button. */
export function VendorShell({ title, children }: { title: string; children: ReactNode }) {
  const { language, toggleLanguage, vt } = useVT();
  const { screen, back } = useVendor();
  return (
    <div className="v-frame">
      <header className="topbar">
        {screen === 'home' ? <span /> : (
          <button type="button" className="topbar__back" onClick={back} aria-label={vt('back')}>‹</button>
        )}
        <h1 className="topbar__title">{title}</h1>
        <div className="topbar__end">
          <button type="button" className="language-toggle" onClick={toggleLanguage}>{language === 'th' ? 'EN' : 'ไทย'}</button>
        </div>
      </header>
      <section className="sheet v-sheet">
        <div className="v-body">
          {children}
        </div>
      </section>
    </div>
  );
}

export function slotLabel(vt: ReturnType<typeof useVT>['vt'], slot?: { group: 'C_OFFICE' | 'OFFICE' | 'C' | 'AB'; time: string } | null) {
  if (!slot) return vt('noSlot');
  const g = slot.group === 'AB' ? vt('groupAB') : vt('groupCOFFICE');
  return `${slot.time} · ${g}`;
}

import { useCallback, useEffect, useState } from 'react';
import { VendorGhostButton } from '../VendorButtons';
import type { Course } from '../../data/types';
import { VendorShell } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { getMenuStats } from '../vendorMockApi';
import { VENDOR_CONFIG } from '../vendorConfig';
import { fmtTime } from '../menuName';
import type { MenuStat } from '../types';

const COURSES: Course[] = ['main', 'side', 'dessert'];

export default function VMenuStats() {
  const { session } = useVendor();
  const { vt } = useVT();
  const [tab, setTab] = useState<Course>('main');
  const [rows, setRows] = useState<MenuStat[] | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [at, setAt] = useState('');

  const load = useCallback(async () => {
    if (!session) return;
    setState('loading');
    try { setRows(await getMenuStats(session.vendorId)); setAt(new Date().toISOString()); setState('ready'); } catch { setState('error'); }
  }, [session]);
  useEffect(() => { void load(); }, [load]);

  const list = rows?.filter((r) => r.course === tab) ?? [];
  return (
    <VendorShell title={vt('titleMenu')}>
      <div className="v-stack">
        <div className="v-tabs" role="tablist">
          {COURSES.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={tab === c} className={tab === c ? 'is-on' : ''} onClick={() => setTab(c)}>{vt(c)}</button>
          ))}
        </div>
        {state === 'loading' && <p className="v-muted" role="status">{vt('loading')}</p>}
        {state === 'error' && <div className="v-card" role="alert"><p>{vt('loadError')}</p><VendorGhostButton onClick={load}>{vt('retry')}</VendorGhostButton></div>}
        {state === 'ready' && (
          <>
            <p className="v-muted">{vt('legend')}</p>
            <ul className="v-menu" role="tabpanel">
              {list.map((m) => {
                const left = m.quota - m.reserved;
                const pct = Math.min(100, Math.round((m.reserved / m.quota) * 100));
                const flag = left <= 0 ? 'out' : left / m.quota <= VENDOR_CONFIG.lowThreshold ? 'low' : null;
                return (
                  <li key={m.itemId} className="v-card">
                    <div className="v-row">
                      <span className="v-strong">{m.nameTh}</span>
                      {flag && <span className={`v-pill v-pill--${flag}`}>{vt(flag)}</span>}
                    </div>
                    <div className="v-row v-muted"><span>{m.reserved.toLocaleString()} / {m.quota.toLocaleString()}</span><span>{vt('redeemedN', { n: m.redeemed.toLocaleString() })}</span></div>
                    <div className="v-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
                  </li>
                );
              })}
            </ul>
            <p className="v-muted">{vt('updatedAt', { t: fmtTime(at) })} · <button type="button" className="v-link" onClick={load}>{vt('refresh')}</button></p>
          </>
        )}
      </div>
    </VendorShell>
  );
}

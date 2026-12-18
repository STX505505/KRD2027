import { useCallback, useEffect, useState } from 'react';
import { VendorGhostButton, VendorPrimaryButton } from '../VendorButtons';
import { VendorShell } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { getOverview } from '../vendorMockApi';
import { fmtTime } from '../menuName';
import type { VendorOverview } from '../types';

export default function VHome() {
  const { session, go, signOut } = useVendor();
  const { vt } = useVT();
  const [data, setData] = useState<VendorOverview | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  const load = useCallback(async () => {
    if (!session) return;
    setState('loading');
    try { setData(await getOverview(session.vendorId)); setState('ready'); } catch { setState('error'); }
  }, [session]);
  useEffect(() => { void load(); }, [load]);

  const pct = data && data.reserved ? Math.round((data.redeemed / data.reserved) * 100) : 0;

  return (
    <VendorShell title={session?.vendorName.split(/\s+/)[0] ?? ''}>
      <div className="v-stack v-home-stack">
        {state === 'loading' && <p className="v-muted" role="status">{vt('loading')}</p>}
        {state === 'error' && (
          <div className="v-card" role="alert"><p>{vt('loadError')}</p><VendorGhostButton onClick={load}>{vt('retry')}</VendorGhostButton></div>
        )}
        {state === 'ready' && data && (
          <>
            <div className="v-card v-card--hero">
              <p className="v-muted">{vt('redeemedToday')}</p>
              <p className="v-big">{data.redeemed.toLocaleString()} <small>{vt('ofReserved', { n: data.reserved.toLocaleString() })}</small></p>
              <div className="v-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
            </div>
          </>
        )}
        <VendorPrimaryButton onClick={() => go('scan')}>▣ {vt('scan')}</VendorPrimaryButton>
        {state === 'ready' && data && (
          <div className="v-card">
            <h2 className="v-h3">{vt('prepThisSlot')}</h2>
            {data.prepThisSlot.length === 0 ? <p className="v-muted">{vt('noData')}</p> : data.prepThisSlot.map((p) => (
              <div className="v-row" key={p.itemId}><span>{p.nameTh}</span><b>{p.count.toLocaleString()}</b></div>
            ))}
            <button type="button" className="v-menu-link" onClick={() => go('menu')}>
              <span className="v-menu-link__icon" aria-hidden="true">▤</span>
              <span>{vt('viewAllMenu')}</span>
              <span className="v-menu-link__arrow" aria-hidden="true">›</span>
            </button>
            <p className="v-muted">{vt('updatedAt', { t: fmtTime(data.updatedAt) })} · <button type="button" className="v-link" onClick={load}>{vt('refresh')}</button></p>
          </div>
        )}
        <div className="v-home-logout"><VendorGhostButton onClick={signOut}>{vt('logout')}</VendorGhostButton></div>
      </div>
    </VendorShell>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { GhostButton } from '../../components/Buttons';
import { VendorShell, slotLabel } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { getOverview } from '../vendorMockApi';
import { fmtTime } from '../menuName';
import { VENDOR_SEEDS } from '../../data/menu';
import { pickupSlotById } from '../../data/schedule';
import type { VendorOverview } from '../types';

const QrIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M4 16v2a2 2 0 0 0 2 2h2M16 20h2a2 2 0 0 0 2-2v-2" />
    <rect x="8" y="8" width="3" height="3" rx=".5" /><rect x="13" y="8" width="3" height="3" rx=".5" /><rect x="8" y="13" width="3" height="3" rx=".5" /><path d="M13 13h3v3" />
  </svg>
);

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
  const logo = VENDOR_SEEDS.find((v) => v.id === session?.vendorId)?.image;
  const slot = data ? pickupSlotById(data.currentSlotId ?? undefined) : undefined;

  return (
    <VendorShell title={vt('portal')}>
      <div className="v-stack v-home-stack">
        <section className="v-hero">
          {logo && <img className="v-hero__logo" src={logo} alt="" aria-hidden="true" />}
          <div className="v-hero__who">
            <small>{vt('vendorLabel')}</small>
            <strong>{session?.vendorName}</strong>
          </div>
          {state === 'ready' && (
            <span className={`v-hero__slot${slot ? '' : ' is-idle'}`}>
              <small>{vt('currentSlot')}</small>
              <b>{slotLabel(vt, slot)}</b>
            </span>
          )}
        </section>

        {state === 'loading' && <p className="v-muted" role="status">{vt('loading')}</p>}
        {state === 'error' && (
          <div className="v-card" role="alert"><p>{vt('loadError')}</p><GhostButton onClick={load}>{vt('retry')}</GhostButton></div>
        )}

        {state === 'ready' && data && (
          <section className="v-stats" aria-label={vt('redeemedToday')}>
            <div className="v-stats__head">
              <span>{vt('redeemedToday')}</span>
              <span className="v-stats__pct">{pct}%</span>
            </div>
            <p className="v-big">{data.redeemed.toLocaleString()} <small>{vt('ofReserved', { n: data.reserved.toLocaleString() })}</small></p>
            <div className="v-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
          </section>
        )}

        <button type="button" className="v-scan-cta" onClick={() => go('scan')}>
          <span className="v-scan-cta__icon"><QrIcon /></span>
          <span className="v-scan-cta__text">{vt('scan')}<small>{vt('scanCtaSub')}</small></span>
          <span className="v-scan-cta__arrow" aria-hidden="true">›</span>
        </button>

        {state === 'ready' && data && (
          <section className="v-card v-prep">
            <h2 className="v-h3">{vt('prepThisSlot')}</h2>
            {data.prepThisSlot.length === 0 ? <p className="v-muted">{vt('noData')}</p> : data.prepThisSlot.map((p) => (
              <div className="v-row" key={p.itemId}><span>{p.nameTh}</span><b className="v-count">{p.count.toLocaleString()}</b></div>
            ))}
            <button type="button" className="v-menu-link" onClick={() => go('menu')}>
              <span className="v-menu-link__icon" aria-hidden="true">▤</span>
              <span>{vt('viewAllMenu')}</span>
              <span className="v-menu-link__arrow" aria-hidden="true">›</span>
            </button>
            <p className="v-muted">{vt('updatedAt', { t: fmtTime(data.updatedAt) })} · <button type="button" className="v-link" onClick={load}>{vt('refresh')}</button></p>
          </section>
        )}
        <div className="v-home-logout"><GhostButton onClick={signOut}>{vt('logout')}</GhostButton></div>
      </div>
    </VendorShell>
  );
}

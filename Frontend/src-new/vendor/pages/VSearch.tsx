import { useState, type FormEvent } from 'react';
import { VendorPrimaryButton } from '../VendorButtons';
import { PICKUP_SLOTS } from '../../data/schedule';
import { VendorShell, slotLabel } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { currentSlotId, lookupCoupon, scanCoupon } from '../vendorMockApi';
import { ConfirmSheet } from '../ConfirmSheet';
import type { CouponView } from '../types';

export default function VSearch() {
  const { session, showResult } = useVendor();
  const { vt } = useVT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<CouponView | null | undefined>(undefined);
  const [err, setErr] = useState(false);
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState(false);

  async function find(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setErr(false);
    try { setRes(await lookupCoupon(code)); } catch { setErr(true); setRes(undefined); }
    finally { setBusy(false); }
  }
  async function redeem() {
    if (!session || !res) return;
    setSaving(true);
    const r = await scanCoupon(session.vendorId, res.code);
    setSaving(false); setAsk(false);
    showResult(r);
  }
  const slot = PICKUP_SLOTS.find((s) => s.id === res?.pickupSlotId);
  const wrongVendor = Boolean(res && session && res.vendorId !== session.vendorId);
  const wrongSlot = Boolean(res && res.pickupSlotId !== currentSlotId());
  const redeemable = Boolean(res && !res.redeemedAt && !wrongVendor && !wrongSlot);
  const unavailableReason = wrongVendor
    ? vt('couponOtherVendor', { vendor: res?.vendorName ?? '' })
    : wrongSlot ? vt('couponWrongRound', { slot: slotLabel(vt, slot) }) : null;

  return (
    <VendorShell title={vt('titleSearch')}>
      <form className="v-stack v-search" onSubmit={find}>
        <label className="v-field">
          <span>{vt('codeLabel')}</span>
          <input className="v-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="KRD-0001" autoCapitalize="characters" />
          <small className="v-muted">{vt('searchPrivacy')}</small>
        </label>
        <VendorPrimaryButton type="submit" loading={busy}>{busy ? vt('checking') : vt('check')}</VendorPrimaryButton>
        {err && <p className="v-error" role="alert">{vt('rOfflineSub')}</p>}
        {res === null && <p className="v-error" role="alert">{vt('rInvalidSub')}</p>}
        {res && (
          <div className="v-card v-search__result">
            <div className="v-row"><strong>{res.displayName} · {res.maskedGid}</strong>
              <span className={`v-pill ${res.redeemedAt ? 'v-pill--out' : 'v-pill--low'}`}>{res.redeemedAt ? vt('redeemed') : vt('notRedeemed')}</span></div>
            <div className="v-row"><span>{vt('slot')}</span><strong>{slotLabel(vt, slot)}</strong></div>
            <div className="v-row"><span>{vt('menuLabel')}</span><strong>{vt('menuItemCount', { count: 3 })}</strong></div>
          </div>
        )}
        {res && unavailableReason && <p className="v-notice" role="status">{unavailableReason}</p>}
        {redeemable && (
          <VendorPrimaryButton type="button" onClick={() => setAsk(true)}>{vt('markRedeemed')}</VendorPrimaryButton>
        )}
      </form>
      {ask && <ConfirmSheet title={vt('confirmTitle')} body={vt('confirmBody')} confirmLabel={vt('confirm')} cancelLabel={vt('cancel')} busy={saving} onConfirm={redeem} onCancel={() => setAsk(false)} />}
    </VendorShell>
  );
}

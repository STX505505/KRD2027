import { useEffect, useRef } from 'react';
import { VendorGhostButton, VendorPrimaryButton } from '../VendorButtons';
import { PICKUP_SLOTS } from '../../data/schedule';
import type { Course } from '../../data/types';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { menuName, fmtTime } from '../menuName';
import { slotLabel } from '../VendorShell';
import type { VKey } from '../vendorStrings';

const COURSES: Course[] = ['main', 'side', 'dessert'];
const LOOK: Record<string, { cls: string; icon: string; title: VKey }> = {
  OK: { cls: 'ok', icon: '✓', title: 'rOk' },
  ALREADY_REDEEMED: { cls: 'used', icon: '!', title: 'rUsed' },
  NOT_READY: { cls: 'warn', icon: '…', title: 'rNotReady' },
  AUTH_REQUIRED: { cls: 'off', icon: '⌁', title: 'rAuthRequired' },
  WRONG_VENDOR: { cls: 'warn', icon: '⇄', title: 'rWrongVendor' },
  WRONG_SLOT: { cls: 'warn', icon: '⇄', title: 'rWrongSlot' },
  INVALID: { cls: 'bad', icon: '✕', title: 'rInvalid' },
  OFFLINE: { cls: 'off', icon: '⌁', title: 'rOffline' },
};

export default function VResult() {
  const { lastResult: r, replace, signOut } = useVendor();
  const { vt, language } = useVT();
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headRef.current?.focus();
    navigator.vibrate?.(r?.code === 'OK' ? 80 : [60, 60, 60]);
  }, [r]);
  if (!r) return null;
  const look = LOOK[r.code];
  const c = r.coupon;
  const payload = r.payload;
  const slot = PICKUP_SLOTS.find((s) => s.id === c?.pickupSlotId);

  let sub = '';
  if (r.code === 'ALREADY_REDEEMED' && payload) sub = `${vt('employeeGid')}: ${payload.employee_gid}`;
  else if (r.code === 'ALREADY_REDEEMED' && c?.redeemedAt) sub = vt('rUsedSub', { t: fmtTime(c.redeemedAt), p: c.redeemedPoint ?? '-' });
  else if (r.code === 'WRONG_VENDOR' && c) sub = vt('rWrongVendorSub', { v: c.vendorName });
  else if (r.code === 'WRONG_SLOT') sub = vt('rWrongSlotSub', { s: slotLabel(vt, slot) });
  else if (r.code === 'NOT_READY') sub = vt('rNotReadySub');
  else if (r.code === 'AUTH_REQUIRED') sub = vt('rAuthRequiredSub');
  else if (r.code === 'INVALID') sub = vt('rInvalidSub');
  else if (r.code === 'OFFLINE') sub = vt('rOfflineSub');
  else if (c) sub = `${c.displayName} · ${c.maskedGid}`;

  const note = r.code === 'ALREADY_REDEEMED' ? vt('rUsedNote') : r.code === 'WRONG_SLOT' ? vt('rWrongSlotNote') : r.code === 'OFFLINE' ? vt('rOfflineNote') : null;
  const couponTypeKey: Record<string, VKey> = {
    main: 'mainCoupon', fill: 'fillCoupon', crisp: 'crispCoupon', game: 'gameCoupon',
  };
  const couponType = payload?.coupon?.type ?? 'main';

  return (
    <div className="v-result">
      <div className={`v-result__head v-result__head--${look.cls}`} role="status" aria-live="assertive">
        <span className="v-result__icon" aria-hidden="true">{look.icon}</span>
        <h1 tabIndex={-1} ref={headRef}>{vt(look.title)}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <section className="v-result__sheet">
        {r.code === 'OK' && c && (
          <>
            <ul className="v-items">
              {COURSES.map((k) => <li key={k}><small>{vt(k)}</small>{menuName(c.items[k], language)}</li>)}
            </ul>
            <p className="v-muted">{vt('recordedAt', { s: slotLabel(vt, slot), t: fmtTime(r.at) })}</p>
          </>
        )}
        {r.code === 'OK' && payload && (
          <>
            <ul className="v-items">
              <li><small>{vt('couponType')}</small>{vt(couponTypeKey[couponType])}{payload.coupon ? ` · ${payload.coupon.code}` : ''}</li>
              <li><small>{vt('employeeGid')}</small>{payload.employee_gid}</li>
              {payload.restaurant && <li><small>{vt('restaurant')}</small>{payload.restaurant.name}</li>}
              {payload.food_set && <li><small>{vt('foodSet')}</small>{payload.food_set.name}</li>}
              {payload.pickup && <li><small>{vt('pickup')}</small>{payload.pickup.name}</li>}
            </ul>
            <p className="v-muted">{vt('redeemedAt', { t: fmtTime(r.redeemedAt ?? r.at) })}</p>
          </>
        )}
        {r.code === 'WRONG_VENDOR' && c && (
          <div className="v-result__detail">
            <span>{vt('vendorLabel')}</span>
            <strong>{c.vendorName}</strong>
          </div>
        )}
        {r.code === 'WRONG_SLOT' && (
          <div className="v-result__detail">
            <span>{vt('slot')}</span>
            <strong>{slotLabel(vt, slot)}</strong>
          </div>
        )}
        {note && <p className="v-result__note">{note}</p>}
        {r.code === 'AUTH_REQUIRED' ? <VendorPrimaryButton onClick={signOut}>{vt('loginAgain')}</VendorPrimaryButton> : r.code === 'OFFLINE'
          ? <VendorPrimaryButton onClick={() => replace('scan')}>{vt('retry')}</VendorPrimaryButton>
          : r.code === 'INVALID' ? (
            <>
              <VendorPrimaryButton onClick={() => replace('scan')}>{vt('scanAgain')}</VendorPrimaryButton>
              <VendorGhostButton onClick={() => replace('scan', { manual: true })}>{vt('enterCodeInstead')}</VendorGhostButton>
            </>
          ) : (
            <VendorPrimaryButton onClick={() => replace('scan')}>{vt('scanNext')}</VendorPrimaryButton>
          )}
        {r.code === 'OK' && <VendorGhostButton disabled>{vt('reportMistake')} {vt('pendingConfirmation')}</VendorGhostButton>}
      </section>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton, GhostButton } from '../components/Buttons';
import { CouponWallet, type WalletCoupon } from '../components/CouponWallet';
import { COUPON_TYPES, couponTypeQrPayload, fetchCouponStates, type CouponStates } from '../data/couponTypes';
import { CouponLeaveDialog } from '../components/CouponLeaveDialog';
import { CancelReservationDialog } from '../components/CancelReservationDialog';
import { RegistrationSummary } from '../components/RegistrationSummary';
import { APP_CONFIG } from '../config/appConfig';
import { EVENT } from '../data/event';
import { couponQrPayload, couponRows } from '../data/couponRows';
import { cancelRegistration, fetchReservationCouponStatuses } from '../data/api';
import { saveCouponImage } from '../utils/saveCouponImage';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { Registration, Vendor } from '../data/types';
import risingLogo from '../assets/vendors/logo-rising-together-white.png';
import beyondLogo from '../assets/vendors/logo-beyond-zettabyte-white.png';

async function loadCouponStates(reg: Registration): Promise<CouponStates> {
  let couponStatuses = reg.couponStatuses;
  let couponRedeemedAt = reg.couponRedeemedAt;
  if (reg.accessToken && reg.employee?.gid) {
    try {
      const latest = await fetchReservationCouponStatuses(reg);
      couponStatuses = { ...couponStatuses, ...latest.couponStatuses };
      couponRedeemedAt = { ...couponRedeemedAt, ...latest.couponRedeemedAt };
    } catch {
      // Keep the latest state from login if the status refresh is unavailable.
    }
  }
  return fetchCouponStates({ ...reg, couponStatuses, couponRedeemedAt });
}

export default function MyCouponPage() {
  const { reg, reset, clearReservation } = useReg();
  const { t, language } = useLanguage();
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [states, setStates] = useState<CouponStates | null>(null);
  const employee = reg.employee;

  const loadCoupon = useCallback(async () => {
    if (!employee) { setStatus('error'); return; }
    setStatus('loading');
    // The reservation and its snapshots come from the real login response.
    // Do not block displaying an existing coupon on a fresh quota lookup.
    setVendor(null);
    try {
      setStates(await loadCouponStates(reg));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [employee?.gid, reg]);

  useEffect(() => { void loadCoupon(); }, [loadCoupon]);

  // Re-check used / not-open status when the user returns to this tab (e.g. after showing a QR).
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') loadCouponStates(reg).then(setStates).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [reg]);

  const eventLine = `${EVENT.name} · ${language === 'en' ? EVENT.date : EVENT.dateTh} · ${EVENT.venue}`;
  const token = String(reg.reservationId ?? reg.qrToken ?? '');
  const qrValue = couponQrPayload(reg, vendor);
  const qrLogo = reg.vendorId === 'rising' ? risingLogo : reg.vendorId === 'zettabyte' ? beyondLogo : undefined;
  const rows = couponRows(reg, vendor, t, language);

  const coupons: WalletCoupon[] = states
    ? COUPON_TYPES
        .filter((type) => !states[type.id].hidden)
        .map((type) => ({
          type,
          state: states[type.id],
          qrValue: type.id === 'main' ? qrValue : couponTypeQrPayload(reg, type),
        }))
    : [];

  /** Saves only the coupon currently on screen; with no argument (leave dialog) saves the meal coupon. */
  async function save(coupon?: WalletCoupon) {
    if (saving || !employee) return;
    const target = coupon ?? coupons[0];
    if (!target) return;
    const typeName = language === 'en' ? target.type.nameEn : target.type.nameTh;
    setSaving(true);
    setSaveError(false);
    try {
      await saveCouponImage({
        eventLine, name: employee.name ?? employee.gid, gid: employee.gid,
        rows: [[t('couponType'), typeName], ...rows],
        code: `${target.type.code}${token ? ` · ${token}` : ''}`,
        qrValue: target.qrValue, qrLogo,
        fileName: `e-coupon-${employee.gid}-${target.type.code}.png`,
      });
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  function saveFirst() {
    setLeaveOpen(false);
    void save();
  }

  function logout() {
    setLeaveOpen(false);
    reset();
  }

  async function cancelBooking() {
    if (cancelling) return;
    setCancelling(true);
    setCancelError(false);
    try {
      await cancelRegistration(reg);
      setCancelConfirmOpen(false);
      clearReservation();
    } catch {
      setCancelError(true);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Screen title={t('myCouponTitle')} showBack={false} showStep={false}>
      <div className="stack">
        <h2 className="my-coupon__heading">{t('registeredHeading')}</h2>

        {status === 'loading' && <p className="status status--info" aria-live="polite">{t('registrationLoading')}</p>}
        {status === 'error' && (
          <div className="stack" role="alert">
            <p className="status status--warn">{t('registrationLoadError')}</p>
            <PrimaryButton onClick={() => void loadCoupon()}>{t('retry')}</PrimaryButton>
          </div>
        )}

        {status === 'ready' && (
          <>
            <CouponWallet
              coupons={coupons}
              gid={employee?.gid}
              reference={token || undefined}
              logo={qrLogo}
              saving={saving}
              onSave={(c) => void save(c)}
            />
            {saveError && <p className="status status--error" role="alert">{t('saveFailed')}</p>}
            <GhostButton onClick={() => { setCancelError(false); setCancelConfirmOpen(true); }} disabled={cancelling || saving}>
              {t('cancelReservation')}
            </GhostButton>
            <p className="coupon-edit-warning">{t('registeredReadOnly', { contact: APP_CONFIG.contactChannel })}</p>
            <RegistrationSummary readOnly showEmployee={false} />
          </>
        )}

        <GhostButton onClick={() => setLeaveOpen(true)}>{t('logout')}</GhostButton>
      </div>
      {leaveOpen && (
        <CouponLeaveDialog
          secondaryLabel={t('logout')}
          onClose={() => setLeaveOpen(false)}
          onSaveFirst={saveFirst}
          onLeave={logout}
        />
      )}
      {cancelConfirmOpen && (
        <CancelReservationDialog
          busy={cancelling}
          error={cancelError}
          onClose={() => { if (!cancelling) setCancelConfirmOpen(false); }}
          onConfirm={() => void cancelBooking()}
        />
      )}
    </Screen>
  );
}

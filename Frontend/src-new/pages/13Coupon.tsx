import { useEffect, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { CouponQR } from '../components/CouponQR';
import { EVENT } from '../data/event';
import { applyServingQuotas, getVendors } from '../data/api';
import { couponQrPayload, couponRows } from '../data/couponRows';
import { saveCouponImage } from '../utils/saveCouponImage';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { Vendor } from '../data/types';
import risingLogo from '../assets/vendors/logo-rising-together-white.png';
import beyondLogo from '../assets/vendors/logo-beyond-zettabyte-white.png';

export default function CouponPage() {
  const { reg } = useReg();
  const { t, language } = useLanguage();
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => {
    let active = true;
    getVendors(reg.quotaSnapshot).then((vs) => {
      const selected = vs.find((v) => v.id === reg.vendorId);
      if (active) setVendor(selected && reg.servingRoundQuotaSnapshot !== undefined
        ? applyServingQuotas(selected, reg.servingRoundQuotaSnapshot)
        : selected ?? null);
    }).catch(() => {
      if (active) setVendor(null);
    });
    return () => { active = false; };
  }, [reg.vendorId, reg.quotaSnapshot, reg.servingRoundQuotaSnapshot]);

  const e = reg.employee!;
  const code = String(reg.reservationId ?? reg.couponCode ?? '');
  const qrValue = couponQrPayload(reg, vendor);
  const qrLogo = reg.vendorId === 'rising' ? risingLogo : reg.vendorId === 'zettabyte' ? beyondLogo : undefined;
  const rows = couponRows(reg, vendor, t, language);
  const eventLine = `${EVENT.name} · ${language === 'en' ? EVENT.date : EVENT.dateTh} · ${EVENT.venue}`;

  async function save() {
    if (saving) return;
    setSaving(true); setSaveError(false);
    try { await saveCouponImage({ eventLine, name: e.name ?? e.gid, gid: e.gid, rows, code, qrValue, qrLogo, fileName: `e-coupon-${e.gid}.png` }); }
    catch { setSaveError(true); }
    finally { setSaving(false); }
  }

  return (
    <Screen title={t('couponTitle')} showBack={false} showStep={false}>
      <div className="stack">
        <article className="ticket ticket--my-coupon">
          <header className="ticket__head">
            <small>{eventLine}</small>
            <b>{e.name ?? e.gid}</b>
          </header>
          <div className="ticket__qr">
            <CouponQR value={qrValue} code={code || undefined} logo={qrLogo} label={t('sampleQrLong')} />
          </div>
          <div className="ticket__perf" />
          <dl className="ticket__rows">
            {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </article>
        <PrimaryButton loading={saving} onClick={save}>{t('saveImage')}</PrimaryButton>
        {saveError && <p className="status status--error" role="alert">{t('saveFailed')}</p>}
      </div>
    </Screen>
  );
}

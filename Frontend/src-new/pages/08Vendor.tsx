import { useEffect, useRef, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { getServingRoundQuotas, getVendors } from '../data/api';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { Vendor } from '../data/types';

/** Vendor page shows each vendor's full menu first, then the employee picks one vendor. */
export default function VendorPage() {
  const { reg, update, next } = useReg();
  const { t } = useLanguage();
  const [vendors, setVendors] = useState<Vendor[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadingVendor, setLoadingVendor] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const requestId = useRef(0);
  useEffect(() => {
    let active = true;
    setVendors(null);
    setLoadError(false);
    getVendors(reg.quotaSnapshot).then((result) => {
      if (active) setVendors(result);
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [reg.quotaSnapshot]);

  const hadFood = !!reg.foodSetId;
  const choose = async (v: Vendor) => {
    if (v.remaining <= 0 || v.id === reg.vendorId || loadingVendor) return;
    if (!reg.pickupId) { setQuotaError(true); return; }
    const parentId = v.id === 'rising' ? 1 : 2;
    const request = ++requestId.current;
    setLoadingVendor(v.id);
    setQuotaError(false);
    try {
      const servingRoundQuotaSnapshot = await getServingRoundQuotas(reg.pickupId, parentId, reg.accessToken);
      if (request !== requestId.current) return;
      update({
        vendorId: v.id,
        vendorNameSnapshot: v.name,
        vendorSetNameSnapshot: v.setName,
        foodSetId: undefined,
        foodSetNameSnapshot: undefined,
        mainNameSnapshot: undefined,
        sideNameSnapshot: undefined,
        dessertNameSnapshot: undefined,
        servingRoundQuotaSnapshot,
      });
    } catch {
      if (request === requestId.current) setQuotaError(true);
    } finally {
      if (request === requestId.current) setLoadingVendor(null);
    }
  };
  const selectedOk = vendors?.find((v) => v.id === reg.vendorId && v.remaining > 0);

  return (
    <Screen title={t('vendorTitle')}>
      <div className="stack">
        <h2>{t('vendorHeading')}</h2>
        <ul className="notes">
          <li>{t('vendorNote1')}</li>
          <li>{t('vendorNote2')}</li>
          <li>{t('vendorMenuAllowance')}</li>
          <li>{t('vendorNote3')}</li>
        </ul>

        {loadError && <p className="status status--error" role="alert">ไม่สามารถโหลดโควตาร้านอาหารจากระบบได้ กรุณาเข้าสู่ระบบใหม่</p>}
        {vendors ? vendors.map((v) => {
          const full = v.remaining <= 0;
            const selected = reg.vendorId === v.id;
            return (
              <article key={v.id} className={`vendor vendor--${v.id}${selected ? ' is-selected' : ''}${full ? ' is-disabled' : ''}`}>
              <h3 className="vendor__name">{v.name}</h3>
              {v.menuImage && <img className="vendor__menu-image" src={v.menuImage} alt={t('vendorMenuImageAlt', { vendor: v.name })} loading="lazy" />}

              <button type="button" className={`vendor__pick${selected ? ' is-on' : ''}`} disabled={full || loadingVendor !== null}
                aria-pressed={selected} onClick={() => choose(v)}>
                {full ? t('soldOut') : loadingVendor === v.id ? t('loading') : selected ? `✓ ${t('selectedVendor')}` : t('chooseThisVendor')}
              </button>
            </article>
          );
        }) : !loadError && <div className="skeleton" aria-label={t('loading')} />}
        {quotaError && <p className="status status--error" role="alert">ไม่สามารถโหลดโควตารอบรับอาหารของร้านได้ กรุณาลองอีกครั้ง</p>}

        {hadFood && <p className="muted small">{t('vendorChangeWarn')}</p>}
        <PrimaryButton disabled={!selectedOk} onClick={() => next()}>{t('nextChooseFood')}</PrimaryButton>
      </div>
    </Screen>
  );
}

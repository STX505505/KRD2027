import { useEffect, useState, type ReactNode } from 'react';
import { applyServingQuotas, getServingRoundQuotas, getVendors } from '../data/api';
import { formatBusRoundTime, INBOUND_ROUNDS, NO_BUS_ROUND, OUTBOUND_ROUNDS, pickupSlotById } from '../data/schedule';
import { routeById, stopById } from '../data/busRoutes';
import { findQuotaName, findServingMenuName } from '../data/couponRows';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import { getFoodSetBanner } from '../data/foodSetBanners';
import type { Vendor } from '../data/types';
import pickupIcon from '../assets/summary/pickup.webp';
import travelIcon from '../assets/summary/travel.webp';
import foodIcon from '../assets/summary/food.webp';
import employeeAvatar from '../assets/avatar-employee.webp';

type Tone = 'pickup' | 'travel' | 'food';

function Section({ title, icon, tone, media, children }: { title: string; icon: string; tone: Tone; media?: ReactNode; children: ReactNode }) {
  return (
    <section className={`rs-card rs-card--${tone}`}>
      <header className="rs-card__head">
        <img className="rs-card__icon" src={icon} alt="" aria-hidden="true" draggable={false} />
        <h3>{title}</h3>
      </header>
      {media}
      <dl className="rs-list">{children}</dl>
    </section>
  );
}

const Row = ({ label, value }: { label: string; value: ReactNode }) => <div className="rs-row"><dt>{label}</dt><dd>{value}</dd></div>;

export function RegistrationSummary({ readOnly = false, showEmployee = true }: { readOnly?: boolean; showEmployee?: boolean }) {
  const { reg } = useReg();
  const { t, language } = useLanguage();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  useEffect(() => {
    if (readOnly) {
      setVendors([]);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const items = await getVendors(reg.quotaSnapshot);
        let servingSnapshot = reg.servingRoundQuotaSnapshot;
        if (servingSnapshot === undefined && reg.accessToken && reg.pickupId && reg.vendorId) {
          servingSnapshot = await getServingRoundQuotas(
            reg.pickupId,
            reg.vendorId === 'rising' ? 1 : 2,
            reg.accessToken,
          );
        }
        if (!active) return;
        setVendors(items.map((item) => item.id === reg.vendorId && servingSnapshot !== undefined
          ? applyServingQuotas(item, servingSnapshot)
          : item));
      } catch {
        if (active) setVendors([]);
      }
    };
    void load();
    return () => { active = false; };
  }, [readOnly, reg.vendorId, reg.pickupId, reg.accessToken, reg.quotaSnapshot, reg.servingRoundQuotaSnapshot]);

  const vendor = vendors.find((v) => v.id === reg.vendorId);
  const selectedSet = vendor?.foodSets.find((item) => item.id === reg.foodSetId);
  const foodSetName = selectedSet?.name
    ?? reg.foodSetNameSnapshot
    ?? findServingMenuName(reg.servingRoundQuotaSnapshot, reg.foodSetId)
    ?? findServingMenuName(reg.quotaSnapshot, reg.foodSetId)
    ?? findQuotaName(reg.quotaSnapshot, reg.foodSetId)
    ?? '—';
  const mainName = selectedSet?.main ?? reg.mainNameSnapshot;
  const sideName = selectedSet?.side ?? reg.sideNameSnapshot;
  const dessertName = selectedSet?.dessert ?? reg.dessertNameSnapshot;
  const route = routeById(reg.routeId);
  const stop = stopById(route, reg.stopId);
  const round = (list: typeof INBOUND_ROUNDS, id: string | undefined, noBusLabel: 'noInboundBus' | 'noOutboundBus') => {
    if (id === NO_BUS_ROUND) return t(noBusLabel);
    const selected = list.find((r) => r.id === id);
    return selected ? `${formatBusRoundTime(selected, language)} · ${(language === 'th' ? selected.noteTh : selected.noteEn).split('\n')[0]}` : '—';
  };
  return (
    <div className="stack registration-summary">
      {showEmployee && (
        <section className="rs-id" aria-label={t('secEmployee')}>
          <img className="avatar rs-id__avatar" src={employeeAvatar} alt="" aria-hidden="true" />
          <div className="rs-id__who">
            <small>GID</small>
            <strong>{reg.employee?.gid ?? '—'}</strong>
          </div>
          {reg.employee?.team && <span className="rs-id__team">{reg.employee.team}</span>}
        </section>
      )}
      <Section title={t('secPickup')} icon={pickupIcon} tone="pickup">
        <div className="rs-time">
          {pickupSlotById(reg.pickupRoundId ?? reg.pickupId)?.time ?? reg.pickupNameSnapshot ?? findQuotaName(reg.quotaSnapshot, reg.pickupId) ?? '—'}
        </div>
      </Section>
      <Section title={t('secTravel')} icon={travelIcon} tone="travel">
        <Row label={t('secTravel')} value={reg.travel ? t(`travel_${reg.travel}`) : '—'} />
        {reg.travel === 'bus' && <>
          {reg.inboundId !== NO_BUS_ROUND && <>
          <Row label={t('route')} value={route ? `${route.code} · ${route.name}` : '—'} />
          <Row label={t('stop')} value={stop?.name ?? '—'} />
          </>}
          <Row label={t('inbound')} value={round(INBOUND_ROUNDS, reg.inboundId, 'noInboundBus')} />
          <Row label={t('outbound')} value={round(OUTBOUND_ROUNDS, reg.outboundId, 'noOutboundBus')} />
        </>}
      </Section>
      <Section
        title={t('secFood')}
        icon={foodIcon}
        tone="food"
        media={!readOnly && getFoodSetBanner(foodSetName)
          ? <img className="rs-card__banner" src={getFoodSetBanner(foodSetName)} alt={foodSetName} loading="lazy" />
          : undefined}
      >
        <Row label={t('vendor')} value={vendor
          ? `${vendor.name} · ${vendor.setName}`
          : reg.vendorNameSnapshot
            ? `${reg.vendorNameSnapshot}${reg.vendorSetNameSnapshot ? ` · ${reg.vendorSetNameSnapshot}` : ''}`
            : reg.vendorId === 'rising' ? 'Rising Together · Rising Set' : reg.vendorId === 'zettabyte' ? 'Beyond Zettabyte · Zettabyte Set' : '—'} />
        <Row label={t('foodSet')} value={foodSetName} />
        {mainName && <Row label={t('main')} value={mainName} />}
        {sideName && <Row label={t('side')} value={sideName} />}
        {dessertName && <Row label={t('dessert')} value={dessertName} />}
      </Section>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { applyServingQuotas, getVendors } from '../data/api';
import { getFoodSetBanner } from '../data/foodSetBanners';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { FoodSet, Registration, Vendor } from '../data/types';
import foodIcon from '../assets/summary/food.webp';

const LOW_STOCK = 100;

export default function FoodPage() {
  const { reg, update, next } = useReg();
  const { t } = useLanguage();
  const [vendor, setVendor] = useState<Vendor | null>(null);

  useEffect(() => {
    getVendors(reg.quotaSnapshot).then((vs) => {
      const selected = vs.find((v) => v.id === reg.vendorId) ?? null;
      const liveVendor = selected ? applyServingQuotas(selected, reg.servingRoundQuotaSnapshot) : null;
      setVendor(liveVendor);
      if (liveVendor) {
        const selectedSet = liveVendor.foodSets.find((item) => item.id === reg.foodSetId);
        const patch: Partial<Registration> = {
          vendorNameSnapshot: liveVendor.name,
          vendorSetNameSnapshot: liveVendor.setName,
          foodSetNameSnapshot: selectedSet?.name,
          mainNameSnapshot: selectedSet?.main,
          sideNameSnapshot: selectedSet?.side,
          dessertNameSnapshot: selectedSet?.dessert,
        };
        update(patch);
      }
    });
  }, [reg.vendorId, reg.quotaSnapshot, reg.servingRoundQuotaSnapshot]);

  // Drop a previous choice that has since sold out.
  useEffect(() => {
    if (!vendor || !reg.foodSetId) return;
    const item = vendor.foodSets.find((set) => set.id === reg.foodSetId);
    if (!item || item.remaining <= 0) {
      update({
        foodSetId: undefined,
        foodSetNameSnapshot: undefined,
        mainNameSnapshot: undefined,
        sideNameSnapshot: undefined,
        dessertNameSnapshot: undefined,
      });
    }
  }, [vendor]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    if (!vendor) return [];
    const byMain = new Map<string, FoodSet[]>();
    for (const set of vendor.foodSets) {
      const key = set.main?.trim() || set.name;
      const list = byMain.get(key);
      if (list) list.push(set);
      else byMain.set(key, [set]);
    }
    return [...byMain.entries()].map(([main, sets]) => ({ main, sets }));
  }, [vendor]);

  const picked = reg.foodSetId ? 1 : 0;

  const chooseSet = (id: string) => {
    const selectedSet = vendor?.foodSets.find((item) => item.id === id);
    update({
      foodSetId: id,
      foodSetNameSnapshot: selectedSet?.name,
      mainNameSnapshot: selectedSet?.main,
      sideNameSnapshot: selectedSet?.side,
      dessertNameSnapshot: selectedSet?.dessert,
    });
  };

  return (
    <Screen title={t('foodTitle')}>
      <div className="stack">
        <div className="food-progress" role="status">
          <img className="food-progress__icon" src={foodIcon} alt="" aria-hidden="true" draggable={false} />
          <span className="food-progress__vendor-copy">
            <small>{t('vendor')}</small>
            <strong>{vendor ? vendor.name : t('loading')}</strong>
          </span>
          <span className={`food-progress__status${picked === 1 ? ' is-done' : ''}`}>
            {picked === 1 ? `✓ ${t('foodPicked')}` : t('foodToPick')}
          </span>
        </div>
        {vendor ? (
          <section className="section">
            <h2 className="course-title">
              <span className={`course-num${reg.foodSetId ? ' is-done' : ''}`}>{reg.foodSetId ? '✓' : 1}</span>
              {t('foodSet')}
            </h2>
            <p className="muted small">{t('chooseOneSet')}</p>
            <fieldset className="food-set-groups">
              <legend className="sr-only">{t('foodSet')}</legend>
              {groups.map(({ main, sets }) => (
                <div key={main} className="food-set-group">
                  <header className="food-set-group__head">
                    <b>{main}</b>
                    {sets.length > 1 && <small>{t('chooseOneSet')}</small>}
                  </header>
                  <div className="food-set-group__pair">
                    {sets.map((set) => {
                      const out = set.remaining <= 0;
                      const selected = reg.foodSetId === set.id;
                      const badgeTone = out ? 'off' : set.remaining < LOW_STOCK ? 'low' : 'ok';
                      const badge = out ? t('itemSoldOut') : t('remaining', { n: set.remaining.toLocaleString() });
                      const banner = getFoodSetBanner(set.name);
                      return (
                        <label
                          key={set.id}
                          className={`option food-set-card${selected ? ' is-selected' : ''}${out ? ' is-disabled' : ''}`}
                        >
                          <input
                            type="radio"
                            name="foodSet"
                            value={set.id}
                            checked={selected}
                            disabled={out}
                            onChange={() => chooseSet(set.id)}
                          />
                          {banner && (
                            <span className="food-set-card__banner-wrap">
                              <img
                                className="food-set-card__banner"
                                src={banner}
                                alt={set.name}
                                loading="lazy"
                              />
                              <span className="food-set-card__check-pill" aria-hidden="true">
                                ✓ {t('selectedSet')}
                              </span>
                            </span>
                          )}
                          <span className="food-set-card__footer">
                            <span className="option__radio" aria-hidden="true" />
                            <span className="food-set-card__body">
                              <span className="food-set-card__top">
                                <span className="food-set-card__code">{set.name}</span>
                                <span className={`tag tag--${badgeTone}`}>{badge}</span>
                              </span>
                              {(set.side || set.dessert) && (
                                <ul className="food-set-card__items">
                                  {set.side && <li><span>{t('side')}:</span> {set.side}</li>}
                                  {set.dessert && <li><span>{t('dessert')}:</span> {set.dessert}</li>}
                                </ul>
                              )}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </fieldset>
          </section>
        ) : <div className="skeleton" aria-label={t('loading')} />}
        {picked < 1 && <p className="muted small">{t('foodIncomplete')}</p>}
        <PrimaryButton disabled={picked < 1} onClick={() => next()}>{t('continue')}</PrimaryButton>
      </div>
    </Screen>
  );
}

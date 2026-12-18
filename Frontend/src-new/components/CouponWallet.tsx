import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { PrimaryButton } from './Buttons';
import { CouponQR } from './CouponQR';
import { useLanguage } from '../state/LanguageContext';
import type { CouponState, CouponType } from '../data/couponTypes';

export interface WalletCoupon {
  type: CouponType;
  state: CouponState;
  qrValue: string;
}

interface Props {
  coupons: WalletCoupon[];
  gid?: string;
  /** Reservation reference shown next to the coupon number. */
  reference?: string;
  logo?: string;
  saving: boolean;
  onSave: (coupon: WalletCoupon) => void;
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Swipeable wallet of E-Coupons: chip switcher, one QR per card, ready / used / not-open states. */
export function CouponWallet({ coupons, gid, reference, logo, saving, onSave }: Props) {
  const { t, language } = useLanguage();
  const [sel, setSel] = useState(0);
  const [dx, setDx] = useState(0);
  const [bright, setBright] = useState(true);
  const startX = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const safeSel = Math.min(sel, Math.max(0, coupons.length - 1));

  useEffect(() => {
    if (sel !== safeSel) setSel(safeSel);
  }, [sel, safeSel]);

  // Brighten the page briefly when opened or switched, to make scanning easier.
  useEffect(() => {
    setBright(true);
    const id = window.setTimeout(() => setBright(false), 900);
    return () => window.clearTimeout(id);
  }, [safeSel]);

  if (coupons.length === 0) return null;

  const go = (i: number) => setSel(Math.max(0, Math.min(coupons.length - 1, i)));
  const name = (c: CouponType) => (language === 'en' ? c.nameEn : c.nameTh);
  const shortName = (c: CouponType) => (language === 'en' ? c.shortEn : c.shortTh);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    startX.current = e.clientX;
    setDx(0);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (startX.current !== null) setDx(e.clientX - startX.current);
  }
  function onPointerEnd() {
    if (startX.current === null) return;
    const width = stageRef.current?.clientWidth ?? 0;
    if (dx < -width * 0.2) go(safeSel + 1);
    else if (dx > width * 0.2) go(safeSel - 1);
    startX.current = null;
    setDx(0);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') go(safeSel + 1);
    else if (e.key === 'ArrowLeft') go(safeSel - 1);
  }

  const current = coupons[safeSel];
  const currentStatus = current.state.used ? 'used' : current.state.locked ? 'soon' : 'ready';
  const accent = (c: CouponType): CSSProperties => ({ ['--a' as string]: c.colorA, ['--b' as string]: c.colorB });

  return (
    <div className="wallet" onKeyDown={onKeyDown} style={accent(current.type)}>
      <div className="wallet__chips" role="tablist" aria-label={t('couponTabs')}>
        {coupons.map((c, i) => {
          const status = c.state.used ? 'used' : c.state.locked ? 'soon' : 'ready';
          return (
            <button
              key={c.type.id}
              type="button"
              role="tab"
              id={`wallet-tab-${c.type.id}`}
              aria-selected={i === safeSel}
              aria-controls={`wallet-slide-${c.type.id}`}
              tabIndex={i === safeSel ? 0 : -1}
              className={`wallet__chip${i === safeSel ? ' is-sel' : ''}${status === 'used' ? ' is-used' : ''}${status === 'soon' ? ' is-off' : ''}`}
              style={accent(c.type)}
              onClick={() => go(i)}
            >
              <span className="wallet__icon" aria-hidden="true">
                <img src={c.type.image} alt="" draggable={false} />
                {status !== 'ready' && <b className="wallet__icon-mark">{status === 'used' ? '✓' : '…'}</b>}
              </span>
              <span className="wallet__chip-name">{shortName(c.type)}</span>
            </button>
          );
        })}
      </div>

      <div
        ref={stageRef}
        className="wallet__stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div
          className={`wallet__track${startX.current !== null ? ' is-dragging' : ''}`}
          style={{ transform: `translateX(calc(${-safeSel * 100}% + ${dx}px))` }}
        >
          {coupons.map((c, i) => {
            const { used, locked, usedAt } = c.state;
            return (
              <div
                key={c.type.id}
                id={`wallet-slide-${c.type.id}`}
                role="tabpanel"
                aria-labelledby={`wallet-tab-${c.type.id}`}
                aria-hidden={i !== safeSel}
                className={`wallet__slide${used ? ' is-used' : ''}${locked ? ' is-locked' : ''}`}
                style={accent(c.type)}
              >
                <article className="ticket wallet__card">
                  <div className="ticket__qr">
                    {gid && <p className="ticket__identity"><b>{gid}</b></p>}
                    <CouponQR
                      value={c.qrValue}
                      code={reference ? `${c.type.code} · ${reference}` : c.type.code}
                      logo={logo}
                      label={`${t('sampleQr')} · ${name(c.type)}`}
                    />
                    <p className="wallet__name">{name(c.type)}</p>
                    <p className="wallet__state">
                      {used ? (
                        <><span className="wallet__badge wallet__badge--used">{t('couponUsed')}</span>{usedAt && t('couponUsedAt', { time: formatTime(usedAt) })}</>
                      ) : locked ? (
                        <><span className="wallet__badge wallet__badge--soon">{t('couponSoon')}</span>{c.state.opensAt && t('couponOpensAt', { time: c.state.opensAt })}</>
                      ) : (
                        <><span className="wallet__badge wallet__badge--ready">{t('couponReady')}</span>{t('couponOnce')}</>
                      )}
                    </p>
                  </div>
                  {(used || locked) && (
                    <div className="wallet__veil" aria-hidden="true">
                      <span className="wallet__stamp">{used ? t('couponUsed') : t('couponSoon')}</span>
                        {used ? usedAt && <small>{t('couponUsedAt', { time: formatTime(usedAt) })}</small> : c.state.opensAt && <small>{t('couponOpensAt', { time: c.state.opensAt })}</small>}
                    </div>
                  )}
                </article>
              </div>
            );
          })}
        </div>
      </div>

      {coupons.length > 1 && (
        <div className="wallet__pager" aria-hidden="true">
          {coupons.map((c, i) => <i key={c.type.id} className={i === safeSel ? 'is-on' : ''} />)}
        </div>
      )}

      <PrimaryButton
        className="btn btn--primary wallet__save"
        loading={saving}
        disabled={currentStatus !== 'ready'}
        onClick={() => onSave(current)}
      >
        {currentStatus === 'ready' ? t('saveImage') : currentStatus === 'used' ? t('couponSaveUsed') : t('couponSaveSoon')}
      </PrimaryButton>

      <div className={`wallet__bright${bright ? ' is-on' : ''}`} aria-hidden="true" />
    </div>
  );
}

import { useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { formatBusRoundTime, INBOUND_ROUNDS, OUTBOUND_ROUNDS } from '../data/schedule';
import { useLanguage } from '../state/LanguageContext';
import { MapViewer, type MapZone } from './MapViewer';

const PARKING = '#f2b632', BUS = '#8b4bd0', FOOD = '#d1409f'; // same as LEGEND below
// Positions are fractions of Map-Recognition-Day-2027.webp. Update if the map image changes.
const ZONES: MapZone[] = [
  { id: 'bus', label: 'zoneBus', x: 0.743, y: 0.637, scale: 3, color: BUS },
  { id: 'plotC', label: 'zonePlotC', x: 0.745, y: 0.717, scale: 3, color: PARKING },
  { id: 'food', label: 'zoneFood', x: 0.835, y: 0.685, scale: 3, color: FOOD },
  { id: 'plotA', label: 'zonePlotA', x: 0.345, y: 0.14, scale: 3, color: PARKING },
  { id: 'plotB', label: 'zonePlotB', x: 0.411, y: 0.86, scale: 3, color: PARKING },
  { id: 'back', label: 'zoneBack', x: 0.268, y: 0.868, scale: 3, color: PARKING },
];
const QUICK_ZONES = ['plotA', 'plotB', 'plotC', 'bus'];

const LEGEND = [
  { color: PARKING, label: 'legendParking' },
  { color: BUS, label: 'legendBus' },
  { color: FOOD, label: 'legendFood' },
  { color: '#2aa6b6', label: 'legendStage' },
] as const;

/** Parking layout map card (opens a full-screen viewer) + shuttle round times as chips. */
export function TravelInfo() {
  const { t, language } = useLanguage();
  const [viewer, setViewer] = useState<{ zone?: string } | null>(null);
  const img = APP_CONFIG.travelInfoImage;

  return (
    <section className="card tmap">
      <header className="tmap__head">
        <h3>{t('travelInfoHeading')}</h3>
        {img && (
          <button type="button" className="tmap__expand" onClick={() => setViewer({})} aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {t('mapOpen')}
          </button>
        )}
      </header>

      {img ? (
        <>
          <button type="button" className="tmap__preview" onClick={() => setViewer({})} aria-haspopup="dialog" aria-label={t('tapToZoom')}>
            <img src={APP_CONFIG.travelInfoPreview ?? img} alt={t('travelInfoAlt')} decoding="async" draggable={false} />
            <span className="tmap__hint">{t('tapToZoom')}</span>
          </button>
          <ul className="tmap__legend" aria-hidden="true">
            {LEGEND.map((l) => (
              <li key={l.label}><i style={{ background: l.color }} />{t(l.label)}</li>
            ))}
          </ul>
          <div className="tmap__zones" role="group" aria-label={t('mapJump')}>
            {QUICK_ZONES.map((id) => {
              const z = ZONES.find((zone) => zone.id === id)!;
              return <button key={id} type="button" style={{ ['--zc' as string]: z.color }} onClick={() => setViewer({ zone: id })}>{t(z.label)}</button>;
            })}
          </div>
          {viewer && (
            <MapViewer src={img} previewSrc={APP_CONFIG.travelInfoPreview} alt={t('travelInfoAlt')} zones={ZONES} initialZone={viewer.zone} onClose={() => setViewer(null)} />
          )}
        </>
      ) : (
        <div className="travel-info__placeholder" role="img" aria-label={t('travelInfoPending')}>
          <span aria-hidden="true">🅿️</span>
          <small>{t('travelInfoPending')}</small>
        </div>
      )}

      <div className="tmap__shuttle">
        <h4>{t('shuttleHeading')}</h4>
        {([
          ['in', t('shuttleInbound'), INBOUND_ROUNDS],
          ['out', t('shuttleOutbound'), OUTBOUND_ROUNDS],
        ] as const).map(([dir, label, rounds]) => (
          <div key={dir} className={`tmap__route tmap__route--${dir}`}>
            <span className="tmap__route-label">{label}</span>
            <ul>{rounds.map((r) => <li key={r.id}>{formatBusRoundTime(r, language)}</li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  );
}

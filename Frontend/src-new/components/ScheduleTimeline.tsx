import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EVENT_SHOWS, OUTBOUND_ROUNDS, SPECIAL_OUTBOUND_BUS, type EventShow } from '../data/schedule';
import { useLanguage } from '../state/LanguageContext';
import drumsIcon from '../assets/schedule/drums.webp';
import micIcon from '../assets/schedule/mic.webp';
import guitarIcon from '../assets/schedule/guitar.webp';
import singerIcon from '../assets/schedule/singer.webp';
import notesIcon from '../assets/schedule/notes.webp';
import busIcon from '../assets/schedule/bus.webp';

const ICONS: Record<EventShow['icon'], string> = { drums: drumsIcon, mic: micIcon, guitar: guitarIcon, singer: singerIcon, notes: notesIcon };

const START = 14 * 60;
const HOURS = 8;
const HW = 112; // px per hour
const PAD = 44; // room for labels / the first bus card
const CANVAS_W = HW * HOURS + PAD * 2;

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const xOf = (hhmm: string) => ((toMin(hhmm) - START) / 60) * HW;

/** The horizontal time axis, show cards, the rail and the outbound bus cards. */
function Canvas() {
  const { t, language } = useLanguage();
  const buses = [
    { key: 'special', time: SPECIAL_OUTBOUND_BUS.time, label: language === 'en' ? SPECIAL_OUTBOUND_BUS.labelEn : SPECIAL_OUTBOUND_BUS.labelTh, wide: true },
    ...OUTBOUND_ROUNDS.filter((round) => !round.nextDay).map((round, i) => ({ key: round.id, time: round.time, label: t('schedRound', { n: i + 1 }), wide: false })),
  ];
  return (
    <div className="sched__canvas" style={{ width: CANVAS_W, paddingInline: PAD }}>
      <div className="sched__grid" style={{ left: PAD, right: PAD, backgroundSize: `${HW}px 100%` }} aria-hidden="true" />
      <div className="sched__axis" aria-hidden="true">
        {Array.from({ length: HOURS + 1 }, (_, i) => <b key={i} style={{ left: i * HW }}>{START / 60 + i}:00</b>)}
      </div>
      <div className="sched__lane sched__lane--shows">
        {EVENT_SHOWS.map((show) => (
          <article key={show.id} className="sched__show" style={{ left: xOf(show.from) + 3, width: ((toMin(show.to) - toMin(show.from)) / 60) * HW - 6 }}>
            <img className="sched__icon" src={ICONS[show.icon]} alt="" aria-hidden="true" draggable={false} />
            <time>{show.from}–{show.to}</time>
            <h4>{(language === 'en' ? show.nameEn : show.nameTh).split('\n').map((line, i) => <span key={i}>{line}</span>)}</h4>
          </article>
        ))}
      </div>
      <div className="sched__rail" aria-hidden="true">
        {buses.map((b) => <span key={b.key} className="sched__dot" style={{ left: xOf(b.time) }} />)}
      </div>
      <div className="sched__lane sched__lane--buses">
        {buses.map((b) => (
          <article key={b.key} className={`sched__bus${b.wide ? ' is-wide' : ''}`} style={{ left: xOf(b.time) }}>
            <b><img src={busIcon} alt="" aria-hidden="true" draggable={false} />{b.time}</b>
            <span>{b.label}</span>
            <small>{t('schedBus')}</small>
          </article>
        ))}
      </div>
    </div>
  );
}

function Legend() {
  const { t } = useLanguage();
  return (
    <div className="sched__legend">
      <span className="is-show"><img src={micIcon} alt="" aria-hidden="true" />{t('schedShows')}</span>
      <span className="is-bus"><img src={busIcon} alt="" aria-hidden="true" />{t('schedBus')}</span>
    </div>
  );
}

/** Full-screen view. On a portrait phone the schedule is turned 90° so the whole timeline fits (rotate the phone clockwise). */
function Fullscreen({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const closeRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  const portrait = size.h > size.w;
  const long = portrait ? size.h : size.w;
  const short = portrait ? size.w : size.h;
  const scale = Math.min(1.4, (long - 24) / CANVAS_W);

  return createPortal(
    <div className="sched-full" role="dialog" aria-modal="true" aria-label={t('schedHeading')}>
      <button ref={closeRef} type="button" className="sched-full__close" onClick={onClose} aria-label={t('schedClose')}>×</button>
      <div
        className="sched-full__stage"
        style={{ width: long, height: short, transform: portrait ? `translateX(${size.w}px) rotate(90deg)` : undefined }}
      >
        <div style={{ width: CANVAS_W, transform: `scale(${scale})`, transformOrigin: '0 0', marginLeft: 12 }}>
          <section className="sched sched--full">
            <h3 className="sched__title">{t('schedHeading')}</h3>
            <Legend />
            <Canvas />
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Horizontal programme + outbound-bus timeline, scaled to fit the card as one picture. Tap to open the full-screen view.
 *  Bus times come from OUTBOUND_ROUNDS, so it always matches the round options. */
export function ScheduleTimeline() {
  const { t } = useLanguage();
  const [full, setFull] = useState(false);
  const fitRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 0.36, height: 140 });

  useLayoutEffect(() => {
    const box = fitRef.current;
    const inner = innerRef.current;
    if (!box || !inner) return;
    const measure = () => {
      const scale = box.clientWidth / CANVAS_W;
      setFit({ scale, height: inner.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="sched" aria-label={t('schedHeading')}>
      <header className="sched__head">
        <h3 className="sched__title">{t('schedHeading')}</h3>
        <button type="button" className="sched__expand" onClick={() => setFull(true)} aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {t('schedFull')}
        </button>
      </header>
      <Legend />
      <div
        ref={fitRef}
        className="sched__fit"
        style={{ height: fit.height }}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label={t('schedFull')}
        onClick={() => setFull(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFull(true); } }}
      >
        <div ref={innerRef} style={{ width: CANVAS_W, transform: `scale(${fit.scale})`, transformOrigin: '0 0' }}>
          <Canvas />
        </div>
      </div>
      <p className="sched__hint">{t('tapToZoom')}</p>
      {full && <Fullscreen onClose={() => setFull(false)} />}
    </section>
  );
}

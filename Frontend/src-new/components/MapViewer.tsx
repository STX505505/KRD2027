import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../state/LanguageContext';
import type { StringKey } from '../i18n/strings';

/** Width / height of the source image (14215 x 6933). */
const MAP_ASPECT = 6933 / 14215;
const MIN_SCALE = 1;
const MAX_SCALE = 6;

export interface MapZone {
  id: string;
  label: StringKey;
  /** Centre of the zone as a fraction of the image (0-1). */
  x: number;
  y: number;
  /** Zoom used when jumping to the zone. */
  scale?: number;
  /** Accent colour, matching the legend squares. */
  color?: string;
}

interface View { s: number; x: number; y: number }
interface Box { w: number; h: number }

/** Keep the map inside the viewport (centred when it is smaller than the viewport). */
function clamp(v: View, box: Box): View {
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.s));
  const iw = box.w * s;
  const ih = box.w * MAP_ASPECT * s;
  const x = iw <= box.w ? (box.w - iw) / 2 : Math.min(0, Math.max(box.w - iw, v.x));
  const y = ih <= box.h ? (box.h - ih) / 2 : Math.min(0, Math.max(box.h - ih, v.y));
  return { s, x, y };
}

function focusOn(zone: Pick<MapZone, 'x' | 'y'>, s: number, box: Box): View {
  return clamp({ s, x: box.w / 2 - zone.x * box.w * s, y: box.h / 2 - zone.y * box.w * MAP_ASPECT * s }, box);
}

/** Full-screen, pannable and pinch-zoomable map. Rendered in a portal so it is not clipped by the animated sheet. */
export function MapViewer({ src, previewSrc, alt, zones, initialZone, onClose }: {
  src: string;
  /** Small, already-cached copy shown until the full image has loaded. */
  previewSrc?: string;
  alt: string;
  zones: MapZone[];
  initialZone?: string;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const [animate, setAnimate] = useState(false);
  const [activeZone, setActiveZone] = useState<string | undefined>(initialZone);
  const [fullLoaded, setFullLoaded] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; dist: number; mid: { x: number; y: number }; start: { x: number; y: number } } | null>(null);

  const measure = useCallback((): Box => {
    const r = boxRef.current?.getBoundingClientRect();
    return { w: r?.width ?? window.innerWidth, h: r?.height ?? window.innerHeight };
  }, []);

  const jump = useCallback((zone: MapZone) => {
    setAnimate(true);
    setActiveZone(zone.id);
    setView(focusOn(zone, zone.scale ?? 3, measure()));
  }, [measure]);

  // Initial view: the requested zone, otherwise the bus / stage area.
  useLayoutEffect(() => {
    const zone = zones.find((z) => z.id === initialZone) ?? zones.find((z) => z.id === 'bus') ?? zones[0];
    setView(focusOn(zone, zone.scale ?? 2.6, measure()));
  }, [zones, initialZone, measure]);

  // Lock page scroll, close on Escape, focus the close button, keep the view valid on resize.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onResize = () => setView((v) => clamp(v, measure()));
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [onClose, measure]);

  function local(e: { clientX: number; clientY: number }) {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function beginGesture(base: View) {
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      gesture.current = {
        view: base,
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
        start: pts[0],
      };
    } else if (pts.length === 1) {
      gesture.current = { view: base, dist: 0, mid: pts[0], start: pts[0] };
    } else {
      gesture.current = null;
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    setAnimate(false);
    beginGesture(view);
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, local(e));
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    const box = measure();
    if (pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, g.view.s * (dist / g.dist)));
      // Keep the content point that was under the pinch centre under the fingers.
      const cx = (g.mid.x - g.view.x) / g.view.s;
      const cy = (g.mid.y - g.view.y) / g.view.s;
      setView(clamp({ s, x: mid.x - cx * s, y: mid.y - cy * s }, box));
    } else {
      setView(clamp({ s: g.view.s, x: g.view.x + pts[0].x - g.start.x, y: g.view.y + pts[0].y - g.start.y }, box));
    }
    setActiveZone(undefined);
  }
  function onPointerEnd(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    beginGesture(view);
  }

  function zoomAt(point: { x: number; y: number }, factor: number, smooth = true) {
    setAnimate(smooth);
    setView((v) => {
      const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.s * factor));
      const cx = (point.x - v.x) / v.s;
      const cy = (point.y - v.y) / v.s;
      return clamp({ s, x: point.x - cx * s, y: point.y - cy * s }, measure());
    });
  }
  const centre = () => { const b = measure(); return { x: b.w / 2, y: b.h / 2 }; };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => zoomAt(local(e), e.deltaY < 0 ? 1.25 : 0.8, false);
  const onDoubleClick = (e: { clientX: number; clientY: number }) => zoomAt(local(e), view.s >= 3 ? 1 / view.s : 2);

  return createPortal(
    <div className="mapviewer" role="dialog" aria-modal="true" aria-label={alt}>
      <header className="mapviewer__top">
        <div>
          <b>{t('travelInfoHeading')}</b>
          <small>{t('mapHint')}</small>
        </div>
        <button ref={closeRef} type="button" className="mapviewer__close" onClick={onClose} aria-label={t('mapClose')}>×</button>
      </header>

      <div
        ref={boxRef}
        className="mapviewer__stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
      >
        {previewSrc && (
          <img
            className={`mapviewer__img${animate ? ' is-animated' : ''}`}
            src={previewSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
          />
        )}
        <img
          className={`mapviewer__img mapviewer__img--full${animate ? ' is-animated' : ''}${fullLoaded || !previewSrc ? ' is-loaded' : ''}`}
          src={src}
          alt={alt}
          decoding="async"
          draggable={false}
          onLoad={() => setFullLoaded(true)}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
        />
      </div>

      <footer className="mapviewer__bottom">
        <div className="mapviewer__zones" role="group" aria-label={t('mapJump')}>
          {zones.map((z) => (
            <button key={z.id} type="button" className={activeZone === z.id ? 'is-active' : ''} style={z.color ? { ['--zc' as string]: z.color } : undefined} onClick={() => jump(z)}>{t(z.label)}</button>
          ))}
        </div>
        <div className="mapviewer__zoom" role="group" aria-label={t('mapZoomControls')}>
          <button type="button" onClick={() => zoomAt(centre(), 0.7)} disabled={view.s <= MIN_SCALE} aria-label={t('zoomOut')}>−</button>
          <span>{Math.round(view.s * 100)}%</span>
          <button type="button" onClick={() => zoomAt(centre(), 1.4)} disabled={view.s >= MAX_SCALE} aria-label={t('zoomIn')}>+</button>
          <button type="button" onClick={() => { setAnimate(true); setView(clamp({ s: 1, x: 0, y: 0 }, measure())); setActiveZone(undefined); }} disabled={view.s === 1}>{t('zoomReset')}</button>
        </div>
      </footer>
    </div>,
    document.body,
  );
}

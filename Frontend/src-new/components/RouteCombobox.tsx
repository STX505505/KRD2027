import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { routeById, searchRoutes, stopById, type RouteHit } from '../data/busRoutes';
import { useLanguage } from '../state/LanguageContext';

interface Props {
  routeId?: string;
  stopId?: string;
  onChange: (routeId: string | undefined, stopId: string | undefined) => void;
  includeStops?: boolean;
}

/**
 * Searchable route / stop picker (ARIA combobox). Searching a stop name returns "route · stop"
 * results so one tap sets both. The list renders inline in normal flow (no floating overlay).
 */
export function RouteCombobox({ routeId, stopId, onChange, includeStops = true }: Props) {
  const { t } = useLanguage();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(!routeId);
  const [active, setActive] = useState(0);
  const route = routeById(routeId);
  const stop = stopById(route, stopId);

  const results = useMemo(() => searchRoutes(query, 60, includeStops), [query, includeStops]);
  const choose = (h: RouteHit) => { onChange(h.route.id, h.stop?.id); setOpen(false); setQuery(''); };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); choose(results[active]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  const groups: ['OFFICE' | 'SHIFT', string][] = [['OFFICE', t('groupOffice')], ['SHIFT', t('groupShift')]];

  if (route && !open) {
    return (
      <div className="combo__selected">
        <span className="combo__code">{route.code}</span>
        <span className="combo__name">
          <small>{route.group === 'OFFICE' ? t('groupOffice') : t('groupShift')}</small>
          <b>{route.name}</b>
        </span>
        <button type="button" className="link" onClick={() => { onChange(undefined, undefined); setOpen(true); setQuery(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); }}>{t('edit')}</button>
      </div>
    );
  }

  return (
    <div className="combo">
      <label className="field-label" htmlFor={`${id}-input`}>{t('routeSearchLabel')}</label>
      <input
        ref={inputRef}
        id={`${id}-input`}
        className="input combo__input"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${id}-opt-${active}` : undefined}
        placeholder={t('routePlaceholder')}
        value={query}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
      />
      {open && (
        <div className="combo__list" id={`${id}-list`} role="listbox" aria-label={t('routeHeading')}>
          {results.length === 0 && <p className="combo__empty">{t('routeNoResult')}</p>}
          {groups.map(([g, label]) => {
            const items = results.map((h, i) => ({ h, i })).filter(({ h }) => h.route.group === g);
            if (!items.length) return null;
            return (
              <div key={g} role="group" aria-label={label}>
                <div className="combo__group">{label}</div>
                {items.map(({ h, i }) => (
                  <div
                    key={`${h.route.id}-${h.stop?.id ?? 'r'}`}
                    id={`${id}-opt-${i}`}
                    role="option"
                    aria-selected={h.route.id === routeId && (!h.stop || h.stop.id === stopId)}
                    className={`combo__opt${i === active ? ' is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(h)}
                  >
                    <span className="combo__code">{h.route.code}</span>
                    <span className="combo__name">
                      {h.stop ? <><b>{h.stop.name}</b><small>{h.route.name}</small></> : <b>{h.route.name}</b>}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

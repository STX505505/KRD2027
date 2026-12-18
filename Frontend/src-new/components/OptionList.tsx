import type { Option } from '../data/types';
import { useLanguage } from '../state/LanguageContext';

interface Props {
  name: string;
  legend: string;
  options: Option[];
  value?: string;
  onChange: (id: string) => void;
  hideLegend?: boolean;
  showBadges?: boolean;
}
/** Native radio group = keyboard + screen-reader support for free. */
export function OptionList({ name, legend, options, value, onChange, hideLegend = true, showBadges = true }: Props) {
  const { language } = useLanguage();
  return (
    <fieldset className="options">
      <legend className={hideLegend ? 'sr-only' : 'options__legend'}>{legend}</legend>
      {options.map((o) => {
        const disabled = o.available === false;
        const label = language === 'th' ? o.labelTh ?? o.label : o.label;
        const sub = language === 'th' ? o.subTh ?? o.sub : o.sub;
        return (
          <label key={o.id} className={`option${value === o.id ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}>
            <input type="radio" name={name} value={o.id} checked={value === o.id} disabled={disabled} onChange={() => onChange(o.id)} />
            <span className="option__radio" aria-hidden="true" />
            <span className="option__text">
              <b>{label}</b>
              {sub && <small>{sub}</small>}
            </span>
            {showBadges && o.badge && <span className={`tag tag--${o.badgeTone ?? 'ok'}`}>{o.badge}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

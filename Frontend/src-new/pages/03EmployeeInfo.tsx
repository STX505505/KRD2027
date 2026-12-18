import { Fragment, type CSSProperties } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { StringKey } from '../i18n/strings';
import foodImg from '../assets/guide/food.png';
import travelImg from '../assets/guide/travel.png';
import collectImg from '../assets/guide/collect.png';
import supportImg from '../assets/guide/support.png';

type Icon = 'check' | 'warn';
interface Item { key: StringKey; icon?: Icon; kind?: 'highlight' | 'pool' | 'callout' }
interface Step { n: string; accent: string; title: StringKey; image: string; items: Item[] }

const STEPS: Step[] = [
  { n: '01', accent: '#4caf2a', title: 'g1Title', image: foodImg, items: [
    { key: 'g1a' }, { key: 'g1b' }, { key: 'g1c' }, { key: 'g1warn', icon: 'warn', kind: 'highlight' },
  ] },
  { n: '02', accent: '#1f8fe5', title: 'g2Title', image: travelImg, items: [
    { key: 'g2a' }, { key: 'g2b' }, { key: 'g2pool', kind: 'pool' }, { key: 'g2d' },
  ] },
  { n: '03', accent: '#f08a1c', title: 'g3Title', image: collectImg, items: [
    { key: 'g3a' }, { key: 'g3b' }, { key: 'g3c' }, { key: 'g3hl', kind: 'highlight' },
  ] },
  { n: '04', accent: '#7c4dde', title: 'g4Title', image: supportImg, items: [
    { key: 'g4a' }, { key: 'g4callout', kind: 'callout' },
  ] },
];

/** Renders **bold** segments of a translated string as <mark>. */
function rich(text: string) {
  return text.split('**').map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

export default function EmployeeInfo() {
  const { reg, next } = useReg();
  const { t } = useLanguage();

  return (
    <Screen title={t('employeeTitle')}>
      <div className="stack guide">
        <header className="guide__hero">
          <div>
            <small>{t('guideWelcome')}</small>
            <strong>{reg.employee?.gid ?? '—'}</strong>
          </div>
          <span className="guide__tag">KRD2027</span>
        </header>
        <div className="guide__intro">
          <h2>{t('guideHeading')}</h2>
          <p className="muted">{t('guideSub')}</p>
        </div>

        <ol className="guide__list">
          {STEPS.map((s, i) => (
            <li key={s.n} className="guide__card" style={{ '--acc': s.accent, '--i': i } as CSSProperties}>
              <div className="guide__card-head">
                <span className="guide__num" aria-label={`${t('guideStep')} ${Number(s.n)}`}>{s.n}</span>
                <h3>{t(s.title)}</h3>
              </div>
              <ul className="guide__items">
                {s.items.map((it) => (
                  <li key={it.key} className={`guide__item${it.kind ? ` guide__item--${it.kind}` : ''}`}>
                    {it.kind === 'pool'
                      ? <span className="guide__icon guide__icon--pool" aria-hidden="true">3+</span>
                      : it.kind === 'callout'
                        ? null
                        : <span className={`guide__icon${it.icon === 'warn' ? ' guide__icon--warn' : ''}`} aria-hidden="true">{it.icon === 'warn' ? '!' : '✓'}</span>}
                    <span>{rich(t(it.key))}</span>
                  </li>
                ))}
              </ul>
              <img className="guide__art" src={s.image} alt="" aria-hidden="true" loading="lazy" draggable={false} />
            </li>
          ))}
        </ol>

        <div className="employee__actions">
          <PrimaryButton onClick={() => next()}>{t('disclaimerContinue')}</PrimaryButton>
        </div>
      </div>
    </Screen>
  );
}

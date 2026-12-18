import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { PhotoConsent } from '../data/types';
import type { StringKey } from '../i18n/strings';

const CHOICES: { value: PhotoConsent; label: StringKey }[] = [
  { value: 'yes', label: 'consentYes' },
  { value: 'no', label: 'consentNo' },
];

/** Photo / video consent. No default answer: the employee must choose, and both answers continue the registration. */
export default function ConsentPage() {
  const { reg, update, next } = useReg();
  const { t } = useLanguage();
  const chosen = reg.photoConsent;

  return (
    <Screen title={t('consentTitle')}>
      <div className="stack consent">
        <header className="consent__hero">
          <span className="consent__badge" aria-hidden="true">📸</span>
          <h2>{t('consentHeading')}</h2>
          <p className="muted">{t('consentSub')}</p>
        </header>

        <section className="consent__statement" aria-labelledby="consent-label">
          <small id="consent-label">{t('consentLabel')}</small>
          <p>{t('consentBody')}</p>
        </section>

        <fieldset className="consent__choices">
          <legend>{t('consentLegend')}</legend>
          {CHOICES.map((c) => (
            <label key={c.value} className={`consent__choice${chosen === c.value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="photoConsent"
                value={c.value}
                checked={chosen === c.value}
                onChange={() => update({ photoConsent: c.value })}
              />
              <span className="consent__radio" aria-hidden="true" />
              <b>{t(c.label)}</b>
            </label>
          ))}
        </fieldset>

        <p className="consent__voluntary"><i aria-hidden="true">i</i><span>{t('consentVoluntary')}</span></p>

        <p className="consent__hint" aria-live="polite">{chosen ? '' : t('consentChoose')}</p>
        <PrimaryButton disabled={!chosen} onClick={() => next()}>{t('continue')}</PrimaryButton>
      </div>
    </Screen>
  );
}

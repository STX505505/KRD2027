import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

export default function DeclinedPage() {
  const { reg, reset } = useReg();
  const { t } = useLanguage();

  return (
    <Screen title={t('declinedTitle')} showStep={false}>
      <div className="stack">
        <article className="card result">
          <span className="result__icon" aria-hidden="true">✓</span>
          <h2>{reg.registrationStatus === 'declined' ? t('alreadyDeclined') : t('declinedHeading')}</h2>
          {reg.registrationStatus !== 'declined' && <p className="muted">{t('declinedBody')}</p>}
        </article>
        <PrimaryButton onClick={reset}>{t('backHome')}</PrimaryButton>
      </div>
    </Screen>
  );
}

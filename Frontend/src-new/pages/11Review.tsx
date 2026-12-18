import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { RegistrationSummary } from '../components/RegistrationSummary';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

export default function ReviewPage() {
  const { next } = useReg();
  const { t } = useLanguage();

  return (
    <Screen title={t('reviewTitle')}>
      <div className="stack review">
        <header className="review__hero">
          <span className="review__hero-icon" aria-hidden="true">✓</span>
          <div>
            <h2>{t('reviewHeading')}</h2>
            <p className="muted">{t('reviewSub')}</p>
          </div>
        </header>
        <RegistrationSummary />
        <p className="review__note"><span aria-hidden="true">ℹ</span>{t('lockWarning')}</p>
        <PrimaryButton onClick={() => next()}>{t('goConfirm')}</PrimaryButton>
      </div>
    </Screen>
  );
}

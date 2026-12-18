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
        <RegistrationSummary />
        <p className="review__note"><span aria-hidden="true">ℹ</span>{t('lockWarning')}</p>
        <PrimaryButton onClick={() => next()}>{t('goConfirm')}</PrimaryButton>
      </div>
    </Screen>
  );
}

import { Fragment, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton, GhostButton } from '../components/Buttons';
import { submitRegistration } from '../data/api';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { StringKey } from '../i18n/strings';

const POINTS: { icon: string; key: StringKey }[] = [
  { icon: '🎫', key: 'confirmPoint1' },
  { icon: '✏️', key: 'confirmPoint2' },
  { icon: '📱', key: 'confirmPoint3' },
];

/** Renders **bold** segments of a translated string as <mark>. */
function rich(text: string) {
  return text.split('**').map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

/** Second, final reminder before the E-Coupon is issued. The full summary is on the previous page. */
export default function ConfirmPage() {
  const { reg, next, back, go } = useReg();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<'failed' | 'soldOut' | null>(null);

  async function submit() {
    setLoading(true); setError(null);
    try {
      const registration = await submitRegistration(reg);
      next({ ...registration, couponCode: registration.qrToken });
    } catch (e) {
      const status = (e as { status?: number } | null)?.status;
      setError(status === 409 ? 'soldOut' : 'failed');
    } finally { setLoading(false); }
  }

  return (
    <Screen title={t('confirmTitle')}>
      <div className="stack confirm">
        <header className="confirm__hero">
          <span className="confirm__badge" aria-hidden="true">!</span>
          <h2>{t('confirmHeading')}</h2>
          <p className="muted">{t('confirmSub')}</p>
        </header>

        <ul className="confirm__points">
          {POINTS.map((p) => (
            <li key={p.key}>
              <span className="confirm__point-icon" aria-hidden="true">{p.icon}</span>
              <span>{rich(t(p.key))}</span>
            </li>
          ))}
        </ul>

        {error && (
          <p className={`status status--error${error === 'soldOut' ? ' confirm__sold-out' : ''}`} role="alert">
            {error === 'soldOut' && <span className="confirm__sold-out-icon" aria-hidden="true">!</span>}
            <span>{t(error === 'soldOut' ? 'submitSoldOut' : 'submitFailed')}</span>
          </p>
        )}
        {error === 'soldOut' ? (
          <PrimaryButton onClick={() => go('food')}>{t('chooseFoodAgain')}</PrimaryButton>
        ) : error ? (
          <PrimaryButton onClick={submit}>{t('retry')}</PrimaryButton>
        ) : (
          <PrimaryButton loading={loading} onClick={submit}>{t('confirmGet')}</PrimaryButton>
        )}
        <GhostButton onClick={back} disabled={loading}>{t('backToReview')}</GhostButton>
      </div>
    </Screen>
  );
}

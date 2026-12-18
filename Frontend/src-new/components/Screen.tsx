import type { ReactNode } from 'react';
import { TOTAL_STEPS, useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

interface Props {
  title: string;
  showBack?: boolean;
  showStep?: boolean;
  children: ReactNode;
}
/** TopBar + progress + content sheet. Everything stays in normal document flow. */
export function Screen({ title, showBack = true, showStep = true, children }: Props) {
  const { back, stepIndex } = useReg();
  const { t, toggleLanguage } = useLanguage();
  return (
    <>
      <header className="topbar">
        {showBack ? (
          <button type="button" className="topbar__back" onClick={back} aria-label={t('back')}>‹</button>
        ) : <span />}
        <h1 className="topbar__title">{title}</h1>
        <div className="topbar__end">
          <button type="button" className="language-toggle" onClick={toggleLanguage}>{t('language')}</button>
        </div>
      </header>
      {showStep && (
        <div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={TOTAL_STEPS} aria-valuenow={stepIndex}>
          <i style={{ width: `${(stepIndex / TOTAL_STEPS) * 100}%` }} />
        </div>
      )}
      <section className="sheet">{children}</section>
    </>
  );
}

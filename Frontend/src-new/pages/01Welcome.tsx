import heroImage from '../../mainpage3.png';
import { useEffect, useState } from 'react';
import { EVENT } from '../data/event';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import { PrimaryButton } from '../components/Buttons';

export default function Welcome() {
  const { next } = useReg();
  const { t, language } = useLanguage();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remainingSeconds = Math.max(0, Math.floor((new Date(EVENT.startsAt).getTime() - now) / 1000));
  const countdown = [
    { value: Math.floor(remainingSeconds / 86400), label: t('countdownDays') },
    { value: Math.floor((remainingSeconds % 86400) / 3600), label: t('countdownHours') },
    { value: Math.floor((remainingSeconds % 3600) / 60), label: t('countdownMinutes') },
    { value: remainingSeconds % 60, label: t('countdownSeconds') },
  ];

  return (
    <div className="welcome">
      <div className="welcome__art">
        <img src={heroImage} alt={language === 'en' ? 'New Year celebration concert stage' : 'เวทีคอนเสิร์ตในงานฉลองปีใหม่'} />
      </div>
      <section className="sheet welcome__sheet">
        <div className="welcome__event-title">
          <span className="welcome__title-accent" aria-hidden="true" />
          <span className="welcome__event-kicker">KORAT</span>
          <h1>
            <span className="welcome__recognition">RECOGNITION</span>
            <span className="welcome__last-line"><span>DAY</span><strong>2027</strong></span>
          </h1>
        </div>
        <p className="muted">{t('registerCoupon')}</p>
        <dl className="facts">
          <div><dt>{t('date')}</dt><dd>{t('date') === 'Date' ? EVENT.date : EVENT.dateTh}</dd></div>
          <div><dt>{t('time')}</dt><dd>{EVENT.time}</dd></div>
          <div><dt>{t('venue')}</dt><dd>{EVENT.venue}</dd></div>
        </dl>
        <section className="countdown" aria-label={t('countdownTitle')}>
          <div className="countdown__grid" role="timer">
            {countdown.map((unit, index) => (
              <div className="countdown__unit-wrap" key={unit.label}>
                {index > 0 && <span className="countdown__separator" aria-hidden="true">:</span>}
                <div className={`countdown__unit${index === 0 ? ' countdown__unit--days' : ''}${index === 3 ? ' countdown__unit--seconds' : ''}`}>
                  <strong>{String(unit.value).padStart(2, '0')}</strong>
                  <span>{unit.label}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
        <PrimaryButton onClick={() => next()}>{t('getCoupon')}</PrimaryButton>
      </section>
    </div>
  );
}

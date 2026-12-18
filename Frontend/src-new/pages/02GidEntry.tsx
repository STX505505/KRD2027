import { useRef, useState, type FormEvent } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { lookupGid } from '../data/api';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { StringKey } from '../i18n/strings';

type Status = 'idle' | 'checking' | 'notFound' | 'invalidCredentials' | 'error' | 'empty' | 'emptyPassword';

export default function GidEntry() {
  const { reg, next } = useReg();
  const { t } = useLanguage();
  const [gid, setGid] = useState(reg.employee?.gid ?? '');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const inputRef = useRef<HTMLInputElement>(null);

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!gid.trim()) { setStatus('empty'); inputRef.current?.focus(); return; }
    if (!password) { setStatus('emptyPassword'); return; }
    setStatus('checking');
    try {
      const result = await lookupGid(gid, password);
      if (!result) { setStatus('notFound'); return; }
      setStatus('idle');
      next({ employee: result.employee, employeeSnapshot: result.employeeSnapshot, registrationStatus: result.registrationStatus, ...result.registration, quotaSnapshot: result.quotaSnapshot, accessToken: result.accessToken });
    } catch (err) {
      setStatus(err instanceof Error && err.message === 'invalid-credentials' ? 'invalidCredentials' : 'error');
    }
  }

  const msg: Partial<Record<Status, StringKey>> = {
    empty: 'gidEmpty', emptyPassword: 'passwordEmpty', notFound: 'gidNotFound',
    invalidCredentials: 'invalidCredentials', error: 'gidSystemError',
  };
  const errKey = msg[status];

  return (
      <Screen title={t('gidTitle')}>
      <form className="stack gid-entry-form" onSubmit={onSubmit} noValidate>
        <h2>{t('gidHeading')}</h2>
        <p>{t('gidSub')}</p>
        <div className="field">
          <label className="field-label" htmlFor="gid">{t('gidLabel')}</label>
          <input
            ref={inputRef}
            id="gid"
            className={`input input--code${errKey ? ' is-invalid' : ''}`}
            value={gid}
            onChange={(e) => { setGid(e.target.value.toUpperCase()); if (status !== 'checking') setStatus('idle'); }}
            onFocus={() => setTimeout(() => inputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search"
            aria-describedby="gid-status" aria-invalid={!!errKey}
            readOnly={status === 'checking'}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="password">{t('password')}</label>
          <span className="hint">{t('passwordHint')}</span>
          <input
            id="password"
            className={`input${status === 'emptyPassword' ? ' is-invalid' : ''}`}
            type="password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); if (status !== 'checking') setStatus('idle'); }}
            autoComplete="current-password"
            readOnly={status === 'checking'}
            aria-invalid={status === 'emptyPassword' || status === 'invalidCredentials'}
            aria-describedby="gid-status"
          />
        </div>
        <div id="gid-status" aria-live="polite">
          {status === 'checking' && <p className="status status--info">{t('registrationLoading')}</p>}
          {errKey && <p className={`status ${status === 'error' ? 'status--warn' : 'status--error'}`} role="alert">{t(errKey)}</p>}
        </div>
        <PrimaryButton type="submit" loading={status === 'checking'}>{status === 'checking' ? t('registrationLoading') : t('gidSearch')}</PrimaryButton>
      </form>
    </Screen>
  );
}

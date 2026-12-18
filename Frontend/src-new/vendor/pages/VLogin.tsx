import { useState, type FormEvent } from 'react';
import { PrimaryButton } from '../../components/Buttons';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { ApiError, vendorLogin } from '../vendorApi';

const UserIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);
const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);
const ShieldIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="m9 12 2 2 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/** Vendor sign-in. Same colours / type / gradient as the employee pages, but its own layout: gradient banner + overlapping form card. */
export default function VLogin() {
  const { signIn } = useVendor();
  const { vt, language, toggleLanguage } = useVT();
  const [user, setUser] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user.trim() || !pin) { setErr(vt('loginEmpty')); return; }
    setBusy(true); setErr(null);
    try { signIn(await vendorLogin(user, pin)); }
    catch (x) {
      setErr(x instanceof ApiError && x.code === 'INVALID_LOGIN'
        ? vt('loginFail')
        : x instanceof ApiError && x.code === 'TOKEN_MISSING' ? vt('loginTokenMissing') : vt('loadError'));
    }
    finally { setBusy(false); }
  }

  return (
    <div className="v-frame v-login">
      <header className="v-login__banner">
        <button type="button" className="language-toggle v-login__lang" onClick={toggleLanguage}>{language === 'th' ? 'EN' : 'ไทย'}</button>
        <div className="v-login__copy">
          <span className="v-login__kicker">RECOGNITION DAY 2027</span>
          <span className="v-login__chip">VENDOR PORTAL</span>
          <h1>{vt('portal')}</h1>
          <p>{vt('loginIntro')}</p>
        </div>
        <svg className="v-login__art" viewBox="0 0 160 160" role="img" aria-label={vt('scanIllustration')}>
          <circle cx="80" cy="80" r="74" fill="currentColor" opacity=".14" />
          <circle cx="80" cy="80" r="54" fill="currentColor" opacity=".12" />
          <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M34 56V44a10 10 0 0 1 10-10h12M104 34h12a10 10 0 0 1 10 10v12M34 104v12a10 10 0 0 0 10 10h12M104 126h12a10 10 0 0 0 10-10v-12" />
          </g>
          <g fill="currentColor">
            <path d="M52 52h22v22H52zm6 6v10h10V58zM86 52h22v22H86zm6 6v10h10V58zM52 86h22v22H52zm6 6v10h10V92zM86 86h9v9h-9zm13 13h9v9h-9zm-13 0h9v9h-9zm13-13h9v9h-9z" />
          </g>
          <rect x="30" y="78" width="100" height="4" rx="2" fill="#7fe8f4" />
        </svg>
      </header>

      <section className="v-login__card">
        <h2>{vt('loginTitle')}</h2>
        <form className="v-login__form" onSubmit={submit} noValidate>
          <label className="v-login__field">
            <span className="field-label">{vt('username')}</span>
            <span className="v-login__input">
              <span className="v-login__icon"><UserIcon /></span>
              <input className="input" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder={vt('usernamePlaceholder')} />
            </span>
          </label>
          <label className="v-login__field">
              <span className="field-label">{vt('password')}</span>
            <span className="v-login__input">
              <span className="v-login__icon"><LockIcon /></span>
              <input className="input" type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" placeholder={vt('pinPlaceholder')} />
            </span>
          </label>
          <p className="v-login__error" role="alert" aria-live="polite">{err}</p>
          <PrimaryButton type="submit" loading={busy}>{busy ? vt('loggingIn') : vt('login')}</PrimaryButton>
        </form>
        <p className="v-login__scope"><ShieldIcon />{vt('loginScope')}</p>
      </section>
    </div>
  );
}

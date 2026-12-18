import { useState, type FormEvent } from 'react';
import { VendorPrimaryButton } from '../VendorButtons';
import { VendorShell } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { ApiError, vendorLogin } from '../vendorMockApi';
import { VENDOR_CONFIG } from '../vendorConfig';
import seagateLogo from '../../../Seagate-emblem.png';

export default function VLogin() {
  const { signIn } = useVendor();
  const { vt } = useVT();
  const [user, setUser] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user.trim() || !pin) { setErr(vt('loginEmpty')); return; }
    setBusy(true); setErr(null);
    try { signIn(await vendorLogin(user, pin)); }
    catch (x) { setErr(x instanceof ApiError && x.code === 'INVALID_LOGIN' ? vt('loginFail') : vt('loadError')); }
    finally { setBusy(false); }
  }

  return (
    <VendorShell title={vt('portal')}>
      <div className="v-login-page">
        <header className="v-login-brand">
          <div className="v-login-event-title">
            <span className="v-login-title-accent" aria-hidden="true" />
            <span className="v-login-event-kicker">KORAT</span>
            <h1>
              <span className="v-login-recognition">RECOGNITION</span>
              <span className="v-login-last-line"><span>DAY</span><strong>2027</strong></span>
            </h1>
          </div>
          <img className="v-login-logo" src={seagateLogo} alt="Seagate" />
        </header>

        <section className="v-login-hero">
          <div className="v-login-hero-copy">
            <span className="v-login-eyebrow">VENDOR PORTAL</span>
            <h1>{vt('portal')}</h1>
            <p>{vt('loginIntro')}</p>
          </div>
          <svg className="v-login-art" viewBox="0 0 240 190" role="img" aria-label={vt('scanIllustration')}>
            <circle cx="130" cy="95" r="86" fill="currentColor" opacity=".08" />
            <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M32 68V48a12 12 0 0 1 12-12h18M154 36h18a12 12 0 0 1 12 12v20M32 120v18a12 12 0 0 0 12 12h18M154 150h18a12 12 0 0 0 12-12v-18" />
              <path d="M104 148h88c0-21-15-37-36-40v-8a8 8 0 0 0-16 0v8c-21 3-36 19-36 40Z" />
              <path d="m168 72 8-17m18 30 15-8" />
            </g>
            <g fill="currentColor">
              <path d="M53 55h35v35H53zm8 8v19h19V63zm4 4h11v11H65zM53 101h35v35H53zm8 8v19h19v-19zm4 4h11v11H65zM99 55h35v35H99zm8 8v19h19V63zm4 4h11v11h-11zM99 101h12v12H99zm23 0h12v12h-12zm-23 23h12v12H99zm23 0h12v12h-12z" />
            </g>
          </svg>
        </section>

        <form className="v-stack v-login-form" onSubmit={submit} noValidate>
          <section className="v-login-card">
            <h2>{vt('loginTitle')}</h2>
            <label className="v-field">
              <span>{vt('username')}</span>
              <span className="v-login-input-wrap"><span className="v-login-field-icon" aria-hidden="true">▣</span>
                <input className="v-input" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" placeholder={vt('usernamePlaceholder')} />
              </span>
            </label>
            <label className="v-field">
              <span>{vt('pin')}</span>
              <span className="v-login-input-wrap"><span className="v-login-field-icon" aria-hidden="true">▣</span>
                <input className="v-input" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" placeholder={vt('pinPlaceholder')} />
              </span>
            </label>
            {err && <p className="v-error" role="alert">{err}</p>}
            <VendorPrimaryButton type="submit" loading={busy}>{busy ? vt('loggingIn') : vt('login')} <span aria-hidden="true">→</span></VendorPrimaryButton>
            <p className="v-login-scope"><span aria-hidden="true">▣</span>{vt('loginScope')}</p>
          </section>
        </form>

        <footer className="v-login-footer"><span>Korat Recognition Day 2027</span><small>KORAT</small></footer>
      </div>
    </VendorShell>
  );
}

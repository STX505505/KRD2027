import { useEffect, useRef, useState, type FormEvent } from 'react';
import { VendorGhostButton, VendorPrimaryButton } from '../VendorButtons';
import { VendorShell } from '../VendorShell';
import { useVendor } from '../VendorContext';
import { useVT } from '../useVT';
import { redeemCoupon } from '../vendorApi';
import type { ScanResult } from '../types';

// BarcodeDetector is a browser API (Chrome/Android). Not available on iOS Safari → manual entry fallback.
interface Detector { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector;

export default function VScan() {
  const { session, showResult, manualEntry } = useVendor();
  const { vt } = useVT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<'idle' | 'on' | 'denied' | 'unsupported'>('idle');
  const [manual, setManual] = useState(manualEntry);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function submitCode(raw: string) {
    if (!session || busyRef.current || !raw.trim()) return;
    busyRef.current = true; setBusy(true);
    let r: ScanResult;
    try { r = await redeemCoupon(session.token, raw); }
    catch { r = { code: 'OFFLINE' as const, at: new Date().toISOString() }; }
    finally { busyRef.current = false; setBusy(false); }
    showResult(r);
  }

  async function startCamera() {
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) { setCam('unsupported'); setManual(true); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      setCam('on');
      const det = new Ctor({ formats: ['qr_code'] });
      const tick = async () => {
        const v = videoRef.current;
        if (!v || !v.srcObject) return;
        if (!busyRef.current) {
          try { const hits = await det.detect(v); if (hits[0]) { await submitCode(hits[0].rawValue); return; } } catch { /* keep scanning */ }
        }
        requestAnimationFrame(() => void tick());
      };
      void tick();
    } catch { setCam('denied'); setManual(true); }
  }

  // Stop the camera when leaving the screen.
  useEffect(() => () => {
    const s = videoRef.current?.srcObject as MediaStream | null;
    s?.getTracks().forEach((t) => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  function onSubmit(e: FormEvent) { e.preventDefault(); void submitCode(code); }

  return (
    <VendorShell title={vt('titleScan')}>
      <div className="v-stack">
        <div className="v-cam">
          <video ref={videoRef} playsInline muted aria-hidden="true" className={cam === 'on' ? 'is-on' : ''} />
          <span className="v-cam__frame" aria-hidden="true" />
        </div>
        <p className="v-muted v-center">{vt('scanHint')}</p>
        {cam === 'idle' && !manual && <VendorPrimaryButton onClick={startCamera}>{vt('camStart')}</VendorPrimaryButton>}
        {cam === 'denied' && <p className="v-card v-muted" role="alert">{vt('camDenied')}</p>}
        {cam === 'unsupported' && <p className="v-card v-muted" role="alert">{vt('camUnsupported')}</p>}
        {!manual ? (
          <VendorGhostButton onClick={() => setManual(true)}>{vt('enterCode')}</VendorGhostButton>
        ) : (
          <form className="v-stack" onSubmit={onSubmit}>
            <label className="v-field">
              <span>{vt('codeLabel')}</span>
              <textarea className="v-input v-input--multiline" rows={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder={vt('qrPayloadPlaceholder')} autoCapitalize="off" />
              <small className="v-muted">{vt('qrPayloadHint')}</small>
            </label>
            <VendorPrimaryButton type="submit" loading={busy}>{busy ? vt('checking') : vt('check')}</VendorPrimaryButton>
          </form>
        )}
      </div>
    </VendorShell>
  );
}

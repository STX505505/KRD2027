import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export const QR_SIZE = 29;

export function SampleQR({ seed, label, logo }: { seed: string; label: string; logo?: string }) {
  const [dataUrl, setDataUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(seed, {
      errorCorrectionLevel: 'H',
      margin: 2,
      width: 512,
      color: { dark: '#070c24', light: '#ffffff' },
    }).then((url) => { if (active) setDataUrl(url); });
    return () => { active = false; };
  }, [seed]);

  return (
    dataUrl
      ? <span className="qr-wrap" role="img" aria-label={label}>
          <img className="qr" src={dataUrl} alt="" />
          {logo && <img className="qr-logo" src={logo} alt="" />}
        </span>
      : <span className="qr-wrap qr--loading" role="img" aria-label={label} />
  );
}

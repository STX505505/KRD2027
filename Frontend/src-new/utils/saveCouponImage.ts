import QRCode from 'qrcode';

export interface CouponImageData {
  eventLine: string;
  name: string;
  gid: string;
  rows: [string, string][];
  code: string;
  qrValue: string;
  qrLogo?: string;
  fileName: string;
}

/** Draws the coupon onto a canvas and downloads it as PNG. No external library. */
export async function saveCouponImage(d: CouponImageData): Promise<void> {
  const W = 1080, pad = 72, font = 'system-ui, "Noto Sans Thai", sans-serif';
  const qrPx = 720;
  const H = 360 + qrPx + 140 + d.rows.length * 72 + 140;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas');

  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#0b1330'; g.fillRect(0, 0, W, 300);
  g.fillStyle = '#7fe8f4'; g.font = `600 36px ${font}`; g.fillText(d.eventLine, pad, 90, W - pad * 2);
  g.fillStyle = '#ffffff'; g.font = `700 52px ${font}`; g.fillText(d.name, pad, 175, W - pad * 2);
  g.font = `500 40px ui-monospace, monospace`; g.fillText(d.gid, pad, 240);

  const qx = (W - qrPx) / 2, qy = 340;
  const qrDataUrl = await QRCode.toDataURL(d.qrValue, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: qrPx,
    color: { dark: '#070c24', light: '#ffffff' },
  });
  const qrImage = new Image();
  qrImage.src = qrDataUrl;
  await new Promise<void>((resolve, reject) => {
    qrImage.onload = () => resolve();
    qrImage.onerror = () => reject(new Error('qr-image'));
  });
  g.drawImage(qrImage, qx, qy, qrPx, qrPx);

  if (d.qrLogo) {
    const logo = new Image();
    logo.src = d.qrLogo;
    await new Promise<void>((resolve, reject) => {
      logo.onload = () => resolve();
      logo.onerror = () => reject(new Error('qr-logo'));
    });
    const logoSize = qrPx * 0.18;
    const logoX = (W - logoSize) / 2;
    const logoY = qy + (qrPx - logoSize) / 2;
    const pad = qrPx * 0.035;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(logoX - pad, logoY - pad, logoSize + pad * 2, logoSize + pad * 2, 18);
    g.fill();
    g.drawImage(logo, logoX, logoY, logoSize, logoSize);
  }

  let y = qy + qrPx + 70;
  for (const [k, v] of d.rows) {
    g.fillStyle = '#5b6480'; g.font = `500 30px ${font}`; g.fillText(k, pad, y);
    g.fillStyle = '#0b1330'; g.font = `600 32px ${font}`; g.textAlign = 'end'; g.fillText(v, W - pad, y, W * 0.6); g.textAlign = 'start';
    y += 72;
  }
  g.fillStyle = '#5b6480'; g.font = `400 26px ui-monospace, monospace`; g.textAlign = 'center'; g.fillText(d.code, W / 2, y + 30);

  const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = d.fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

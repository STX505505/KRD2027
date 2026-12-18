import { SampleQR } from './SampleQR';

/** Shared QR presentation for the issued coupon and returning registrants. */
export function CouponQR({ value, label, code, logo }: { value: string; label: string; code?: string; logo?: string }) {
  return (
    <>
      <SampleQR seed={value} label={label} logo={logo} />
      {code && <code className="ticket__code">{code}</code>}
    </>
  );
}

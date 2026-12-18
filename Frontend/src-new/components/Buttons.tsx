import type { ButtonHTMLAttributes, ReactNode } from 'react';
export function PrimaryButton({ loading, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button type="button" className="btn btn--primary" aria-busy={loading} {...p} disabled={p.disabled || loading}>
      {loading ? <span className="spinner" aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}
export function GhostButton(p: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="btn btn--ghost" {...p} />;
}
/** Small capsule secondary button with an optional leading icon. */
export function PillButton({ icon, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button type="button" className="pill" {...p}>
      {icon && <span className="pill__icon" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}

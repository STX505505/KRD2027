import type { ButtonHTMLAttributes } from 'react';

export function VendorPrimaryButton({ children, loading, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button type="button" className="v-btn v-btn--primary" aria-busy={loading} {...props} disabled={props.disabled || loading}>
      {loading && <span className="v-btn__spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function VendorGhostButton({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="v-btn v-btn--ghost" {...props}>{children}</button>;
}

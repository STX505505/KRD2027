import { useEffect, useRef } from 'react';
import { VendorGhostButton, VendorPrimaryButton } from './VendorButtons';

interface Props { title: string; body: string; confirmLabel: string; cancelLabel: string; busy?: boolean; onConfirm: () => void; onCancel: () => void }

/** Accessible confirm dialog: focus moves in, Esc / backdrop closes, focus returns to the opener. */
export function ConfirmSheet({ title, body, confirmLabel, cancelLabel, busy, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); opener?.focus(); };
  }, [onCancel]);
  return (
    <div className="v-dialog__backdrop" onClick={onCancel}>
      <div className="v-dialog" role="dialog" aria-modal="true" aria-labelledby="v-dlg-t" ref={ref} onClick={(e) => e.stopPropagation()}>
        <h2 id="v-dlg-t">{title}</h2>
        <p>{body}</p>
        <VendorPrimaryButton onClick={onConfirm} loading={busy}>{confirmLabel}</VendorPrimaryButton>
        <VendorGhostButton onClick={onCancel}>{cancelLabel}</VendorGhostButton>
      </div>
    </div>
  );
}

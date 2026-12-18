import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { GhostButton, PrimaryButton } from './Buttons';
import { useLanguage } from '../state/LanguageContext';

export function CancelReservationDialog({ busy, error, onClose, onConfirm }: {
  busy: boolean;
  error: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    node?.querySelector<HTMLElement>('button')?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const buttons = Array.from(node.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (!buttons.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [busy]);

  return createPortal(
    <div className="dialog-backdrop" onClick={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}>
      <div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-title" aria-describedby="cancel-reservation-body">
        <h2 id="cancel-reservation-title" className="dialog__title cancel-reservation-dialog__title">{t('cancelReservation')}</h2>
        <p id="cancel-reservation-body" className="dialog__body cancel-reservation-dialog__body">
          {t('cancelReservationConfirm').split('\n').map((line, index) => (
            <span key={line}>{index > 0 && <br />}{line}</span>
          ))}
        </p>
        {error && <p className="status status--error cancel-reservation-dialog__error" role="alert">{t('cancelReservationFailed')}</p>}
        <div className="dialog__actions">
          <PrimaryButton loading={busy} onClick={onConfirm}>{t(busy ? 'cancellingReservation' : 'confirmCancelReservation')}</PrimaryButton>
          <GhostButton onClick={onClose} disabled={busy}>{t('cancel')}</GhostButton>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { PrimaryButton, GhostButton } from './Buttons';
import { useLanguage } from '../state/LanguageContext';

export function CouponLeaveDialog({ secondaryLabel, onClose, onSaveFirst, onLeave }: {
  secondaryLabel: string;
  onClose: () => void;
  onSaveFirst: () => void;
  onLeave: () => void;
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
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const buttons = Array.from(node.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (buttons.length === 0) return;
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
  }, []);

  return createPortal(
    <div className="dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="coupon-leave-title" aria-describedby="coupon-leave-body">
        <h2 id="coupon-leave-title" className="dialog__title">{t('leaveTitle')}</h2>
        <p id="coupon-leave-body" className="dialog__body">{t('leaveBody')}</p>
        <div className="dialog__actions">
          <PrimaryButton onClick={onSaveFirst}>{t('saveImageFirst')}</PrimaryButton>
          <GhostButton onClick={onLeave}>{secondaryLabel}</GhostButton>
        </div>
      </div>
    </div>,
    document.body,
  );
}

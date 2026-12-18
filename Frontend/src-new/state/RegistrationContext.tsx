import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Registration } from '../data/types';
import { APP_CONFIG } from '../config/appConfig';
import { NO_BUS_ROUND } from '../data/schedule';

/** Registration flow. 'declined' is a terminal branch. */
export const STEPS = [
  'welcome', 'gid', 'employee', 'declined', 'consent', 'travel', 'busRounds', 'bus', 'busStop',
  'pickup', 'vendor', 'food', 'review', 'confirm', 'coupon', 'myCoupon',
] as const;
export type Step = (typeof STEPS)[number];
const PROGRESS_STEPS = STEPS.filter((s) => s !== 'myCoupon' && s !== 'declined');
export const TOTAL_STEPS = PROGRESS_STEPS.length;

/** True when everything needed for Review is filled in. */
export function isComplete(r: Registration): boolean {
  if (!r.employee || !r.travel || !r.photoConsent) return false;
  if (r.travel === 'bus' && (!r.inboundId || !r.outboundId || (r.inboundId !== NO_BUS_ROUND && (!r.routeId || !r.stopId)))) return false;
  if (!r.vendorId || !r.foodSetId) return false;
  if (APP_CONFIG.pickupMode === 'choose' && !r.pickupId) return false;
  return true;
}

function nextOf(step: Step, r: Registration): Step {
  switch (step) {
    case 'welcome': return 'gid';
    case 'gid': return r.registrationStatus === 'registered' ? 'myCoupon' : r.registrationStatus === 'declined' ? 'declined' : 'employee';
    case 'employee': return 'consent';
    case 'consent': return 'travel';
    case 'travel': return r.travel === 'bus' ? 'busRounds' : 'pickup';
    case 'busRounds': return r.inboundId === NO_BUS_ROUND ? 'pickup' : 'bus';
    case 'bus': return 'busStop';
    case 'busStop': return 'pickup';
    case 'vendor': return 'food';
    case 'food': return 'review';
    case 'pickup': return 'vendor';
    case 'review': return 'confirm';
    case 'confirm': return 'coupon';
    default: return step;
  }
}

interface Ctx {
  step: Step;
  stepIndex: number; // 1-based position in STEPS
  reg: Registration;
  update: (p: Partial<Registration>) => void;
  go: (s: Step) => void;
  /** Go forward. When editing from Review, returns to Review at the end of the edited section once data is complete. */
  next: (patch?: Partial<Registration>) => void;
  back: () => void;
  editingFromReview: boolean;
  editFromReview: (s: Step) => void;
  reset: () => void;
  clearReservation: () => void;
}
const RegCtx = createContext<Ctx | null>(null);

export function RegistrationProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<Step[]>(['welcome']);
  const [reg, setReg] = useState<Registration>({});
  const [editing, setEditing] = useState(false);
  const step = history[history.length - 1];

  const go = (s: Step) => { setHistory((h) => [...h, s]); window.scrollTo({ top: 0 }); };
  const next = (patch?: Partial<Registration>) => {
    const r = patch ? { ...reg, ...patch } : reg;
    if (patch) setReg(r);
    const sectionEnd = step === 'employee' || step === 'consent' || step === 'busStop' || step === 'food' || step === 'pickup' || (step === 'travel' && r.travel !== 'bus');
    if (editing && sectionEnd && isComplete(r)) {
      setEditing(false);
      // Drop the edit detour from history so Back on Review behaves as before.
      setHistory((h) => { const i = h.lastIndexOf('review'); return i >= 0 ? h.slice(0, i + 1) : [...h, 'review']; });
      window.scrollTo({ top: 0 });
      return;
    }
    go(nextOf(step, r));
  };
  const back = () => {
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));
    window.scrollTo({ top: 0 });
  };

  return (
    <RegCtx.Provider value={{
      step, stepIndex: PROGRESS_STEPS.indexOf(step as (typeof PROGRESS_STEPS)[number]) + 1, reg,
      update: (p) => setReg((r) => ({ ...r, ...p })),
      go, next, back,
      editingFromReview: editing,
      editFromReview: (s) => { setEditing(true); go(s); },
      reset: () => { setReg({}); setEditing(false); setHistory(['welcome']); window.scrollTo({ top: 0 }); },
      clearReservation: () => {
        setReg((r) => ({
          employee: r.employee,
          employeeSnapshot: r.employeeSnapshot,
          accessToken: r.accessToken,
          quotaSnapshot: r.quotaSnapshot,
          registrationStatus: 'not_registered',
        }));
        setEditing(false);
        setHistory(['welcome', 'gid', 'employee']);
        window.scrollTo({ top: 0 });
      },
    }}>
      {children}
    </RegCtx.Provider>
  );
}
export function useReg() {
  const c = useContext(RegCtx);
  if (!c) throw new Error('useReg must be inside RegistrationProvider');
  return c;
}

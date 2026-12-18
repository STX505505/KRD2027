import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ScanResult, VendorSession } from './types';

export type VScreen = 'login' | 'home' | 'scan' | 'result' | 'search' | 'menu';

interface Ctx {
  session: VendorSession | null;
  screen: VScreen;
  canGoBack: boolean;
  manualEntry: boolean;
  lastResult: ScanResult | null;
  signIn: (s: VendorSession) => void;
  signOut: () => void;
  go: (s: VScreen) => void;
  replace: (s: VScreen, options?: { manual?: boolean }) => void;
  back: () => void;
  showResult: (r: ScanResult) => void;
}
const VCtx = createContext<Ctx | null>(null);

/** Vendor state lives in memory only (no localStorage) so a shared device keeps nothing after sign-out. */
export function VendorProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<VendorSession | null>(null);
  const [stack, setStack] = useState<VScreen[]>(['login']);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [manualEntry, setManualEntry] = useState(false);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const screen = stack[stack.length - 1];
  const top = () => window.scrollTo({ top: 0 });

  useEffect(() => {
    const onPopState = () => {
      if (stackRef.current.length > 1) {
        setStack((current) => current.length > 1 ? current.slice(0, -1) : current);
      }
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const go = useCallback((s: VScreen) => {
    window.history.pushState({ vendor: true }, '', window.location.hash);
    setStack((st) => [...st, s]);
    setManualEntry(false);
    top();
  }, []);
  const replace = useCallback((s: VScreen, options?: { manual?: boolean }) => {
    window.history.replaceState({ vendor: true }, '', window.location.hash);
    setStack((st) => st.length > 1 ? [...st.slice(0, -1), s] : [s]);
    setManualEntry(Boolean(options?.manual));
    top();
  }, []);
  const back = useCallback(() => {
    if (stack.length <= 1) return;
    if ((window.history.state as { vendor?: boolean } | null)?.vendor) {
      window.history.back();
      return;
    }
    setStack((st) => st.length > 1 ? st.slice(0, -1) : st);
    top();
  }, [stack.length]);
  const signIn = useCallback((s: VendorSession) => { setSession(s); setStack(['home']); setManualEntry(false); top(); }, []);
  const signOut = useCallback(() => {
    window.history.replaceState({ vendor: true }, '', window.location.hash);
    setSession(null); setLastResult(null); setStack(['login']); setManualEntry(false); top();
  }, []);
  // Results replace the scan screen so "back" from a result returns home, not to a stale camera.
  const showResult = useCallback((r: ScanResult) => {
    window.history.replaceState({ vendor: true }, '', window.location.hash);
    setLastResult(r);
    setStack((st) => st.length > 1 ? [...st.slice(0, -1), 'result'] : ['result']);
    setManualEntry(false);
    top();
  }, []);

  return <VCtx.Provider value={{ session, screen, canGoBack: stack.length > 1, manualEntry, lastResult, signIn, signOut, go, replace, back, showResult }}>{children}</VCtx.Provider>;
}
export function useVendor() {
  const c = useContext(VCtx);
  if (!c) throw new Error('useVendor must be inside VendorProvider');
  return c;
}

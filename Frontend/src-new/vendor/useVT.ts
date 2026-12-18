import { useCallback } from 'react';
import { useLanguage } from '../state/LanguageContext';
import { VSTRINGS, type VKey } from './vendorStrings';

/** Vendor copy follows the active language while using Vendor-specific strings. */
export function useVT() {
  const { language, toggleLanguage } = useLanguage();
  const vt = useCallback((key: VKey, vars?: Record<string, string | number>) => {
    let s: string = VSTRINGS[key][language];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }, [language]);
  return { vt, language, toggleLanguage };
}

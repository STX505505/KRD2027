import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { STRINGS, type StringKey } from '../i18n/strings';
import type { Lang } from '../data/types';

interface Ctx {
  language: Lang;
  setLanguage: (l: Lang) => void;
  toggleLanguage: () => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
}
const LangCtx = createContext<Ctx | null>(null);
const STORE = 'krd.lang';

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Lang>(() => (localStorage.getItem(STORE) === 'en' ? 'en' : 'th'));
  useEffect(() => { localStorage.setItem(STORE, language); document.documentElement.lang = language; }, [language]);
  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => {
    let s: string = STRINGS[key][language];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  }, [language]);
  return (
    <LangCtx.Provider value={{ language, setLanguage, toggleLanguage: () => setLanguage((l) => (l === 'th' ? 'en' : 'th')), t }}>
      {children}
    </LangCtx.Provider>
  );
}
export function useLanguage() {
  const c = useContext(LangCtx);
  if (!c) throw new Error('useLanguage must be inside LanguageProvider');
  return c;
}

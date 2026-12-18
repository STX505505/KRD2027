import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
type Theme = 'dark' | 'light';
const ThemeCtx = createContext<{ theme: Theme; toggleTheme: () => void } | null>(null);
// Use a fresh preference key so earlier dark-mode defaults do not override the
// updated white-first design for existing visitors.
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return <ThemeCtx.Provider value={{ theme, toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) }}>{children}</ThemeCtx.Provider>;
}
export function useTheme() {
  const c = useContext(ThemeCtx);
  if (!c) throw new Error('useTheme must be inside ThemeProvider');
  return c;
}

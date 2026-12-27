export const THEME_STORAGE_KEY = 'krikbuzz-theme';

export type ThemeName = 'light' | 'dark';

export function isThemeName(value: string | null): value is ThemeName {
  return value === 'light' || value === 'dark';
}

export function resolveTheme(stored: string | null, prefersLight: boolean): ThemeName {
  if (isThemeName(stored)) return stored;
  return prefersLight ? 'light' : 'dark';
}

export function applyTheme(theme: ThemeName): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  const themeColor = theme === 'dark' ? '#14161D' : '#F5F8FF';
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', themeColor);
}

export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var s=localStorage.getItem(k);var t=s==='light'||s==='dark'?s:(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.documentElement.setAttribute('data-theme',t);document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

import { describe, expect, it } from 'vitest';
import { isThemeName, resolveTheme } from '../theme';

describe('theme helpers', () => {
  it('accepts only light and dark stored values', () => {
    expect(isThemeName('light')).toBe(true);
    expect(isThemeName('dark')).toBe(true);
    expect(isThemeName('system')).toBe(false);
    expect(isThemeName(null)).toBe(false);
  });

  it('prefers a stored theme over the system preference', () => {
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme(null, true)).toBe('light');
    expect(resolveTheme(null, false)).toBe('dark');
  });
});

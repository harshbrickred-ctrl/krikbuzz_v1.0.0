'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from './ThemeProvider';

export function ThemeToggle() {
  const { toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle light and dark theme"
      title="Toggle light and dark theme"
      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-rule bg-panel text-pavilion transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
    >
      <Sun
        strokeWidth={1.5}
        className="theme-toggle-sun h-[15px] w-[15px]"
        aria-hidden="true"
      />
      <Moon
        strokeWidth={1.5}
        className="theme-toggle-moon h-[15px] w-[15px]"
        aria-hidden="true"
      />
    </button>
  );
}

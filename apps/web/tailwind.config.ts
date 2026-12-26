import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './features/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        /* Light SaaS neutral surfaces */
        paper: '#F7F5F0',
        panel: '#FFFFFF',
        recessed: '#ECE8DF',
        zebra: '#FAF9F6',
        rule: '#DDD8CE',
        ink: '#1C1917',
        inkMuted: '#57534E',

        /* Brand & semantic cricket colors (WCAG AA >= 4.5:1) */
        pavilion: '#15803D',
        pavilionLive: '#16A34A',
        boundary: '#1D4ED8',
        wicket: '#B91C1C',
        wicketHover: '#991B1B',
        extra: '#B45309',

        /* Semantic soft tints, borders, and accessible ink tokens */
        successSoft: '#F0FDF4',
        successBorder: '#86EFAC',
        successInk: '#166534',

        infoSoft: '#EFF6FF',
        infoBorder: '#BFDBFE',
        infoInk: '#1E40AF',

        warningSoft: '#FFFBEB',
        warningBorder: '#FCD34D',
        warningInk: '#92400E',

        dangerSoft: '#FEF2F2',
        dangerBorder: '#FCA5A5',
        dangerInk: '#991B1B',
      },
    },
  },
  plugins: [],
};

export default config;

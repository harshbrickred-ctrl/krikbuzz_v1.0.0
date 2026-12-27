import type { Config } from 'tailwindcss';

const withAlpha = (variable: string) => `rgb(var(${variable}) / <alpha-value>)`;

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
      borderRadius: {
        sm: '6px',
        DEFAULT: '6px',
        md: '8px',
        lg: '12px',
        xl: '16px',
      },
      colors: {
        paper: withAlpha('--kb-paper'),
        panel: withAlpha('--kb-panel'),
        recessed: withAlpha('--kb-recessed'),
        selected: withAlpha('--kb-selected'),
        zebra: withAlpha('--kb-zebra'),
        rule: withAlpha('--kb-rule'),
        ruleSubtle: withAlpha('--kb-rule-subtle'),
        ink: withAlpha('--kb-ink'),
        inkMuted: withAlpha('--kb-ink-muted'),
        onAccent: withAlpha('--kb-on-accent'),

        pavilion: withAlpha('--kb-pavilion'),
        pavilionLive: withAlpha('--kb-pavilion-live'),
        action: withAlpha('--kb-action'),
        actionHover: withAlpha('--kb-action-hover'),
        gold: withAlpha('--kb-gold'),
        boundary: withAlpha('--kb-boundary'),
        six: withAlpha('--kb-six'),
        wicket: withAlpha('--kb-wicket'),
        wicketHover: withAlpha('--kb-wicket-hover'),
        extra: withAlpha('--kb-extra'),

        successSoft: withAlpha('--kb-success-soft'),
        successBorder: withAlpha('--kb-success-border'),
        successInk: withAlpha('--kb-success-ink'),

        infoSoft: withAlpha('--kb-info-soft'),
        infoBorder: withAlpha('--kb-info-border'),
        infoInk: withAlpha('--kb-info-ink'),

        warningSoft: withAlpha('--kb-warning-soft'),
        warningBorder: withAlpha('--kb-warning-border'),
        warningInk: withAlpha('--kb-warning-ink'),

        dangerSoft: withAlpha('--kb-danger-soft'),
        dangerBorder: withAlpha('--kb-danger-border'),
        dangerInk: withAlpha('--kb-danger-ink'),
      },
    },
  },
  plugins: [],
};

export default config;

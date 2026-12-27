# 11 — Krikbuzz Live Design System

**Status:** Active Source of Truth (`apps/web`)  
**Theme:** Periwinkle light + Periwinkle dark, switched from the navbar  
**Stack:** Tailwind CSS 3.4, `Plus Jakarta Sans` + `JetBrains Mono` (`next/font/google`), `lucide-react`, `motion` (`motion/react`)

---

## 1. Design Principles

1. **Clarity Under Live Velocity**: Scores, overs, run rates, and ball outcomes must be scannable in under 500ms on both mobile (`360px`) and desktop (`1280px+`).
2. **Light and Dark Surfaces**: The UI is built on the official Periwinkle palette (`#4D5A8F` / `#6D7CB0` / `#8F9DCC` / `#B3C0E6` / `#CED8F2` / `#E3EAFA` / `#F5F8FF`) plus accessible neutrals and semantic status colors. Light theme is off-white blue canvas with white cards. Dark theme uses quiet charcoal surfaces with Periwinkle reserved for actions and active states. The navbar theme button persists the choice in `localStorage`.
3. **Tabular Precision**: Every numerical metric (runs, wickets, overs, CRR, RRR, sequence numbers, countdowns, reset codes) uses `JetBrains Mono` or `.telemetry-num` (`font-variant-numeric: tabular-nums`) so digits never jitter on live updates.
4. **Purposeful Motion**: Animations communicate state changes (view transitions, live ball flashes, workflow progression) in `150ms–300ms` and always respect `prefers-reduced-motion` via `<MotionConfig reducedMotion="user">`.
5. **Accessible by Default (WCAG 2.1 AA)**: Minimum `4.5:1` text contrast, visible keyboard focus rings, semantic landmarks, `aria-live` score announcements, and `role="tablist"` keyboard navigation. Status is never communicated by color alone.

---

## 2. Color Tokens

Defined as CSS variables in `apps/web/app/globals.css` and mapped in `apps/web/tailwind.config.ts`. Palette hex values stay unchanged. Semantic `--color-*` tokens map onto those values (and extra neutrals where contrast requires it). Components consume the existing Tailwind aliases (`paper`, `panel`, `ink`, `pavilion`, `action`).

### 2.1 Official Palette

| Token | Hex | Role |
| :--- | :--- | :--- |
| `primary-900` | `#4D5A8F` | Primary buttons, active nav, important stats (light) |
| `primary-700` | `#6D7CB0` | Important icons, dark selected borders |
| `primary-500` | `#8F9DCC` | Supporting brand tint |
| `primary-300` | `#B3C0E6` | Selected borders, dark muted/accent text |
| `primary-200` | `#CED8F2` | Standard borders, selected surfaces |
| `primary-100` | `#E3EAFA` | Secondary surfaces, subtle dividers, selected tabs |
| `primary-50` | `#F5F8FF` | Main application background (light) |

### 2.2 Neutral Surfaces & Text

| Token | Tailwind Class | Light | Dark | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Canvas | `bg-paper` | `#F5F8FF` | `#14161D` | Page background |
| Surface | `bg-panel` | `#FFFFFF` | `#1A1D27` | Cards, navbar, scoreboard, inputs |
| Recessed | `bg-recessed` | `#E3EAFA` | `#222632` | Secondary wells, hover, own chat messages |
| Selected | `bg-selected` | `#CED8F2` | `#252A38` | Selected tabs, prediction buckets, YOU rows |
| Zebra Row | `bg-zebra` | `#F5F8FF` | `#171A22` | Alternating table rows |
| Hairline | `border-rule` | `#CED8F2` | `#2E3340` | Card borders, dividers, input borders |
| Primary Ink | `text-ink` | `#202536` | `#E4E7EE` | Headings and body copy |
| Muted Ink | `text-inkMuted` | `#5B6475` | `#9AA3B2` | Metadata and helper text (`#64748B` fails AA on `#F5F8FF`) |
| On Accent | `text-onAccent` | `#FFFFFF` | `#FFFFFF` | Text/icons on action fills |

### 2.3 Brand & Semantic Cricket Tokens

| Semantic Role | Token | Usage |
| :--- | :--- | :--- |
| Action / Live | `bg-action` `#4D5A8F` + `text-onAccent` | Primary CTAs, `LIVE` badges |
| Accent / Stats | `text-pavilion` light `#4D5A8F` / dark `#8F9DCC` | Scores, CRR/RRR, active nav |
| Four | `bg-boundary` `#16834A` | `4` ball tiles |
| Six | `bg-six` `#0F6B3A` | `6` ball tiles |
| Wicket | `bg-wicket` `#B42318` | `W` ball tiles (darker than `#DC4545` so white labels pass AA) |
| Runs 1–3 / Extras | `bg-infoSoft` | Subtle Periwinkle or informational tiles |
| Dots | `bg-recessed` | Neutral tiles |
| Success / Warning / Danger | `success*` / `warning*` / `danger*` | Badges and alerts; labels remain visible |

> **Theme Rule:** Keep using semantic Tailwind tokens (`paper`, `panel`, `ink`, `pavilion`, `action`). Do not hardcode light-only or dark-only hex values in components.

---

## 3. Typography

Loaded via `next/font/google` in `apps/web/app/layout.tsx`:

- **Primary UI & Display (`font-sans`, `font-display`)**: `Plus Jakarta Sans` (`400`, `500`, `600`, `700`, `800`)
- **Telemetry & Kickers (`font-mono`)**: `JetBrains Mono` (`400`, `500`, `600`, `700`)

### Type Scale

| Role | Classes | Example |
| :--- | :--- | :--- |
| Page Title (`h1`) | `text-2xl sm:text-3xl font-bold tracking-tight text-ink` | `Sign in to Krikbuzz Live` |
| Section Heading (`h2`) | `text-lg sm:text-xl font-bold tracking-tight text-ink` | `Active & Featured Fixtures` |
| Card Title (`h3`) | `text-sm sm:text-base font-semibold text-ink` | `Predict Next Over Runs` |
| Body Copy | `text-sm leading-relaxed text-inkMuted` | Descriptions, commentary text |
| Form Label | `text-xs font-semibold text-ink` | `Email address`, `Password` |
| Kicker / Eyebrow | `font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion` | `ACCOUNT ACCESS` |
| Telemetry Numeral | `telemetry-num font-display text-3xl sm:text-[42px] font-bold leading-none text-pavilion` | `142/3` |
| Compact Metadata | `font-mono text-[11px] text-inkMuted telemetry-num` | `(14.2 ov · CRR 9.91)` |

> **Rule:** Use **sentence case** with `tracking-tight` for headings (`h1`/`h2`/`h3`). Reserve `uppercase` + wide tracking (`0.08em–0.1em`) strictly for `10px–11px` mono kickers, badges, and table headers.

---

## 4. Layout, Spacing & Elevation

- **Container**: `mx-auto max-w-7xl px-3 sm:px-6` (auth split-screens use `max-w-5xl`).
- **Grid Breakpoints**:
  - Mobile-first single column (`< 1024px`)
  - Desktop Match Centre (`lg:`): 12-column grid (`lg:col-span-7` Match Centre tabs + `lg:col-span-5` Insights / Predict / Ask AI / Community cards)
  - Auth screens (`lg:`): 12-column 50/50 split (`lg:col-span-6` workflow illustration + `lg:col-span-6` form card)
- **Border Radius** (4px-based):
  - Small controls / ball tiles: `rounded-sm` / `rounded` (`6px`)
  - Buttons and inputs: `rounded-md` (`8px`)
  - Standard cards: `rounded-lg` (`12px`)
  - Large containers: `rounded-xl` (`16px`)
  - Status dots: `rounded-full`
- **Elevation**: Prefer crisp `1px` borders (`border-rule`) with `shadow-sm` on cards; avoid heavy drop shadows.

---

## 5. Core Component Primitives (`apps/web/components/ui/primitives.tsx`)

| Primitive | Variants / Props | Usage Rules |
| :--- | :--- | :--- |
| `Button` | `primary` (`bg-action text-onAccent`), `secondary`, `outline`, `danger` (`bg-wicket text-onAccent`), `ghost`; sizes `sm`, `md`; `loading` | Always use `<Button>` (or matching link classes) for actions. |
| `Badge` | `neutral`, `live`, `emerald`, `blue`, `amber`, `red` | Compact status pills; keep the text label. |
| `Card` | `rounded-lg border border-rule bg-panel shadow-sm` | Default container for content modules. |
| `AlertBanner` | `info`, `warning`, `error`, `success` (`border-l-[3px]`) | Semantic bar + icon + message. |
| `Tabs` | `underline` or selected-surface tabs | Active: Periwinkle text on `#E3EAFA` / underline. Keyboard support retained. |
| `Skeleton` | `bg-recessed rounded` | Recessed wells follow the active theme. |

---

## 6. Iconography & Illustrations

- **Icons**: `lucide-react` exclusively (`15px–16px` / `h-4 w-4`, `strokeWidth={1.5}` for UI/nav icons, `strokeWidth={1.75}` for primary button & check icons). Always set `aria-hidden="true"` on decorative icons.
- **Brand Mark**: Minimal geometric `<BrandMark />` filled with `--kb-action` and seamed with `--kb-on-accent`.
- **Theme Toggle**: Navbar sun/moon button (`ThemeToggle`) switches light and dark themes and stores the choice in `krikbuzz-theme`.
- **Workflow Illustrations**: Purpose-built vector + `motion/react` diagrams that explain the user's current workflow.

---

## 7. Motion System (`motion/react` + CSS Keyframes)

- **Global Provider**: `<MotionProvider>` (`apps/web/components/MotionProvider.tsx`) wraps the app in `<MotionConfig reducedMotion="user">`.
- **Standard Easing**: `EASE_OUT_EXPO = [0.22, 1, 0.36, 1]`
- **Durations**:
  - Micro-interactions (button press, tile snap): `150ms`
  - View transitions: `220ms–240ms`
  - Live data flashes: `300ms` CSS keyframes in `apps/web/app/globals.css`
- **Reduced Motion**: Both `MotionConfig` and `@media (prefers-reduced-motion: reduce)` disable non-essential motion.

---

## 8. Accessibility & Quality Checklist

Before shipping any screen or component change, verify:
- [ ] All interactive elements have `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion`.
- [ ] Form inputs have explicit `<label htmlFor="...">` bindings and `autoComplete` attributes.
- [ ] Icon-only buttons (password eye toggle, sign out, notifications) have descriptive `aria-label`s.
- [ ] No `dangerouslySetInnerHTML`; user/AI strings render as escaped React text.
- [ ] No optimistic mutations on official scoreboard state (`runs`, `wickets`, `overs`, `balls`).
- [ ] Wickets, success, errors, and live states include text labels, not color alone.
- [ ] `pnpm --filter @krikbuzz/web typecheck`, `test`, and `build` pass cleanly.

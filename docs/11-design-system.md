# 11 — Krikbuzz Live Design System

**Status:** Active Source of Truth (`apps/web`)  
**Theme:** Light SaaS Sports Broadcast  
**Stack:** Tailwind CSS 3.4, `Plus Jakarta Sans` + `JetBrains Mono` (`next/font/google`), `lucide-react`, `motion` (`motion/react`)

---

## 1. Design Principles

1. **Clarity Under Live Velocity**: Scores, overs, run rates, and ball outcomes must be scannable in under 500ms on both mobile (`360px`) and desktop (`1280px+`).
2. **Light, Airy SaaS Surfaces**: Default to warm paper canvas (`#F7F5F0`) with pure white cards (`#FFFFFF`) and crisp 1px hairlines (`#DDD8CE`) — no dark-mode blocks, neon glows, or glassmorphism.
3. **Tabular Precision**: Every numerical metric (runs, wickets, overs, CRR, RRR, sequence numbers, countdowns, reset codes) uses `JetBrains Mono` or `.telemetry-num` (`font-variant-numeric: tabular-nums`) so digits never jitter on live updates.
4. **Purposeful Motion**: Animations communicate state changes (view transitions, live ball flashes, workflow progression) in `150ms–300ms` and always respect `prefers-reduced-motion` via `<MotionConfig reducedMotion="user">`.
5. **Accessible by Default (WCAG 2.1 AA)**: Minimum `4.5:1` text contrast, visible keyboard focus rings, semantic landmarks, `aria-live` score announcements, and `role="tablist"` keyboard navigation.

---

## 2. Color Tokens

Defined in `apps/web/tailwind.config.ts` and `apps/web/app/globals.css`.

### 2.1 Neutral Surfaces & Text

| Token | Tailwind Class | Hex | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `bg-paper` | `#F7F5F0` | Page background (`<body>`), soft recessed wells (`bg-paper/70`) |
| Surface | `bg-panel` | `#FFFFFF` | Cards, sticky navbar, sticky scoreboard, form inputs |
| Recessed | `bg-recessed` | `#ECE8DF` | Score wells, neutral badges, hover states on secondary buttons |
| Zebra Row | `bg-zebra` | `#FAF9F6` | Alternating scorecard & leaderboard table rows |
| Hairline | `border-rule` | `#DDD8CE` | 1px card borders, section dividers, input borders |
| Primary Ink | `text-ink` | `#1C1917` | Headings, primary copy, active tab labels, score numerals |
| Muted Ink | `text-inkMuted` | `#57534E` | Metadata, helper text, inactive nav links, placeholders |

### 2.2 Brand & Semantic Cricket Tokens

| Semantic Role | Token / Hex | Soft Surface Tint | Usage |
| :--- | :--- | :--- | :--- |
| Primary / Six / Live | `pavilion` `#15803D` / `pavilionLive` `#16A34A` | `#DCFCE7` / `#F0FDF4` (border `#86EFAC`) | Primary CTA buttons, `LIVE` badges, active nav underline, `6` ball tiles, success states |
| Boundary (Four) / Info | `boundary` `#1D4ED8` | `#EFF6FF` (border `#BFDBFE`) | `4` ball tiles, scheduled match badges, info alerts |
| Wicket / Danger | `wicket` `#B91C1C` | `#FEE2E2` (border `#FCA5A5`) | `W` ball tiles, destructive buttons, offline & error alerts |
| Extras / Warning | `extra` `#B45309` | `#FEF3C7` (border `#FCD34D`) | `Wd` / `Nb` ball tiles, innings break, reconnecting & rate-limit warnings |

> **Deprecation Rule:** Legacy `chyron` (`#121614`), `chyronElevated` (`#1A201D`), `chyronRule` (`#262D29`), and `chalk` (`#FAFAF8`) tokens are deprecated for UI surfaces and CTAs. Use `panel`/`paper`/`rule`/`ink` and `pavilion`/`white` instead.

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
| Telemetry Numeral | `telemetry-num font-display text-3xl sm:text-[42px] font-bold leading-none` | `142/3` |
| Compact Metadata | `font-mono text-[11px] text-inkMuted telemetry-num` | `(14.2 ov · CRR 9.91)` |

> **Rule:** Use **sentence case** with `tracking-tight` for headings (`h1`/`h2`/`h3`). Reserve `uppercase` + wide tracking (`0.08em–0.1em`) strictly for `10px–11px` mono kickers, badges, and table headers.

---

## 4. Layout, Spacing & Elevation

- **Container**: `mx-auto max-w-7xl px-3 sm:px-6` (auth split-screens use `max-w-5xl`).
- **Grid Breakpoints**:
  - Mobile-first single column (`< 1024px`)
  - Desktop Match Centre (`lg:`): 12-column grid (`lg:col-span-7` live feed/scorecard + `lg:col-span-5` interactive hub)
  - Auth screens (`lg:`): 12-column 50/50 split (`lg:col-span-6` workflow illustration + `lg:col-span-6` form card)
- **Border Radius**:
  - Inputs & small buttons: `rounded` (`4px`) or `rounded-md` (`6px`)
  - Primary cards & banners: `rounded-lg` (`8px`)
  - Ball tiles: `rounded-sm` (`2px`)
  - Status dots: `rounded-full`
  - Avoid bloated `rounded-2xl`/`rounded-3xl` containers.
- **Elevation**: Prefer crisp `1px` borders (`border-rule`) over heavy drop shadows; use `shadow-sm` sparingly on primary floating cards and sticky headers.

---

## 5. Core Component Primitives (`apps/web/components/ui/primitives.tsx`)

| Primitive | Variants / Props | Usage Rules |
| :--- | :--- | :--- |
| `Button` | `primary` (`bg-pavilion text-white`), `secondary` (`bg-panel border-rule text-ink`), `danger` (`bg-wicket text-white`), `ghost`; sizes `sm`, `md` | Always use `<Button>` (or matching link classes) for actions — never hardcode ad-hoc dark buttons. |
| `Badge` | `neutral`, `live`, `emerald`, `blue`, `amber`, `red` | Compact status & semantic pills (`font-mono text-[11px] uppercase`). |
| `Card` | `rounded-md`/`rounded-lg border border-rule bg-panel` | Flat hairline container for all content modules. |
| `AlertBanner` | `info`, `warning`, `error`, `success` (`border-l-[3px]`) | Uses `role="alert"` for errors/warnings and `role="status"` for info/success. |
| `Tabs` | `tabs: TabDefinition<T>[]`, `active`, `onChange` | Underlined active indicator (`border-b-2 border-ink`), full `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard support. |
| `Skeleton` | `bg-recessed rounded` | Always light-toned (`bg-recessed`) so loading states never flash dark. |

---

## 6. Iconography & Illustrations

- **Icons**: `lucide-react` exclusively (`15px–16px` / `h-4 w-4`, `strokeWidth={1.5}` for UI/nav icons, `strokeWidth={1.75}` for primary button & check icons). Always set `aria-hidden="true"` on decorative icons.
- **Brand Mark**: Minimal geometric `<BrandMark />` in `apps/web/components/ui/illustrations.tsx` (`#15803D` rounded square with `#FAFAF8` seam strokes).
- **Workflow Illustrations**: Purpose-built light-surface vector + `motion/react` diagrams (e.g. `AuthWorkflowIllustration`) that explain the user's current workflow rather than generic decorative clip-art or emojis.

---

## 7. Motion System (`motion/react` + CSS Keyframes)

- **Global Provider**: `<MotionProvider>` (`apps/web/components/MotionProvider.tsx`) wraps the app in `<MotionConfig reducedMotion="user">`.
- **Standard Easing**: `EASE_OUT_EXPO = [0.22, 1, 0.36, 1]`
- **Durations**:
  - Micro-interactions (button press, tile snap): `150ms` (`whileTap={{ scale: 0.99 }}`, `.tile-snap-in`)
  - View transitions (`AnimatePresence mode="wait"`): `220ms–240ms` (`x: 14 -> 0 -> -14`, `opacity`)
  - Live data flashes (`.score-flash`, `.row-flash-*`): `300ms` CSS keyframes in `apps/web/app/globals.css`
  - SVG workflow connector draw (`pathLength: 0 -> 1`): `350ms–750ms`
- **Reduced Motion**: Both `MotionConfig` and `@media (prefers-reduced-motion: reduce)` in `globals.css` disable non-essential motion automatically.

---

## 8. Accessibility & Quality Checklist

Before shipping any screen or component change, verify:
- [ ] All interactive elements have `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion`.
- [ ] Form inputs have explicit `<label htmlFor="...">` bindings and `autoComplete` attributes.
- [ ] Icon-only buttons (password eye toggle, sign out, notifications) have descriptive `aria-label`s.
- [ ] No `dangerouslySetInnerHTML`; user/AI strings render as escaped React text.
- [ ] No optimistic mutations on official scoreboard state (`runs`, `wickets`, `overs`, `balls`).
- [ ] `pnpm --filter @krikbuzz/web typecheck`, `test`, and `build` pass cleanly.

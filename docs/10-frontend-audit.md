# 10 — Frontend Audit (`apps/web`)

**Audited:** December 25, 2026  
**Scope:** `apps/web` (Next.js 15.5.31 App Router, React 19, Tailwind CSS 3.4, `motion` 12, `lucide-react`, Vitest 3)  
**Benchmark:** `AGENTS.md` invariants, `docs/07-frontend-ux-spec.md`, WCAG 2.1 AA, and Light SaaS visual consistency.

---

## 1. Executive Summary

The frontend's **real-time architecture and domain invariants are solid** (`useMatchWebSocket`, `matchStreamReducer`, zero-gap replay, offline snapshot fallback, memoized `BallRow`, keyboard-accessible `Tabs`, and escaped chat rendering). However, because the UI has gone through multiple iterative styling passes, there are **remaining light/dark token inconsistencies, uneven screen-by-screen polish, missing App Router resilience boundaries, and thin automated test coverage**.

| Category | Status | Summary |
| :--- | :--- | :--- |
| Real-time & State Invariants | **Strong** | `lastProcessedSeq` dedupe, offline fallback, no optimistic scoreboard mutations, `React.memo` on `BallRow`. |
| Visual & Theme Consistency | **Needs Cleanup** | Light SaaS theme applied to shell, `/login`, `/signup`, `/`, and `StickyScoreboard`, but 10+ leftover `bg-chyron`/`text-chalk` usages and dark `manifest.json` remain. |
| Typography & Hierarchy | **Good (Partial)** | Global `Plus Jakarta Sans` + `JetBrains Mono` active, but several older components still apply all-caps `uppercase tracking-[0.03em]` left over from `Archivo Narrow`. |
| Motion & Micro-interactions | **Partial** | `motion/react` + `<MotionConfig reducedMotion="user">` implemented on `/login` and `/signup`; `/`, `/matches/[id]`, and `/admin` still use static CSS transitions only. |
| Accessibility (WCAG 2.1 AA) | **Good** | Skip link, `aria-live="polite"` score announcer, `role="tablist"` keyboard navigation, focus-visible rings present. Minor contrast/focus gaps on inline link buttons. |
| PWA & Caching | **Fixed / Minor Gap** | `public/sw.js` upgraded to `v2` network-first; `public/manifest.json` still has stale dark `#020617` background color. |
| App Router Resilience & Performance | **Needs Work** | All 5 routes are `'use client'`; no `error.tsx`, `loading.tsx`, or `not-found.tsx`; `/login` bundle is `50.4 kB` (`159 kB` First Load JS) due to `motion` in the route chunk. |
| Testing & Linting | **Weak** | Only 1 unit test file (3 tests in `match-stream.reducer.spec.ts`); `pnpm lint` only runs `tsc --noEmit` (no ESLint/a11y lint). |

---

## 2. File Inventory (33 Source Files)

- **Routes (`apps/web/app/`)**: `layout.tsx`, `globals.css`, `page.tsx`, `login/page.tsx`, `signup/page.tsx`, `admin/page.tsx`, `matches/[id]/page.tsx`
- **Shared Components (`apps/web/components/`)**: `Navbar.tsx`, `MotionProvider.tsx`, `NetworkStatusBanner.tsx`, `PwaRegistrar.tsx`, `ui/primitives.tsx`, `ui/illustrations.tsx`
- **Feature Modules (`apps/web/features/`)**:
  - `auth/`: `auth-context.tsx`, `auth-workflow-illustration.tsx`
  - `matches/`: `match-card.tsx`, `admin-simulator-panel.tsx`
  - `scoreboard/`: `sticky-scoreboard.tsx`, `current-over-strip.tsx`, `ball-feed.tsx`, `live-scorecard.tsx`, `innings-summary-card.tsx`
  - `predictions/`: `predictions-panel.tsx`
  - `leaderboard/`: `leaderboard-panel.tsx`
  - `chat/`: `fan-chat-panel.tsx`
  - `ask-match/`: `ask-match-panel.tsx`
- **Hooks & Lib (`apps/web/hooks/`, `apps/web/lib/`)**: `useMatchWebSocket.ts`, `match-stream.reducer.ts`, `useOfflineScorecard.ts`, `useWicketNotification.ts`, `api-client.ts`, `offline-store.ts`, plus `__tests__/match-stream.reducer.spec.ts`

---

## 3. Screen-by-Screen Status

| Route | Theme & Polish | Motion (`motion/react`) | Key Gaps |
| :--- | :--- | :--- | :--- |
| `/login` | **High** — Light SaaS split-screen, workflow illustration, forgot/reset password flow | Yes (`AnimatePresence`, SVG rail) | First-paint `initial={{ opacity: 0 }}` briefly hides card before hydration; `159 kB` First Load JS. |
| `/signup` | **High** — Light SaaS split-screen, onboarding illustration, password check | Yes (`motion.div`, SVG rail) | Matches `/login`; no confirm-password or email-format inline hint before submit. |
| `/` (Match Home) | **Medium** — Light hero banner & cards | No | `MatchCard` still uses legacy all-caps headings; no search/filter controls or motion entrance. |
| `/matches/[id]` (Match Centre) | **Medium** — Light `StickyScoreboard` & panels | No | **Dark loading skeleton** (`bg-chyron`) flashes before light scoreboard renders (`page.tsx:117-123`); inline dark `bg-chyron` CTA buttons inside sub-panels. |
| `/admin` | **Low-Medium** — Functional ops console | No | Dark `<pre>` metrics dump (`admin-simulator-panel.tsx:234`), `accent-chyron` slider, inline dark sign-in CTA (`admin/page.tsx:31`), no confirmation modal on destructive `reset`. |

---

## 4. Detailed Findings & Priorities

### P1 — High Priority (Visual Regressions & UX Bugs)

1. **Dark-to-Light Skeleton Flash on Match Centre Load**
   - **Location:** `apps/web/app/matches/[id]/page.tsx:117-123`
   - **Issue:** While `StickyScoreboard` was converted to the light theme (`bg-panel`), its loading skeleton still renders `bg-chyron` / `bg-chyronElevated` (`#121614`), causing a jarring dark-box flash on every page load.
   - **Fix:** Replace with `bg-panel border-rule` and `Skeleton` primitives.

2. **Inconsistent Dark CTA Buttons Bypassing `<Button>` Primitive**
   - **Locations:**
     - `apps/web/features/predictions/predictions-panel.tsx:124`
     - `apps/web/features/chat/fan-chat-panel.tsx:174`
     - `apps/web/features/ask-match/ask-match-panel.tsx:146`
     - `apps/web/app/admin/page.tsx:31`
     - `apps/web/app/matches/[id]/page.tsx:272`
     - `apps/web/components/NetworkStatusBanner.tsx:37`
   - **Issue:** These 6 components hardcode `bg-chyron text-chalk hover:bg-chyronElevated` on `<Link>`/`<button>` CTAs instead of using the primary light-SaaS pavilion green style (`bg-pavilion text-white hover:bg-pavilionLive`).
   - **Fix:** Standardize on a shared `buttonClassName` helper or `LinkButton` in `components/ui/primitives.tsx`.

3. **Stale Dark Colors in PWA Manifest**
   - **Location:** `apps/web/public/manifest.json:7-8`
   - **Issue:** `"background_color": "#020617"` and `"theme_color": "#10b981"` contradict `app/layout.tsx` (`themeColor: '#FFFFFF'`) and the `#F7F5F0` / `#15803D` light palette.
   - **Fix:** Update to `"background_color": "#F7F5F0"` and `"theme_color": "#15803D"`.

4. **Remaining Dark Surfaces in Admin & Badges**
   - **Locations:**
     - `apps/web/features/matches/admin-simulator-panel.tsx:127, 234` (`accent-chyron` slider and dark `bg-chyron` metrics `<pre>`)
     - `apps/web/components/ui/primitives.tsx:251` (active tab count pill uses `bg-chyron text-chalk`)
     - `apps/web/features/leaderboard/leaderboard-panel.tsx:66` (rank #1 badge uses `bg-chyron text-chalk`)
     - `apps/web/app/layout.tsx:44` (skip-to-content link uses `bg-chyron text-chalk`)
   - **Fix:** Convert to `bg-pavilion text-white` / `bg-recessed text-ink` tokens and remove deprecated `--kb-chyron*` CSS variables from `app/globals.css` and `tailwind.config.ts` once unused.

---

### P2 — Medium Priority (Architecture, Resilience & Polish)

5. **Missing Next.js App Router Error, Loading & 404 Boundaries**
   - **Location:** `apps/web/app/`
   - **Issue:** There is no `error.tsx`, `global-error.tsx`, `loading.tsx`, or `not-found.tsx`. Uncaught render exceptions will fall back to Next.js default unstyled error pages.
   - **Fix:** Add styled `app/error.tsx`, `app/not-found.tsx`, and route-level `loading.tsx` skeletons matching the light SaaS design system.

6. **Legacy All-Caps Display Typography**
   - **Locations:** `apps/web/features/matches/match-card.tsx:45`, `apps/web/app/page.tsx`, `apps/web/app/admin/page.tsx`, `apps/web/features/scoreboard/live-scorecard.tsx`
   - **Issue:** Several headings still apply `uppercase tracking-[0.03em]` (designed for condensed `Archivo Narrow`), which looks heavy in `Plus Jakarta Sans`.
   - **Fix:** Keep uppercase mono kickers (`10–11px`), and switch `h1`/`h2`/`h3` headings to sentence case with `tracking-tight` (matching `/login` and `/signup`).

7. **Mobile Navbar Overflow at Narrow Viewports (~360px)**
   - **Location:** `apps/web/components/Navbar.tsx:24-100`
   - **Issue:** On narrow viewports, the two-line brand text (`Krikbuzz Live`) + nav links + auth buttons sit tightly against the right edge.
   - **Fix:** Use `whitespace-nowrap` on the brand mark text, tighten mobile gap/padding, or collapse secondary actions cleanly on `< 400px`.

8. **SSR / Hydration Opacity Flash on Motion Entry**
   - **Locations:** `apps/web/app/login/page.tsx:161`, `apps/web/app/signup/page.tsx:64`
   - **Issue:** Top-level `<motion.div initial={{ opacity: 0, y: 12 }}>` renders invisible HTML during SSR until client JS hydrates.
   - **Fix:** Keep outer shell visible on SSR (`opacity: 1`) and animate only subtle transforms or inner state transitions (`AnimatePresence` mode switches).

9. **Destructive Simulator Reset Lacks Confirmation**
   - **Location:** `apps/web/features/matches/admin-simulator-panel.tsx`
   - **Issue:** Clicking `Reset` immediately wipes match progress without a confirmation step.
   - **Fix:** Add an inline two-step confirm (`Confirm Reset?`) or modal dialog.

---

### P3 — Engineering Quality, Testing & Tooling

10. **Minimal Frontend Test Coverage**
    - **Location:** `apps/web/hooks/__tests__/match-stream.reducer.spec.ts` (3 tests total)
    - **Issue:** No tests exist for `useMatchWebSocket` reconnect/gap-heal, `AuthProvider` token hydration/401 logout, `login` forgot/reset password flow, `PredictionsPanel` over-lock state, or `FanChatPanel` 422/429/503 error handling.
    - **Fix:** Add `@testing-library/react` + `jsdom` tests covering auth flows, scoreboard updates, prediction locking, and chat rate-limit/moderation states.

11. **No Real Linter Configured in `apps/web`**
    - **Location:** `apps/web/package.json:10`
    - **Issue:** `"lint": "tsc --noEmit"` duplicates `typecheck` and does not run ESLint, React Hooks rules, or `eslint-plugin-jsx-a11y`.
    - **Fix:** Configure `eslint` with `eslint-config-next` and `eslint-plugin-jsx-a11y`.

12. **Auth Token Stored in `localStorage`**
    - **Location:** `apps/web/features/auth/auth-context.tsx:15`
    - **Issue:** `krikbuzz_jwt_token` is stored in `localStorage` (acceptable for the current JWT Bearer + WS `?token=` contract, but vulnerable to XSS if any unsanitized HTML were ever introduced).
    - **Verification:** Confirmed `FanChatPanel` and `BallFeed` render user/AI text strictly via escaped React text nodes (`{msg.text}`), with zero `dangerouslySetInnerHTML` usages across `apps/web`.

---

## 5. Non-Negotiable Invariant Compliance (`AGENTS.md`)

- **No Optimistic Official Scoreboard Mutation**: **PASS** — `StickyScoreboard`, `BallFeed`, and `CurrentOverStrip` update solely from server-authoritative REST hydration and WebSocket events via `matchStreamReducer`.
- **Zero-Gap Replay & Dedupe (`lastProcessedSeq`)**: **PASS** — `useMatchWebSocket.ts` tracks `lastProcessedSeqRef`, connects with `?since=<seq>`, handles `replay_complete`, and triggers REST gap-healing when needed.
- **`React.memo` on `BallRow`**: **PASS** — `apps/web/features/scoreboard/ball-feed.tsx` memoizes individual rows and caps feed length at `MAX_FEED_BALLS = 300`.
- **Safe Chat Rendering & 422/429/503 Handling**: **PASS** — `FanChatPanel` renders plain text and surfaces cooldown countdowns and moderation rejections.
- **PWA Offline Scorecard**: **PASS** — `useOfflineScorecard` + `offline-store.ts` + network-first `public/sw.js` (`v2`) preserve offline viewing without stale-CSS regressions.

---

## 6. Recommended Screen-by-Screen Roadmap

1. **Theme Cleanup Pass (Quick Win)**: Fix the 6 dark `bg-chyron` CTA links, the dark Match Centre loading skeleton, `public/manifest.json`, and remove unused `chyron`/`chalk` tokens.
2. **Match Home (`/`)**: Upgrade typography to sentence-case SaaS hierarchy, add status filter tabs (`All` / `Live` / `Upcoming` / `Completed`), and add subtle `motion/react` card transitions.
3. **Match Centre (`/matches/[id]`)**: Polish mobile tab bar overflow, refine `LiveScorecard` and hub panels (`Predictions`, `Leaderboard`, `Chat`, `Ask AI`) to match the light SaaS aesthetic, and add `error.tsx`/`loading.tsx`.
4. **Admin Console (`/admin`)**: Light-theme the metrics inspector, add reset confirmation, and align telemetry cards with the SaaS system.
5. **Quality Gate**: Add ESLint (`next` + `jsx-a11y`) and component tests for auth, predictions, and chat.

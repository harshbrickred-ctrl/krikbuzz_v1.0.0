# 07 — Frontend & UX Specification

**Project**: Krikbuzz Live  
**Application**: `apps/web` (Next.js 15 App Router · React 19 · TypeScript · Tailwind CSS)  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

---

## 1. Visual Identity & UX Principles

Krikbuzz Live MUST look and feel like a **polished consumer sports product** (broadcast scoreboard clarity, mobile-first ergonomics, sharp typographic hierarchy), never a generic CRUD admin panel.

- **Mobile-first responsive layout**: Optimized for `360px–430px` viewports with a full-width scoreboard card above the feed; expands on tablet/desktop (`>= 1024px`) into a two-column Match Centre (Commentary / Scorecard / Squad / Summary left; Insights, Predict, Ask AI, and Community right).
- **Color & Contrast**: Periwinkle light theme (canvas `#F5F8FF`, white cards, Dark Periwinkle `#4D5A8F` actions and score highlights, ink `#202536`) and a complete Periwinkle dark theme (charcoal canvas, soft ink, restrained Periwinkle accents), both WCAG AA (`>= 4.5:1`). The official seven Periwinkle hex codes stay unchanged. A navbar theme button switches and persists the choice.
- **Restrained Motion**: Subtle 300ms pulse/highlight on score/ball arrival (`prefers-reduced-motion` respected). No distracting animations.
- **No Optimistic Scoreboard Mutation**: Official match runs, wickets, overs, and ball feed entries update **exclusively** from server-authoritative REST snapshots and WebSocket events. Optimistic pending states are allowed only for chat message sending and prediction submission, reconciled immediately against the server response.

---

## 2. Route Map & Feature-Sliced Structure (`apps/web`)

### App Router Routes
| Route | Screen | Access | Primary Responsibility |
| :--- | :--- | :--- | :--- |
| `/` | Match Home | Public / Fan | Lists live/scheduled/completed matches with live score summary cards, quick link to `/matches/demo`, auth status bar. |
| `/login` | Login | Guest | Email/password sign-in form, validation, error alert, redirect to Matches (`/`). |
| `/signup` | Signup | Guest | Name/email/password registration (no role selector), validation, auto-login redirect to Matches (`/`). |
| `/matches/[id]` | **Match Centre** | Fan / Admin (Guest sees read-only snapshot + sign-in prompt for live WS/interactions) | Primary screen: Scoreboard card, Current Over strip, Live Scorecard, Ball-by-Ball Commentary Feed, Predictions, Leaderboard, Fan Chat, Ask the Match, Innings Summary banner. |
| `/admin` | Admin Match Control | Admin (`role === "admin"`; server still enforces RBAC) | Start/Stop/Reset `demo` simulation, adjust delivery cadence (`500–3000ms`), create teams with Captain and Vice Captain, view live `/api/metrics` telemetry. Below `640px`, Playing XI create/edit uses stacked player rows instead of the 4-column table. |

### Folder Structure
```text
apps/web/
├── app/
│   ├── layout.tsx              # AuthProvider, Toast/ErrorBoundary, PWA registration
│   ├── page.tsx                # Match Home
│   ├── login/page.tsx
│   ├── signup/page.tsx
│   ├── matches/[id]/page.tsx   # Match Centre
│   └── admin/page.tsx          # Admin Control Panel
├── components/
│   ├── ui/                     # Button, Badge, Card, Skeleton, Tabs, AlertBanner
│   ├── NetworkStatusBanner.tsx # Disconnected / Reconnecting / Offline Cache banner
│   └── Navbar.tsx
├── features/
│   ├── auth/                   # AuthContext, token storage, login/signup forms
│   ├── matches/                # MatchCard, MatchList, AdminSimulatorPanel
│   ├── scoreboard/             # StickyScoreboard, CurrentOverStrip, LiveScorecard, BallFeed, InningsSummaryCard
│   ├── predictions/            # OverPredictionCard, BucketSelector, PredictionHistory, LockBadge
│   ├── leaderboard/            # LeaderboardTable, RankBadge
│   ├── chat/                   # FanChatPanel, ChatMessageList, ChatComposer (rate-limit & 422 feedback)
│   └── ask-match/              # AskMatchPanel, SuggestedQuestions, AnswerCard, VoiceInputButton (Bonus)
├── hooks/
│   ├── useMatchWebSocket.ts    # Core realtime connection, lastProcessedSeq, dedupe, backoff
│   ├── useOfflineScorecard.ts  # IndexedDB/localStorage snapshot sync for PWA offline mode
│   └── useWicketNotification.ts# Bonus opt-in browser notifications on wickets
├── lib/
│   ├── api-client.ts           # Typed fetch wrapper attaching Bearer JWT & parsing error envelope
│   └── offline-store.ts        # IndexedDB/Cache helper for latest match state
└── public/
    ├── manifest.json           # PWA manifest
    └── sw.js                   # Service worker (app shell + match state offline fallback)
```

---

## 3. Match Centre Layout & Component Requirements

### Shared Navbar
Brand, Matches, Live + count, wicket-notification bell, theme switch, and Sign in / Join (or Sign out). Admin remains available for `role === "admin"`. Below `640px`, nav labels collapse to icons, Sign in / Join become icon buttons, the brand may truncate, and the Live menu is pinned to the viewport (`inset-x-3`) so it cannot overflow a 360px screen. The sticky header and page shell respect `safe-area-inset-*`.

### Scoreboard (all viewports)
Live Scoreboard card in this scan order:
- Match title (`h1`), status pill (`LIVE` while connected, `Final` when the match is completed), `T20 · 1st Innings · venue`, wicket-alert toggle, and Snapshot/status control (`LIVE` | `SYNCING` | `SNAPSHOT` | `OFFLINE`).
- Batting team mark + code, large `156/4` (`aria-live="polite"`), overs, `CRR`, and in Innings 2 only `RRR` when a target exists. Do not invent first-innings RRR.
- Crease strip: batting pair with striker `*`, partnership, current bowler with figures when the scorecard is loaded, and **This over** chips. Hidden after the match is completed.
- Innings 2 chase prompt. Completed matches show `resultText`. Scheduled matches show `"Match hasn't started yet"`.

### Match Centre Layout
Cards stack on mobile and split `~60/40` from `1024px`:
- **Left — Match Centre**: pill tabs `[Commentary | Scorecard | Squad | Summary]` (`role="tablist"` with ArrowLeft/ArrowRight).
  - **Commentary**: Reverse-chronological feed (newest `seq` at top) with `0.1` labels, outcome pill, batter/bowler, AI commentary (shimmer while pending), and innings score/overs on the right. Newest row is highlighted. Header shows innings context and an **Auto refresh** switch. Off pauses the commentary list and offers a “new deliveries” control; the official scoreboard still updates. Full history remains available back to `0.1`.
  - **Scorecard**: Batting table for players who have come in, **Yet to Bat**, extras, bowling table, both innings. Below `640px`, hide batting `4s`/`6s` and bowling `NB`/`WD` so the remaining columns fit a phone without sideways hunting. Full columns return from `sm`.
  - **Squad**: Playing XI, roles, Captain and Vice Captain.
  - **Summary**: G2 innings summary cards when available.
- **Right rail**:
  - **Match Insights**: CRR, RRR when chasing, partnership, and a deterministic sentence from scoreboard numbers.
  - **Predict**: `Predict Over N`, scoring chips, bucket buttons, lock rules, history. On desktop the card stretches to the Match Centre card height; the prediction list uses the same thin internal scrollbar as the Match Centre feed so extra rows do not grow the card. On phones the Match Centre, scorecard, squad, summary, and prediction cards use page scroll instead of nested `70vh` panes.
- **Bottom layout row** (two columns from `1024px`, stacked on smaller viewports):
  - **Ask AI**: Question input, quick prompts, grounded answers, optional Voice Ask. Answer history scrolls inside the card.
  - **Community**: Live Chat and Leaderboard buttons expand the existing chat and leaderboard panels without stretching the Match Centre column.

---

## 4. Client WebSocket State Machine (`useMatchWebSocket.ts`)

```mermaid
stateDiagram-v2
    [*] --> HYDRATING: Fetch GET /api/matches/:id/state
    HYDRATING --> CONNECTING: Open WS /ws?matchId=:id&since=lastProcessedSeq&token=:jwt
    CONNECTING --> REPLAYING: WS onopen
    REPLAYING --> LIVE: Receive replay_complete
    LIVE --> RECONNECTING: WS onclose (1006, 1012, 1013) or offline
    REPLAYING --> RECONNECTING: WS onclose before replay_complete
    RECONNECTING --> CONNECTING: Jittered backoff timer fires
    CONNECTING --> AUTH_ERROR: Close code 1008 UNAUTHORIZED
```

### Mandatory Client Invariants
1. **Hydrate First**: On mount, call `GET /api/matches/:id/state` to render the initial scoreboard, recent balls, and `lastSeq` immediately (zero blank flash). Save snapshot to offline store. Then backfill the commentary feed with `GET /api/matches/:id/balls?since=0` so fans can scroll the full match from `0.1`. Merge those deliveries by `seq` without moving the WebSocket replay cursor (`lastProcessedSeq`) backward. Guests use the same REST backfill.
2. **Track `lastProcessedSeq`**:
   - Maintain a `useRef<number>(initialLastSeq)` updated **only after** the React state reducer successfully processes a `ball` event.
   - On incoming `ball` event: if `event.seq <= lastProcessedSeqRef.current`, ignore (idempotent deduplication).
   - If `event.seq > lastProcessedSeqRef.current + 1` while in `LIVE` state (unexpected gap): trigger a silent `GET /api/matches/:id/balls?since=${lastProcessedSeqRef.current}` gap-heal before applying.
3. **Commentary Patching**: On `commentary_update`, update the existing ball matching `seq` in place without reordering the feed.
4. **Exponential Backoff with Jitter**: Reconnect delays `500ms, 1000ms, 2000ms, 4000ms, 8000ms` (capped at `10000ms`) plus `±20%` random jitter, always passing `?since=${lastProcessedSeqRef.current}`.
5. **Feed Performance**: Keep at most the full match deliveries (`~250` rows max in T20) using memoized `BallRow` components (`React.memo`) so per-ball updates re-render only the changed scoreboard + new row.

---

## 5. Required UX States & Accessibility Checklist

### Required States on Every Data Panel
- **Loading**: Structural shimmer skeletons matching card/table geometry (no bare `"Loading..."` text).
- **Empty**: Helpful domain copy (e.g., `"Match hasn't started yet — waiting for first delivery"`, `"No predictions scored yet — predict the next over to join the leaderboard!"`).
- **Network Disconnected / Reconnecting**: High-visibility non-blocking banner (`"Connection lost — reconnecting and syncing missed deliveries..."` / `"Offline mode — showing last saved scorecard from HH:MM:SS"`).
- **Error + Retry**: Actionable retry button on REST failures without wiping already-loaded match data.

### Accessibility Requirements (WCAG 2.1 AA)
- Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<section>`).
- Visually hidden `aria-live="polite"` region announcing meaningful score updates (`"Over 18.2, four runs, India 156 for 4"`).
- All interactive controls use native `<button>` / `<a>` / `<input>` with visible `focus-visible:ring-2` indicators and `aria-label` on icon-only controls.
- Full keyboard support for Match Centre tabs (`ArrowLeft`, `ArrowRight`, `Home`, `End`) and prediction bucket selection.
- User-generated chat text rendered strictly as escaped React text nodes (`{msg.text}` — never `dangerouslySetInnerHTML`).

---

## 6. Bonus Frontend Features (+30 Pool)

1. **PWA Offline Scorecard (Priority #1)**:
   - `public/manifest.json` (app name, theme color, standalone display, icons).
   - `public/sw.js` caches static Next.js assets (stale-while-revalidate) and network-first caches `GET /api/matches/:id/state` & `GET /api/matches/:id/scorecard`.
   - `useOfflineScorecard` writes the latest live scoreboard + scorecard snapshot to `localStorage`/`IndexedDB` on every ball so reloading completely offline displays the last known scorecard with an `"Offline Snapshot"` badge.
2. **Wicket Notifications (Opt-In)**:
   - Toggle button in Match Centre header requesting `Notification.requestPermission()`.
   - When enabled and `document.hidden === true`, fires a browser notification on `ball.wicket === true` (`"WICKET! Virat Kohli out (caught) — IND 156/4"`).
3. **Voice Ask the Match (Progressive Enhancement)**:
   - Feature-detect `window.SpeechRecognition || window.webkitSpeechRecognition`.
   - Mic button populates & submits the Ask the Match query; optional speaker icon reads the verified answer aloud via `window.speechSynthesis`.

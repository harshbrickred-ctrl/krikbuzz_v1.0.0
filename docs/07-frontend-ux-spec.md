# 07 — Frontend & UX Specification

**Project**: Krikbuzz Live  
**Application**: `apps/web` (Next.js 15 App Router · React 19 · TypeScript · Tailwind CSS)  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

---

## 1. Visual Identity & UX Principles

Krikbuzz Live MUST look and feel like a **polished consumer sports product** (broadcast scoreboard clarity, mobile-first ergonomics, sharp typographic hierarchy), never a generic CRUD admin panel.

- **Mobile-first responsive layout**: Optimized for `360px–430px` viewports with sticky live score header and tabbed bottom/sub-nav; expands gracefully on tablet/desktop (`>= 1024px`) into a two-column layout (Scoreboard + Ball Feed left; Predictions / Chat / Ask AI / Leaderboard right).
- **Color & Contrast**: Dark broadcast header (deep slate/emerald cricket pitch accent) paired with high-contrast neutral cards (`>= 4.5:1` WCAG AA contrast); semantic badges for `4` (blue), `6` (emerald), `W` (red), `Wd`/`Nb` (amber).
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
| `/matches/[id]` | **Match Centre** | Fan / Admin (Guest sees read-only snapshot + sign-in prompt for live WS/interactions) | Primary screen: Sticky Scoreboard, Current Over strip, Live Scorecard, Ball-by-Ball Commentary Feed, Predictions, Leaderboard, Fan Chat, Ask the Match, Innings Summary banner. |
| `/admin` | Admin Match Control | Admin (`role === "admin"`; server still enforces RBAC) | Start/Stop/Reset `demo` simulation, adjust delivery cadence (`500–3000ms`), create teams with Captain and Vice Captain, view live `/api/metrics` telemetry. |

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

### Mobile Hierarchy (`< 1024px`)
1. **Top Status Bar**: Brand + Match title (`IND vs AUS`) + Connection pill (`LIVE` green dot | `RECONNECTING...` amber | `OFFLINE` red).
2. **Sticky Live Scoreboard** (broadcast scan order):
   - Quiet header: match title (`h1`), `T20 · Innings 1 · venue`, icon-only wicket-alert toggle, and connection pill (`LIVE` | `SYNCING` | `RECONNECTING` | `OFFLINE`).
   - Hero score: batting team code, large `156/4` (`aria-live="polite"`), overs `18.3 ov`, with a right-side cluster for `CRR 8.43` and, in Innings 2, `Target` / `RRR`.
   - Crease: striker `*` and non-striker with `runs (balls)`, partnership (`Partnership 66 (46)`), and current bowler on the right.
   - Innings 2 chase prompt (`India need 9 runs in 17 balls`). Completed matches show `resultText`. Scheduled matches show `"Match hasn't started yet"`.
   - **This over** ball strip: chips for each delivery (`1`, `4`, `Wd`, `0`, `6`, `W`) plus blank wells for remaining legal balls. Hidden after the match is completed.
3. **Match Centre chrome**: A single `Matches` back link sits above the sticky scoreboard. The match title is not repeated in the breadcrumb.
4. **Interactive Tab Bar** (`role="tablist"` with keyboard ArrowLeft/ArrowRight navigation): quieter text tabs; icons appear from `sm` upward; count badges only on **Commentary** and **Chat**.
   - **Commentary**: Reverse-chronological ball-by-ball feed (newest `seq` at top) showing display labels such as `0.1` (stored over remains 1-indexed), outcome pill, batter/bowler, and AI commentary line (with subtle shimmer placeholder while `commentary === null`, seamlessly patched in place when `commentary_update` arrives). No second commentary header under the tab. Innings Summary is not shown on the Commentary tab.
   - **Scorecard**: Batting table for players who have come in, a sequential **Yet to Bat** list for the remaining XI, extras row, and bowling table (`O`, `M`, `R`, `W`, `NB`, `WD`, Econ) for Innings 1 & Innings 2 + G2 Innings Summary card when completed.
   - **Squad**: Full playing XI for both teams in batting order, each player's role, and clearly marked Captain and Vice Captain.
   - **Predict**: Leads with `Predict Over N`, scoring chips (`+10 exact`, `+3 adjacent`, `0 miss`), bucket buttons (`0–5`, `6–10`, `11+`), and one status line for open / picked / current-over locked. History lists over, pick, actual runs, and points (`+10 Exact`, `+3 Adjacent`, `0 Miss`).
   - **Leaderboard**: Rank, initials avatar, name, total points, exact/total predictions, highlighted current user row.
   - **Chat**: Match chat stream, character counter (`0/500`), explicit inline error banners for HTTP `422` ("Message violates community guidelines"), HTTP `429` (cooldown countdown from `Retry-After`), and HTTP `503`.
   - **Ask AI**: Question input + clickable quick prompts ("Who is the top scorer?", "Current run rate?", "Runs in previous over?", "How many sixes?"), grounded badge + verified data chips, and optional microphone button (Bonus Voice Ask).

### Desktop Layout (`>= 1024px`)
- **Left Column (~60%)**: Sticky Scoreboard + Current Over Strip + tabbed `[Commentary | Scorecard | Squad | Innings Summary]`.
- **Right Column (~40%)**: Tabbed interactive hub `[Predict | Chat | Ask AI | Leaderboard]` visible side-by-side with live commentary.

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
1. **Hydrate First**: On mount, call `GET /api/matches/:id/state` to render the initial scoreboard, recent balls, and `lastSeq` immediately (zero blank flash). Save snapshot to offline store.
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

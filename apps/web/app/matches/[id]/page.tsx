'use client';

import {
  ClipboardList,
  FileText,
  LogIn,
  Radio,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { NetworkStatusBanner } from '../../../components/NetworkStatusBanner';
import {
  AlertBanner,
  Button,
  buttonStyles,
  Card,
  Skeleton,
  Tabs,
} from '../../../components/ui/primitives';
import { AskMatchPanel } from '../../../features/ask-match/ask-match-panel';
import { useAuth } from '../../../features/auth/auth-context';
import { FanChatPanel } from '../../../features/chat/fan-chat-panel';
import { LeaderboardPanel } from '../../../features/leaderboard/leaderboard-panel';
import { useWicketNotificationContext } from '../../../features/notifications/wicket-notification-context';
import { PredictionsPanel } from '../../../features/predictions/predictions-panel';
import { BallFeed } from '../../../features/scoreboard/ball-feed';
import {
  CommunityPanel,
  type CommunityView,
} from '../../../features/scoreboard/community-panel';
import { InningsSummaryCard } from '../../../features/scoreboard/innings-summary-card';
import { LiveScorecard } from '../../../features/scoreboard/live-scorecard';
import { MatchInsights } from '../../../features/scoreboard/match-insights';
import { MatchSquad } from '../../../features/scoreboard/match-squad';
import { StickyScoreboard } from '../../../features/scoreboard/sticky-scoreboard';
import { useMatchWebSocket } from '../../../hooks/useMatchWebSocket';
import { useOfflineScorecard } from '../../../hooks/useOfflineScorecard';
import {
  apiClient,
  type ChatMessageDto,
  type MatchScorecardDto,
  type ScorecardBowlerDto,
} from '../../../lib/api-client';
import { readOfflineSnapshot } from '../../../lib/offline-store';

type MatchCentreTab = 'commentary' | 'scorecard' | 'squad' | 'summary';

function inningsContextLabel(
  innings: number,
  battingCode: string,
  runs: number,
  wickets: number,
  oversDisplay: string,
): string {
  const ordinal = innings === 2 ? '2nd Innings' : '1st Innings';
  return `${ordinal} — ${battingCode} ${runs}/${wickets} (${oversDisplay} Ov)`;
}

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const matchId = params?.id ?? 'demo';

  const { user, token, isLoading: authLoading } = useAuth();
  const { saveScorecard } = useOfflineScorecard(matchId);
  const {
    supported: wicketNotifySupported,
    enabled: wicketNotifyEnabled,
    toggle: toggleWicketNotify,
    notifyOnBall,
  } = useWicketNotificationContext();

  const {
    state,
    dispatch,
    status,
    hydrated,
    hydrateError,
    isOfflineSnapshot,
    offlineSavedAt,
    retryHydrate,
    reconnectNow,
  } = useMatchWebSocket({
    matchId,
    token,
    authLoading,
    onLiveBall: notifyOnBall,
  });

  const [centreTab, setCentreTab] = useState<MatchCentreTab>('commentary');
  const [communityView, setCommunityView] = useState<CommunityView>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [frozenBalls, setFrozenBalls] = useState<typeof state.balls | null>(null);
  const [scorecard, setScorecard] = useState<MatchScorecardDto | null>(null);

  const handleScorecardLoaded = useCallback(
    (sc: MatchScorecardDto) => {
      setScorecard(sc);
      saveScorecard(sc);
    },
    [saveScorecard],
  );

  const handleChatAccepted = useCallback(
    (msg: ChatMessageDto) => {
      dispatch({
        type: 'APPEND_CHAT',
        payload: {
          id: msg.id,
          userId: msg.userId,
          userName: msg.userName,
          text: msg.text,
          createdAt: msg.createdAt,
        },
      });
    },
    [dispatch],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await apiClient.getMatchScorecard(matchId);
        if (!cancelled) {
          setScorecard(data);
          saveScorecard(data);
        }
      } catch {
        const cached = readOfflineSnapshot(matchId);
        if (!cancelled && cached?.scorecard) {
          setScorecard(cached.scorecard);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [matchId, saveScorecard, state.lastProcessedSeq]);

  const lastScoredOverKey = state.lastScoredOver
    ? `${state.lastScoredOver.innings}-${state.lastScoredOver.over}`
    : null;

  const displayedBalls = useMemo(() => {
    if (autoRefresh || !frozenBalls) return state.balls;
    const liveBySeq = new Map(state.balls.map((ball) => [ball.seq, ball]));
    return frozenBalls.map((ball) => liveBySeq.get(ball.seq) ?? ball);
  }, [autoRefresh, frozenBalls, state.balls]);

  const pendingDeliveries = useMemo(() => {
    if (autoRefresh || !frozenBalls) return 0;
    const frozenHead = frozenBalls[0]?.seq ?? 0;
    return state.balls.filter((ball) => ball.seq > frozenHead).length;
  }, [autoRefresh, frozenBalls, state.balls]);

  const currentBowlerFigures: ScorecardBowlerDto | null = useMemo(() => {
    const bowlerId = state.match?.activePlayers?.bowler?.id;
    if (!bowlerId || !scorecard || !state.match) return null;
    const innings = scorecard.innings.find(
      (row) => row.inningsNumber === state.match!.currentInnings,
    );
    return innings?.bowling.find((row) => row.playerId === bowlerId) ?? null;
  }, [scorecard, state.match]);

  if (!hydrated && hydrateError) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <AlertBanner
          tone="error"
          title="Could not load Match Centre"
          message={hydrateError}
          action={
            <Button variant="secondary" size="sm" onClick={() => void retryHydrate()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!hydrated || !state.match) {
    return (
      <div className="space-y-4">
        <Card className="space-y-3 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-52" />
            </div>
            <Skeleton className="h-6 w-14 rounded-full" />
          </div>
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-3 w-10" />
              <Skeleton className="h-12 w-36" />
            </div>
            <Skeleton className="h-8 w-20" />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </Card>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <Card className="space-y-3 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-64 w-full" />
            </Card>
          </div>
          <div className="space-y-3 lg:col-span-5">
            <Card className="space-y-3 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-40 w-full" />
            </Card>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-32 w-full" />
          </Card>
          <Card className="space-y-3 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-32 w-full" />
          </Card>
        </div>
      </div>
    );
  }

  const centreTabs = [
    {
      id: 'commentary' as const,
      label: 'Commentary',
      badge: state.balls.length,
      icon: <Radio strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'scorecard' as const,
      label: 'Scorecard',
      icon: <ClipboardList strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'squad' as const,
      label: 'Squad',
      icon: <Users strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'summary' as const,
      label: 'Summary',
      icon: <FileText strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
  ];

  const battingCode = state.match.scoreboard?.battingTeamCode ?? state.match.homeTeam.code;
  const sb = state.match.scoreboard;

  const predictionsNode = (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden lg:max-h-none">
      <PredictionsPanel
        matchId={matchId}
        token={token}
        currentInnings={state.match.currentInnings}
        currentOverNumber={state.currentOverNumber}
        currentOverDeliveriesCount={state.currentOverDeliveries.length}
        nextOpenPredictionOver={state.nextOpenPredictionOver}
        lastScoredOverKey={lastScoredOverKey}
      />
    </Card>
  );

  const askNode = (
    <Card className="flex h-full flex-col overflow-hidden">
      <AskMatchPanel matchId={matchId} token={token} />
    </Card>
  );

  return (
    <div className="space-y-4">
      <NetworkStatusBanner
        status={status}
        isOfflineSnapshot={isOfflineSnapshot}
        offlineSavedAt={offlineSavedAt}
        onRetry={reconnectNow}
      />

      {!authLoading && !token && !isOfflineSnapshot && (
        <AlertBanner
          tone="info"
          role="status"
          message="Viewing read-only match snapshot. Sign in to connect to the live WebSocket stream, predict overs, chat, and Ask AI."
          action={
            <Link
              href="/login"
              className={buttonStyles({ variant: 'primary', size: 'sm' })}
            >
              <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Sign in
            </Link>
          }
        />
      )}

      <StickyScoreboard
        match={state.match}
        status={status}
        currentOverNumber={state.currentOverNumber}
        currentOverDeliveries={state.currentOverDeliveries}
        latestBall={state.balls[0] ?? null}
        announcement={state.lastAnnouncement}
        wicketNotifySupported={wicketNotifySupported}
        wicketNotifyEnabled={wicketNotifyEnabled}
        onToggleWicketNotify={() => void toggleWicketNotify()}
        currentBowlerFigures={currentBowlerFigures}
      />

      <div className="grid gap-4 lg:grid-cols-12 lg:items-stretch">
        <section
          className="overflow-hidden rounded-lg border border-rule bg-panel shadow-sm lg:col-span-7 lg:self-start"
          aria-label="Match Centre"
        >
          <div className="border-b border-rule px-4 py-3">
            <h2 className="font-display text-base font-semibold tracking-tight text-ink">
              Match Centre
            </h2>
          </div>
          <Tabs
            tabs={centreTabs}
            activeTab={centreTab}
            onChange={setCentreTab}
            ariaLabel="Match Centre sections"
            idPrefix="match-centre"
            variant="pills"
          />

          <div
            id={`match-centre-panel-${centreTab}`}
            role="tabpanel"
            aria-labelledby={`match-centre-tab-${centreTab}`}
          >
            {centreTab === 'commentary' && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
                  <p className="text-xs text-inkMuted">
                    {sb
                      ? inningsContextLabel(
                          state.match.currentInnings,
                          battingCode,
                          sb.runs,
                          sb.wickets,
                          sb.oversDisplay,
                        )
                      : 'Waiting for the first delivery'}
                  </p>
                  <div className="flex items-center gap-2">
                    {pendingDeliveries > 0 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setFrozenBalls(null);
                          setAutoRefresh(true);
                        }}
                      >
                        {pendingDeliveries} new deliver{pendingDeliveries === 1 ? 'y' : 'ies'}
                      </Button>
                    ) : null}
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                      Auto refresh
                      <button
                        type="button"
                        role="switch"
                        aria-checked={autoRefresh}
                        aria-label="Auto refresh commentary"
                        onClick={() => {
                          if (autoRefresh) {
                            setFrozenBalls(state.balls);
                            setAutoRefresh(false);
                          } else {
                            setFrozenBalls(null);
                            setAutoRefresh(true);
                          }
                        }}
                        className={`relative h-6 w-11 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:h-5 sm:w-9 ${
                          autoRefresh ? 'bg-action' : 'bg-recessed'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-panel shadow-sm transition-transform sm:h-4 sm:w-4 ${
                            autoRefresh ? 'left-5 sm:left-4' : 'left-0.5'
                          }`}
                        />
                      </button>
                    </label>
                  </div>
                </div>
                <BallFeed
                  balls={displayedBalls}
                  loading={false}
                  currentInnings={state.match.currentInnings}
                  battingTeamCode={state.match.scoreboard?.battingTeamCode}
                  homeCode={state.match.homeTeam.code}
                  awayCode={state.match.awayTeam.code}
                />
              </div>
            )}
            {centreTab === 'scorecard' && (
              <div className="scrollbar-thin lg:max-h-[70vh] lg:overflow-y-auto">
                <LiveScorecard
                  matchId={matchId}
                  lastSeq={state.lastProcessedSeq}
                  onScorecardLoaded={handleScorecardLoaded}
                />
              </div>
            )}
            {centreTab === 'squad' && (
              <div className="scrollbar-thin lg:max-h-[70vh] lg:overflow-y-auto">
                <MatchSquad matchId={matchId} />
              </div>
            )}
            {centreTab === 'summary' && (
              <div className="scrollbar-thin p-4 lg:max-h-[70vh] lg:overflow-y-auto">
                <InningsSummaryCard summaries={state.summaries} />
              </div>
            )}
          </div>
        </section>

        <aside
          className="flex flex-col gap-4 lg:col-span-5 lg:h-0 lg:min-h-full lg:overflow-hidden"
          aria-label="Match insights and predictions"
        >
          <MatchInsights match={state.match} />
          {predictionsNode}
        </aside>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch" aria-label="Ask the Match and Community">
        {askNode}
        <CommunityPanel
          openView={communityView}
          onOpenView={setCommunityView}
          chatCount={state.chatMessages.length}
          chat={
            <FanChatPanel
              matchId={matchId}
              token={token}
              currentUserId={user?.id ?? null}
              messages={state.chatMessages}
              onMessageAccepted={handleChatAccepted}
            />
          }
          leaderboard={
            <LeaderboardPanel
              entries={state.leaderboard}
              currentUserId={user?.id ?? null}
              lastScoredOver={state.lastScoredOver}
            />
          }
        />
      </div>
    </div>
  );
}

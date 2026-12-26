'use client';

import {
  ClipboardList,
  Database,
  FileText,
  LogIn,
  MessageSquare,
  Radio,
  Target,
  Trophy,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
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
import { PredictionsPanel } from '../../../features/predictions/predictions-panel';
import { BallFeed } from '../../../features/scoreboard/ball-feed';
import { InningsSummaryCard } from '../../../features/scoreboard/innings-summary-card';
import { LiveScorecard } from '../../../features/scoreboard/live-scorecard';
import { MatchSquad } from '../../../features/scoreboard/match-squad';
import { StickyScoreboard } from '../../../features/scoreboard/sticky-scoreboard';
import { useMatchWebSocket } from '../../../hooks/useMatchWebSocket';
import { useOfflineScorecard } from '../../../hooks/useOfflineScorecard';
import { useWicketNotification } from '../../../hooks/useWicketNotification';
import type { ChatMessageDto, MatchScorecardDto } from '../../../lib/api-client';

type MobileTab = 'commentary' | 'scorecard' | 'squad' | 'predict' | 'leaderboard' | 'chat' | 'ask';
type DesktopLeftTab = 'commentary' | 'scorecard' | 'squad' | 'summary';
type DesktopRightTab = 'predict' | 'chat' | 'ask' | 'leaderboard';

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
  } = useWicketNotification();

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

  const [mobileTab, setMobileTab] = useState<MobileTab>('commentary');
  const [desktopLeftTab, setDesktopLeftTab] = useState<DesktopLeftTab>('commentary');
  const [desktopRightTab, setDesktopRightTab] = useState<DesktopRightTab>('predict');

  const handleScorecardLoaded = useCallback(
    (sc: MatchScorecardDto) => {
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

  const lastScoredOverKey = state.lastScoredOver
    ? `${state.lastScoredOver.innings}-${state.lastScoredOver.over}`
    : null;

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
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4">
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-8 w-24" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-6 w-6" />
            <Skeleton className="h-6 w-6" />
          </div>
        </Card>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <Card className="p-4 space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-64 w-full" />
            </Card>
          </div>
          <div className="space-y-3 lg:col-span-5">
            <Card className="p-4 space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-64 w-full" />
            </Card>
          </div>
        </div>
      </div>
    );
  }

  const mobileTabs = [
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
      id: 'predict' as const,
      label: 'Predict',
      icon: <Target strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'leaderboard' as const,
      label: 'Ranks',
      icon: <Trophy strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'chat' as const,
      label: 'Chat',
      badge: state.chatMessages.length,
      icon: <MessageSquare strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'ask' as const,
      label: 'Ask AI',
      icon: <Database strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
  ];

  const desktopLeftTabs = [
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
      label: 'Innings Summary',
      icon: <FileText strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
  ];

  const desktopRightTabs = [
    {
      id: 'predict' as const,
      label: 'Predict',
      icon: <Target strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'chat' as const,
      label: 'Chat',
      badge: state.chatMessages.length,
      icon: <MessageSquare strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'ask' as const,
      label: 'Ask AI',
      icon: <Database strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
    {
      id: 'leaderboard' as const,
      label: 'Leaderboard',
      icon: <Trophy strokeWidth={1.5} className="h-[15px] w-[15px]" />,
    },
  ];

  const predictionsNode = (
    <PredictionsPanel
      matchId={matchId}
      token={token}
      currentInnings={state.match.currentInnings}
      currentOverNumber={state.currentOverNumber}
      currentOverDeliveriesCount={state.currentOverDeliveries.length}
      nextOpenPredictionOver={state.nextOpenPredictionOver}
      lastScoredOverKey={lastScoredOverKey}
    />
  );

  const leaderboardNode = (
    <LeaderboardPanel
      entries={state.leaderboard}
      currentUserId={user?.id ?? null}
      lastScoredOver={state.lastScoredOver}
    />
  );

  const chatNode = (
    <FanChatPanel
      matchId={matchId}
      token={token}
      messages={state.chatMessages}
      onMessageAccepted={handleChatAccepted}
    />
  );

  const askNode = <AskMatchPanel matchId={matchId} token={token} />;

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

      <nav aria-label="Breadcrumb" className="text-xs text-inkMuted">
        <Link
          href="/"
          className="font-medium transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
        >
          Matches
        </Link>
      </nav>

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
      />

      {/* Mobile View (< 1024px) */}
      <div className="lg:hidden">
        <div className="overflow-hidden rounded-md border border-rule bg-panel">
          <Tabs
            tabs={mobileTabs}
            activeTab={mobileTab}
            onChange={setMobileTab}
            ariaLabel="Match Centre sections"
            idPrefix="mobile-mc"
          />

          <div
            id={`mobile-mc-panel-${mobileTab}`}
            role="tabpanel"
            aria-labelledby={`mobile-mc-tab-${mobileTab}`}
          >
            {mobileTab === 'commentary' && (
              <div>
                <BallFeed balls={state.balls} loading={false} />
              </div>
            )}
            {mobileTab === 'scorecard' && (
              <div>
                {state.summaries.length > 0 && (
                  <div className="border-b border-rule p-4">
                    <InningsSummaryCard summaries={state.summaries} />
                  </div>
                )}
                <LiveScorecard
                  matchId={matchId}
                  lastSeq={state.lastProcessedSeq}
                  onScorecardLoaded={handleScorecardLoaded}
                />
              </div>
            )}
            {mobileTab === 'squad' && <MatchSquad matchId={matchId} />}
            {mobileTab === 'predict' && predictionsNode}
            {mobileTab === 'leaderboard' && leaderboardNode}
            {mobileTab === 'chat' && chatNode}
            {mobileTab === 'ask' && askNode}
          </div>
        </div>
      </div>

      {/* Desktop View (>= 1024px): 60/40 Editorial Broadcast Split */}
      <div className="hidden gap-4 lg:grid lg:grid-cols-12 lg:items-start">
        <section
          className="overflow-hidden rounded-md border border-rule bg-panel lg:col-span-7"
          aria-label="Match stream and scorecard"
        >
          <Tabs
            tabs={desktopLeftTabs}
            activeTab={desktopLeftTab}
            onChange={setDesktopLeftTab}
            ariaLabel="Scorecard and commentary tabs"
            idPrefix="desktop-left"
          />

          <div
            id={`desktop-left-panel-${desktopLeftTab}`}
            role="tabpanel"
            aria-labelledby={`desktop-left-tab-${desktopLeftTab}`}
          >
            {desktopLeftTab === 'commentary' && (
              <div>
                <BallFeed balls={state.balls} loading={false} />
              </div>
            )}
            {desktopLeftTab === 'scorecard' && (
              <LiveScorecard
                matchId={matchId}
                lastSeq={state.lastProcessedSeq}
                onScorecardLoaded={handleScorecardLoaded}
              />
            )}
            {desktopLeftTab === 'squad' && <MatchSquad matchId={matchId} />}
            {desktopLeftTab === 'summary' && (
              <div className="p-4">
                <InningsSummaryCard summaries={state.summaries} />
              </div>
            )}
          </div>
        </section>

        <aside
          className="overflow-hidden rounded-md border border-rule bg-panel lg:col-span-5"
          aria-label="Interactive fan hub"
        >
          <Tabs
            tabs={desktopRightTabs}
            activeTab={desktopRightTab}
            onChange={setDesktopRightTab}
            ariaLabel="Fan engagement tabs"
            idPrefix="desktop-right"
          />

          <div
            id={`desktop-right-panel-${desktopRightTab}`}
            role="tabpanel"
            aria-labelledby={`desktop-right-tab-${desktopRightTab}`}
          >
            {desktopRightTab === 'predict' && predictionsNode}
            {desktopRightTab === 'chat' && chatNode}
            {desktopRightTab === 'ask' && askNode}
            {desktopRightTab === 'leaderboard' && leaderboardNode}
          </div>
        </aside>
      </div>
    </div>
  );
}

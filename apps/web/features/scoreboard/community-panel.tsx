'use client';

import { MessageSquare, Trophy, Users } from 'lucide-react';
import { Button, Card } from '../../components/ui/primitives';
import type { ReactNode } from 'react';

export type CommunityView = 'chat' | 'leaderboard' | null;

export function CommunityPanel({
  openView,
  onOpenView,
  chat,
  leaderboard,
  chatCount,
}: {
  openView: CommunityView;
  onOpenView: (view: CommunityView) => void;
  chat: ReactNode;
  leaderboard: ReactNode;
  chatCount: number;
}) {
  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <div className="p-4">
        <div className="flex items-center gap-2">
          <Users strokeWidth={1.5} className="h-4 w-4 text-pavilion" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold tracking-tight text-ink">
            Community
          </h2>
        </div>
        <p className="mt-1 text-xs text-inkMuted">
          Be part of the live action with fans, chat and leaderboard.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
          <Button
            variant={openView === 'chat' ? 'primary' : 'secondary'}
            size="sm"
            aria-expanded={openView === 'chat'}
            aria-controls="community-chat-panel"
            onClick={() => onOpenView(openView === 'chat' ? null : 'chat')}
          >
            <MessageSquare strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            Live Chat
            {chatCount > 0 ? (
              <span className="telemetry-num font-mono text-[10px]">{chatCount}</span>
            ) : null}
          </Button>
          <Button
            variant={openView === 'leaderboard' ? 'primary' : 'secondary'}
            size="sm"
            aria-expanded={openView === 'leaderboard'}
            aria-controls="community-leaderboard-panel"
            onClick={() => onOpenView(openView === 'leaderboard' ? null : 'leaderboard')}
          >
            <Trophy strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            Leaderboard
          </Button>
        </div>
      </div>

      {openView === 'chat' ? (
        <div id="community-chat-panel" className="min-h-0 flex-1 overflow-hidden border-t border-rule">
          {chat}
        </div>
      ) : null}
      {openView === 'leaderboard' ? (
        <div
          id="community-leaderboard-panel"
          className="scrollbar-thin max-h-80 min-h-0 flex-1 overflow-y-auto border-t border-rule"
        >
          {leaderboard}
        </div>
      ) : null}
    </Card>
  );
}

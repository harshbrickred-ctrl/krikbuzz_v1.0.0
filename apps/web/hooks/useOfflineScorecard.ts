'use client';

import { useCallback, useEffect, useState } from 'react';
import type { MatchScorecardDto, MatchStateDto } from '../lib/api-client';
import {
  readOfflineSnapshot,
  writeOfflineSnapshot,
  type OfflineMatchSnapshot,
} from '../lib/offline-store';

export function useOfflineScorecard(matchId: string) {
  const [savedSnapshot, setSavedSnapshot] = useState<OfflineMatchSnapshot | null>(null);

  useEffect(() => {
    setSavedSnapshot(readOfflineSnapshot(matchId));
  }, [matchId]);

  const saveState = useCallback(
    (state: MatchStateDto) => {
      const next = writeOfflineSnapshot(matchId, state);
      setSavedSnapshot(next);
    },
    [matchId],
  );

  const saveScorecard = useCallback(
    (scorecard: MatchScorecardDto) => {
      const existing = readOfflineSnapshot(matchId);
      if (!existing) return;
      const next = writeOfflineSnapshot(matchId, existing.state, scorecard);
      setSavedSnapshot(next);
    },
    [matchId],
  );

  return { savedSnapshot, saveState, saveScorecard };
}

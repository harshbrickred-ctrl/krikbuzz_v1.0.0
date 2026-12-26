import type { MatchScorecardDto, MatchStateDto } from './api-client';

export interface OfflineMatchSnapshot {
  matchId: string;
  state: MatchStateDto;
  scorecard: MatchScorecardDto | null;
  savedAt: string;
}

const STORAGE_PREFIX = 'krikbuzz_offline_snapshot:';

function storageKey(matchId: string): string {
  return `${STORAGE_PREFIX}${matchId.toLowerCase()}`;
}

export function readOfflineSnapshot(matchId: string): OfflineMatchSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(matchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineMatchSnapshot>;
    if (!parsed.state || !parsed.savedAt) return null;
    return {
      matchId: parsed.matchId ?? matchId,
      state: parsed.state,
      scorecard: parsed.scorecard ?? null,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function writeOfflineSnapshot(
  matchId: string,
  state: MatchStateDto,
  scorecard?: MatchScorecardDto | null,
): OfflineMatchSnapshot {
  const existing = readOfflineSnapshot(matchId);
  const snapshot: OfflineMatchSnapshot = {
    matchId,
    state,
    scorecard: scorecard !== undefined ? scorecard : (existing?.scorecard ?? null),
    savedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(matchId), JSON.stringify(snapshot));
    } catch {
      // Ignore QuotaExceededError or private-mode storage failures
    }
  }

  return snapshot;
}

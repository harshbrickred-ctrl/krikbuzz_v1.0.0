'use client';

import type { PredictionBucketValue } from '@krikbuzz/shared-types';
import { LogIn, RefreshCw, Target } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  buttonStyles,
  Skeleton,
  cn,
} from '../../components/ui/primitives';
import { apiClient, ApiError, type PredictionItemDto } from '../../lib/api-client';

const BUCKETS: ReadonlyArray<{ value: PredictionBucketValue; label: string; hint: string }> = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Par over' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  token,
  currentInnings,
  currentOverNumber,
  currentOverDeliveriesCount,
  nextOpenPredictionOver,
  lastScoredOverKey,
}: {
  matchId: string;
  token: string | null;
  currentInnings: number;
  currentOverNumber: number;
  currentOverDeliveriesCount: number;
  nextOpenPredictionOver: number | null;
  lastScoredOverKey: string | null;
}) {
  const [predictions, setPredictions] = useState<PredictionItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [submittingBucket, setSubmittingBucket] = useState<PredictionBucketValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadMyPredictions = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiClient.getMyPredictions(matchId, token);
      setPredictions(res.predictions);
    } catch {
      // Keep existing list on transient error
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions, lastScoredOverKey]);

  const targetOver = nextOpenPredictionOver;
  const existingForTarget = targetOver
    ? predictions.find(
        (p) => p.innings === currentInnings && p.overNumber === targetOver,
      )
    : null;

  useEffect(() => {
    setSuccessMsg(null);
  }, [targetOver, currentInnings]);

  const isCurrentOverLocked = currentOverDeliveriesCount > 0;
  const statusLine = existingForTarget
    ? `Picked ${existingForTarget.bucket} for Over ${targetOver}`
    : isCurrentOverLocked && targetOver
      ? `Over ${currentOverNumber} is locked · Predict Over ${targetOver}`
      : targetOver
        ? `Over ${targetOver} is open`
        : null;

  const handlePredict = async (bucket: PredictionBucketValue) => {
    if (!token || !targetOver) return;
    setError(null);
    setSuccessMsg(null);
    setSubmittingBucket(bucket);
    try {
      const created = await apiClient.submitPrediction(matchId, token, {
        overNumber: targetOver,
        innings: currentInnings,
        bucket,
      });
      setPredictions((prev) => [
        ...prev.filter(
          (p) => !(p.innings === created.innings && p.overNumber === created.overNumber),
        ),
        created,
      ]);
      setSuccessMsg(`Picked ${bucket} for Over ${targetOver}.`);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not submit prediction. Please try again.');
      }
    } finally {
      setSubmittingBucket(null);
    }
  };

  return (
    <div className="scrollbar-thin flex h-full min-h-0 flex-col divide-y divide-rule overflow-y-auto">
      <div className="shrink-0 p-4">
        <div className="flex items-center gap-2">
          <Target strokeWidth={1.5} className="h-4 w-4 text-pavilion" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold tracking-tight text-ink">
            {targetOver ? `Predict Over ${targetOver}` : 'Predict next over'}
          </h2>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-successSoft px-2 py-0.5 text-[11px] font-medium text-successInk">
            +10 exact
          </span>
          <span className="rounded-full bg-infoSoft px-2 py-0.5 text-[11px] font-medium text-infoInk">
            +3 adjacent
          </span>
          <span className="rounded-full bg-recessed px-2 py-0.5 text-[11px] font-medium text-inkMuted">
            0 miss
          </span>
        </div>
        <p className="mt-2 text-xs text-inkMuted">
          Predict the total runs in the next over and climb the leaderboard.
        </p>

        {!token ? (
          <div className="mt-4 rounded-md border border-rule bg-paper p-4 text-center">
            <p className="text-sm text-inkMuted">
              Sign in to lock in over predictions and climb the live leaderboard.
            </p>
            <Link
              href="/login"
              className={buttonStyles({ variant: 'primary', size: 'sm', className: 'mt-3 px-3.5' })}
            >
              <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Sign in to Predict
            </Link>
          </div>
        ) : targetOver === null ? (
          <p className="mt-4 text-sm text-inkMuted">No open overs remaining in this innings.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {statusLine ? <p className="text-sm text-inkMuted">{statusLine}</p> : null}

            {error && <AlertBanner tone="error" message={error} />}
            {successMsg && !existingForTarget ? (
              <AlertBanner tone="success" role="status" message={successMsg} />
            ) : null}

            <div className="grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => {
                const isSelected = existingForTarget?.bucket === b.value;
                const isPending = submittingBucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    disabled={Boolean(existingForTarget) || submittingBucket !== null}
                    onClick={() => void handlePredict(b.value)}
                    className={cn(
                      'flex min-w-0 flex-col items-center rounded-md border px-1.5 py-3.5 text-center transition-colors duration-150 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion disabled:cursor-not-allowed disabled:active:translate-y-0 sm:px-3',
                      isSelected
                        ? 'border-pavilion bg-selected text-pavilion'
                        : 'border-rule bg-panel text-ink hover:border-pavilion hover:bg-recessed disabled:opacity-50',
                    )}
                  >
                    <span className="telemetry-num font-display text-2xl font-bold leading-none">
                      {isPending ? '...' : b.label}
                    </span>
                    <span className="mt-1.5 text-[10px] leading-tight text-inkMuted sm:text-[11px]">{b.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {token && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between px-4 py-3">
            <h3 className="text-sm font-semibold text-ink">
              Your predictions
              <span className="ml-1.5 font-normal text-inkMuted">({predictions.length})</span>
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadMyPredictions()}
              disabled={loading}
              aria-label="Refresh predictions"
            >
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            </Button>
          </div>

          <div className="min-h-0 flex-1">
            {loading && predictions.length === 0 ? (
              <div className="space-y-2 px-4 pb-4">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : predictions.length === 0 ? (
              <div className="px-4 pb-6">
                <p className="text-sm text-inkMuted">
                  {targetOver
                    ? `No predictions yet — pick a bucket for Over ${targetOver}.`
                    : 'No predictions for this match yet.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-rule">
                {[...predictions].reverse().map((p) => {
                  const pts = p.result?.points;
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-ink">
                          Over {p.overNumber}
                          <span className="ml-1.5 text-xs font-normal text-inkMuted">
                            Innings {p.innings}
                          </span>
                        </p>
                        <p className="text-xs text-inkMuted">
                          Picked {p.bucket}
                          {p.result ? ` · Actual ${p.result.actualRuns}` : ''}
                        </p>
                      </div>
                      {p.result ? (
                        <Badge tone={pts === 10 ? 'emerald' : pts === 3 ? 'blue' : 'neutral'}>
                          {pts === 10 ? '+10 Exact' : pts === 3 ? '+3 Adjacent' : '0 Miss'}
                        </Badge>
                      ) : (
                        <Badge tone="amber">Pending</Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

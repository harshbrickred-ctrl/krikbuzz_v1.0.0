'use client';

import type { PredictionBucketValue } from '@krikbuzz/shared-types';
import { Check, Lock, LogIn, RefreshCw } from 'lucide-react';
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

  const isCurrentOverLocked = currentOverDeliveriesCount > 0;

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
      setSuccessMsg(`Locked in "${bucket}" for Over ${targetOver} (Innings ${currentInnings}).`);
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
    <div className="divide-y divide-rule">
      {/* Over Prediction Selector */}
      <div className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-ink sm:text-lg">
              Predict Next Over Runs
            </h2>
            <p className="mt-0.5 text-xs text-inkMuted">
              Exact: <strong className="font-mono text-pavilion">+10</strong> · Adjacent:{' '}
              <strong className="font-mono text-boundary">+3</strong> · Miss:{' '}
              <span className="font-mono">0</span>
            </p>
          </div>
          {isCurrentOverLocked && (
            <Badge tone="amber">
              <Lock strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
              Over {currentOverNumber} LOCKED
            </Badge>
          )}
        </div>

        {!token ? (
          <div className="mt-4 rounded border border-rule bg-paper p-4 text-center">
            <p className="text-xs text-inkMuted">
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
          <div className="mt-4 rounded border border-rule bg-paper p-4 text-center text-xs text-inkMuted">
            No open overs remaining in this innings.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                INN {currentInnings} · OVER {targetOver}
              </span>
              {existingForTarget ? (
                <Badge tone="live">
                  <Check strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
                  Picked {existingForTarget.bucket}
                </Badge>
              ) : (
                <Badge tone="blue">OPEN</Badge>
              )}
            </div>

            {error && <AlertBanner tone="error" message={error} />}
            {successMsg && <AlertBanner tone="success" role="status" message={successMsg} />}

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
                      'flex flex-col items-center rounded border px-3 py-3 text-center transition-colors duration-150 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion disabled:cursor-not-allowed disabled:active:translate-y-0',
                      isSelected
                        ? 'border-pavilion bg-successSoft text-pavilion'
                        : 'border-rule bg-paper text-ink hover:border-ink hover:bg-recessed disabled:opacity-50',
                    )}
                  >
                    <span className="telemetry-num font-display text-2xl font-bold leading-none">
                      {isPending ? '...' : b.label}
                    </span>
                    <span className="mt-1 text-[11px] text-inkMuted">{b.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Prediction History */}
      {token && (
        <div>
          <div className="flex items-center justify-between border-b border-rule bg-recessed/60 px-4 py-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
              Your Predictions ({predictions.length})
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadMyPredictions()}
              disabled={loading}
            >
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Refresh
            </Button>
          </div>

          {loading && predictions.length === 0 ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : predictions.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-xs text-inkMuted">
                No predictions submitted yet — pick a bucket for Over {targetOver ?? 1} above.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-rule">
              {[...predictions].reverse().map((p) => {
                const pts = p.result?.points;
                return (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs sm:text-sm"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold text-ink">
                        INN {p.innings} · OVER {p.overNumber}
                      </p>
                      <p className="text-xs text-inkMuted">
                        Picked <strong className="font-mono text-ink">{p.bucket}</strong>
                        {p.result
                          ? ` · Actual ${p.result.actualRuns} (${p.result.actualBucket})`
                          : ''}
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
      )}
    </div>
  );
}

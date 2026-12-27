'use client';

import type { HealthResponse } from '@krikbuzz/shared-types';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertBanner, Badge, Button, Card } from '../../components/ui/primitives';
import { apiClient, ApiError } from '../../lib/api-client';

export function AdminHealthPanel({ token }: { token: string }) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [metricsUnavailable, setMetricsUnavailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const healthRes = await apiClient.getHealth().catch(() => null);
      if (healthRes) setHealth(healthRes);

      try {
        const metricsRes = await apiClient.getMetrics(token);
        setMetrics(metricsRes);
        setMetricsUnavailable(false);
      } catch (mErr: unknown) {
        if (mErr instanceof ApiError && mErr.statusCode === 404) {
          setMetricsUnavailable(true);
        } else {
          setError(mErr instanceof ApiError ? mErr.message : 'Unable to fetch telemetry metrics.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="space-y-4">
      {error && <AlertBanner tone="error" message={error} />}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-ink">
            Infrastructure & Realtime Telemetry
          </h2>
          <p className="text-xs text-inkMuted">
            Verify database/Redis readiness and live WebSocket fanout counters.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()} loading={loading}>
          <RefreshCw strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="border-b border-rule bg-recessed/60 px-4 py-2.5">
            <h3 className="font-display text-base font-bold tracking-tight text-ink">
              Infrastructure Health
            </h3>
          </div>
          {health ? (
            <div className="divide-y divide-rule text-xs">
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="font-medium text-inkMuted">Overall</span>
                <Badge tone={health.status === 'ok' ? 'live' : 'red'}>
                  {health.status.toUpperCase()}
                </Badge>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="font-medium text-inkMuted">PostgreSQL</span>
                <Badge tone={health.services.database === 'up' ? 'live' : 'red'}>
                  {health.services.database.toUpperCase()}
                </Badge>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="font-medium text-inkMuted">Redis</span>
                <Badge tone={health.services.redis === 'up' ? 'live' : 'red'}>
                  {health.services.redis.toUpperCase()}
                </Badge>
              </div>
            </div>
          ) : (
            <p className="p-4 text-xs text-inkMuted">Loading health telemetry...</p>
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-rule bg-recessed/60 px-4 py-2.5">
            <h3 className="font-display text-base font-bold tracking-tight text-ink">
              Realtime Telemetry (/api/metrics)
            </h3>
          </div>
          <div className="p-4">
            {metrics ? (
              <pre className="scrollbar-thin max-h-60 overflow-auto rounded-md border border-rule bg-paper p-3 font-mono text-[11px] leading-relaxed text-ink">
                {JSON.stringify(metrics, null, 2)}
              </pre>
            ) : metricsUnavailable ? (
              <p className="text-xs text-inkMuted">
                Extended `/api/metrics` observability endpoint is unavailable.
              </p>
            ) : (
              <p className="text-xs text-inkMuted">Loading metrics...</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

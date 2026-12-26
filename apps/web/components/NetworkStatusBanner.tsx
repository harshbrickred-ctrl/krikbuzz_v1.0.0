'use client';

import { KeyRound, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { AlertBanner, Button, buttonStyles } from './ui/primitives';

export type WsConnectionStatus =
  | 'HYDRATING'
  | 'CONNECTING'
  | 'REPLAYING'
  | 'LIVE'
  | 'RECONNECTING'
  | 'OFFLINE'
  | 'GUEST'
  | 'AUTH_ERROR';

export function NetworkStatusBanner({
  status,
  isOfflineSnapshot,
  offlineSavedAt,
  onRetry,
}: {
  status: WsConnectionStatus;
  isOfflineSnapshot: boolean;
  offlineSavedAt: string | null;
  onRetry?: () => void;
}) {
  if (status === 'AUTH_ERROR') {
    return (
      <AlertBanner
        tone="warning"
        title="Session expired"
        message="Your authentication token is no longer valid. Sign in again for live WebSocket streaming."
        action={
          <Link
            href="/login"
            className={buttonStyles({ variant: 'primary', size: 'sm' })}
          >
            <KeyRound strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            Sign in
          </Link>
        }
      />
    );
  }

  if (status === 'OFFLINE' || isOfflineSnapshot) {
    const savedLabel = offlineSavedAt
      ? new Date(offlineSavedAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : 'recent session';

    return (
      <AlertBanner
        tone="warning"
        role="status"
        title="Offline mode — showing saved PWA snapshot"
        message={`Showing last saved scorecard from ${savedLabel}. Live ball streaming will resume automatically when back online.`}
        action={
          onRetry ? (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Retry
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (status === 'RECONNECTING') {
    return (
      <AlertBanner
        tone="warning"
        role="status"
        title="Connection interrupted"
        message="Connection lost — reconnecting and syncing missed deliveries..."
        action={
          onRetry ? (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Reconnect now
            </Button>
          ) : undefined
        }
      />
    );
  }

  return null;
}

'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { WsBallEvent, WsServerEvent } from '@krikbuzz/shared-types';
import type { WsConnectionStatus } from '../components/NetworkStatusBanner';
import { apiClient, ApiError, getWsBaseUrl } from '../lib/api-client';
import { readOfflineSnapshot, writeOfflineSnapshot } from '../lib/offline-store';
import {
  buildSnapshotFromStream,
  INITIAL_MATCH_STREAM_STATE,
  matchStreamReducer,
} from './match-stream.reducer';

const BACKOFF_STEPS_MS = [500, 1000, 2000, 4000, 8000, 10000];
const HEARTBEAT_INTERVAL_MS = 25000;
const GUEST_POLL_INTERVAL_MS = 2500;

function computeJitteredBackoff(attempt: number): number {
  const base = BACKOFF_STEPS_MS[Math.min(attempt, BACKOFF_STEPS_MS.length - 1)] ?? 10000;
  const jitter = 0.8 + Math.random() * 0.4; // ±20%
  return Math.round(base * jitter);
}

export function useMatchWebSocket(options: {
  matchId: string;
  token: string | null;
  authLoading: boolean;
  onLiveBall?: (ball: WsBallEvent) => void;
}) {
  const { matchId, token, authLoading, onLiveBall } = options;

  const [state, dispatch] = useReducer(matchStreamReducer, INITIAL_MATCH_STREAM_STATE);
  const [status, setStatus] = useState<WsConnectionStatus>('HYDRATING');
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [offlineSavedAt, setOfflineSavedAt] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const lastProcessedSeqRef = useRef<number>(0);
  const statusRef = useRef<WsConnectionStatus>('HYDRATING');
  const onLiveBallRef = useRef(onLiveBall);
  const reconnectAttemptRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gapHealingRef = useRef(false);
  const creaseRefreshGenRef = useRef(0);
  const hydrateGenRef = useRef(0);
  const hydratedMatchIdRef = useRef(matchId);
  const [reconnectTrigger, setReconnectTrigger] = useState(0);

  onLiveBallRef.current = onLiveBall;
  statusRef.current = status;

  // Keep offline snapshot fresh whenever live state advances
  useEffect(() => {
    lastProcessedSeqRef.current = state.lastProcessedSeq;
    const snap = buildSnapshotFromStream(state);
    if (snap && !isOfflineSnapshot) {
      const saved = writeOfflineSnapshot(matchId, snap);
      setOfflineSavedAt(saved.savedAt);
    }
  }, [matchId, state, isOfflineSnapshot]);

  const backfillCommentaryHistory = useCallback(
    async (generation: number) => {
      try {
        // /state only returns the latest 20 deliveries. The commentary feed needs
        // every persisted ball from seq 1, without moving the live WS cursor backward.
        const res = await apiClient.getBallsSince(matchId, 0);
        if (generation !== hydrateGenRef.current) return;
        if (res.balls.length > 0) {
          dispatch({ type: 'MERGE_BALLS', payload: res.balls });
        }
      } catch {
        // Keep the hydrated recent window; reconnect or retry will backfill later
      }
    },
    [matchId],
  );

  const hydrate = useCallback(async () => {
    const generation = ++hydrateGenRef.current;
    if (hydratedMatchIdRef.current !== matchId) {
      hydratedMatchIdRef.current = matchId;
      lastProcessedSeqRef.current = 0;
    }
    setHydrateError(null);
    setStatus('HYDRATING');
    try {
      const [matchState, leaderboard, chat] = await Promise.all([
        apiClient.getMatchState(matchId),
        apiClient.getLeaderboard(matchId).catch(() => null),
        apiClient.getChatMessages(matchId, 50).catch(() => null),
      ]);
      if (generation !== hydrateGenRef.current) return;

      dispatch({ type: 'HYDRATE_STATE', payload: matchState });
      lastProcessedSeqRef.current = Math.max(lastProcessedSeqRef.current, matchState.lastSeq);
      if (leaderboard) {
        dispatch({
          type: 'SET_LEADERBOARD',
          payload: { entries: leaderboard.entries, updatedAt: leaderboard.updatedAt },
        });
      }
      if (chat) {
        dispatch({ type: 'SET_CHAT', payload: chat.messages });
      }

      const saved = writeOfflineSnapshot(matchId, matchState);
      setOfflineSavedAt(saved.savedAt);
      setIsOfflineSnapshot(false);
      setHydrated(true);

      if (matchState.lastSeq > 0) {
        await backfillCommentaryHistory(generation);
      }
    } catch (err: unknown) {
      if (generation !== hydrateGenRef.current) return;
      const cached = readOfflineSnapshot(matchId);
      if (cached) {
        dispatch({ type: 'HYDRATE_STATE', payload: cached.state });
        lastProcessedSeqRef.current = cached.state.lastSeq;
        setIsOfflineSnapshot(true);
        setOfflineSavedAt(cached.savedAt);
        setStatus('OFFLINE');
        setHydrated(true);
      } else {
        setHydrateError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load match data. Check your connection and try again.',
        );
        setStatus('OFFLINE');
      }
    }
  }, [backfillCommentaryHistory, matchId]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const refreshMatchDetail = useCallback(async () => {
    const generation = ++creaseRefreshGenRef.current;
    try {
      const matchState = await apiClient.getMatchState(matchId);
      if (generation !== creaseRefreshGenRef.current) return;
      dispatch({ type: 'REFRESH_MATCH_DETAIL', payload: matchState.match });
    } catch {
      // Next ball, replay, or reconnect will retry the server crease snapshot
    }
  }, [matchId]);

  const triggerGapHeal = useCallback(async () => {
    if (gapHealingRef.current) return;
    gapHealingRef.current = true;
    try {
      const res = await apiClient.getBallsSince(matchId, lastProcessedSeqRef.current);
      if (res.balls.length > 0) {
        dispatch({ type: 'MERGE_BALLS', payload: res.balls });
      }
      await refreshMatchDetail();
    } catch {
      // Next reconnect will replay from lastProcessedSeq
    } finally {
      gapHealingRef.current = false;
    }
  }, [matchId, refreshMatchDetail]);

  // Native WebSocket lifecycle (authenticated users only; guests poll public REST snapshots)
  useEffect(() => {
    if (!hydrated || authLoading) return;

    if (!token) {
      if (isOfflineSnapshot) {
        setStatus('OFFLINE');
        return;
      }

      let cancelled = false;
      let pollTimer: ReturnType<typeof setInterval> | null = null;

      const pollGuestSnapshot = async () => {
        if (cancelled) return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('OFFLINE');
          return;
        }

        try {
          const [matchState, balls, leaderboard, chat] = await Promise.all([
            apiClient.getMatchState(matchId),
            apiClient.getBallsSince(matchId, lastProcessedSeqRef.current),
            apiClient.getLeaderboard(matchId).catch(() => null),
            apiClient.getChatMessages(matchId, 50).catch(() => null),
          ]);
          if (cancelled) return;

          dispatch({ type: 'HYDRATE_STATE', payload: matchState });
          lastProcessedSeqRef.current = Math.max(lastProcessedSeqRef.current, matchState.lastSeq);
          if (balls.balls.length > 0) {
            dispatch({ type: 'MERGE_BALLS', payload: balls.balls });
            const newestSeq = balls.balls[balls.balls.length - 1]?.seq ?? 0;
            lastProcessedSeqRef.current = Math.max(lastProcessedSeqRef.current, newestSeq);
          }
          if (leaderboard) {
            dispatch({
              type: 'SET_LEADERBOARD',
              payload: { entries: leaderboard.entries, updatedAt: leaderboard.updatedAt },
            });
          }
          if (chat) {
            dispatch({ type: 'SET_CHAT', payload: chat.messages });
          }
          setIsOfflineSnapshot(false);
          setStatus('GUEST');
        } catch {
          // Keep the last successful snapshot; the next poll retries.
        }
      };

      setStatus('GUEST');
      void pollGuestSnapshot();
      pollTimer = setInterval(() => {
        void pollGuestSnapshot();
      }, GUEST_POLL_INTERVAL_MS);

      const handleOnline = () => {
        if (cancelled) return;
        setStatus('GUEST');
        void pollGuestSnapshot();
      };
      const handleOffline = () => {
        if (cancelled) return;
        setStatus('OFFLINE');
      };

      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);

      return () => {
        cancelled = true;
        if (pollTimer) clearInterval(pollTimer);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    let cancelled = false;

    const clearTimers = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (heartbeatTimerRef.current) {
        clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
    };

    const connect = () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('OFFLINE');
        return;
      }

      clearTimers();
      setStatus('CONNECTING');

      const wsUrl = `${getWsBaseUrl()}?matchId=${encodeURIComponent(matchId)}&since=${lastProcessedSeqRef.current}&token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close(1000, 'unmounted');
          return;
        }
        reconnectAttemptRef.current = 0;
        setIsOfflineSnapshot(false);
        setStatus('REPLAYING');

        heartbeatTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, HEARTBEAT_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        let msg: WsServerEvent;
        try {
          msg = JSON.parse(String(event.data)) as WsServerEvent;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'replay_complete':
            setStatus('LIVE');
            void refreshMatchDetail();
            break;
          case 'ball': {
            if (msg.seq <= lastProcessedSeqRef.current) {
              return;
            }
            if (
              statusRef.current === 'LIVE' &&
              msg.seq > lastProcessedSeqRef.current + 1
            ) {
              void triggerGapHeal();
            }
            dispatch({ type: 'APPLY_BALL', payload: msg });
            lastProcessedSeqRef.current = Math.max(lastProcessedSeqRef.current, msg.seq);
            if (statusRef.current === 'LIVE') {
              onLiveBallRef.current?.(msg);
              void refreshMatchDetail();
            }
            break;
          }
          case 'commentary_update':
            dispatch({ type: 'PATCH_COMMENTARY', payload: msg });
            break;
          case 'chat_message':
            dispatch({ type: 'APPEND_CHAT', payload: msg.message });
            break;
          case 'leaderboard_update':
            dispatch({ type: 'APPLY_LEADERBOARD_UPDATE', payload: msg });
            break;
          case 'innings_summary':
            dispatch({ type: 'APPEND_SUMMARY', payload: msg });
            break;
          case 'error':
            if (msg.code === 'UNAUTHORIZED') {
              setStatus('AUTH_ERROR');
            }
            break;
          case 'pong':
            break;
        }
      };

      ws.onclose = (ev) => {
        clearTimers();
        if (cancelled) return;
        if (ev.code === 1000) return;
        if (ev.code === 1008) {
          setStatus('AUTH_ERROR');
          return;
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('OFFLINE');
          return;
        }

        setStatus('RECONNECTING');
        const delay = computeJitteredBackoff(reconnectAttemptRef.current);
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // onclose always fires after onerror and handles backoff reconnect
      };
    };

    const handleOnline = () => {
      if (cancelled) return;
      reconnectAttemptRef.current = 0;
      connect();
    };

    const handleOffline = () => {
      if (cancelled) return;
      setStatus('OFFLINE');
      wsRef.current?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      clearTimers();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (wsRef.current) {
        wsRef.current.close(1000, 'cleanup');
        wsRef.current = null;
      }
    };
  }, [
    hydrated,
    authLoading,
    token,
    matchId,
    isOfflineSnapshot,
    triggerGapHeal,
    refreshMatchDetail,
    reconnectTrigger,
  ]);

  const reconnectNow = useCallback(() => {
    reconnectAttemptRef.current = 0;
    if (isOfflineSnapshot) {
      void hydrate();
    } else {
      setReconnectTrigger((n) => n + 1);
    }
  }, [hydrate, isOfflineSnapshot]);

  return {
    state,
    dispatch,
    status,
    hydrated,
    hydrateError,
    isOfflineSnapshot,
    offlineSavedAt,
    retryHydrate: hydrate,
    reconnectNow,
  };
}

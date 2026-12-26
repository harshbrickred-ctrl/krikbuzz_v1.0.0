'use client';

import { useCallback, useEffect, useState } from 'react';
import type { WsBallEvent } from '@krikbuzz/shared-types';

const STORAGE_KEY = 'krikbuzz_wicket_notifications';

export function useWicketNotification() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const isSupported = typeof window !== 'undefined' && 'Notification' in window;
    setSupported(isSupported);
    if (isSupported) {
      const saved = window.localStorage.getItem(STORAGE_KEY) === 'true';
      setEnabled(saved && Notification.permission === 'granted');
    }
  }, []);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (enabled) {
      setEnabled(false);
      window.localStorage.setItem(STORAGE_KEY, 'false');
      return;
    }

    const permission =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();

    if (permission === 'granted') {
      setEnabled(true);
      window.localStorage.setItem(STORAGE_KEY, 'true');
    }
  }, [supported, enabled]);

  const notifyOnBall = useCallback(
    (ball: WsBallEvent) => {
      if (!supported || !enabled || !ball.wicket) return;
      if (typeof document === 'undefined' || !document.hidden) return;
      const method = ball.wicketType.toLowerCase().replace('_', ' ');
      new Notification(`WICKET! ${ball.strikerName} out (${method})`, {
        body: `${ball.scoreboard.battingTeamCode} ${ball.scoreboard.runs}/${ball.scoreboard.wickets} (${ball.scoreboard.oversDisplay} ov) — Bowler: ${ball.bowlerName}`,
      });
    },
    [supported, enabled],
  );

  return { supported, enabled, toggle, notifyOnBall };
}

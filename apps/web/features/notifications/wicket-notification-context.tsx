'use client';

import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import type { WsBallEvent } from '@krikbuzz/shared-types';
import { useWicketNotification } from '../../hooks/useWicketNotification';

interface WicketNotificationContextValue {
  supported: boolean;
  enabled: boolean;
  toggle: () => Promise<void>;
  notifyOnBall: (ball: WsBallEvent) => void;
}

const WicketNotificationContext = createContext<WicketNotificationContextValue | null>(
  null,
);

export function WicketNotificationProvider({ children }: { children: ReactNode }) {
  const value = useWicketNotification();
  return (
    <WicketNotificationContext.Provider value={value}>
      {children}
    </WicketNotificationContext.Provider>
  );
}

export function useWicketNotificationContext(): WicketNotificationContextValue {
  const ctx = useContext(WicketNotificationContext);
  if (!ctx) {
    throw new Error('useWicketNotificationContext must be used within WicketNotificationProvider');
  }
  return ctx;
}

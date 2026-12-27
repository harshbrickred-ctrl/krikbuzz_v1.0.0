'use client';

import { Home, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { AlertBanner, Button, buttonStyles, Card } from '../components/ui/primitives';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-8 sm:py-12">
      <Card className="space-y-4 p-4 shadow-sm sm:p-6">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-dangerInk">
          Application Error
        </span>
        <h1 className="text-xl font-bold tracking-tight text-ink">
          Something went wrong rendering this screen
        </h1>
        <AlertBanner
          tone="error"
          message={error.message || 'An unexpected client error occurred. Please try again.'}
        />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={reset}>
            <RefreshCw strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
            Try again
          </Button>
          <Link href="/" className={buttonStyles({ variant: 'secondary' })}>
            <Home strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
            Back to Matches
          </Link>
        </div>
      </Card>
    </div>
  );
}

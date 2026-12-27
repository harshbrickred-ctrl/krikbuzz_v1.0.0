'use client';

import { ArrowRight, Home } from 'lucide-react';
import Link from 'next/link';
import { BrandMark } from '../components/ui/illustrations';
import { buttonStyles, Card } from '../components/ui/primitives';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-8 sm:py-14">
      <Card className="p-5 text-center shadow-sm sm:p-8">
        <div className="mx-auto flex h-10 w-10 items-center justify-center">
          <BrandMark className="h-9 w-9" />
        </div>
        <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-pavilion">
          404 · Not Found
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
          This match or page could not be found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-inkMuted">
          The route you requested does not exist or the match slug is unavailable.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link href="/" className={buttonStyles({ variant: 'primary' })}>
            <Home strokeWidth={1.75} className="h-4 w-4" aria-hidden="true" />
            Match Home
          </Link>
          <Link href="/matches/demo" className={buttonStyles({ variant: 'secondary' })}>
            <span>Open Demo Live</span>
            <ArrowRight strokeWidth={1.5} className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </Card>
    </div>
  );
}

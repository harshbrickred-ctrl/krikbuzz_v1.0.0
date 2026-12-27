'use client';

import { cn } from './primitives';

/** Minimal geometric cricket seam & pitch emblem */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect
        x="1"
        y="1"
        width="26"
        height="26"
        rx="4"
        fill="rgb(var(--kb-action))"
      />
      {/* Cricket ball perimeter */}
      <circle cx="14" cy="14" r="8" stroke="rgb(var(--kb-on-accent))" strokeWidth="1.5" />
      {/* Stitched seam diagonal */}
      <path
        d="M8.6 10.6C11.4 11.8 14.2 14.6 15.4 17.4"
        stroke="rgb(var(--kb-on-accent))"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeDasharray="1.8 2"
      />
      <path
        d="M11 8.8C13.8 10 16.6 12.8 17.8 15.6"
        stroke="rgb(var(--kb-on-accent))"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeDasharray="1.8 2"
      />
    </svg>
  );
}

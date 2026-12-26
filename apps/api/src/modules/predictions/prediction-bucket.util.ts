import { PredictionBucket } from '@prisma/client';
import type { PredictionBucketValue } from '@krikbuzz/shared-types';

export function toPrismaBucket(bucket: PredictionBucketValue): PredictionBucket {
  switch (bucket) {
    case '0-5':
      return PredictionBucket.LOW_0_5;
    case '6-10':
      return PredictionBucket.MID_6_10;
    case '11+':
      return PredictionBucket.HIGH_11_PLUS;
  }
}

export function fromPrismaBucket(bucket: PredictionBucket): PredictionBucketValue {
  switch (bucket) {
    case PredictionBucket.LOW_0_5:
      return '0-5';
    case PredictionBucket.MID_6_10:
      return '6-10';
    case PredictionBucket.HIGH_11_PLUS:
      return '11+';
  }
}

export function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

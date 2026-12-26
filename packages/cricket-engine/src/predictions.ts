import { type PredictionBucket, T20_CONSTANTS } from './types';

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function getRunsBucket(actualRuns: number): PredictionBucket {
  if (actualRuns <= 5) {
    return '0-5';
  }
  if (actualRuns <= 10) {
    return '6-10';
  }
  return '11+';
}

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actualRuns: number,
): {
  actualBucket: PredictionBucket;
  points: 0 | 3 | 10;
} {
  const actualBucket = getRunsBucket(actualRuns);
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);

  if (diff === 0) {
    return { actualBucket, points: 10 };
  }
  if (diff === 1) {
    return { actualBucket, points: 3 };
  }
  return { actualBucket, points: 0 };
}

export function isPredictionOpenForOver(params: {
  targetInnings: number;
  targetOver: number;
  currentInnings: number;
  recordedDeliveriesInTargetOver: number;
  inningsCompleted: boolean;
  maxOversPerInnings?: number;
}): boolean {
  const maxOvers = params.maxOversPerInnings ?? T20_CONSTANTS.maxOversPerInnings;
  if (params.inningsCompleted) {
    return false;
  }
  if (params.targetInnings !== params.currentInnings) {
    return false;
  }
  if (
    !Number.isInteger(params.targetOver) ||
    params.targetOver < 1 ||
    params.targetOver > maxOvers
  ) {
    return false;
  }
  return params.recordedDeliveriesInTargetOver === 0;
}

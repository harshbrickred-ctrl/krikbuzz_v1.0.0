import { describe, expect, it } from 'vitest';
import {
  calculatePredictionPoints,
  getRunsBucket,
  isPredictionOpenForOver,
  type PredictionBucket,
} from '../index';

describe('Prediction bucket & scoring matrix', () => {
  it('maps boundary runs accurately', () => {
    expect(getRunsBucket(0)).toBe('0-5');
    expect(getRunsBucket(5)).toBe('0-5');
    expect(getRunsBucket(6)).toBe('6-10');
    expect(getRunsBucket(10)).toBe('6-10');
    expect(getRunsBucket(11)).toBe('11+');
    expect(getRunsBucket(36)).toBe('11+');
  });

  it.each<[PredictionBucket, number, PredictionBucket, 0 | 3 | 10]>([
    ['0-5', 4, '0-5', 10],
    ['0-5', 8, '6-10', 3],
    ['0-5', 14, '11+', 0],
    ['6-10', 2, '0-5', 3],
    ['6-10', 10, '6-10', 10],
    ['6-10', 11, '11+', 3],
    ['11+', 5, '0-5', 0],
    ['11+', 6, '6-10', 3],
    ['11+', 18, '11+', 10],
  ])('predicted=%s actualRuns=%i -> bucket=%s points=%i', (predicted, runs, bucket, points) => {
    expect(calculatePredictionPoints(predicted, runs)).toEqual({
      actualBucket: bucket,
      points,
    });
  });

  it('enforces over lock and innings boundaries', () => {
    expect(
      isPredictionOpenForOver({
        targetInnings: 1,
        targetOver: 11,
        currentInnings: 1,
        recordedDeliveriesInTargetOver: 0,
        inningsCompleted: false,
      }),
    ).toBe(true);

    expect(
      isPredictionOpenForOver({
        targetInnings: 1,
        targetOver: 11,
        currentInnings: 1,
        recordedDeliveriesInTargetOver: 1,
        inningsCompleted: false,
      }),
    ).toBe(false);

    expect(
      isPredictionOpenForOver({
        targetInnings: 1,
        targetOver: 21,
        currentInnings: 1,
        recordedDeliveriesInTargetOver: 0,
        inningsCompleted: false,
      }),
    ).toBe(false);

    expect(
      isPredictionOpenForOver({
        targetInnings: 1,
        targetOver: 5,
        currentInnings: 2,
        recordedDeliveriesInTargetOver: 0,
        inningsCompleted: false,
      }),
    ).toBe(false);
  });
});

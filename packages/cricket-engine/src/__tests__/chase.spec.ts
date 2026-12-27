import { describe, expect, it } from 'vitest';
import {
  calculateRemainingBalls,
  calculateRemainingRuns,
  calculateRequiredRunRate,
} from '../index';

describe('chase helpers', () => {
  it('returns null required run rate when no target is set', () => {
    expect(calculateRequiredRunRate(null, 80, 60)).toBeNull();
    expect(calculateRequiredRunRate(undefined, 80, 60)).toBeNull();
    expect(calculateRequiredRunRate(0, 80, 60)).toBeNull();
  });

  it('computes required run rate from remaining runs and balls', () => {
    expect(calculateRemainingRuns(161, 80)).toBe(81);
    expect(calculateRemainingBalls(60)).toBe(60);
    expect(calculateRequiredRunRate(161, 80, 60)).toBe(8.1);
  });

  it('computes required run rate at the start of a chase with 0 legal balls', () => {
    expect(calculateRemainingBalls(0)).toBe(120);
    expect(calculateRequiredRunRate(161, 0, 0)).toBe(8.05);
  });

  it('returns 0 when the chase is complete', () => {
    expect(calculateRemainingRuns(161, 161)).toBe(0);
    expect(calculateRequiredRunRate(161, 161, 110)).toBe(0);
    expect(calculateRequiredRunRate(161, 170, 118)).toBe(0);
  });

  it('returns remaining runs when no balls remain and the target is unmet', () => {
    expect(calculateRemainingBalls(120)).toBe(0);
    expect(calculateRequiredRunRate(161, 150, 120)).toBe(11);
  });
});

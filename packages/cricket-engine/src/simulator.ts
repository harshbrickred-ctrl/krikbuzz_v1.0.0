import type { BallEventInput, InningsState, WicketType } from './types';

export type RandomGenerator = () => number;

/**
 * Mulberry32 deterministic PRNG for reproducible tests when a seed is supplied.
 */
export function createPrng(seed: number): RandomGenerator {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWicketType(r: number): WicketType {
  if (r < 0.55) return 'CAUGHT';
  if (r < 0.77) return 'BOWLED';
  if (r < 0.90) return 'LBW';
  if (r < 0.97) return 'RUN_OUT';
  return 'STUMPED';
}

/**
 * Generates a realistic T20 delivery following docs/03-cricket-domain.md Section 7:
 * Dot 31%, Single 32%, Two 8%, Three 1%, Four 11%, Six 5%,
 * Wide 4%, No-ball 1.5%, Bye/Leg-bye 1.5%, Wicket 5%.
 */
export function generateSimulatedDelivery(
  state: InningsState,
  rng: RandomGenerator = Math.random,
): BallEventInput {
  const roll = rng();

  const base = {
    innings: state.inningsNumber,
    strikerId: state.strikerId,
    nonStrikerId: state.nonStrikerId,
    bowlerId: state.currentBowlerId,
    dismissedPlayerId: null as string | null,
  };

  if (roll < 0.31) {
    return { ...base, batterRuns: 0, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.63) {
    return { ...base, batterRuns: 1, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.71) {
    return { ...base, batterRuns: 2, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.72) {
    return { ...base, batterRuns: 3, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.83) {
    return { ...base, batterRuns: 4, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.88) {
    return { ...base, batterRuns: 6, extras: 0, extraType: 'NONE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.92) {
    return { ...base, batterRuns: 0, extras: 1, extraType: 'WIDE', isWicket: false, wicketType: 'NONE' };
  }
  if (roll < 0.935) {
    const nbRoll = rng();
    const batterRuns = nbRoll < 0.4 ? 0 : nbRoll < 0.7 ? 1 : nbRoll < 0.9 ? 4 : 6;
    return {
      ...base,
      batterRuns,
      extras: 1,
      extraType: 'NO_BALL',
      isWicket: false,
      wicketType: 'NONE',
    };
  }
  if (roll < 0.95) {
    const isBye = rng() < 0.5;
    const extras = rng() < 0.8 ? 1 : 2;
    return {
      ...base,
      batterRuns: 0,
      extras,
      extraType: isBye ? 'BYE' : 'LEG_BYE',
      isWicket: false,
      wicketType: 'NONE',
    };
  }

  const wicketType = pickWicketType(rng());
  return {
    ...base,
    batterRuns: 0,
    extras: 0,
    extraType: 'NONE',
    isWicket: true,
    wicketType,
    dismissedPlayerId: state.strikerId,
  };
}

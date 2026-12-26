import { describe, expect, it } from 'vitest';
import { CRICKET_ENGINE_VERSION } from '../index';

describe('cricket-engine version', () => {
  it('exports package version', () => {
    expect(CRICKET_ENGINE_VERSION).toBe('0.2.0');
  });
});

import { describe, expect, it } from 'vitest';
import { type QualityReading, qualityFlag } from './quality-flag.js';

const reading = (overrides: Partial<QualityReading> = {}): QualityReading => ({
  userId: 'ustad',
  rttMs: 80,
  jitterMs: 5,
  packetLossBp: 20,
  quality: 'excellent',
  audioOnly: false,
  ...overrides,
});

describe('qualityFlag', () => {
  it('is UNKNOWN without recent samples', () => {
    expect(qualityFlag([])).toBe('UNKNOWN');
  });

  it('is GOOD on a clean line', () => {
    expect(qualityFlag([reading(), reading({ userId: 'learner' })])).toBe('GOOD');
  });

  it('lets the worst participant decide', () => {
    expect(qualityFlag([reading(), reading({ userId: 'learner', packetLossBp: 800 })])).toBe(
      'POOR',
    );
  });

  it('flags moderate loss, latency or audio-only as FAIR', () => {
    expect(qualityFlag([reading({ packetLossBp: 250 })])).toBe('FAIR');
    expect(qualityFlag([reading({ rttMs: 300 })])).toBe('FAIR');
    expect(qualityFlag([reading({ audioOnly: true })])).toBe('FAIR');
  });

  it('averages the window, so one bad sample is FAIR, mostly bad is POOR', () => {
    expect(qualityFlag([reading({ quality: 'poor' }), reading(), reading()])).toBe('FAIR');
    expect(
      qualityFlag([reading({ quality: 'lost' }), reading({ quality: 'poor' }), reading()]),
    ).toBe('POOR');
  });

  it('ignores missing metrics', () => {
    expect(
      qualityFlag([reading({ rttMs: null, jitterMs: null, packetLossBp: null, quality: null })]),
    ).toBe('GOOD');
  });
});

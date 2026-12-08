import { describe, expect, it } from 'vitest';
import { joinMetrics } from './reports.queries.js';

describe('joinMetrics', () => {
  it('reports zeros and nulls when nobody joined', () => {
    expect(joinMetrics(undefined)).toEqual({
      attempts: 0,
      failures: 0,
      failureRateBp: null,
      p50JoinMs: null,
      p95JoinMs: null,
      relayShareBp: null,
      tcpShareBp: null,
      weakNetworkShareBp: null,
    });
  });

  it('takes path shares over connected joins and the failure rate over all attempts', () => {
    const report = joinMetrics({
      attempts: 10n,
      failures: 2n,
      p50_ms: 1840.4,
      p95_ms: 5210.6,
      relayed: 2n,
      tcp: 1n,
      weak_network: 3n,
    });
    expect(report.attempts).toBe(10);
    expect(report.failureRateBp).toBe(2000);
    expect(report.p50JoinMs).toBe(1840);
    expect(report.p95JoinMs).toBe(5211);
    // 2 of the 8 connected joins went through TURN; 1 of 8 over TCP.
    expect(report.relayShareBp).toBe(2500);
    expect(report.tcpShareBp).toBe(1250);
    expect(report.weakNetworkShareBp).toBe(3000);
  });
});

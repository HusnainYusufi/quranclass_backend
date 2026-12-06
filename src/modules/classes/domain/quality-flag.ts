/**
 * A coarse call-quality flag for the live board (PRD §11, ARCHITECTURE §5.7),
 * from the samples each participant's classroom reported recently.
 */
export type QualityFlag = 'GOOD' | 'FAIR' | 'POOR' | 'UNKNOWN';

export interface QualityReading {
  readonly userId: string;
  readonly rttMs: number | null;
  readonly jitterMs: number | null;
  /** Packet loss in basis points: 250 = 2.5%. */
  readonly packetLossBp: number | null;
  /** The client's own label: excellent, good, poor or lost. */
  readonly quality: string | null;
  readonly audioOnly: boolean;
}

/** Thresholds for one participant's averages over the recent window. */
export const QUALITY_THRESHOLDS = {
  poor: { packetLossBp: 500, rttMs: 400, jitterMs: 50 },
  fair: { packetLossBp: 200, rttMs: 250, jitterMs: 30 },
} as const;

const RANK: Record<QualityFlag, number> = { UNKNOWN: 0, GOOD: 1, FAIR: 2, POOR: 3 };

/**
 * The worst participant decides the flag: one learner on a bad line makes the
 * class POOR. UNKNOWN when nobody reported in the window.
 */
export function qualityFlag(readings: readonly QualityReading[]): QualityFlag {
  const byUser = new Map<string, QualityReading[]>();
  for (const reading of readings) {
    byUser.set(reading.userId, [...(byUser.get(reading.userId) ?? []), reading]);
  }
  let worst: QualityFlag = 'UNKNOWN';
  for (const rows of byUser.values()) {
    const flag = participantFlag(rows);
    if (RANK[flag] > RANK[worst]) {
      worst = flag;
    }
  }
  return worst;
}

function participantFlag(rows: readonly QualityReading[]): QualityFlag {
  if (rows.length === 0) {
    return 'UNKNOWN';
  }
  const loss = average(rows.map((row) => row.packetLossBp));
  const rtt = average(rows.map((row) => row.rttMs));
  const jitter = average(rows.map((row) => row.jitterMs));
  const labels = rows.map((row) => row.quality?.toLowerCase() ?? null);
  // Most of the window labelled poor or lost by the client counts as poor.
  const badLabels = labels.filter((label) => label === 'poor' || label === 'lost').length;
  const { poor, fair } = QUALITY_THRESHOLDS;
  if (
    badLabels * 2 > rows.length ||
    exceeds(loss, poor.packetLossBp) ||
    exceeds(rtt, poor.rttMs) ||
    exceeds(jitter, poor.jitterMs)
  ) {
    return 'POOR';
  }
  if (
    badLabels > 0 ||
    rows.some((row) => row.audioOnly) ||
    exceeds(loss, fair.packetLossBp) ||
    exceeds(rtt, fair.rttMs) ||
    exceeds(jitter, fair.jitterMs)
  ) {
    return 'FAIR';
  }
  return 'GOOD';
}

function average(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
}

const exceeds = (value: number | null, limit: number): boolean => value !== null && value >= limit;

import type { AyahRange } from './quran.js';

/**
 * Merges overlapping and adjacent ranges per surah, so an ayah studied twice
 * counts once (AC-23). Output is sorted by surah, then first ayah.
 */
export function mergeRanges(ranges: readonly AyahRange[]): AyahRange[] {
  const sorted = [...ranges].sort((a, b) => a.surah - b.surah || a.fromAyah - b.fromAyah);
  const merged: AyahRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && last.surah === range.surah && range.fromAyah <= last.toAyah + 1) {
      merged[merged.length - 1] = { ...last, toAyah: Math.max(last.toAyah, range.toAyah) };
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** Ayahs covered by already-merged ranges. */
export function countAyahs(merged: readonly AyahRange[]): number {
  return merged.reduce((sum, range) => sum + range.toAyah - range.fromAyah + 1, 0);
}

/** Prefer the local Elo band, then expand upward faster than downward.
 * Random sampling without replacement keeps all players in each band eligible.
 */
export function selectFaceitCandidates<T extends { elo: number }>(
  candidates: T[],
  targetElo: number,
  needed: number,
  random: () => number = Math.random,
): T[] {
  const bands = new Map<number, T[]>();
  for (const candidate of candidates) {
    const gap = candidate.elo - targetElo;
    // Both sides within 250 are preferred. Beyond that, a 100 Elo
    // downward expansion costs as much as a 200 Elo upward expansion.
    const band = Math.max(0, Math.ceil((Math.abs(gap) - 250) / (gap < 0 ? 100 : 200)));
    const bucket = bands.get(band) ?? [];
    bucket.push(candidate);
    bands.set(band, bucket);
  }

  const selected: T[] = [];
  for (const band of [...bands.keys()].sort((a, b) => a - b)) {
    const remaining = [...bands.get(band)!];
    while (remaining.length && selected.length < needed) {
      // Nearby players get more chances; equally distant higher-rated
      // players get a modest preference, without making picks deterministic.
      const weights = remaining.map(({ elo }) =>
        Math.exp(-Math.abs(elo - targetElo) / 250) * (elo >= targetElo ? 1.5 : 1),
      );
      // Normalize to avoid underflow for extreme fallback Elo gaps.
      const maxWeight = Math.max(...weights);
      const normalized = weights.map((weight) => maxWeight > 0 ? weight / maxWeight : 1);
      let draw = random() * normalized.reduce((sum, weight) => sum + weight, 0);
      let index = 0;
      while (index < remaining.length - 1 && (draw -= normalized[index]) >= 0) index++;
      selected.push(remaining.splice(index, 1)[0]);
    }
    if (selected.length >= needed) break;
  }
  return selected;
}

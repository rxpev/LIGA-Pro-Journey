type HistoryStint = {
  id: number;
  teamId: number | null;
  isTrial: boolean;
  startedAt: Date;
  endedAt: Date | null;
};

/** Project overlapping parent contracts into spells before and after each trial.
 * These are display rows only: the parent contract itself remains continuous.
 */
export function careerHistoryTimeline<T extends HistoryStint>(stints: T[]): T[] {
  let nextId = Math.max(0, ...stints.map((stint) => stint.id)) + 1;
  const trials = stints.filter((stint) => stint.isTrial).sort(
    (a, b) => +new Date(a.startedAt) - +new Date(b.startedAt) || a.id - b.id,
  );
  const rows = stints.flatMap((stint): T[] => {
    if (stint.isTrial || stint.teamId == null) return [stint];
    let start = +new Date(stint.startedAt);
    const end = stint.endedAt ? +new Date(stint.endedAt) : Infinity;
    const segments: T[] = [];
    const append = (from: number, to: number) => {
      segments.push({
        ...stint,
        // Continuations need unique, stable keys within this projected timeline.
        id: segments.length ? nextId++ : stint.id,
        startedAt: new Date(from),
        endedAt: Number.isFinite(to) ? new Date(to) : null,
      });
    };
    for (const trial of trials) {
      const trialStart = +new Date(trial.startedAt);
      const trialEnd = trial.endedAt ? +new Date(trial.endedAt) : Infinity;
      if (trial.teamId === stint.teamId || trialStart >= end || trialEnd <= start) continue;
      if (start <= trialStart) append(start, trialStart);
      start = Math.max(start, trialEnd);
      if (start >= end) break;
    }
    if (start < end) append(start, end);
    return segments;
  });
  return rows.sort((a, b) => +new Date(a.startedAt) - +new Date(b.startedAt) || a.id - b.id);
}

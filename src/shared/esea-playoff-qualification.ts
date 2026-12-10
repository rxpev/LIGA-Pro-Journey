import { Constants } from '@liga/shared';

export const ESEA_PLAYOFF_TIER_TO_REGULAR_TIER: Partial<
  Record<Constants.TierSlug, Constants.TierSlug>
> = {
  [Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS]: Constants.TierSlug.LEAGUE_OPEN,
  [Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS]: Constants.TierSlug.LEAGUE_INTERMEDIATE,
  [Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS]: Constants.TierSlug.LEAGUE_MAIN,
  [Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS]: Constants.TierSlug.LEAGUE_ADVANCED,
};

export const ESEA_REGULAR_TIER_TO_PLAYOFF_TIER: Partial<
  Record<Constants.TierSlug, Constants.TierSlug>
> = {
  [Constants.TierSlug.LEAGUE_OPEN]: Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  [Constants.TierSlug.LEAGUE_INTERMEDIATE]: Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  [Constants.TierSlug.LEAGUE_MAIN]: Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  [Constants.TierSlug.LEAGUE_ADVANCED]: Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
};

export interface EseaPlayoffStanding {
  teamId: number;
  group: number;
  groupPosition: number;
}

/**
 * Selects an ESEA playoff field from GroupStage results, which must be in the
 * order returned by GroupStage.results(). That order ranks group placements
 * first, then points, round difference, and seed to break cross-group ties.
 *
 * When the bracket divides evenly between groups, qualification is per-group.
 * Otherwise, the field is selected from the overall ordered standings so the
 * remaining places go to the strongest finishers across groups.
 */
export function selectEseaPlayoffQualifiers<T extends EseaPlayoffStanding>(
  standings: readonly T[],
  playoffSize: number,
): T[] {
  if (!standings.length || playoffSize <= 0) return [];

  const groups = [...new Set(standings.map((standing) => standing.group))].sort((a, b) => a - b);
  if (!groups.length) return [];

  const ordered = [...standings];
  if (playoffSize % groups.length !== 0) {
    return ordered.slice(0, playoffSize);
  }

  const placesPerGroup = playoffSize / groups.length;
  const selectedIds = new Set<number>();
  for (const group of groups) {
    ordered
      .filter((standing) => standing.group === group)
      .slice(0, placesPerGroup)
      .forEach((standing) => selectedIds.add(standing.teamId));
  }

  return ordered.filter((standing) => selectedIds.has(standing.teamId));
}

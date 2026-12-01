import { Constants } from '@liga/shared';

const regions: Record<string, string> = {
  [Constants.FederationSlug.ESPORTS_ASIA]: 'Asia',
  [Constants.FederationSlug.ESPORTS_AMERICAS]: 'Americas',
  [Constants.FederationSlug.ESPORTS_EUROPA]: 'Europe',
  [Constants.FederationSlug.ESPORTS_OCE]: 'Oceania',
};

const circuits: Record<string, string> = {
  [Constants.TierSlug.LEAGUE_ADVANCED]: 'ESEA Advanced',
  [Constants.TierSlug.LEAGUE_MAIN]: 'ESEA Main',
  [Constants.TierSlug.LEAGUE_INTERMEDIATE]: 'ESEA Intermediate',
  [Constants.TierSlug.LEAGUE_OPEN]: 'ESEA Open',
  [Constants.TierSlug.CCT_SERIES]: 'CCT',
  [Constants.TierSlug.CCT_OCE_SERIES]: 'CCT',
  [Constants.TierSlug.CCT_OCE_PLAYOFFS]: 'CCT',
  [Constants.TierSlug.ESL_CHALLENGER]: 'ESL Challenger',
  [Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS]: 'ESL Challenger',
  [Constants.TierSlug.ESEA_CASH_CUP]: 'ESEA Cash Cup',
};

export const REGIONAL_FIELD_MIN_MAPS = 8;

type Stage = {
  playerId: number;
  federationSlug: string;
  primaryTierSlug: string;
  maps: number;
  ratingSum: number;
  firstDate: Date | null;
  latestDate: Date | null;
};

export type RegionalSeason = {
  circuit: string;
  maps: number;
  rating: number;
  betterRated: number;
  fieldSize: number;
  firstDate: Date | null;
  latestDate: Date | null;
};

// Compare the entire division, including players who never qualified for the
// annual list. A group's maps and its playoffs belong to the same circuit.
export function getRegionalSeasons(stages: Iterable<Stage>) {
  const fields = new Map<string, Map<number, RegionalSeason>>();
  for (const stage of stages) {
    const region = regions[stage.federationSlug];
    const league =
      circuits[stage.primaryTierSlug] || circuits[stage.primaryTierSlug.replace(/:playoffs$/, '')];
    if (!region || !league || stage.maps <= 0 || !Number.isFinite(stage.ratingSum)) continue;
    const circuit = league + ' ' + region;
    const field = fields.get(circuit) || new Map<number, RegionalSeason>();
    const season = field.get(stage.playerId) || {
      circuit,
      maps: 0,
      rating: 0,
      fieldSize: 0,
      betterRated: 0,
      firstDate: stage.firstDate,
      latestDate: stage.latestDate,
    };
    season.rating = (season.rating * season.maps + stage.ratingSum) / (season.maps + stage.maps);
    season.maps += stage.maps;
    if (stage.firstDate && season.firstDate && stage.firstDate < season.firstDate)
      season.firstDate = stage.firstDate;
    if (stage.latestDate && season.latestDate && stage.latestDate > season.latestDate)
      season.latestDate = stage.latestDate;
    if (!stage.firstDate) season.firstDate = null;
    if (!stage.latestDate) season.latestDate = null;
    field.set(stage.playerId, season);
    fields.set(circuit, field);
  }

  const byPlayer = new Map<number, RegionalSeason>();
  for (const field of fields.values()) {
    const regulars = [...field]
      .filter(([, p]) => p.maps >= REGIONAL_FIELD_MIN_MAPS)
      .sort(([, a], [, b]) => b.rating - a.rating);
    let betterRated = 0;
    regulars.forEach(([playerId, season], i) => {
      // Ratings tied at the displayed precision share the same standing.
      if (i && regulars[i - 1][1].rating.toFixed(2) !== season.rating.toFixed(2)) betterRated = i;
      season.betterRated = betterRated;
      season.fieldSize = regulars.length;
      const current = byPlayer.get(playerId);
      if (
        !current ||
        season.maps > current.maps ||
        (season.maps === current.maps && season.circuit < current.circuit)
      )
        byPlayer.set(playerId, season);
    });
  }
  return byPlayer;
}

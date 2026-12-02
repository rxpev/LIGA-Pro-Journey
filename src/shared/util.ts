/**
 * Shared utility functions between main and renderer process.
 *
 * It is important to be careful with not importing any packages
 * specific to either platform as it may cause build failures.
 *
 * @module
 */
import type { Prisma } from '@prisma/client';
import { differenceBy, merge, set } from 'lodash';
import * as Constants from './constants';

/**
 * Converts inline Markdown links to their visible labels for UI fields that
 * deliberately render plain text, such as news summaries.
 */
export function stripMarkdownLinks(value?: string | null) {
  return value?.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') || '';
}

/**
 * Converts a terminal stage standing into the placement range used by the
 * combined event standings. Group-stage competitions persist a position inside
 * the group, while the competition overview presents the position across every
 * group and the linked playoffs.
 */
export function getCombinedEventPlacementRange(params: {
  tierSlug: Constants.TierSlug;
  groupPosition?: number | null;
  wins?: number | null;
  losses?: number | null;
}): [number, number] | null {
  const { groupPosition, losses, tierSlug, wins } = params;

  if (tierSlug === Constants.TierSlug.CCT_SERIES && losses === 3) {
    if (wins === 2) return [9, 11];
    if (wins === 1) return [12, 14];
    if (wins === 0) return [15, 16];
  }

  if ([Constants.TierSlug.CCT_OCE_SERIES, Constants.TierSlug.ESL_CHALLENGER].includes(tierSlug)) {
    if (groupPosition === 3) return [5, 6];
    if (groupPosition === 4) return [7, 8];
  }

  if (tierSlug === Constants.TierSlug.LEAGUE_PRO) {
    if (groupPosition === 3) return [17, 24];
    if (groupPosition === 4) return [25, 32];
  }

  return null;
}

/**
 * Computes a compact HLTV-style player rating from scoreboard stats.
 *
 * Assists count as a small kill impact, strong positive games are compressed
 * logarithmically, and a neutral K/D sits slightly below 1.00.
 *
 * @param kills    Number of kills.
 * @param deaths   Number of deaths.
 * @param assists  Number of assists.
 * @function
 */
export function getPlayerRating(kills: number, deaths: number, assists = 0) {
  const baseline = 0.97;
  const effectiveKills = kills + assists * 0.2;
  const ratio = (effectiveKills + 1) / (deaths + 1);
  const plusMinus = effectiveKills - deaths;

  const ratioScore = ratio >= 1 ? baseline + Math.log(ratio) * 0.65 : baseline + (ratio - 1) * 0.75;
  const impactScore = Math.sign(plusMinus) * Math.sqrt(Math.abs(plusMinus)) * 0.045;

  return ratioScore + impactScore;
}

/**
 * Builds team query from provided filters.
 *
 * @param federationId    Limit search to a specific federation.
 * @param countryId       Limit search to a specific country.
 * @param tier            Limit search to a specific tier.
 * @function
 */
export function buildTeamQuery(
  federationId?: number,
  countryId?: number,
  tier?: number,
): Prisma.TeamFindManyArgs {
  return {
    where: {
      ...(Number.isInteger(tier) ? { tier } : {}),
      country: {
        ...(countryId ? { id: countryId } : {}),
        ...(federationId
          ? {
              continent: {
                federationId,
              },
            }
          : {}),
      },
    },
  };
}

/**
 * Returns the replacement map for the selected
 * game variant, if one is found.
 *
 * Can optionally return the map in URI format which
 * can be used when passing to image components.
 *
 * @param map         The map to parse.
 * @param game        The selected game variant.
 * @param uri         Use uri format.
 * @function
 */
export function convertMapPool(map: string, game: Constants.Game, uri = false) {
  // setup uri fragments
  const protocol = 'resources://maps/';
  const extension = (() => {
    switch (game) {
      default:
        return '.png';
    }
  })();

  // find a replacement if any
  const replacement = Constants.MapPoolReplacements[game]?.[map] || map;
  return uri ? protocol + replacement + extension : replacement;
}

/**
 * @param result The result enum.
 * @function
 */
export function getResultTextColor(result: number) {
  return ['text-success', 'text-muted', 'text-error'][result];
}

/**
 * @param path The sorting property.
 * @param value The sorting value.
 * @function
 */
export function parseSortingDirection(path: string, value: unknown) {
  let direction: string | null;

  switch (value) {
    case 'asc':
      direction = 'desc';
      break;
    case 'desc':
      return null;
    default:
      direction = 'asc';
  }

  return set({}, path, direction);
}

/**
 * Implementation of sleep with promises.
 *
 * @function
 * @param ms Time in milliseconds to sleep for.
 */
export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Displays a whole number unless the
 * decimals are greater than 1.
 *
 * @param value The value.
 * @constant
 */
export function toOptionalDecimal(value: number) {
  return value.toFixed(3).replace(/[.,]000$/, '');
}

/**
 * Returns the ordinal suffix of the provided number.
 *
 * @param num The number to append the ordinal suffix to.
 * @function
 */
export function toOrdinalSuffix(num: string | number) {
  const int = parseInt(num as string);
  const digits = [int % 10, int % 100];
  const ordinals = ['st', 'nd', 'rd', 'th'];
  const oPattern = [1, 2, 3, 4];
  const tPattern = [11, 12, 13, 14, 15, 16, 17, 18, 19];
  return oPattern.includes(digits[0]) && !tPattern.includes(digits[1])
    ? int + ordinals[digits[0] - 1]
    : int + ordinals[3];
}

/**
 * Leverages `Intl.NumberFormat` to format numbers to currency.
 *
 * @param value The number to format.
 * @param opts  Number format options.
 * @function
 */
export function formatCurrency(value: number | string, opts?: Intl.NumberFormatOptions) {
  const maximumFractionDigits = opts?.maximumFractionDigits ?? 2;

  // setup base options
  const options: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits,
    ...opts,
  };

  // convert string to number
  const num = typeof value === 'string' ? Number(value) : value;
  const roundedNum = Number(num.toFixed(maximumFractionDigits));

  // only show decimals if necessary
  const formatter =
    roundedNum % 1 === 0
      ? new Intl.NumberFormat('en-US', {
          ...options,
          minimumFractionDigits: 0,
        })
      : new Intl.NumberFormat('en-US', options);

  // format the number
  return formatter.format(roundedNum);
}

/**
 * Returns the proper round description depending
 * on the number of matches left. For example:
 *
 * - RO16, Quarterfinals, Semifinals, Final
 * - Round xx
 *
 * @param round The current round number.
 * @param total The total number of matches in the current round.
 * @function
 */
export function parseCupRound(round: number, total: number) {
  switch (total) {
    case 16:
      return Constants.BracketRoundName.RO32;
    case 8:
      return Constants.BracketRoundName.RO16;
    case 4:
      return Constants.BracketRoundName.QF;
    case 2:
      return Constants.BracketRoundName.SF;
    case 1:
      return Constants.BracketRoundName.GF;
    default:
      return `Round ${round}`;
  }
}

/**
 * Similar to `parseCupRound` but returns the proper
 * round description based off of the _total_ number
 * of rounds in the entire tournament.
 *
 * @param round The current round number.
 * @param total The total number of rounds.
 * @function
 */
export function parseCupRounds(round: number, total: number) {
  switch (total - round) {
    case 4:
      return Constants.BracketRoundName.RO32;
    case 3:
      return Constants.BracketRoundName.RO16;
    case 2:
      return Constants.BracketRoundName.QF;
    case 1:
      return Constants.BracketRoundName.SF;
    case 0:
      return Constants.BracketRoundName.GF;
    default:
      return `Round ${round}`;
  }
}

/**
 * Returns a swiss round label.
 *
 * @param round The current round number.
 * @function
 */
export function parseSwissRound(round: number) {
  return `Swiss Round #${round}`;
}

type MatchRoundLabelContext = {
  payload?: string | null;
  round?: number | null;
  totalRounds?: number | null;
  competition?: {
    tournament?: string | null;
    tier?: {
      groupSize?: number | null;
      slug?: string | null;
    } | null;
  } | null;
};

function parseTournamentRoundFlags(tournament?: string | null) {
  if (!tournament) {
    return { isDoubleElim: false, isGroupSwiss: false, isIemGroup: false, size: undefined };
  }

  try {
    const parsed = JSON.parse(tournament);

    return {
      isDoubleElim:
        parsed?.brackets?.options?.last === Constants.BracketIdentifier.LOWER ||
        parsed?.iemGroup?.options?.last === Constants.BracketIdentifier.LOWER,
      isGroupSwiss: Boolean(parsed?.groupSwiss),
      isIemGroup: Boolean(parsed?.iemGroup),
      size:
        parsed?.brackets?.size ??
        parsed?.iemGroup?.size ??
        parsed?.groupSwiss?.size ??
        parsed?.swiss?.size ??
        parsed?.groups?.size,
    };
  } catch {
    return { isDoubleElim: false, isGroupSwiss: false, isIemGroup: false, size: undefined };
  }
}

function parseBracketMatchId(payload?: string | null) {
  if (!payload) {
    return null;
  }

  try {
    return JSON.parse(payload) as { s?: number; r?: number; m?: number; type?: string };
  } catch {
    return null;
  }
}

export function getMatchRoundLabel(match: MatchRoundLabelContext, matchdayLabel = 'Matchday') {
  const tierSlug = match.competition?.tier?.slug as Constants.TierSlug | undefined;

  if (tierSlug && Constants.TierSwissConfig[tierSlug]) {
    return parseSwissRound(match.round ?? 0);
  }

  const matchId = parseBracketMatchId(match.payload);
  if (matchId?.type === Constants.ESEA_OCEANIA_RELEGATION_MATCH) {
    return 'Relegation Match';
  }
  const { isDoubleElim, isGroupSwiss, isIemGroup, size } = parseTournamentRoundFlags(
    match.competition?.tournament,
  );

  const majorOpenQualifierSlots = tierSlug
    ? getMajorOpenQualifierAdvancementEnd(tierSlug)
    : undefined;
  if (matchId?.r && size && majorOpenQualifierSlots && majorOpenQualifierSlots > 1) {
    const qualificationRound = getSingleEliminationQualificationRound(
      size,
      majorOpenQualifierSlots,
    );
    if (matchId.r === qualificationRound) {
      return 'Qualification matches';
    }
  }

  if (isIemGroup && matchId) {
    if (matchId.s === Constants.BracketIdentifier.LOWER) {
      return (
        {
          1: 'Lower round 1',
          2: 'Lower semi-finals',
          3: 'Lower final',
        }[matchId.r ?? 0] || `Round ${matchId.r}`
      );
    }

    return (
      {
        1: 'Opening round',
        2: 'Upper semi-finals',
        3: 'Upper final',
      }[matchId.r ?? 0] || `Round ${matchId.r}`
    );
  }

  if (isDoubleElim && matchId) {
    if (matchId.s === Constants.BracketIdentifier.LOWER) {
      return (
        {
          1: 'Lower round 1',
          2: 'Lower round 2',
          3: 'Lower semi-finals',
          4: 'Lower final',
          5: 'Grand final',
        }[matchId.r ?? 0] || `Lower round ${matchId.r}`
      );
    }

    return (
      {
        1: 'Opening round',
        2: 'Upper semi-finals',
        3: 'Upper final',
      }[matchId.r ?? 0] || `Upper round ${matchId.r}`
    );
  }

  if (match.competition?.tier?.groupSize || isGroupSwiss) {
    return `${matchdayLabel} ${match.round ?? 0}`;
  }

  return parseCupRounds(match.round ?? 0, match.totalRounds ?? 0);
}

/**
 * Returns the league tier size for the given federation,
 * falling back to the provided default when no override exists.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @param fallback        The fallback size.
 * @function
 */
export function getLeagueTierSize(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
  fallback: number,
) {
  return Constants.LeagueTierSizesByFederation[federationSlug]?.[tierSlug] ?? fallback;
}

/**
 * Returns the promotion/relegation zones for a tier within a federation.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @function
 */
export function getTierZones(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
) {
  const leagueZones = Constants.LeagueTierZonesByFederation[federationSlug]?.[tierSlug];
  return leagueZones ?? Constants.TierZones[tierSlug] ?? Constants.TierZones.default;
}

/**
 * Returns promotion/relegation zones adjusted for grouped standings.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @param groupCount      Number of groups shown as separate tables.
 * @function
 */
export function getTierZonesByGroup(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
  groupCount: number,
  groupSize?: number,
) {
  const groupZones = groupSize ? getTierGroupZones(tierSlug, federationSlug, groupSize) : undefined;
  if (groupZones) {
    return groupZones;
  }

  const zones = getTierZones(tierSlug, federationSlug);
  if (groupCount <= 1) {
    return zones;
  }

  return zones.map(([start, end]) => {
    if (!start || !end || end < start) {
      return [0, 0];
    }

    const groupedStart = Math.ceil(start / groupCount);
    const groupedEnd = Math.max(groupedStart, Math.floor(end / groupCount));
    return [groupedStart, groupedEnd];
  });
}

/**
 * Returns whether standings zones should be visible.
 *
 * @param status The competition status.
 * @function
 */
export function shouldShowStandingsZones(status: Constants.CompetitionStatus) {
  return [Constants.CompetitionStatus.STARTED, Constants.CompetitionStatus.COMPLETED].includes(
    status,
  );
}

/**
 * Returns the number of RMR berths awarded by a Major open qualifier.
 *
 * @param tierSlug The tier slug.
 * @function
 */
export function getMajorOpenQualifierAdvancementEnd(tierSlug: Constants.TierSlug) {
  if (tierSlug === Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_1) return 2;
  if (tierSlug === Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_2) return 2;
  if (tierSlug === Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_1) return 1;
  if (tierSlug === Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_2) return 1;
  if (tierSlug === Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_1) return 1;
  if (tierSlug === Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_2) return 1;
  if (tierSlug === Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1) return 4;
  if (tierSlug === Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_2) return 4;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1) return 4;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_2) return 4;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_3) return 4;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_4) return 4;
  return undefined;
}

/**
 * Returns the last advancing placement for knockout or ranking standings.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @function
 */
export function getTierAdvancementEnd(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
) {
  if (tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS) {
    if (federationSlug === Constants.FederationSlug.ESPORTS_EUROPA) return 8;
    if (federationSlug === Constants.FederationSlug.ESPORTS_AMERICAS) return 4;
    if (federationSlug === Constants.FederationSlug.ESPORTS_ASIA) return 3;
    if (federationSlug === Constants.FederationSlug.ESPORTS_OCE) return 1;
  }

  const leagueZones = Constants.LeagueTierZonesByFederation[federationSlug]?.[tierSlug];
  const leagueAdvancementEnd = Math.max(leagueZones?.[0]?.[1] || 0, leagueZones?.[1]?.[1] || 0);
  if (leagueAdvancementEnd) {
    return leagueAdvancementEnd;
  }

  const majorOpenQualifierAdvancementEnd = getMajorOpenQualifierAdvancementEnd(tierSlug);
  if (majorOpenQualifierAdvancementEnd) return majorOpenQualifierAdvancementEnd;

  if (tierSlug === Constants.TierSlug.CCT_SERIES) return 8;
  if (tierSlug === Constants.TierSlug.CCT_OCE_SERIES) return 4;

  if (tierSlug === Constants.TierSlug.CCT_SERIES_PLAYOFFS) {
    if (federationSlug === Constants.FederationSlug.ESPORTS_EUROPA) return 4;
    if (federationSlug === Constants.FederationSlug.ESPORTS_AMERICAS) return 2;
    if (federationSlug === Constants.FederationSlug.ESPORTS_ASIA) return 1;
  }

  if (tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS) return 1;
  if (tierSlug === Constants.TierSlug.ESL_CHALLENGER) return 2;
  if (tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_A) return 3;
  if (tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_B) return 3;
  if (tierSlug === Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER) return 1;
  if (tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_A) return 3;
  if (tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_B) return 3;
  if (tierSlug === Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER) return 1;
  if (tierSlug === Constants.TierSlug.MAJOR_ASIA_RMR) return 3;
  if (tierSlug === Constants.TierSlug.MAJOR_AMERICAS_RMR) return 5;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_A) return 8;
  if (tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_B) return 8;
  if (tierSlug === Constants.TierSlug.MAJOR_CHALLENGERS_STAGE) return 8;
  if (tierSlug === Constants.TierSlug.MAJOR_LEGENDS_STAGE) return 8;

  return undefined;
}

/**
 * Returns the final round that needs to be played in a single-elimination
 * qualifier once the requested number of advancing teams has been decided.
 *
 * @param fieldSize       The number of teams in the bracket.
 * @param advancingTeams  The number of teams that qualify.
 * @function
 */
export function getSingleEliminationQualificationRound(fieldSize: number, advancingTeams: number) {
  const totalRounds = Math.ceil(Math.log2(Math.max(2, fieldSize)));
  const roundsAfterQualification = Math.ceil(Math.log2(Math.max(1, advancingTeams)));
  return Math.max(1, totalRounds - roundsAfterQualification);
}

/**
 * Returns advancement/elimination zones for standings.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @param fieldSize       The number of teams in the standings.
 * @function
 */
export function getTierAdvancementZones(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
  fieldSize: number,
) {
  const advancementEnd = getTierAdvancementEnd(tierSlug, federationSlug);
  if (!advancementEnd) {
    return undefined;
  }

  return [
    [0, 0],
    [1, Math.min(advancementEnd, fieldSize)],
    [Math.min(advancementEnd, fieldSize) + 1, fieldSize],
  ];
}

/**
 * Returns advancement/elimination zones for grouped standings.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @param groupSize       The number of teams in each group.
 * @function
 */
export function getTierGroupZones(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
  groupSize: number,
) {
  if (
    tierSlug === Constants.TierSlug.ESL_CHALLENGER ||
    tierSlug === Constants.TierSlug.CCT_OCE_SERIES
  ) {
    return [
      [1, 2],
      [0, 0],
      [3, groupSize],
    ];
  }
}

/**
 * Returns whether a league tier should be available in a federation.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @function
 */
export function isLeagueTierEnabledForFederation(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
) {
  const disabled = Constants.LeagueTierDisabledByFederation[federationSlug] ?? [];
  return !disabled.includes(tierSlug);
}

/**
 * Loads user reported issues.
 *
 * @param issues The issues string.
 * @function
 */
export function loadIssues(issues: string | undefined) {
  return JSON.parse(issues || '[]') as Array<number>;
}

/**
 * Loads user settings by merging with
 * application default settings.
 *
 * @param settings The settings string.
 * @function
 */
export function loadSettings(settings: string) {
  return merge({}, Constants.Settings, JSON.parse(settings) as typeof Constants.Settings, {
    general: { theme: Constants.ThemeType.DARK },
  });
}

/**
 * Sanitizes a file name.
 *
 * @param fileName The file name to sanitize.
 * @function
 */
export function sanitizeFileName(fileName: string) {
  const sanitized = fileName.replace(/[<>:"/\\|?*]/g, '');
  return sanitized.replace(/^\.+|\s+$|\.+$/g, '');
}

/**
 * Builds the team's squad by going through their
 * starters first and then backfilling if needed.
 *
 * @param team        The team database record.
 * @param profile     The profile database record.
 * @param includeUser Whether to include the user in the squad.
 * @param forceSize   Force the team size.
 * @function
 */
export function getSquad(
  team: Prisma.TeamGetPayload<{ include: { players: { include: { country: true } } } }>,
  profile: Prisma.ProfileGetPayload<unknown>,
  includeUser = false,
  forceSize?: number,
) {
  const isUserTeam = team.id === profile.teamId;

  const user = isUserTeam ? team.players.find((p) => p.id === profile.playerId) : undefined;

  const willIncludeUser = !!(includeUser && isUserTeam && user && !user.transferListed);
  const size = forceSize || Constants.GameSettings.SQUAD_STARTERS_NUM - +willIncludeUser;
  const pool = team.players.filter((p) => p.id !== profile.playerId);

  const eligible = pool.filter((p) => !p.transferListed);
  const listed = pool.filter((p) => p.transferListed);

  // build starters from eligible first
  const eligibleStarters = eligible.filter((p) => p.starter);
  let squad = [...eligibleStarters];

  // backfill with remaining eligible
  if (squad.length < size) {
    const eligibleRest = differenceBy(eligible, eligibleStarters, 'id');
    squad = [...squad, ...eligibleRest];
  }

  if (squad.length < size) {
    const listedStarters = listed.filter((p) => p.starter);
    const listedRest = differenceBy(listed, listedStarters, 'id');
    squad = [...squad, ...listedStarters, ...listedRest];
  }

  squad = squad.slice(0, size);

  return willIncludeUser ? [...squad, user!] : squad;
}

const TEAM_COUNTRY_CORE_SIZE = 3;

const TEAM_REGION_DISPLAY_COUNTRIES: Record<string, { code: string; name: string }> = {
  AS: { code: 'as', name: 'Asia' },
  EU: { code: 'eu', name: 'Europe' },
  NA: { code: 'na', name: 'North America' },
  SA: { code: 'xsa', name: 'South America' },
};

export const OTHER_TEAM_COUNTRY = { code: 'other', name: 'Other' } as const;

export function getTeamDisplayCountry(team: {
  country?: { code?: string | null; name?: string | null } | null;
  players?: Array<{
    starter?: boolean | null;
    countryId?: number | null;
    country?: {
      code?: string | null;
      name?: string | null;
      continent?: { code?: string | null } | null;
    } | null;
  }> | null;
}) {
  const players = (team.players || []).filter((player) => player.starter !== false);

  if (players.length >= TEAM_COUNTRY_CORE_SIZE) {
    const countryCounts = new Map<string, { count: number; code: string; name: string }>();
    const regionCounts = new Map<string, number>();
    let hasRegionContext = false;

    for (const player of players) {
      const countryCode = player.country?.code;
      const countryName = player.country?.name;

      if (countryCode && countryName) {
        const key = player.countryId != null ? String(player.countryId) : countryCode.toUpperCase();
        const current = countryCounts.get(key);
        countryCounts.set(key, {
          code: countryCode,
          count: (current?.count ?? 0) + 1,
          name: countryName,
        });
      }

      const regionCode = player.country?.continent?.code?.toUpperCase();
      hasRegionContext ||= regionCode != null;
      if (regionCode && TEAM_REGION_DISPLAY_COUNTRIES[regionCode]) {
        regionCounts.set(regionCode, (regionCounts.get(regionCode) ?? 0) + 1);
      }
    }

    const dominantCountry = [...countryCounts.values()].sort(
      (a, b) => b.count - a.count || a.code.localeCompare(b.code),
    )[0];

    if ((dominantCountry?.count ?? 0) >= TEAM_COUNTRY_CORE_SIZE) {
      return { code: dominantCountry.code, name: dominantCountry.name };
    }

    const dominantRegion = [...regionCounts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0];

    if ((dominantRegion?.[1] ?? 0) >= TEAM_COUNTRY_CORE_SIZE) {
      return TEAM_REGION_DISPLAY_COUNTRIES[dominantRegion[0]];
    }

    return hasRegionContext
      ? OTHER_TEAM_COUNTRY
      : team.country?.code && team.country?.name
        ? { code: team.country.code, name: team.country.name }
        : OTHER_TEAM_COUNTRY;
  }

  return team.country?.code && team.country?.name
    ? { code: team.country.code, name: team.country.name }
    : OTHER_TEAM_COUNTRY;
}

/**
 * Converts an integer to a letter of the alphabet.
 *
 * @param value The number to format.
 * @function
 */
export function toAlpha(value: number | string) {
  return String.fromCharCode(97 + (Number(value) - 1)).toUpperCase();
}

/**
 * Gets the formatted database name by the provided id.
 *
 * @param id The database id.
 * @method
 */
export function getSaveFileName(id: number) {
  return Constants.Application.DATABASE_NAME_FORMAT.replace('%s', String(id));
}

/**
 * Gets the logo for the specified tier based on
 * their federation and/or competition name.
 *
 * @param tierSlug        The tier slug.
 * @param federationSlug  The federation slug.
 * @function
 */
export function getCompetitionLogo(
  tierSlug: Constants.TierSlug | string,
  federationSlug?: Constants.FederationSlug | string,
  options?: {
    location?: string | null;
    organizer?: string | null;
  },
) {
  const protocol = 'resources://competitions/';
  const city = getCompetitionHostingLocationCity(options?.location);

  if (isMajorStageTier(tierSlug) && city && options?.organizer) {
    const organizerLogoConfig: Record<string, { folder: string; prefix: string }> = {
      BLAST: { folder: 'BLAST', prefix: 'blast' },
      IEM: { folder: 'IEM', prefix: 'iem' },
      PerfectWorld: { folder: 'PW', prefix: 'pw' },
      PGL: { folder: 'PGL', prefix: 'pgl' },
      StarLadder: { folder: 'SL', prefix: 'sl' },
      Starladder: { folder: 'SL', prefix: 'sl' },
    };
    const organizerKey = options.organizer.replace(/\s+/g, '');
    const config = organizerLogoConfig[organizerKey];

    if (config) {
      const citySlugOverrides: Record<string, string> = {
        'rio de janeiro': 'rio',
      };
      const citySlug =
        citySlugOverrides[city.toLocaleLowerCase()] ??
        city.toLocaleLowerCase().replace(/\s+/g, '-');

      return `${protocol}majors/${config.folder}/${config.prefix}-${citySlug}.png`;
    }
  }

  const slug =
    tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS
      ? 'cct-oceania-series-playoffs'
      : tierSlug.replace(/:/gi, '-');

  // circuits are not tied to a federation
  if (slug.includes('circuit')) {
    return protocol + slug + '.png';
  }

  if (!federationSlug) {
    return protocol + slug + '-europa.png';
  }

  return `${protocol}${slug}-${federationSlug}.png`;
}

/**
 * Gets the non-trophy thumbnail for a competition when one is available.
 *
 * @function
 */
export function getCompetitionThumbnail(options: {
  tierSlug: Constants.TierSlug | string;
  federationSlug?: Constants.FederationSlug | string;
  organizer?: string | null;
}) {
  const tier = options.tierSlug.toLowerCase();
  const organizer = (options.organizer || '').toLowerCase();
  const federation = options.federationSlug?.toLowerCase() || '';
  let file: string | null = null;

  if (isMajorStageTier(options.tierSlug)) {
    file = organizer.includes('blast')
      ? 'major-blast.png'
      : organizer.includes('perfect')
        ? 'major-pw.png'
        : organizer.includes('starladder')
          ? 'major-starladder.png'
          : organizer.includes('iem')
            ? 'major-iem.png'
            : 'major-pgl.png';
  } else if (
    tier.includes('rmr') ||
    (tier.startsWith('major:') && tier.includes('open-qualifier'))
  ) {
    file = federation.includes('amer')
      ? 'rmr-am.png'
      : federation.includes('asia') || federation.includes('china')
        ? 'rmr-as.png'
        : 'rmr-eu.png';
  } else if (tier === Constants.TierSlug.BLAST_FINALS) {
    file = 'blast-finals.png';
  } else if (tier.includes('cash')) {
    file = 'cashcup.png';
  } else if (tier.includes('iem:')) {
    file = 'iem-cologne-krakow.png';
  } else if (tier.includes('esl-challenger')) {
    file = 'esl-challenger.svg';
  } else if (
    tier === Constants.TierSlug.LEAGUE_OPEN ||
    tier === Constants.TierSlug.LEAGUE_INTERMEDIATE ||
    tier === Constants.TierSlug.LEAGUE_MAIN ||
    tier === Constants.TierSlug.LEAGUE_ADVANCED ||
    tier === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS
  ) {
    file = 'esea.png';
  } else if (tier === Constants.TierSlug.CCT_GLOBAL_FINALS) {
    file = 'cct-global-finals.png';
  } else if (tier.includes('cct')) {
    file = federation.includes('amer')
      ? 'cct-am.png'
      : federation.includes('asia')
        ? 'cct-as.png'
        : federation.includes('oce')
          ? 'cct-oce.png'
          : 'cct-eu.png';
  }

  return file ? `resources://competitions/thumbnail/${file}` : null;
}

export function getCompetitionHonorThumbnail(options: {
  tierSlug: Constants.TierSlug | string;
  federationSlug?: Constants.FederationSlug | string;
  organizer?: string | null;
}) {
  const tier = options.tierSlug.toLowerCase();
  const organizer = (options.organizer || '').toLowerCase();
  const federation = options.federationSlug?.toLowerCase() || '';
  let file: string | null = null;

  if (isMajorStageTier(options.tierSlug)) {
    file = organizer.includes('blast')
      ? 'blast-major-trophy.png'
      : organizer.includes('perfect')
        ? 'perfectworld-major-trophy.png'
        : organizer.includes('starladder')
          ? 'starladder-major-trophy.png'
          : organizer.includes('iem')
            ? 'iem-major-trophy.png'
            : 'pgl-major-trophy.png';
  } else if (
    tier.includes('rmr') ||
    (tier.startsWith('major:') && tier.includes('open-qualifier'))
  ) {
    file = federation.includes('amer')
      ? 'rmr-am.png'
      : federation.includes('asia') || federation.includes('china')
        ? 'rmr-as.png'
        : 'rmr-eu.png';
  } else if (tier === Constants.TierSlug.BLAST_FINALS) {
    file = 'blast-finals-trophy.png';
  } else if (tier.includes('blast') || organizer.includes('blast')) {
    file = 'major-blast.png';
  } else if (tier.includes('cash')) {
    file = 'cashcup.png';
  } else if (tier.includes('iem:cologne')) {
    file = 'iem-cologne-trophy.png';
  } else if (tier.includes('iem:krakow')) {
    file = 'iem-krakow-trophy.png';
  } else if (
    tier === Constants.TierSlug.LEAGUE_PRO ||
    tier === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS
  ) {
    file = 'epl-trophy.png';
  } else if (tier.includes('esl-challenger')) {
    file = 'esl-challenger-trophy.png';
  } else if (
    tier === Constants.TierSlug.LEAGUE_OPEN ||
    tier === Constants.TierSlug.LEAGUE_INTERMEDIATE ||
    tier === Constants.TierSlug.LEAGUE_MAIN ||
    tier === Constants.TierSlug.LEAGUE_ADVANCED ||
    tier === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS ||
    tier === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS
  ) {
    file = 'esea.png';
  } else if (tier === Constants.TierSlug.CCT_GLOBAL_FINALS) {
    file = 'cct-global-finals-trophy.png';
  } else if (tier.includes('cct')) {
    file = tier.includes('global')
      ? 'cct-global-finals.png'
      : federation.includes('amer')
        ? 'cct-am.png'
        : federation.includes('asia')
          ? 'cct-as.png'
          : federation.includes('oce')
            ? 'cct-oce.png'
            : 'cct-eu.png';
  } else if (tier.startsWith('major:')) {
    file = organizer.includes('perfect')
      ? 'major-pw.png'
      : organizer.includes('starladder')
        ? 'major-starladder.png'
        : organizer.includes('iem')
          ? 'major-iem.png'
          : 'major-pgl.png';
  }

  if (!file) {
    return null;
  }

  const directory = file.endsWith('-trophy.png') ? 'trophies' : 'thumbnail';
  return `resources://competitions/${directory}/${file}`;
}

export function formatCompetitionHostingLocation(location: Constants.CompetitionHostingLocation) {
  return `${location.city}, ${location.countryCode}`;
}

export function getCompetitionHostingLocationCountryCode(location?: string | null) {
  const countryCode = location?.split(',').pop()?.trim().toLocaleLowerCase();
  const flagCodeAliases: Record<string, string> = {
    arg: 'ar',
    uk: 'gb',
  };

  return countryCode ? (flagCodeAliases[countryCode] ?? countryCode) : null;
}

export function getCompetitionOnlineLocationCountryCode(
  federationSlug?: Constants.FederationSlug | string | null,
) {
  const flagCodeByFederation: Partial<Record<Constants.FederationSlug, string>> = {
    [Constants.FederationSlug.ESPORTS_AMERICAS]: 'americas',
    [Constants.FederationSlug.ESPORTS_ASIA]: 'as',
    [Constants.FederationSlug.ESPORTS_EUROPA]: 'eu',
    [Constants.FederationSlug.ESPORTS_OCE]: 'au',
    [Constants.FederationSlug.ESPORTS_WORLD]: 'other',
  };

  return flagCodeByFederation[federationSlug as Constants.FederationSlug] ?? null;
}

export function getCompetitionOnlineLocationName(
  federationSlug?: Constants.FederationSlug | string | null,
  federationName?: string | null,
) {
  const labelByFederation: Partial<Record<Constants.FederationSlug, string>> = {
    [Constants.FederationSlug.ESPORTS_AMERICAS]: 'Americas',
    [Constants.FederationSlug.ESPORTS_ASIA]: 'Asia',
    [Constants.FederationSlug.ESPORTS_EUROPA]: 'Europe',
    [Constants.FederationSlug.ESPORTS_OCE]: 'Oceania',
    [Constants.FederationSlug.ESPORTS_WORLD]: 'World',
  };

  return labelByFederation[federationSlug as Constants.FederationSlug] || federationName || null;
}

export function getCompetitionDisplayLocation(options: {
  federationName?: string | null;
  federationSlug?: Constants.FederationSlug | string | null;
  lan?: boolean | null;
  location?: string | null;
}) {
  if (options.location) {
    return options.location;
  }

  if (options.lan === false) {
    const onlineLocationName = getCompetitionOnlineLocationName(
      options.federationSlug,
      options.federationName,
    );

    return onlineLocationName ? `${onlineLocationName} (Online)` : 'Online';
  }

  return null;
}

export function getCompetitionDisplayLocationCountryCode(options: {
  federationSlug?: Constants.FederationSlug | string | null;
  lan?: boolean | null;
  location?: string | null;
}) {
  return options.location
    ? getCompetitionHostingLocationCountryCode(options.location)
    : options.lan === false
      ? getCompetitionOnlineLocationCountryCode(options.federationSlug)
      : null;
}

export function getCompetitionHostingLocationCity(location?: string | null) {
  return location?.split(',')[0]?.trim() || null;
}

export function isMajorStageTier(tierSlug?: Constants.TierSlug | string | null) {
  return (
    tierSlug === Constants.TierSlug.MAJOR_CHALLENGERS_STAGE ||
    tierSlug === Constants.TierSlug.MAJOR_LEGENDS_STAGE ||
    tierSlug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE
  );
}

export function getMajorEventDisplayName(location?: string | null, organizer?: string | null) {
  return [organizer || 'LIGA', 'Major', getCompetitionHostingLocationCity(location)]
    .filter(Boolean)
    .join(' ');
}

export function getMajorMatchDisplayName(
  tierSlug?: Constants.TierSlug | string | null,
  location?: string | null,
  organizer?: string | null,
  suffix = '',
) {
  const city = getCompetitionHostingLocationCity(location);
  const stageName = tierSlug ? Constants.IdiomaticTier[tierSlug]?.replace(/^Major\s+/i, '') : null;

  return [organizer || 'LIGA', 'Major', city, stageName, suffix.trim()].filter(Boolean).join(' ');
}

export function getLocationEventDisplayName(name: string, location?: string | null, suffix = '') {
  const city = getCompetitionHostingLocationCity(location);

  return [name, city, suffix.trim()].filter(Boolean).join(' ');
}

export function getHostedEventDisplayName(
  tierSlug?: Constants.TierSlug | string | null,
  location?: string | null,
  suffix = '',
) {
  const eventByTier: Partial<Record<Constants.TierSlug, { name: string; stage?: string }>> = {
    [Constants.TierSlug.BLAST_FINALS]: { name: 'BLAST Finals' },
    [Constants.TierSlug.CCT_GLOBAL_FINALS]: { name: 'CCT Global Finals' },
    [Constants.TierSlug.ESL_CHALLENGER]: { name: 'ESL Challenger', stage: 'Group Stage' },
    [Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS]: { name: 'ESL Challenger', stage: 'Playoffs' },
    [Constants.TierSlug.LEAGUE_PRO]: { name: 'ESL Pro League', stage: 'Group Stage' },
    [Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]: { name: 'ESL Pro League', stage: 'Playoffs' },
  };
  const event = eventByTier[tierSlug as Constants.TierSlug];

  if (!event) {
    return null;
  }

  const city = getCompetitionHostingLocationCity(location);

  return [event.name, city, event.stage, suffix.trim()].filter(Boolean).join(' ');
}

export function getHostedEventTitleDisplayName(
  tierSlug?: Constants.TierSlug | string | null,
  location?: string | null,
) {
  const titleByTier: Partial<Record<Constants.TierSlug, string>> = {
    [Constants.TierSlug.BLAST_FINALS]: 'BLAST Finals',
    [Constants.TierSlug.CCT_GLOBAL_FINALS]: 'CCT Global Finals',
    [Constants.TierSlug.ESL_CHALLENGER]: 'ESL Challenger',
    [Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS]: 'ESL Challenger',
    [Constants.TierSlug.LEAGUE_PRO]: 'ESL Pro League',
    [Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]: 'ESL Pro League',
  };
  const title = titleByTier[tierSlug as Constants.TierSlug];

  return title ? getLocationEventDisplayName(title, location) : null;
}

/**
 * Builds a user-facing competition name without repeating words already in the league name.
 *
 * @param leagueName The competition league name.
 * @param tierSlug   The tier slug.
 * @function
 */
export function getCompetitionDisplayName(
  leagueName: string | null | undefined,
  tierSlug: Constants.TierSlug | string | null | undefined,
) {
  const tierName = tierSlug ? Constants.IdiomaticTier[tierSlug] : '';
  const cleanLeagueName = (leagueName ?? '').trim();
  const cleanTierName = (tierName ?? '').trim();

  if (!cleanLeagueName) {
    return cleanTierName || tierSlug || '';
  }

  if (!cleanTierName) {
    return cleanLeagueName;
  }

  if (cleanLeagueName.toLocaleLowerCase().endsWith(cleanTierName.toLocaleLowerCase())) {
    return cleanLeagueName;
  }

  if (
    cleanLeagueName === 'CCT Series' &&
    cleanTierName.toLocaleLowerCase().startsWith('oceania ')
  ) {
    return `CCT ${cleanTierName}`;
  }

  return `${cleanLeagueName} ${cleanTierName}`;
}

export function getTournamentDisplayName(options: {
  federationName?: string | null;
  federationSlug?: Constants.FederationSlug | string | null;
  leagueName?: string | null;
  leagueSlug?: Constants.LeagueSlug | string | null;
  location?: string | null;
  organizer?: string | null;
  season?: number | null;
  tierSlug?: Constants.TierSlug | string | null;
}) {
  const tierSlug = options.tierSlug as Constants.TierSlug | undefined;
  const year = options.season == null ? null : 2025 + options.season;
  let name: string;

  if (isMajorStageTier(tierSlug)) {
    name = getMajorEventDisplayName(options.location, options.organizer);
  } else if (options.leagueSlug === Constants.LeagueSlug.ESPORTS_LEAGUE && tierSlug) {
    const division = (Constants.IdiomaticTier[tierSlug] || tierSlug).replace(/\s+Playoffs$/i, '');
    name = `${options.leagueName || 'ESEA'} ${division}`;
  } else if (options.leagueSlug === Constants.LeagueSlug.ESPORTS_CCT) {
    const region =
      options.federationSlug === Constants.FederationSlug.ESPORTS_OCE
        ? 'Oceania'
        : options.federationName;
    name = ['CCT Series', region].filter(Boolean).join(' ');
  } else {
    name =
      getHostedEventTitleDisplayName(tierSlug, options.location) ||
      getCompetitionDisplayName(options.leagueName, tierSlug).replace(/\s+Playoffs$/i, '');
  }

  return [name, year].filter(Boolean).join(' ');
}

/**
 * Gets the expected score value using the Elo formula.
 *
 * @param ratingA Expected score for Team A.
 * @param ratingB Expected score for Team B.
 * @param scaling Scaling factor for rating differences.
 * @function
 */
export function getEloWinProbability(ratingA: number, ratingB: number, scaling = 400): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / scaling));
}

/**
 * Gets the delta for a player's Elo rating.
 *
 * @param actualScore     The actual score.
 * @param expectedScore   The expected score.
 * @param k               The K-factor.
 * @function
 */
export function getEloRatingDelta(actualScore: number, expectedScore: number, k = 32) {
  return Math.round(k * (actualScore - expectedScore));
}

/**
 * Context used to compute team ranking point adjustments.
 */
export type TeamRankingDeltaContext = {
  tierSlug?: string | null;
  leagueSlug?: string | null;
  competitionFederationId?: number | null;
  ownCompetitionFederationId?: number | null;
  opponentCompetitionFederationId?: number | null;
  ownTier?: number | null;
  opponentTier?: number | null;
};

function getRankingTierWeight(tierSlug?: string | null, leagueSlug?: string | null) {
  if (leagueSlug === Constants.LeagueSlug.ESPORTS_PRO_LEAGUE) return 1.38;

  switch (tierSlug) {
    case Constants.TierSlug.MAJOR_CHAMPIONS_STAGE:
      return 1.8;
    case Constants.TierSlug.IEM_COLOGNE_PLAYOFFS:
    case Constants.TierSlug.IEM_KRAKOW_PLAYOFFS:
      return 1.58;
    case Constants.TierSlug.IEM_COLOGNE_GROUP_A:
    case Constants.TierSlug.IEM_COLOGNE_GROUP_B:
    case Constants.TierSlug.IEM_KRAKOW_GROUP_A:
    case Constants.TierSlug.IEM_KRAKOW_GROUP_B:
      return 1.36;
    case Constants.TierSlug.BLAST_FINALS:
      return 1.42;
    case Constants.TierSlug.CCT_GLOBAL_FINALS:
      return 1.0;
    case Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS:
      return 0.98;
    case Constants.TierSlug.ESL_CHALLENGER:
      return 0.9;
    case Constants.TierSlug.CCT_SERIES_PLAYOFFS:
    case Constants.TierSlug.CCT_OCE_PLAYOFFS:
      return 0.82;
    case Constants.TierSlug.CCT_SERIES:
    case Constants.TierSlug.CCT_OCE_SERIES:
      return 0.72;
    case Constants.TierSlug.LEAGUE_PRO:
    case Constants.TierSlug.LEAGUE_PRO_PLAYOFFS:
      return 1.35;
    case Constants.TierSlug.LEAGUE_ADVANCED:
    case Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS:
      return 0.92;
    case Constants.TierSlug.LEAGUE_MAIN:
    case Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS:
      return 0.75;
    case Constants.TierSlug.LEAGUE_INTERMEDIATE:
    case Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS:
      return 0.52;
    case Constants.TierSlug.LEAGUE_OPEN:
    case Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS:
      return 0.38;
    case Constants.TierSlug.MAJOR_CHALLENGERS_STAGE:
      return 1.15;
    case Constants.TierSlug.MAJOR_LEGENDS_STAGE:
      return 1.2;
    default:
      return 0.95;
  }
}

function getRankingFederationWeight(competitionFederationId?: number | null) {
  switch (competitionFederationId) {
    case 2: // Europe
      return 1.12;
    case 1: // Americas
      return 1.0;
    case 3: // Asia
      return 0.9;
    case 4: // OCE
      return 0.82;
    default:
      return 1.0;
  }
}

function getTournamentChampionBonus(tierSlug?: string | null, leagueSlug?: string | null) {
  if (leagueSlug === Constants.LeagueSlug.ESPORTS_PRO_LEAGUE) {
    return 70;
  }

  switch (tierSlug) {
    case Constants.TierSlug.MAJOR_CHAMPIONS_STAGE:
      return 160;
    case Constants.TierSlug.IEM_COLOGNE_PLAYOFFS:
    case Constants.TierSlug.IEM_KRAKOW_PLAYOFFS:
      return 115;
    case Constants.TierSlug.BLAST_FINALS:
      return 90;
    case Constants.TierSlug.CCT_GLOBAL_FINALS:
      return 42;
    case Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS:
      return 36;
    case Constants.TierSlug.CCT_SERIES_PLAYOFFS:
    case Constants.TierSlug.CCT_OCE_PLAYOFFS:
      return 24;
    case Constants.TierSlug.MAJOR_LEGENDS_STAGE:
    case Constants.TierSlug.MAJOR_CHALLENGERS_STAGE:
      return 55;
    case Constants.TierSlug.LEAGUE_PRO_PLAYOFFS:
      return 85;
    case Constants.TierSlug.LEAGUE_PRO:
      return 45;
    default:
      return 16;
  }
}

function getTournamentDeltaCap(tierSlug?: string | null, leagueSlug?: string | null) {
  if (leagueSlug === Constants.LeagueSlug.ESPORTS_PRO_LEAGUE) {
    return 150;
  }

  switch (tierSlug) {
    case Constants.TierSlug.MAJOR_CHAMPIONS_STAGE:
      return 260;
    case Constants.TierSlug.IEM_COLOGNE_PLAYOFFS:
    case Constants.TierSlug.IEM_KRAKOW_PLAYOFFS:
      return 210;
    case Constants.TierSlug.BLAST_FINALS:
      return 170;
    case Constants.TierSlug.CCT_GLOBAL_FINALS:
      return 95;
    case Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS:
      return 85;
    case Constants.TierSlug.CCT_SERIES_PLAYOFFS:
    case Constants.TierSlug.CCT_OCE_PLAYOFFS:
      return 70;
    case Constants.TierSlug.MAJOR_LEGENDS_STAGE:
    case Constants.TierSlug.MAJOR_CHALLENGERS_STAGE:
      return 140;
    case Constants.TierSlug.LEAGUE_PRO_PLAYOFFS:
      return 150;
    case Constants.TierSlug.LEAGUE_PRO:
      return 120;
    default:
      return 60;
  }
}

/**
 * Calculates per-team ranking point delta for a match using an HLTV-like
 * points model (upset boosts, favorite penalties, and top-team volatility).
 */
export function getTeamRankingPointDelta(
  ownElo: number,
  opponentElo: number,
  actualScore: number,
  context: TeamRankingDeltaContext = {},
) {
  const expectedScore = getEloWinProbability(ownElo, opponentElo, 325);
  const tierWeight = getRankingTierWeight(context.tierSlug, context.leagueSlug);
  const federationWeight = getRankingFederationWeight(context.competitionFederationId);
  let matchWeight = tierWeight * federationWeight;

  const sameRegionalCircuit =
    context.ownCompetitionFederationId != null &&
    context.opponentCompetitionFederationId != null &&
    context.ownCompetitionFederationId === context.opponentCompetitionFederationId;

  if (sameRegionalCircuit) {
    switch (context.tierSlug) {
      case Constants.TierSlug.LEAGUE_OPEN:
      case Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS:
        matchWeight *= 0.5;
        break;
      case Constants.TierSlug.LEAGUE_INTERMEDIATE:
      case Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS:
        matchWeight *= 0.58;
        break;
      case Constants.TierSlug.LEAGUE_MAIN:
      case Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS:
        matchWeight *= 0.72;
        break;
      default:
        matchWeight *= 0.9;
    }
  }

  const isWin = actualScore === 1;
  const isLoss = actualScore === 0;
  const rawDelta = 18 * (actualScore - expectedScore);
  const eloGap = ownElo - opponentElo;

  let volatility = 1;
  if (isWin) {
    const underdogBoost = expectedScore < 0.5 ? 1 + (0.5 - expectedScore) * 0.9 : 1;
    const eliteWinBoost =
      opponentElo > ownElo ? 1 + Math.min(0.85, (opponentElo - ownElo) / 1000) : 1;
    const topGainDamp = ownElo > 1400 ? Math.max(0.64, 1 - (ownElo - 1400) / 1800) : 1;
    volatility *= underdogBoost * eliteWinBoost * topGainDamp;
  } else if (isLoss) {
    const upsetPenalty = expectedScore > 0.5 ? 1 + (expectedScore - 0.5) * 1.25 : 1;
    const topLossBoost = ownElo > 1700 ? 1 + (ownElo - 1700) / 2200 : 1;
    const strongerOpponentRelief = eloGap < -250 ? Math.max(0.62, 1 - Math.abs(eloGap) / 2200) : 1;
    volatility *= upsetPenalty * topLossBoost * strongerOpponentRelief;
  } else {
    volatility *= 0.9;
  }

  let delta = Math.round(rawDelta * matchWeight * volatility);

  if (isWin && opponentElo >= 1500) {
    const elitePointsBonus = Math.min(26, Math.round((opponentElo - 1450) / 28));
    delta += Math.max(0, Math.round(elitePointsBonus * matchWeight));
  }

  if (isLoss && ownElo >= 1500 && opponentElo <= 1200) {
    const badLossPenalty = Math.min(16, Math.round((ownElo - opponentElo) / 60));
    delta -= Math.max(0, Math.round(badLossPenalty * matchWeight));
  }

  const cappedDelta = Math.max(-45, Math.min(45, delta));

  if (cappedDelta === 0 && actualScore !== expectedScore) {
    return actualScore > expectedScore ? 1 : -1;
  }

  return cappedDelta;
}

/**
 * Calculates end-of-tournament ranking bonus/penalty for a team.
 */
export function getTournamentPlacementRankingDelta(params: {
  currentElo: number;
  placement: number;
  totalTeams: number;
  tierSlug?: string | null;
  leagueSlug?: string | null;
  competitionFederationId?: number | null;
}) {
  const { currentElo, placement, totalTeams, tierSlug, leagueSlug, competitionFederationId } =
    params;

  if (!Number.isFinite(totalTeams) || totalTeams <= 1 || placement <= 0) {
    return 0;
  }

  const tierWeight = getRankingTierWeight(tierSlug, leagueSlug);
  const federationWeight = getRankingFederationWeight(competitionFederationId);
  const tournamentWeight = tierWeight * federationWeight;

  const normalizedStrength = clampElo(currentElo) / 2000;
  const expectedPlacement = 1 + (totalTeams - 1) * (1 - normalizedStrength);
  const placementPerformance = expectedPlacement - placement;
  let delta = placementPerformance * 3.25 * tournamentWeight;

  if (placement === 1) {
    delta += getTournamentChampionBonus(tierSlug, leagueSlug) * tournamentWeight;
  }

  const topTeamCollapseThreshold = Math.ceil(totalTeams * 0.35);
  if (currentElo >= 1500 && placement > topTeamCollapseThreshold) {
    const collapseSpan = Math.max(1, totalTeams - topTeamCollapseThreshold);
    const collapseSeverity = (placement - topTeamCollapseThreshold) / collapseSpan;
    delta -= 18 * collapseSeverity * tournamentWeight;
  }

  const cap = getTournamentDeltaCap(tierSlug, leagueSlug);
  return Math.max(-cap, Math.min(cap, Math.round(delta)));
}

/**
 * Clamps an Elo value to the configured team range.
 *
 * @param rating Elo value to clamp.
 * @param min Minimum allowed Elo.
 * @param max Maximum allowed Elo.
 * @function
 */
export function clampElo(rating: number, min = 1, max = 2000) {
  return Math.max(min, Math.min(max, Math.round(rating)));
}

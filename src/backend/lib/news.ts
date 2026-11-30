import { addDays, endOfDay, format, startOfDay } from 'date-fns';
import { Prisma } from '@prisma/client';
import { Constants, Util } from '@liga/shared';
import DatabaseClient from './database-client';
import { findCompetitionMvps, getCompetitionMvpStageCompetitionIds } from './competition-mvps';
import { getThankYouGraphic, getWelcomeGraphic } from './news-welcome-graphics';
import { CIS_COUNTRY_CODES } from './npc-transfer-identity';
import { getMajorDirectInvitePool } from './autofill';
import {
  BlastFinalsDailyMatch,
  BlastFinalsFixture,
  buildBlastFinalsDailyArticle,
} from './news-blast-finals';
import { buildIemEventDailyArticle, IemEventDailyMatch, IemEventFixture } from './news-iem-events';
import { MatchReportPlayer } from './news-match-report';
import { backfillMissingMatchPlayerGameStats } from './match-player-game-stats';
import { getNationalTeamReference } from './news-team-nationality';
import { buildEventFinalArticle } from './news-event-final';
import { buildMajorDailyArticle, MajorDailyMatch, MajorStage } from './news-major';
import { buildRmrDailyArticle, RmrDailyMatch, RmrKind, RmrMajorStage } from './news-rmr';
import {
  buildEslProLeagueGroupArticle,
  buildEslProLeaguePlayoffArticle,
  EslProLeagueMatch,
  EslProLeagueStanding,
} from './news-esl-pro-league';

const PROTOTYPE_EVENT_PREFIX = 'prototype-news';
const AUTO_EVENT_PREFIX = 'auto-news';
const TOP_TRANSFER_TEAM_COUNT = 30;
const MAIN_TIER_INDEX = Constants.Prestige.indexOf(Constants.TierSlug.LEAGUE_MAIN);
const ADVANCED_TIER_INDEX = Constants.Prestige.indexOf(Constants.TierSlug.LEAGUE_ADVANCED);
const PRO_TIER_INDEX = Constants.Prestige.indexOf(Constants.TierSlug.LEAGUE_PRO);
const PLAYER_HONOR_TIER_SLUGS = [
  ...Constants.Awards.filter((award) => award.type === Constants.AwardType.CHAMPION).map(
    (award) => award.target,
  ),
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
];
const TOP_PLAYERS_OF_YEAR_SIZE = 20;
const TOP_PLAYERS_OF_YEAR_MIN_MAPS = 12;
const TOP_PLAYERS_OF_YEAR_MIN_BIG_EVENT_MAPS = 8;

type NewsDraft = {
  type: 'ARTICLE' | 'SHORT';
  topic: 'MATCHES' | 'TRANSFERS' | 'COMPETITIONS' | 'RANKINGS' | 'FEATURES';
  headline: string;
  summary: string;
  body: string;
  image?: string | null;
  priority: number;
  eventKey: string;
  payload?: Record<string, unknown>;
  publishedAt: Date;
};

type MatchSeed = Awaited<ReturnType<typeof getRecentCompletedMatches>>[number];
type TransferSeed = Awaited<ReturnType<typeof getCompletedTransfersForNews>>[number];
type CompetitionMvpSeed = Awaited<ReturnType<typeof findCompetitionMvps>>[number];

type NewsCompetition = NonNullable<MatchSeed['competition']>;
type MvpContender = {
  playerId: number;
  playerName: string;
  rating: number;
  maps: number;
};
type MvpContenderGameRow = {
  playerId: number;
  playerName: string;
  kills: bigint | number;
  assists: bigint | number;
  deaths: bigint | number;
};
type TopPlayerOfYearGameRow = {
  playerId: number;
  playerName: string;
  playerAvatar: string | null;
  playerCountryCode: string | null;
  playerAge: number | null;
  playerRole: string | null;
  teamId: number | null;
  teamName: string | null;
  teamBlazon: string | null;
  competitionId: number;
  competitionLocation: string | null;
  competitionOrganizer: string | null;
  competitionSeason: number | null;
  federationSlug: string;
  tierSlug: string;
  matchId: number;
  matchDate: Date;
  totalRounds: number | null;
  gameKey: number;
  round: number | null;
  placement: number | null;
  ownResult: number | null;
  ownScore: number | null;
  opponentTeamId: number | null;
  opponentTeamName: string | null;
  opponentScore: number | null;
  kills: bigint | number;
  assists: bigint | number;
  deaths: bigint | number;
  opponentElo: bigint | number | null;
};
type TopPlayerOfYearTrophyRow = {
  playerId: number;
  teamId: number | null;
  teamName: string | null;
  competitionId: number;
  competitionLocation: string | null;
  competitionOrganizer: string | null;
  competitionSeason: number | null;
  federationSlug: string;
  tierSlug: string;
};
type TopPlayerOfYearCandidate = {
  playerId: number;
  playerName: string;
  playerAvatar: string | null;
  playerCountryCode: string | null;
  playerAge: number | null;
  playerRole: string | null;
  teamId: number | null;
  teamName: string | null;
  teamBlazon: string | null;
  maps: number;
  actualMaps: number;
  actualRating: number;
  notableRating: number;
  score: number;
  mvpCount: number;
  eliteMaps: number;
  bigEventMaps: number;
  bigEventRating: number;
  pressureRating: number;
  strongEventCount: number;
  weakEventCount: number;
  bestEvent?: {
    competitionId: number;
    name: string;
    maps: number;
    placement: number | null;
    rating: number;
    date?: Date | null;
  } | null;
  weakEvent?: {
    competitionId: number;
    name: string;
    maps: number;
    placement: number | null;
    rating: number;
    date?: Date | null;
  } | null;
  rmrEvent?: {
    competitionId: number;
    name: string;
    maps: number;
    placement: number | null;
    rating: number;
    date?: Date | null;
  } | null;
  signatureMatch?: {
    competitionId: number;
    name: string;
    opponentTeamId: number | null;
    opponentTeamName: string | null;
    round: number | null;
    totalRounds: number | null;
    maps: number;
    rating: number;
    teamScore: number | null;
    opponentScore: number | null;
    won: boolean | null;
    date?: Date | null;
  } | null;
  teams: Array<{
    id: number;
    name: string;
    blazon: string | null;
    maps: number;
  }>;
  mvpTournaments: Array<{
    competitionId: number;
    name: string;
    weight: number;
  }>;
  trophies: Array<{
    competitionId: number;
    name: string;
    teamId: number | null;
    teamName: string | null;
    weight: number;
  }>;
};
type TopPlayerOfYearHistory = {
  appearances: number;
  bestRank: number;
  firstYear: number;
  lastAppearance?: {
    rank: number;
    year: number;
  };
  previousYearRank?: number | null;
  years: number[];
};
type TopPlayerOfYearComparison = {
  above?: TopPlayerOfYearCandidate | null;
  below?: TopPlayerOfYearCandidate | null;
};
type MapPoolNewsEntry = {
  id: number;
  position: number | null;
  gameMap: {
    name: string;
  };
};

function toFlagCode(code?: string | null) {
  if (code === 'sa') return 'xsa';

  const normalized = code?.toLocaleLowerCase();
  const aliases: Record<string, string> = {
    uk: 'gb',
  };

  return normalized ? aliases[normalized] || normalized : null;
}

function teamName(team?: { name?: string | null } | null) {
  return team?.name || 'No Team';
}

function playerName(player?: { name?: string | null } | null) {
  return player?.name || 'an emerging player';
}

function playerAgeLabel(
  player?: { age?: number | null } | null,
  fallback = 'the player',
  sentenceStart = false,
  majorWins = 0,
) {
  if (majorWins > 0) {
    const title = majorWins === 1 ? 'Major Winner' : `${majorWins}x Major Winner`;

    return `${sentenceStart ? 'The' : 'the'} ${title}`;
  }

  return player?.age ? `${sentenceStart ? 'The' : 'the'} ${player.age}-year-old` : fallback;
}

function teamBlazon(team?: { blazon?: string | null } | null) {
  return team?.blazon || 'resources://blazonry/noteam.svg';
}

function playerImage(
  player?: { avatar?: string | null } | null,
  fallbackTeam?: { blazon?: string | null },
) {
  return player?.avatar || teamBlazon(fallbackTeam);
}

function isNoTeam(
  team?: { id?: number | null; name?: string | null; blazon?: string | null } | null,
) {
  return (
    !team ||
    team.id == null ||
    team.name?.toLocaleLowerCase() === 'no team' ||
    team.blazon?.includes('noteam.svg')
  );
}

function toRelatedTeam(
  team?: { id?: number | null; name?: string | null; blazon?: string | null } | null,
) {
  return isNoTeam(team)
    ? null
    : {
        id: team.id,
        name: team.name,
        blazon: team.blazon,
      };
}

function toRelatedPlayer(player?: {
  id?: number | null;
  name?: string | null;
  avatar?: string | null;
  country?: { code?: string | null } | null;
}) {
  return player?.id
    ? {
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        flagCode: toFlagCode(player.country?.code),
      }
    : null;
}

function uniqueRelatedEntities<T extends { id?: number | null }>(entities: Array<T | null>) {
  const unique = new Map<number, T>();

  entities.forEach((entity) => {
    if (entity?.id != null && !unique.has(entity.id)) {
      unique.set(entity.id, entity);
    }
  });

  return [...unique.values()];
}

function getCompetitionFlagCode(competition?: NewsCompetition | null) {
  if (!competition) {
    return null;
  }

  return Util.getCompetitionDisplayLocationCountryCode({
    federationSlug: competition.federation.slug,
    lan: competition.tier.lan,
    location: competition.location,
  });
}

function getCompetitionLogo(
  competition?: {
    federation: { slug: string };
    location?: string | null;
    organizer?: string | null;
    tier: { slug: string };
  } | null,
) {
  if (!competition) {
    return 'resources://competitions/league-pro-world.png';
  }

  return Util.getCompetitionLogo(competition.tier.slug, competition.federation.slug, {
    location: competition.location,
    organizer: competition.organizer,
  });
}

function getTransferStoryDate(transfer: TransferSeed, fallback: Date) {
  const destinationId = transfer.from?.id;
  const matchingStint = destinationId
    ? transfer.target.careerStints.find((stint) => stint.teamId === destinationId)
    : null;

  return matchingStint?.startedAt || transfer.offers[0]?.createdAt || fallback;
}

function findCareerStintForTeam(
  player: {
    careerStints?: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter?: boolean | null;
      team?: { id?: number | null; name?: string | null } | null;
      teamId?: number | null;
    }>;
  },
  teamId?: number | null,
  date?: Date | string,
) {
  if (!teamId) {
    return null;
  }

  const lookupDate = date ? new Date(date) : null;

  return (
    player.careerStints?.find((stint) => {
      if (stint.teamId !== teamId) {
        return false;
      }

      if (!lookupDate) {
        return true;
      }

      const startedAt = new Date(stint.startedAt);
      const endedAt = stint.endedAt ? new Date(stint.endedAt) : null;

      return startedAt <= lookupDate && (!endedAt || endedAt >= startOfDay(lookupDate));
    }) || null
  );
}

function findPreviousCareerStint(
  player: {
    careerStints?: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter?: boolean | null;
      team?: { id?: number | null; name?: string | null } | null;
      teamId?: number | null;
    }>;
  },
  currentTeamId?: number | null,
  date?: Date,
) {
  const cutoff = date ? startOfDay(date) : null;

  return (
    player.careerStints
      ?.filter((stint) => {
        if (!stint.teamId || stint.teamId === currentTeamId) {
          return false;
        }

        if (!cutoff) {
          return true;
        }

        return new Date(stint.startedAt) <= cutoff;
      })
      .sort((a, b) => {
        const aTime = new Date(a.endedAt || a.startedAt).getTime();
        const bTime = new Date(b.endedAt || b.startedAt).getTime();

        return bTime - aTime;
      })[0] || null
  );
}

function findRecentStarterStintForTeam(
  player: {
    careerStints?: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter?: boolean | null;
      team?: { id?: number | null; name?: string | null } | null;
      teamId?: number | null;
    }>;
  },
  teamId?: number | null,
  date?: Date | string,
) {
  if (!teamId) {
    return null;
  }

  const cutoff = date ? endOfDay(new Date(date)) : null;

  return (
    player.careerStints
      ?.filter((stint) => {
        if (stint.teamId !== teamId || !stint.starter) {
          return false;
        }

        return cutoff ? new Date(stint.startedAt) <= cutoff : true;
      })
      .sort((a, b) => {
        const aTime = new Date(a.endedAt || a.startedAt).getTime();
        const bTime = new Date(b.endedAt || b.startedAt).getTime();

        return bTime - aTime;
      })[0] || null
  );
}

function findContinuousCareerSpellForTeam(
  player: {
    careerStints?: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter?: boolean | null;
      team?: { id?: number | null; name?: string | null } | null;
      teamId?: number | null;
    }>;
  },
  teamId?: number | null,
  date?: Date | string,
) {
  if (!teamId || !player.careerStints?.length) {
    return null;
  }

  const lookupDate = date ? startOfDay(new Date(date)) : null;
  const stints = player.careerStints
    .filter((stint) => (lookupDate ? new Date(stint.startedAt) <= endOfDay(lookupDate) : true))
    .slice()
    .sort((a, b) => {
      const timeDiff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();

      return (
        timeDiff ||
        new Date(a.endedAt || a.startedAt).getTime() - new Date(b.endedAt || b.startedAt).getTime()
      );
    });
  const anchorIndex = (() => {
    for (let index = stints.length - 1; index >= 0; index -= 1) {
      const stint = stints[index];

      if (stint.teamId !== teamId) {
        continue;
      }

      if (!lookupDate) {
        return index;
      }

      const startedAt = new Date(stint.startedAt);
      const endedAt = stint.endedAt ? new Date(stint.endedAt) : null;

      if (startedAt <= endOfDay(lookupDate) && (!endedAt || endedAt >= lookupDate)) {
        return index;
      }
    }

    return -1;
  })();

  if (anchorIndex < 0) {
    return null;
  }

  let firstIndex = anchorIndex;

  while (firstIndex > 0) {
    const previous = stints[firstIndex - 1];
    const current = stints[firstIndex];

    if (previous.teamId !== teamId) {
      break;
    }

    const previousEndedAt = previous.endedAt ? new Date(previous.endedAt) : null;
    const currentStartedAt = startOfDay(new Date(current.startedAt));

    if (!previousEndedAt || previousEndedAt < new Date(currentStartedAt.getTime() - 86_400_000)) {
      break;
    }

    firstIndex -= 1;
  }

  const spellStints = stints.slice(firstIndex, anchorIndex + 1);
  const firstStint = spellStints[0];
  const anchorStint = spellStints.at(-1);

  return firstStint && anchorStint
    ? {
        endedAt: lookupDate || anchorStint.endedAt || new Date(),
        startedAt: firstStint.startedAt,
        stints: spellStints,
        currentStint: anchorStint,
      }
    : null;
}

function formatBenchDuration(startedAt?: Date | string | null, endedAt?: Date | string | null) {
  if (!startedAt || !endedAt) {
    return null;
  }

  const days = Math.max(
    1,
    Math.round(
      (startOfDay(new Date(endedAt)).getTime() - startOfDay(new Date(startedAt)).getTime()) /
        86_400_000,
    ),
  );

  if (days < 14) {
    return `${days} day${days === 1 ? '' : 's'}`;
  }

  if (days < 56) {
    const weeks = Math.min(8, Math.max(3, Math.round(days / 7)));
    return `${weeks} weeks`;
  }

  if (days < 730) {
    const months = Math.min(24, Math.max(2, Math.round(days / 30)));
    return `${months} months`;
  }

  const years = Math.max(2, Math.round(days / 365));
  return `${years} years`;
}

function formatContractDuration(startedAt?: Date | string | null, endedAt?: Date | string | null) {
  if (!startedAt || !endedAt) {
    return null;
  }

  const days = Math.max(
    1,
    Math.round(
      (startOfDay(new Date(endedAt)).getTime() - startOfDay(new Date(startedAt)).getTime()) /
        86_400_000,
    ),
  );

  if (days < 14) {
    return `${days} day${days === 1 ? '' : 's'}`;
  }

  if (days < 56) {
    const weeks = Math.min(8, Math.max(3, Math.round(days / 7)));
    return `${weeks} weeks`;
  }

  if (days < 720) {
    const months = Math.min(23, Math.max(2, Math.round(days / 30)));
    return `${months} months`;
  }

  const years = Math.max(2, Math.round(days / 365));
  return `${years} years`;
}

function scoreLine(match: MatchSeed) {
  return match.competitors.map((competitor) => competitor.score ?? 0).join(' - ') || '0 - 0';
}

function getCompetitionName(match: MatchSeed) {
  return match.competition?.tier?.league?.name || match.competition?.tier?.name || 'LIGA';
}

function isQualifierCompetition(competition?: NewsCompetition | null) {
  return Boolean(competition?.tier.slug.includes('qualifier'));
}

function isEseaNormalCompetition(competition?: NewsCompetition | null) {
  return (
    competition?.tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE &&
    !competition.tier.slug.includes('playoffs')
  );
}

function isEseaPlayoffCompetition(competition?: NewsCompetition | null) {
  return (
    competition?.tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE &&
    [Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS, Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS].includes(
      competition.tier.slug as Constants.TierSlug,
    )
  );
}

function shouldSkipEseaOceaniaPlayoffMatch(
  match: MatchSeed,
  allowedFinalMatchIds = new Set<number>(),
) {
  return (
    isEseaPlayoffCompetition(match.competition) &&
    match.competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE &&
    !allowedFinalMatchIds.has(match.id)
  );
}

function getEseaDivisionName(tierSlug?: string | null) {
  if (tierSlug === Constants.TierSlug.LEAGUE_ADVANCED) {
    return 'ESEA Advanced';
  }

  if (tierSlug === Constants.TierSlug.LEAGUE_MAIN) {
    return 'ESEA Main';
  }

  if (tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS) {
    return 'ESEA Advanced Playoffs';
  }

  if (tierSlug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS) {
    return 'ESEA Main Playoffs';
  }

  return 'ESEA';
}

function getFederationLabel(slug?: string | null) {
  const labels: Partial<Record<Constants.FederationSlug, string>> = {
    [Constants.FederationSlug.ESPORTS_EUROPA]: 'Europe',
    [Constants.FederationSlug.ESPORTS_AMERICAS]: 'Americas',
    [Constants.FederationSlug.ESPORTS_ASIA]: 'Asia',
    [Constants.FederationSlug.ESPORTS_OCE]: 'Oceania',
  };

  return labels[slug as Constants.FederationSlug] || slug || 'World';
}

function getRoundLabel(match: MatchSeed) {
  if (match.round) {
    return `round ${match.round}`;
  }

  return match.competition?.tier?.groupSize ? 'group stage' : 'playoffs';
}

function pickVariant<T>(items: T[], seed: number) {
  return items[Math.abs(seed) % items.length];
}

function seededNumber(seed: number, salt: number) {
  const value = Math.sin(seed * 999 + salt * 97) * 10000;

  return value - Math.floor(value);
}

function seededInt(seed: number, salt: number, min: number, max: number) {
  return min + Math.floor(seededNumber(seed, salt) * (max - min + 1));
}

function stylizeMapName(map: string) {
  const explicitNames: Record<string, string> = {
    de_ancient: 'Ancient',
    de_anubis: 'Anubis',
    de_cache: 'Cache',
    de_cbble: 'Cobblestone',
    de_cbble_cz: 'Cobblestone',
    de_cpl_fire: 'Fire',
    de_cpl_mill: 'Mill',
    de_cpl_strike: 'Mirage',
    de_czl_freight: 'Freight',
    de_czl_karnak: 'Karnak',
    de_czl_silo: 'Silo',
    de_dust2: 'Dust II',
    de_dust2_cz: 'Dust II',
    de_inferno: 'Inferno',
    de_inferno_cz: 'Inferno',
    de_mirage: 'Mirage',
    de_nuke: 'Nuke',
    de_overpass: 'Overpass',
    de_russka: 'Russka',
    de_russka_cz: 'Russka',
    de_train: 'Train',
    de_tuscan: 'Tuscan',
    de_vertigo: 'Vertigo',
  };

  return (
    explicitNames[map] ||
    map
      .replace(/^de_/, '')
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

function formatNewsDate(date: Date) {
  return `${format(date, 'MMMM')} ${Util.toOrdinalSuffix(format(date, 'd'))}`;
}

function formatDurationAsCompound(duration: string) {
  const match = duration.match(/^(\d+) (days|weeks|months|years)$/);

  if (!match) {
    return duration;
  }

  return `${match[1]}-${match[2].slice(0, -1)}`;
}

function retirementHeadline(player: string, seed: number) {
  return pickVariant(
    [
      `${player} retires from competitive play`,
      `${player} announces retirement`,
      `${player} calls time on career`,
      `${player} ends competitive career`,
      `${player} steps away from competition`,
      `${player} hangs up the mouse`,
      `${player} retires from Counter-Strike`,
      `${player} brings career to an end`,
      `${player} bows out of competition`,
      `${player} ends career`,
      `${player} walks away from professional play`,
      `${player} closes the chapter on career`,
      `${player} officially retires`,
      `${player} steps down from professional play`,
      `${player} concludes competitive career`,
      `${player} calls an end to playing career`,
      `${player} leaves competitive scene`,
      `${player} retires from professional Counter-Strike`,
      `${player} ends run as professional player`,
      `${player} says farewell to competition`,
    ],
    seed,
  );
}

function retirementSummary(player: string, seed: number) {
  return pickVariant(
    [
      `${player} brings the curtain down on his playing career`,
      `${player} steps away from the server after a long spell in competition`,
      `${player} closes the book on his time as a professional player`,
      `${player} leaves active competition behind`,
      `${player} moves on from professional play`,
      `${player} calls time on life as an active competitor`,
      `${player} ends his journey as a professional player`,
      `${player} steps away from the competitive scene`,
      `${player} concludes his time in professional competition`,
      `${player} bows out from active play`,
      `${player} leaves the professional scene behind`,
      `${player} brings his time as an active player to a close`,
      `${player} moves away from competitive Counter-Strike`,
      `${player} ends his chapter as an active competitor`,
      `${player} steps off the competitive stage`,
      `${player} draws a line under his playing career`,
      `${player} signs off from professional competition`,
      `${player} exits the scene as an active player`,
      `${player} closes out his time in the professional game`,
      `${player} walks away from active competition`,
    ],
    seed + 7,
  );
}

function formatMapIconName(map: string) {
  return map
    .replace(/^de_/, '')
    .replace(/_cz$/, '')
    .replace(/^dust2$/, 'dust2')
    .replace(/^cpl_strike$/, 'mirage')
    .replace(/^cpl_mill$/, 'ancient')
    .replace(/^cpl_fire$/, 'inferno')
    .replace(/^cbble$/, 'cache');
}

function getCompetitionYear(competition: { season?: number | null }) {
  return 2025 + (competition.season || 0);
}

function getMvpTournamentLabel(
  competition: CompetitionLinkTarget,
  options?: { genericMajor?: boolean },
) {
  if (options?.genericMajor && Util.isMajorStageTier(competition.tier.slug)) {
    return 'Majors';
  }

  const city = Util.getCompetitionHostingLocationCity(competition.location);
  const year = getCompetitionYear(competition);

  if (Util.isMajorStageTier(competition.tier.slug)) {
    return [Util.getMajorEventDisplayName(competition.location, competition.organizer), year]
      .filter(Boolean)
      .join(' ');
  }

  if (competition.tier.slug === Constants.TierSlug.BLAST_FINALS) {
    return ['BLAST Finals', city, year].filter(Boolean).join(' ');
  }

  if (competition.tier.slug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS) {
    return ['IEM Cologne', year].filter(Boolean).join(' ');
  }

  if (competition.tier.slug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS) {
    return ['IEM Krakow', year].filter(Boolean).join(' ');
  }

  if (competition.tier.slug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS) {
    return ['ESL Pro League', city, year].filter(Boolean).join(' ');
  }

  return [getCompetitionNewsName(competition, { trophy: true }), city, year]
    .filter(Boolean)
    .join(' ');
}

function getMapChartColor(map: string) {
  const colors: Record<string, string> = {
    de_mirage: '#2f7fbd',
    de_inferno: '#2f9097',
    de_nuke: '#38a06a',
    de_dust2: '#3fac59',
    de_dust2_cz: '#3fac59',
    de_overpass: '#85a83f',
    de_ancient: '#aaa53a',
    de_train: '#c49a2c',
    de_cache: '#eea72a',
    de_vertigo: '#e28c1c',
    de_anubis: '#d46914',
  };

  return colors[map] || '#8ba3b8';
}

async function getMapSeasonUsage(lastSeason: number | null, removedMap: string) {
  const games = await DatabaseClient.prisma.game.findMany({
    select: {
      map: true,
    },
    where: {
      match: {
        status: Constants.MatchStatus.COMPLETED,
        ...(lastSeason
          ? {
              competition: {
                season: lastSeason,
              },
            }
          : {}),
      },
    },
  });
  const counts = games.reduce<Map<string, number>>((acc, game) => {
    acc.set(game.map, (acc.get(game.map) || 0) + 1);
    return acc;
  }, new Map());
  const rankedMaps = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const rankIndex = rankedMaps.findIndex(([map]) => map === removedMap);

  return {
    count: counts.get(removedMap) || 0,
    rank: rankIndex >= 0 ? rankIndex + 1 : rankedMaps.length + 1,
  };
}

async function getMapUsageCounts(lastSeason: number | null, maps: string[]) {
  const games = await DatabaseClient.prisma.game.findMany({
    select: {
      map: true,
    },
    where: {
      map: {
        in: maps,
      },
      match: {
        status: Constants.MatchStatus.COMPLETED,
        ...(lastSeason
          ? {
              competition: {
                season: lastSeason,
              },
            }
          : {}),
      },
    },
  });
  const counts = games.reduce<Map<string, number>>((acc, game) => {
    acc.set(game.map, (acc.get(game.map) || 0) + 1);
    return acc;
  }, new Map());

  return maps
    .map((map) => ({
      color: getMapChartColor(map),
      map,
      name: stylizeMapName(map),
      plays: counts.get(map) || 0,
    }))
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
}

async function getMapLastPlayedYear(map: string, before: Date) {
  const game = await DatabaseClient.prisma.game.findFirst({
    select: {
      match: {
        select: {
          date: true,
        },
      },
    },
    where: {
      map,
      match: {
        date: {
          lt: startOfDay(before),
        },
        status: Constants.MatchStatus.COMPLETED,
      },
    },
    orderBy: {
      match: {
        date: 'desc',
      },
    },
  });

  return game?.match?.date ? new Date(game.match.date).getFullYear() : null;
}

async function getMapFirstPlayedInCurrentSpell(map: string, lastSeason: number | null) {
  const game = await DatabaseClient.prisma.game.findFirst({
    select: {
      match: {
        select: {
          date: true,
        },
      },
    },
    where: {
      map,
      match: {
        status: Constants.MatchStatus.COMPLETED,
        ...(lastSeason
          ? {
              competition: {
                season: lastSeason,
              },
            }
          : {}),
      },
    },
    orderBy: {
      match: {
        date: 'asc',
      },
    },
  });

  return game?.match?.date || null;
}

function isAwper(player?: { role?: string | null } | null) {
  const normalized = player?.role?.toLocaleUpperCase();

  return normalized === Constants.PlayerRole.SNIPER || normalized === Constants.UserRole.AWPER;
}

function getTeamIdentity(players: Array<{ country?: { code?: string | null } | null }>) {
  const counts = new Map<string, number>();
  let cisCount = 0;

  for (const player of players) {
    const code = toFlagCode(player.country?.code);

    if (code) {
      counts.set(code, (counts.get(code) || 0) + 1);
      if (CIS_COUNTRY_CODES.has(code)) {
        cisCount += 1;
      }
    }
  }

  const [countryCode, count] =
    [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || [];
  const isNational = Boolean(countryCode && count >= 3);
  const isCisNational = cisCount >= 3 && cisCount >= Math.ceil(players.length * 0.6);

  return {
    countryCode,
    isNational: isNational || isCisNational,
    isInternational: players.length > 0 && !isNational && !isCisNational,
  };
}

function formatRating(rating: number) {
  return rating.toFixed(2);
}

function getRatingBucket(rating: number) {
  if (rating > 1.15) {
    return 'GREAT';
  }

  if (rating > 1.05) {
    return 'GOOD';
  }

  if (rating > 0.9) {
    return 'MIXED';
  }

  return 'POOR';
}

function mapCountLabel(count: number) {
  return `${count} map${count === 1 ? '' : 's'}`;
}

function titleNoun(count: number) {
  return count === 1 ? 'a title' : 'titles';
}

function victoryNoun(count: number) {
  return count === 1 ? 'a victory' : 'victories';
}

function escapeMarkdownLinkText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
}

function teamLink(team?: { id?: number | null; name?: string | null } | null) {
  const name = teamName(team);

  return team?.id
    ? `**[${escapeMarkdownLinkText(name)}](/teams?teamId=${team.id})**`
    : `**${name}**`;
}

function playerLink(player?: { id?: number | null; name?: string | null } | null) {
  const name = playerName(player);

  return player?.id
    ? `**[${escapeMarkdownLinkText(name)}](/players?playerId=${player.id})**`
    : `**${name}**`;
}

function cleanCompetitionNewsName(name: string) {
  return name.replace(/\s+world$/i, '').trim();
}

function getCompetitionNewsName(
  competition: {
    federation?: { slug?: string | null } | null;
    location?: string | null;
    organizer?: string | null;
    tier: { league?: { name?: string | null } | null; name?: string | null; slug?: string | null };
  },
  options?: { trophy?: boolean },
) {
  const hostedName = Util.getHostedEventDisplayName(competition.tier.slug, competition.location);
  const rawName = (() => {
    if (hostedName) {
      return hostedName;
    }

    if (Util.isMajorStageTier(competition.tier.slug)) {
      return Util.getMajorEventDisplayName(competition.location, competition.organizer);
    }

    const name =
      Util.getCompetitionDisplayName(competition.tier.league?.name, competition.tier.slug) ||
      competition.tier.name ||
      competition.tier.league?.name ||
      'LIGA';
    const region = getFederationLabel(competition.federation?.slug);

    return region &&
      region !== 'World' &&
      !name.toLocaleLowerCase().includes(region.toLocaleLowerCase())
      ? `${name} ${region}`
      : name;
  })();

  const cleanedName = cleanCompetitionNewsName(rawName);

  return options?.trophy ? cleanedName.replace(/\s+Playoffs\b/gi, '').trim() : cleanedName;
}

type CompetitionLinkTarget = {
  federation?: { slug?: string | null } | null;
  federationId?: number | null;
  id?: number | null;
  location?: string | null;
  organizer?: string | null;
  season?: number | null;
  tier: {
    id?: number | null;
    league?: { name?: string | null } | null;
    name?: string | null;
    slug?: string | null;
  };
};

function competitionLink(competition: CompetitionLinkTarget, label?: string) {
  const name = label || getCompetitionNewsName(competition, { trophy: true });

  return competition.id &&
    competition.federationId &&
    competition.season != null &&
    competition.tier.id
    ? `[**${escapeMarkdownLinkText(name)}**](/competitions?competitionId=${competition.id}&federationId=${competition.federationId}&season=${competition.season}&tierId=${competition.tier.id})`
    : `**${name}**`;
}

function formatLinkedList(items: string[]) {
  if (items.length <= 1) {
    return items[0] || '';
  }

  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }

  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function formatRepeatCount(count: number) {
  if (count === 2) {
    return 'twice';
  }

  if (count === 3) {
    return 'three times';
  }

  return `${count} times`;
}

function formatMajorCompetitionTitleLink(competition: CompetitionLinkTarget) {
  const city = Util.getCompetitionHostingLocationCity(competition.location);
  const organizer = competition.organizer || 'LIGA';
  const useInVariation = Boolean((competition.id ?? competition.season ?? 0) % 2);

  if (city && useInVariation) {
    return `the ${competitionLink(competition, `${organizer} Major`)} in ${competitionLink(
      competition,
      city,
    )}`;
  }

  return `the ${competitionLink(competition, Util.getMajorEventDisplayName(competition.location, organizer))}`;
}

function getCompetitionTitleGroup(competition: CompetitionLinkTarget) {
  const isMajor = Util.isMajorStageTier(competition.tier.slug);

  if (isMajor) {
    const label = formatMajorCompetitionTitleLink(competition);

    return {
      key: `major:${competition.id ?? getCompetitionNewsName(competition, { trophy: true })}`,
      label,
      repeatLabel: label,
      collapseRepeats: false,
    };
  }

  const hostedTitle = Util.getHostedEventTitleDisplayName(competition.tier.slug);
  const repeatLabel = hostedTitle || getCompetitionNewsName(competition, { trophy: true });

  return {
    key: repeatLabel.toLocaleLowerCase(),
    label: competitionLink(competition),
    repeatLabel: competitionLink(competition, repeatLabel),
    collapseRepeats: true,
  };
}

function formatCompetitionTitleList(
  titles: Array<{
    competition: CompetitionLinkTarget;
  }>,
) {
  const groupedTitles = titles.reduce<
    Array<{
      collapseRepeats: boolean;
      key: string;
      label: string;
      repeatLabel: string;
      count: number;
    }>
  >((groups, title) => {
    const titleGroup = getCompetitionTitleGroup(title.competition);
    const key = titleGroup.key.toLocaleLowerCase();
    const existing = groups.find((group) => group.key === key);

    if (existing && titleGroup.collapseRepeats) {
      existing.count += 1;
      return groups;
    }

    groups.push({
      collapseRepeats: titleGroup.collapseRepeats,
      key,
      label: titleGroup.label,
      repeatLabel: titleGroup.repeatLabel,
      count: 1,
    });

    return groups;
  }, []);

  return formatLinkedList(
    groupedTitles.map((title) =>
      title.collapseRepeats && title.count > 1
        ? `${title.repeatLabel} ${formatRepeatCount(title.count)}`
        : title.label,
    ),
  );
}

function isExcludedTitleCompetition(competition: {
  tier: { name?: string | null; slug?: string | null };
}) {
  const slug = competition.tier.slug?.toLocaleLowerCase() || '';
  const name = competition.tier.name?.toLocaleLowerCase() || '';

  return (
    slug.includes('qualifier') ||
    slug.includes('rmr') ||
    name.includes('qualifier') ||
    name.includes('rmr')
  );
}

async function getPlayerMajorWinCount(
  player?: {
    id?: number | null;
    careerStints?: Parameters<typeof findCareerStintForTeam>[0]['careerStints'];
  } | null,
  beforeDate?: Date,
) {
  if (!player?.id) {
    return 0;
  }

  const [careerStints, titles] = await Promise.all([
    DatabaseClient.prisma.careerStint.findMany({
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
      where: {
        playerId: player.id,
      },
    }),
    DatabaseClient.prisma.competitionToTeam.findMany({
      include: {
        competition: {
          include: {
            competitors: true,
            matches: {
              orderBy: [{ date: 'desc' }, { id: 'desc' }],
              include: {
                competitors: true,
              },
              take: 1,
            },
            tier: true,
          },
        },
      },
      where: {
        position: 1,
        teamId: {
          not: null,
        },
        competition: {
          status: Constants.CompetitionStatus.COMPLETED,
          tier: {
            slug: Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
          },
          matches: beforeDate
            ? {
                some: {
                  date: {
                    lte: beforeDate,
                  },
                },
              }
            : undefined,
        },
      },
    }),
  ]);
  const playerWithStints = { ...player, careerStints };
  const wonMajorCompetitionIds = new Set<number>();

  for (const title of titles) {
    const teamId = title.teamId;
    const championshipMatch = title.competition.matches[0];

    if (!teamId || !championshipMatch) {
      continue;
    }

    let winnerTeamId = title.competition.competitors?.find(
      (competitor) => competitor.position === 1,
    )?.teamId;

    if (!winnerTeamId && championshipMatch.competitors.length >= 2) {
      const ordered = [...championshipMatch.competitors].sort(
        (a, b) => (b.score ?? 0) - (a.score ?? 0),
      );
      winnerTeamId = ordered[0]?.teamId;
    }

    if (winnerTeamId !== teamId || (beforeDate && championshipMatch.date > beforeDate)) {
      continue;
    }

    if (!findCareerStintForTeam(playerWithStints, teamId, championshipMatch.date)?.starter) {
      continue;
    }

    wonMajorCompetitionIds.add(title.competitionId);
  }

  return wonMajorCompetitionIds.size;
}

async function getTopTeamIds(limit = TOP_TRANSFER_TEAM_COUNT) {
  const teams = await DatabaseClient.prisma.team.findMany({
    orderBy: [{ elo: 'desc' }, { id: 'asc' }],
    select: { id: true },
    take: limit,
  });

  return new Set(teams.map((team) => team.id));
}

async function getTransferShortTeamIds() {
  const rankedTeams = await DatabaseClient.prisma.team.findMany({
    orderBy: [{ elo: 'desc' }, { id: 'asc' }],
    select: {
      id: true,
      tier: true,
      competitionFederation: {
        select: {
          slug: true,
        },
      },
      country: {
        select: {
          continent: {
            select: {
              federation: {
                select: {
                  slug: true,
                },
              },
            },
          },
        },
      },
    },
    where: {
      OR: [
        {
          competitionFederation: {
            is: {
              slug: {
                in: [
                  Constants.FederationSlug.ESPORTS_EUROPA,
                  Constants.FederationSlug.ESPORTS_AMERICAS,
                  Constants.FederationSlug.ESPORTS_ASIA,
                  Constants.FederationSlug.ESPORTS_OCE,
                ],
              },
            },
          },
        },
        {
          competitionFederationId: null,
          country: {
            continent: {
              federation: {
                slug: {
                  in: [
                    Constants.FederationSlug.ESPORTS_EUROPA,
                    Constants.FederationSlug.ESPORTS_AMERICAS,
                    Constants.FederationSlug.ESPORTS_ASIA,
                    Constants.FederationSlug.ESPORTS_OCE,
                  ],
                },
              },
            },
          },
        },
      ],
    },
  });
  const eligibleTeamIds = new Set<number>();
  const asiaNonEpl: number[] = [];
  const oceaniaNonEpl: number[] = [];

  for (const team of rankedTeams) {
    const federationSlug =
      team.competitionFederation?.slug || team.country.continent.federation.slug;
    const tier = team.tier;

    if (
      tier === ADVANCED_TIER_INDEX &&
      (federationSlug === Constants.FederationSlug.ESPORTS_EUROPA ||
        federationSlug === Constants.FederationSlug.ESPORTS_AMERICAS)
    ) {
      eligibleTeamIds.add(team.id);
    }

    if (tier === MAIN_TIER_INDEX && federationSlug === Constants.FederationSlug.ESPORTS_EUROPA) {
      eligibleTeamIds.add(team.id);
    }

    if (federationSlug === Constants.FederationSlug.ESPORTS_ASIA) {
      if (tier === PRO_TIER_INDEX) {
        eligibleTeamIds.add(team.id);
      } else {
        asiaNonEpl.push(team.id);
      }
    }

    if (federationSlug === Constants.FederationSlug.ESPORTS_OCE) {
      if (tier === PRO_TIER_INDEX) {
        eligibleTeamIds.add(team.id);
      } else {
        oceaniaNonEpl.push(team.id);
      }
    }
  }

  asiaNonEpl.slice(0, 5).forEach((teamId) => eligibleTeamIds.add(teamId));
  oceaniaNonEpl.slice(0, 3).forEach((teamId) => eligibleTeamIds.add(teamId));

  return eligibleTeamIds;
}

async function getRecentCompletedMatches(date: Date) {
  const from = startOfDay(date);
  const to = endOfDay(date);

  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: {
            include: {
              team: {
                include: {
                  country: true,
                },
              },
            },
          },
          federation: true,
          tier: {
            include: {
              league: true,
            },
          },
        },
      },
      competitors: {
        include: {
          team: {
            include: {
              country: true,
            },
          },
        },
      },
      games: {
        include: {
          teams: true,
        },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    take: 100,
    where: {
      competitionId: { not: null },
      date: {
        gte: from.toISOString(),
        lte: to.toISOString(),
      },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
    },
  });
}

async function getCompletedBlastFinalsMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 16,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: { tier: { slug: Constants.TierSlug.BLAST_FINALS } },
    },
  });
}

const IEM_EVENT_CONFIGS = [
  {
    key: 'iem-cologne',
    name: 'IEM Cologne',
    groupA: Constants.TierSlug.IEM_COLOGNE_GROUP_A,
    groupB: Constants.TierSlug.IEM_COLOGNE_GROUP_B,
    playoffs: Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
  },
  {
    key: 'iem-krakow',
    name: 'IEM Krakow',
    groupA: Constants.TierSlug.IEM_KRAKOW_GROUP_A,
    groupB: Constants.TierSlug.IEM_KRAKOW_GROUP_B,
    playoffs: Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
  },
] as const;

const IEM_DAILY_TIER_SLUGS = IEM_EVENT_CONFIGS.flatMap((event) => [
  event.groupA,
  event.groupB,
  event.playoffs,
]);

async function getCompletedIemEventMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 32,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: { tier: { slug: { in: IEM_DAILY_TIER_SLUGS } } },
    },
  });
}

const FINAL_ONLY_EVENT_CONFIGS = [
  {
    key: 'cct-global-finals',
    name: 'CCT Global Finals',
    tierSlug: Constants.TierSlug.CCT_GLOBAL_FINALS,
  },
  {
    key: 'esl-challenger',
    name: 'ESL Challenger',
    tierSlug: Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  },
] as const;

const FINAL_ONLY_EVENT_TIER_SLUGS = FINAL_ONLY_EVENT_CONFIGS.map((event) => event.tierSlug);

const MAJOR_STAGE_CONFIGS: Array<{
  stage: MajorStage;
  tierSlug: Constants.TierSlug;
}> = [
  { stage: 'challengers', tierSlug: Constants.TierSlug.MAJOR_CHALLENGERS_STAGE },
  { stage: 'legends', tierSlug: Constants.TierSlug.MAJOR_LEGENDS_STAGE },
  { stage: 'champions', tierSlug: Constants.TierSlug.MAJOR_CHAMPIONS_STAGE },
];

const MAJOR_STAGE_TIER_SLUGS = MAJOR_STAGE_CONFIGS.map((stage) => stage.tierSlug);

const RMR_DAILY_CONFIGS: Array<{
  kind: RmrKind;
  legendsSpots: number;
  name: string;
  spots: number;
  tierSlug: Constants.TierSlug;
}> = [
  {
    kind: 'europe-a',
    legendsSpots: 4,
    name: 'Europe RMR A',
    spots: 8,
    tierSlug: Constants.TierSlug.MAJOR_EUROPE_RMR_A,
  },
  {
    kind: 'europe-b',
    legendsSpots: 3,
    name: 'Europe RMR B',
    spots: 8,
    tierSlug: Constants.TierSlug.MAJOR_EUROPE_RMR_B,
  },
  {
    kind: 'americas',
    legendsSpots: 1,
    name: 'Americas RMR',
    spots: 5,
    tierSlug: Constants.TierSlug.MAJOR_AMERICAS_RMR,
  },
  {
    kind: 'asia',
    legendsSpots: 0,
    name: 'Asia RMR',
    spots: 3,
    tierSlug: Constants.TierSlug.MAJOR_ASIA_RMR,
  },
];

const RMR_DAILY_TIER_SLUGS = RMR_DAILY_CONFIGS.map((event) => event.tierSlug);

async function getCompletedFinalOnlyEventMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 8,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: {
        status: Constants.CompetitionStatus.COMPLETED,
        tier: { slug: { in: FINAL_ONLY_EVENT_TIER_SLUGS } },
      },
    },
  });
}

async function getCompletedMajorStageMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 24,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: { tier: { slug: { in: MAJOR_STAGE_TIER_SLUGS } } },
    },
  });
}

async function getCompletedRmrMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 48,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: { tier: { slug: { in: RMR_DAILY_TIER_SLUGS } } },
    },
  });
}

async function getCompletedEslProLeagueMatches(date: Date): Promise<MatchSeed[]> {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          competitors: { include: { team: { include: { country: true } } } },
          federation: true,
          tier: { include: { league: true } },
        },
      },
      competitors: { include: { team: { include: { country: true } } } },
      games: {
        include: { teams: true },
        orderBy: [{ num: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 24,
    where: {
      date: { gte: startOfDay(date), lte: endOfDay(date) },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
      competition: {
        tier: {
          slug: {
            in: [Constants.TierSlug.LEAGUE_PRO, Constants.TierSlug.LEAGUE_PRO_PLAYOFFS],
          },
        },
      },
    },
  });
}

async function getCompletedTransfersForNews() {
  return DatabaseClient.prisma.transfer.findMany({
    include: {
      from: {
        include: {
          country: {
            include: {
              continent: true,
            },
          },
          players: {
            include: {
              country: true,
            },
            orderBy: [{ starter: 'desc' }, { xp: 'desc' }, { elo: 'desc' }, { id: 'asc' }],
          },
        },
      },
      to: {
        include: {
          country: {
            include: {
              continent: true,
            },
          },
          players: {
            include: {
              country: true,
            },
            orderBy: [{ starter: 'desc' }, { xp: 'desc' }, { elo: 'desc' }, { id: 'asc' }],
          },
        },
      },
      target: {
        include: {
          careerStints: {
            include: {
              team: true,
            },
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            take: 24,
          },
          country: true,
          team: true,
        },
      },
      offers: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
    orderBy: [{ id: 'desc' }],
    take: 40,
    where: {
      status: {
        in: [
          Constants.TransferStatus.TEAM_ACCEPTED,
          Constants.TransferStatus.PLAYER_ACCEPTED,
          Constants.TransferStatus.EXPIRED,
        ],
      },
    },
  });
}

async function getCompetitionMvpSeedsForNews(publishedAt: Date, mvps: CompetitionMvpSeed[]) {
  const storyDates = new Map<number, Date>(
    await Promise.all(
      mvps.map(
        async (mvp) =>
          [mvp.competitionId, await getCompetitionMvpStoryDate(mvp.competitionId, publishedAt)] as [
            number,
            Date,
          ],
      ),
    ),
  );

  return mvps
    .filter(
      (mvp) => new Date(storyDates.get(mvp.competitionId) || publishedAt) <= endOfDay(publishedAt),
    )
    .sort(
      (a, b) =>
        (b.competition.season || 0) - (a.competition.season || 0) ||
        b.competitionId - a.competitionId ||
        b.id - a.id,
    );
}

function isTopPlayersOfYearDate(publishedAt: Date) {
  return publishedAt.getMonth() === 11 && publishedAt.getDate() === 31;
}

/**
 * Cheap daily check for automatic stories. The full generator loads standings,
 * transfers, and MVP history, so only invoke it when a story can actually be
 * due on this in-game date.
 */
export async function hasAutomaticItemsDue(date: Date) {
  if (isTopPlayersOfYearDate(date)) {
    return true;
  }

  const from = startOfDay(date);
  const to = endOfDay(date);
  const [
    acceptedTransfer,
    expiredTransfer,
    eseaMainFinal,
    blastFinalsMatch,
    iemEventMatch,
    finalOnlyEventMatch,
    majorStageMatch,
  ] = await Promise.all([
    DatabaseClient.prisma.transfer.findFirst({
      where: {
        status: {
          in: [Constants.TransferStatus.TEAM_ACCEPTED, Constants.TransferStatus.PLAYER_ACCEPTED],
        },
        target: {
          careerStints: {
            some: {
              startedAt: { gte: from, lte: to },
            },
          },
        },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.transfer.findFirst({
      where: {
        status: Constants.TransferStatus.EXPIRED,
        target: {
          lastOfferAt: { gte: from, lte: to },
        },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.match.findFirst({
      where: {
        date: { gte: from, lte: to },
        status: Constants.MatchStatus.COMPLETED,
        competition: {
          status: Constants.CompetitionStatus.COMPLETED,
          federation: { slug: Constants.FederationSlug.ESPORTS_EUROPA },
          tier: { slug: Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS },
        },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.match.findFirst({
      where: {
        date: { gte: from, lte: to },
        status: Constants.MatchStatus.COMPLETED,
        competition: { tier: { slug: Constants.TierSlug.BLAST_FINALS } },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.match.findFirst({
      where: {
        date: { gte: from, lte: to },
        status: Constants.MatchStatus.COMPLETED,
        competition: { tier: { slug: { in: IEM_DAILY_TIER_SLUGS } } },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.match.findFirst({
      where: {
        date: { gte: from, lte: to },
        status: Constants.MatchStatus.COMPLETED,
        competition: {
          status: Constants.CompetitionStatus.COMPLETED,
          tier: { slug: { in: FINAL_ONLY_EVENT_TIER_SLUGS } },
        },
      },
      select: { id: true },
    }),
    DatabaseClient.prisma.match.findFirst({
      where: {
        date: { gte: from, lte: to },
        status: Constants.MatchStatus.COMPLETED,
        competition: { tier: { slug: { in: MAJOR_STAGE_TIER_SLUGS } } },
      },
      select: { id: true },
    }),
  ]);

  return Boolean(
    acceptedTransfer ||
      expiredTransfer ||
      eseaMainFinal ||
      blastFinalsMatch ||
      iemEventMatch ||
      finalOnlyEventMatch ||
      majorStageMatch,
  );
}

function getTopPlayersOfYearEventWeight(tierSlug?: string | null, federationSlug?: string | null) {
  if (!tierSlug || tierSlug.includes('qualifier') || tierSlug.includes('rmr')) {
    return 0;
  }

  if (tierSlug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE) return 2.25;
  if (tierSlug === Constants.TierSlug.MAJOR_LEGENDS_STAGE) return 1.65;
  if (tierSlug === Constants.TierSlug.MAJOR_CHALLENGERS_STAGE) return 1.45;
  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS
  ) {
    return 1.9;
  }
  if (
    tierSlug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS ||
    tierSlug === Constants.TierSlug.BLAST_FINALS
  ) {
    return 1.65;
  }
  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_A ||
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_B ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_A ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_B ||
    tierSlug === Constants.TierSlug.LEAGUE_PRO
  ) {
    return 1.2;
  }
  if (tierSlug === Constants.TierSlug.CCT_GLOBAL_FINALS) return 0.65;
  if (tierSlug === Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS) return 0.6;
  if (tierSlug === Constants.TierSlug.ESL_CHALLENGER) return 0.42;
  if (tierSlug === Constants.TierSlug.CCT_SERIES_PLAYOFFS) return 0.38;
  if (tierSlug === Constants.TierSlug.CCT_SERIES) return 0.26;
  if (tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS) return 0.35;
  if (tierSlug === Constants.TierSlug.CCT_OCE_SERIES) return 0.25;

  const regionalLeagueWeights: Record<string, number> = {
    [Constants.FederationSlug.ESPORTS_EUROPA]: 0.5,
    [Constants.FederationSlug.ESPORTS_AMERICAS]: 0.36,
    [Constants.FederationSlug.ESPORTS_ASIA]: 0.25,
    [Constants.FederationSlug.ESPORTS_OCE]: 0.18,
  };

  if (tierSlug.includes('league:') || tierSlug === Constants.TierSlug.ESEA_CASH_CUP) {
    const base = regionalLeagueWeights[federationSlug || ''] || 0.12;
    return tierSlug.includes('playoffs') ? base * 1.25 : base;
  }

  return 0;
}

function isTopPlayersOfYearBigEvent(tierSlug?: string | null) {
  return Boolean(
    tierSlug &&
      [
        Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
        Constants.TierSlug.MAJOR_LEGENDS_STAGE,
        Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
        Constants.TierSlug.IEM_COLOGNE_GROUP_A,
        Constants.TierSlug.IEM_COLOGNE_GROUP_B,
        Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
        Constants.TierSlug.IEM_KRAKOW_GROUP_A,
        Constants.TierSlug.IEM_KRAKOW_GROUP_B,
        Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
        Constants.TierSlug.LEAGUE_PRO,
        Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
        Constants.TierSlug.BLAST_FINALS,
      ].includes(tierSlug as Constants.TierSlug),
  );
}

function isTopPlayersOfYearRmrTier(tierSlug?: string | null) {
  return Boolean(tierSlug && tierSlug.includes(':rmr') && !tierSlug.includes('open-qualifier'));
}

function isTopPlayersOfYearPressureTier(tierSlug?: string | null, placement?: number | null) {
  return Boolean(
    tierSlug &&
      (tierSlug.includes('playoffs') ||
        tierSlug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE ||
        tierSlug === Constants.TierSlug.BLAST_FINALS ||
        (tierSlug === Constants.TierSlug.CCT_GLOBAL_FINALS && placement != null && placement <= 2)),
  );
}

function getTopPlayersOfYearEventName(tierSlug?: string | null) {
  if (
    tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_A ||
    tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_B
  ) {
    return tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_A ? 'Europe RMR A' : 'Europe RMR B';
  }
  if (tierSlug === Constants.TierSlug.MAJOR_AMERICAS_RMR) return 'Americas RMR';
  if (tierSlug === Constants.TierSlug.MAJOR_ASIA_RMR) return 'Asia RMR';
  if (tierSlug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE) return 'the Major';
  if (tierSlug === Constants.TierSlug.MAJOR_LEGENDS_STAGE) return 'the Major Legends Stage';
  if (tierSlug === Constants.TierSlug.MAJOR_CHALLENGERS_STAGE) {
    return 'the Major Challengers Stage';
  }
  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_A ||
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_B ||
    tierSlug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS
  ) {
    return 'IEM Cologne';
  }
  if (
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_A ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_B ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS
  ) {
    return 'IEM Krakow';
  }
  if (
    tierSlug === Constants.TierSlug.LEAGUE_PRO ||
    tierSlug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS
  ) {
    return 'ESL Pro League';
  }
  if (tierSlug === Constants.TierSlug.BLAST_FINALS) return 'BLAST Finals';
  if (tierSlug === Constants.TierSlug.CCT_GLOBAL_FINALS) return 'CCT Global Finals';
  if (tierSlug === Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS) return 'ESL Challenger';
  if (tierSlug === Constants.TierSlug.ESL_CHALLENGER) return 'ESL Challenger groups';
  if (tierSlug === Constants.TierSlug.CCT_SERIES_PLAYOFFS) return 'CCT playoffs';
  if (tierSlug === Constants.TierSlug.CCT_SERIES) return 'CCT regional play';
  if (tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS) return 'CCT Oceania playoffs';
  if (tierSlug === Constants.TierSlug.CCT_OCE_SERIES) return 'CCT Oceania';
  if (tierSlug?.includes('league:advanced')) return 'Advanced';
  if (tierSlug?.includes('league:main')) return 'Main';
  if (tierSlug?.includes('league:intermediate')) return 'Intermediate';
  if (tierSlug?.includes('league:open')) return 'Open';

  return 'notable events';
}

function getTopPlayersOfYearEventKey(row: {
  competitionId: number;
  competitionLocation?: string | null;
  competitionOrganizer?: string | null;
  competitionSeason?: number | null;
  federationSlug?: string | null;
  tierSlug?: string | null;
}) {
  const stageGroup = (() => {
    if (Util.isMajorStageTier(row.tierSlug)) return 'major';
    if (
      row.tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_A ||
      row.tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_B ||
      row.tierSlug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS
    ) {
      return 'iem-cologne';
    }
    if (
      row.tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_A ||
      row.tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_B ||
      row.tierSlug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS
    ) {
      return 'iem-krakow';
    }
    if (
      row.tierSlug === Constants.TierSlug.LEAGUE_PRO ||
      row.tierSlug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS
    ) {
      return 'esl-pro-league';
    }

    return row.tierSlug || `competition-${row.competitionId}`;
  })();

  return [
    row.federationSlug,
    row.competitionSeason,
    row.competitionLocation,
    row.competitionOrganizer,
    stageGroup,
  ]
    .filter((part) => part != null && part !== '')
    .join(':');
}

function getTopPlayersOfYearPrimaryCompetitionId(
  currentCompetitionId: number,
  currentTierSlug?: string | null,
  nextCompetitionId?: number,
  nextTierSlug?: string | null,
) {
  const currentWeight = getTopPlayersOfYearEventWeight(currentTierSlug);
  const nextWeight = getTopPlayersOfYearEventWeight(nextTierSlug);

  if (nextCompetitionId && nextWeight > currentWeight) {
    return nextCompetitionId;
  }

  return currentCompetitionId;
}

function topPlayersCompetitionLink(competitionId: number, name: string) {
  return `[**${escapeMarkdownLinkText(name)}**](/competitions?competitionId=${competitionId})`;
}

function getTopPlayersOfYearMvpWeight(mvp: CompetitionMvpSeed) {
  const eventWeight = getTopPlayersOfYearEventWeight(
    mvp.competition.tier.slug,
    mvp.competition.federation.slug,
  );

  return Math.round(eventWeight * 16);
}

async function getTopPlayersOfYearCandidates(
  publishedAt: Date,
  allMvps: CompetitionMvpSeed[],
): Promise<TopPlayerOfYearCandidate[]> {
  const year = publishedAt.getFullYear();
  const season = year - 2025;
  const rows = await DatabaseClient.prisma.$queryRaw<TopPlayerOfYearGameRow[]>`
    SELECT
      "MatchPlayerGameStat"."playerId" AS "playerId",
      "Player"."name" AS "playerName",
      "Player"."avatar" AS "playerAvatar",
      "Country"."code" AS "playerCountryCode",
      "Player"."age" AS "playerAge",
      "Player"."role" AS "playerRole",
      "OwnTeam"."teamId" AS "teamId",
      "Team"."name" AS "teamName",
      "Team"."blazon" AS "teamBlazon",
      "Competition"."id" AS "competitionId",
      "Competition"."location" AS "competitionLocation",
      "Competition"."organizer" AS "competitionOrganizer",
      "Competition"."season" AS "competitionSeason",
      "Federation"."slug" AS "federationSlug",
      "Tier"."slug" AS "tierSlug",
      "Match"."id" AS "matchId",
      "Match"."date" AS "matchDate",
      "Match"."totalRounds" AS "totalRounds",
      "MatchPlayerGameStat"."gameKey" AS "gameKey",
      "Match"."round" AS "round",
      "Placement"."position" AS "placement",
      "OwnTeam"."result" AS "ownResult",
      "OwnTeam"."score" AS "ownScore",
      "Opponent"."teamId" AS "opponentTeamId",
      "OpponentTeam"."name" AS "opponentTeamName",
      "Opponent"."score" AS "opponentScore",
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."assists" AS "assists",
      "MatchPlayerGameStat"."deaths" AS "deaths",
      AVG("OpponentTeam"."elo") AS "opponentElo"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Match"
      ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    INNER JOIN "Competition"
      ON "Competition"."id" = "Match"."competitionId"
    INNER JOIN "Tier"
      ON "Tier"."id" = "Competition"."tierId"
    INNER JOIN "Federation"
      ON "Federation"."id" = "Competition"."federationId"
    INNER JOIN "Player"
      ON "Player"."id" = "MatchPlayerGameStat"."playerId"
    LEFT JOIN "Country"
      ON "Country"."id" = "Player"."countryId"
    LEFT JOIN "CareerStint"
      ON "CareerStint"."playerId" = "MatchPlayerGameStat"."playerId"
      AND "CareerStint"."startedAt" <= "Match"."date"
      AND (
        "CareerStint"."endedAt" IS NULL
        OR "CareerStint"."endedAt" >= "Match"."date"
      )
      AND "CareerStint"."starter" = true
    INNER JOIN "MatchToTeam" AS "OwnTeam"
      ON "OwnTeam"."matchId" = "Match"."id"
      AND "OwnTeam"."teamId" = COALESCE("CareerStint"."teamId", "Player"."teamId")
    LEFT JOIN "Team"
      ON "Team"."id" = "OwnTeam"."teamId"
    LEFT JOIN "CompetitionToTeam" AS "Placement"
      ON "Placement"."competitionId" = "Competition"."id"
      AND "Placement"."teamId" = "OwnTeam"."teamId"
    LEFT JOIN "MatchToTeam" AS "Opponent"
      ON "Opponent"."matchId" = "Match"."id"
      AND "Opponent"."teamId" IS NOT NULL
      AND "Opponent"."teamId" <> "OwnTeam"."teamId"
    LEFT JOIN "Team" AS "OpponentTeam"
      ON "OpponentTeam"."id" = "Opponent"."teamId"
    WHERE "Competition"."season" = ${season}
      AND "Match"."date" <= ${endOfDay(publishedAt)}
      AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."matchType" <> 'FACEIT_PUG'
    GROUP BY
      "MatchPlayerGameStat"."playerId",
      "Player"."name",
      "Player"."avatar",
      "Country"."code",
      "Player"."age",
      "Player"."role",
      "OwnTeam"."teamId",
      "Team"."name",
      "Team"."blazon",
      "Competition"."id",
      "Competition"."location",
      "Competition"."organizer",
      "Competition"."season",
      "Federation"."slug",
      "Tier"."slug",
      "Match"."id",
      "Match"."date",
      "Match"."totalRounds",
      "MatchPlayerGameStat"."gameKey",
      "Match"."round",
      "Placement"."position",
      "OwnTeam"."result",
      "OwnTeam"."score",
      "Opponent"."teamId",
      "OpponentTeam"."name",
      "Opponent"."score",
      "MatchPlayerGameStat"."kills",
      "MatchPlayerGameStat"."assists",
      "MatchPlayerGameStat"."deaths"
  `;
  const eventStats = new Map<
    string,
    {
      competitionId: number;
      firstDate: Date | null;
      federationSlug: string;
      impact: number;
      latestDate: Date | null;
      maps: number;
      placement: number | null;
      playerId: number;
      primaryTierSlug: string;
      ratingSum: number;
      tierSlug: string;
    }
  >();
  const rmrEventStats = new Map<
    string,
    {
      competitionId: number;
      date: Date | null;
      maps: number;
      placement: number | null;
      playerId: number;
      ratingSum: number;
      tierSlug: string;
    }
  >();
  const pressureMatchStats = new Map<
    string,
    {
      competitionId: number;
      date: Date | null;
      maps: number;
      opponentScore: number | null;
      opponentTeamId: number | null;
      opponentTeamName: string | null;
      playerId: number;
      ratingSum: number;
      round: number | null;
      teamScore: number | null;
      tierSlug: string;
      totalRounds: number | null;
      won: boolean | null;
    }
  >();
  const playerStats = new Map<
    number,
    TopPlayerOfYearCandidate & {
      rawRatingSum: number;
      weightedRatingSum: number;
      weightedRatingMaps: number;
      weightedMaps: number;
      pressureRatingSum: number;
      pressureMaps: number;
      bigEventRatingSum: number;
      bigEventRatingMaps: number;
      actualRatingSum: number;
      actualMaps: number;
      opponentEloSum: number;
      opponentEloMaps: number;
      teamsById: Map<
        number,
        {
          id: number;
          name: string;
          blazon: string | null;
          maps: number;
        }
      >;
      trophyByCompetitionId: Map<
        number,
        {
          competitionId: number;
          name: string;
          teamId: number | null;
          teamName: string | null;
          weight: number;
        }
      >;
    }
  >();

  rows.forEach((row) => {
    const impact = getTopPlayersOfYearEventWeight(row.tierSlug, row.federationSlug);
    const rating = Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists));

    if (!Number.isFinite(rating)) {
      return;
    }

    const player =
      playerStats.get(row.playerId) ||
      ({
        playerId: row.playerId,
        playerName: row.playerName,
        playerAvatar: row.playerAvatar,
        playerCountryCode: row.playerCountryCode,
        playerAge: row.playerAge,
        playerRole: row.playerRole,
        teamId: row.teamId,
        teamName: row.teamName,
        teamBlazon: row.teamBlazon,
        maps: 0,
        actualMaps: 0,
        actualRating: 0,
        notableRating: 0,
        score: 0,
        mvpCount: 0,
        eliteMaps: 0,
        bigEventMaps: 0,
        bigEventRating: 0,
        pressureRating: 0,
        strongEventCount: 0,
        weakEventCount: 0,
        bestEvent: null as TopPlayerOfYearCandidate['bestEvent'],
        weakEvent: null as TopPlayerOfYearCandidate['weakEvent'],
        teams: [] as TopPlayerOfYearCandidate['teams'],
        mvpTournaments: [] as TopPlayerOfYearCandidate['mvpTournaments'],
        trophies: [] as TopPlayerOfYearCandidate['trophies'],
        rawRatingSum: 0,
        weightedRatingSum: 0,
        weightedRatingMaps: 0,
        weightedMaps: 0,
        pressureRatingSum: 0,
        pressureMaps: 0,
        bigEventRatingSum: 0,
        bigEventRatingMaps: 0,
        actualRatingSum: 0,
        opponentEloSum: 0,
        opponentEloMaps: 0,
        teamsById: new Map(),
        trophyByCompetitionId: new Map(),
      } satisfies TopPlayerOfYearCandidate & {
        rawRatingSum: number;
        weightedRatingSum: number;
        weightedRatingMaps: number;
        weightedMaps: number;
        pressureRatingSum: number;
        pressureMaps: number;
        bigEventRatingSum: number;
        bigEventRatingMaps: number;
        actualRatingSum: number;
        actualMaps: number;
        opponentEloSum: number;
        opponentEloMaps: number;
        teamsById: Map<
          number,
          {
            id: number;
            name: string;
            blazon: string | null;
            maps: number;
          }
        >;
        trophyByCompetitionId: Map<
          number,
          {
            competitionId: number;
            name: string;
            teamId: number | null;
            teamName: string | null;
            weight: number;
          }
        >;
      });

    player.actualMaps += 1;
    player.actualRatingSum += rating;

    if (row.teamId && row.teamName) {
      const teamEntry = player.teamsById.get(row.teamId) || {
        id: row.teamId,
        name: row.teamName,
        blazon: row.teamBlazon,
        maps: 0,
      };

      teamEntry.maps += 1;
      player.teamsById.set(row.teamId, teamEntry);
    }

    playerStats.set(row.playerId, player);

    if (isTopPlayersOfYearRmrTier(row.tierSlug)) {
      const rmrKey = `${row.playerId}:${row.competitionId}`;
      const rmrEntry =
        rmrEventStats.get(rmrKey) ||
        ({
          competitionId: row.competitionId,
          date: row.matchDate || null,
          maps: 0,
          placement: row.placement,
          playerId: row.playerId,
          ratingSum: 0,
          tierSlug: row.tierSlug,
        } satisfies {
          competitionId: number;
          date: Date | null;
          maps: number;
          placement: number | null;
          playerId: number;
          ratingSum: number;
          tierSlug: string;
        });

      if (!rmrEntry.date || row.matchDate > rmrEntry.date) {
        rmrEntry.date = row.matchDate;
      }
      rmrEntry.maps += 1;
      rmrEntry.placement =
        rmrEntry.placement == null || row.placement == null
          ? (rmrEntry.placement ?? row.placement)
          : Math.min(rmrEntry.placement, row.placement);
      rmrEntry.ratingSum += rating;
      rmrEventStats.set(rmrKey, rmrEntry);
    }

    if (impact <= 0) {
      return;
    }

    const opponentElo = row.opponentElo == null ? null : Number(row.opponentElo);
    const opponentFactor =
      opponentElo == null || !Number.isFinite(opponentElo)
        ? 1
        : 1 + Math.max(-0.08, Math.min(0.12, (opponentElo - 1800) / 2500));
    const isPressureTier = isTopPlayersOfYearPressureTier(row.tierSlug, row.placement);
    const pressureFactor = isPressureTier ? 1.12 : 1;
    const isBigEvent = isTopPlayersOfYearBigEvent(row.tierSlug);
    const key = `${row.playerId}:${getTopPlayersOfYearEventKey(row)}`;
    const eventEntry =
      eventStats.get(key) ||
      ({
        competitionId: row.competitionId,
        firstDate: row.matchDate || null,
        federationSlug: row.federationSlug,
        impact,
        latestDate: row.matchDate || null,
        maps: 0,
        placement: row.placement,
        playerId: row.playerId,
        primaryTierSlug: row.tierSlug,
        ratingSum: 0,
        tierSlug: row.tierSlug,
      } satisfies {
        competitionId: number;
        firstDate: Date | null;
        federationSlug: string;
        impact: number;
        latestDate: Date | null;
        maps: number;
        placement: number | null;
        playerId: number;
        primaryTierSlug: string;
        ratingSum: number;
        tierSlug: string;
      });
    if (!eventEntry.firstDate || row.matchDate < eventEntry.firstDate) {
      eventEntry.firstDate = row.matchDate;
    }
    if (!eventEntry.latestDate || row.matchDate > eventEntry.latestDate) {
      eventEntry.latestDate = row.matchDate;
    }
    eventEntry.competitionId = getTopPlayersOfYearPrimaryCompetitionId(
      eventEntry.competitionId,
      eventEntry.primaryTierSlug,
      row.competitionId,
      row.tierSlug,
    );
    eventEntry.impact = Math.max(eventEntry.impact, impact);
    eventEntry.maps += 1;
    eventEntry.placement =
      eventEntry.placement == null || row.placement == null
        ? (eventEntry.placement ?? row.placement)
        : Math.min(eventEntry.placement, row.placement);
    eventEntry.ratingSum += rating;
    if (
      getTopPlayersOfYearEventWeight(row.tierSlug) >=
      getTopPlayersOfYearEventWeight(eventEntry.primaryTierSlug)
    ) {
      eventEntry.primaryTierSlug = row.tierSlug;
      eventEntry.tierSlug = row.tierSlug;
    }
    eventStats.set(key, eventEntry);

    player.maps += 1;
    player.rawRatingSum += rating;
    player.weightedRatingSum += rating * impact * pressureFactor * opponentFactor;
    player.weightedRatingMaps += impact * pressureFactor * opponentFactor;
    player.weightedMaps += impact;

    if (pressureFactor > 1) {
      player.pressureRatingSum += rating;
      player.pressureMaps += 1;

      const ownScore = row.ownScore == null ? null : Number(row.ownScore);
      const opponentScore = row.opponentScore == null ? null : Number(row.opponentScore);
      const ownResult = row.ownResult == null ? null : Number(row.ownResult);
      const matchWon =
        ownResult == null || !Number.isFinite(ownResult)
          ? ownScore != null && opponentScore != null
            ? ownScore > opponentScore
            : null
          : ownResult === Constants.MatchResult.WIN;
      const pressureKey = `${row.playerId}:${row.matchId}`;
      const pressureEntry =
        pressureMatchStats.get(pressureKey) ||
        ({
          competitionId: row.competitionId,
          date: row.matchDate || null,
          maps: 0,
          opponentScore:
            opponentScore != null && Number.isFinite(opponentScore) ? opponentScore : null,
          opponentTeamId: row.opponentTeamId,
          opponentTeamName: row.opponentTeamName,
          playerId: row.playerId,
          ratingSum: 0,
          round: row.round,
          teamScore: ownScore != null && Number.isFinite(ownScore) ? ownScore : null,
          tierSlug: row.tierSlug,
          totalRounds: row.totalRounds,
          won: matchWon,
        } satisfies {
          competitionId: number;
          date: Date | null;
          maps: number;
          opponentScore: number | null;
          opponentTeamId: number | null;
          opponentTeamName: string | null;
          playerId: number;
          ratingSum: number;
          round: number | null;
          teamScore: number | null;
          tierSlug: string;
          totalRounds: number | null;
          won: boolean | null;
        });

      pressureEntry.maps += 1;
      pressureEntry.ratingSum += rating;
      pressureMatchStats.set(pressureKey, pressureEntry);
    }

    if (impact >= 1.2) {
      player.eliteMaps += 1;
    }

    if (isBigEvent) {
      player.bigEventMaps += 1;
      player.bigEventRatingSum += rating;
      player.bigEventRatingMaps += 1;
    }

    if (opponentElo != null && Number.isFinite(opponentElo)) {
      player.opponentEloSum += opponentElo;
      player.opponentEloMaps += 1;
    }

    playerStats.set(row.playerId, player);
  });

  const eventConsistency = new Map<number, number>();
  const eventSummary = new Map<
    number,
    {
      bestEvent: TopPlayerOfYearCandidate['bestEvent'];
      bestEventScore: number;
      weakEvent: TopPlayerOfYearCandidate['weakEvent'];
      strongEventCount: number;
      weakEventCount: number;
    }
  >();
  eventStats.forEach((eventEntry, key) => {
    const playerId = Number(key.split(':')[0]);
    const rating = eventEntry.maps ? eventEntry.ratingSum / eventEntry.maps : 0;
    const currentSummary =
      eventSummary.get(playerId) ||
      ({
        bestEvent: null,
        bestEventScore: 0,
        weakEvent: null,
        strongEventCount: 0,
        weakEventCount: 0,
      } satisfies {
        bestEvent: TopPlayerOfYearCandidate['bestEvent'];
        bestEventScore: number;
        weakEvent: TopPlayerOfYearCandidate['weakEvent'];
        strongEventCount: number;
        weakEventCount: number;
      });
    const eventScore = rating * eventEntry.impact * Math.min(1, eventEntry.maps / 4);

    if (eventEntry.impact >= 0.7 && eventEntry.maps >= 2 && rating >= 1.05) {
      eventConsistency.set(playerId, (eventConsistency.get(playerId) || 0) + 1);
    }

    if (eventEntry.impact >= 0.7 && eventEntry.maps >= 2) {
      if (rating >= 1.1) {
        currentSummary.strongEventCount += 1;
      } else if (rating < 1) {
        currentSummary.weakEventCount += 1;
      }

      if (!currentSummary.weakEvent || rating < currentSummary.weakEvent.rating) {
        currentSummary.weakEvent = {
          competitionId: eventEntry.competitionId,
          date: eventEntry.latestDate,
          name: getTopPlayersOfYearEventName(eventEntry.tierSlug),
          maps: eventEntry.maps,
          placement: eventEntry.placement,
          rating,
        };
      }
    }

    if (
      eventEntry.maps >= 2 &&
      (!currentSummary.bestEvent || eventScore > currentSummary.bestEventScore)
    ) {
      currentSummary.bestEventScore = eventScore;
      currentSummary.bestEvent = {
        competitionId: eventEntry.competitionId,
        date: eventEntry.latestDate,
        name: getTopPlayersOfYearEventName(eventEntry.tierSlug),
        maps: eventEntry.maps,
        placement: eventEntry.placement,
        rating,
      };
    }

    eventSummary.set(playerId, currentSummary);
  });

  const rmrEventByPlayer = new Map<number, TopPlayerOfYearCandidate['rmrEvent']>();
  rmrEventStats.forEach((eventEntry) => {
    if (eventEntry.maps < 2) {
      return;
    }

    const rating = eventEntry.ratingSum / eventEntry.maps;
    const candidate = {
      competitionId: eventEntry.competitionId,
      date: eventEntry.date,
      name: getTopPlayersOfYearEventName(eventEntry.tierSlug),
      maps: eventEntry.maps,
      placement: eventEntry.placement,
      rating,
    } satisfies NonNullable<TopPlayerOfYearCandidate['rmrEvent']>;
    const current = rmrEventByPlayer.get(eventEntry.playerId);
    const currentPlacement = current?.placement ?? Number.POSITIVE_INFINITY;
    const candidatePlacement = candidate.placement ?? Number.POSITIVE_INFINITY;

    if (
      !current ||
      candidatePlacement < currentPlacement ||
      (candidatePlacement === currentPlacement && candidate.rating > current.rating)
    ) {
      rmrEventByPlayer.set(eventEntry.playerId, candidate);
    }
  });

  const pressureMatchByPlayer = new Map<number, TopPlayerOfYearCandidate['signatureMatch']>();
  const pressureMatchScore = (match: NonNullable<TopPlayerOfYearCandidate['signatureMatch']>) =>
    match.rating * Math.min(1.3, Math.max(1, match.maps / 2)) +
    (match.won ? 0.08 : 0) +
    (match.round != null && match.totalRounds != null
      ? Math.max(0, match.round / Math.max(1, match.totalRounds)) * 0.05
      : 0);

  pressureMatchStats.forEach((matchEntry) => {
    if (matchEntry.maps < 1) {
      return;
    }

    const rating = matchEntry.ratingSum / matchEntry.maps;

    if (rating < 1.05) {
      return;
    }

    const candidate = {
      competitionId: matchEntry.competitionId,
      date: matchEntry.date,
      maps: matchEntry.maps,
      name: getTopPlayersOfYearEventName(matchEntry.tierSlug),
      opponentScore: matchEntry.opponentScore,
      opponentTeamId: matchEntry.opponentTeamId,
      opponentTeamName: matchEntry.opponentTeamName,
      rating,
      round: matchEntry.round,
      teamScore: matchEntry.teamScore,
      totalRounds: matchEntry.totalRounds,
      won: matchEntry.won,
    } satisfies NonNullable<TopPlayerOfYearCandidate['signatureMatch']>;
    const current = pressureMatchByPlayer.get(matchEntry.playerId);

    if (!current || pressureMatchScore(candidate) > pressureMatchScore(current)) {
      pressureMatchByPlayer.set(matchEntry.playerId, candidate);
    }
  });

  allMvps
    .filter((mvp) => getCompetitionYear(mvp.competition) === year)
    .forEach((mvp) => {
      const player = playerStats.get(mvp.playerId);

      if (!player) {
        return;
      }

      player.mvpCount += 1;
      const weight = getTopPlayersOfYearMvpWeight(mvp);

      player.score += weight;
      player.mvpTournaments.push({
        competitionId: mvp.competitionId,
        name: getMvpTournamentLabel(mvp.competition),
        weight,
      });
    });

  const trophyRows = await DatabaseClient.prisma.$queryRaw<TopPlayerOfYearTrophyRow[]>`
    WITH "ChampionshipMatch" AS (
      SELECT
        "Match"."competitionId" AS "competitionId",
        MAX("Match"."date") AS "championshipDate"
      FROM "Match"
      WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
        AND "Match"."competitionId" IS NOT NULL
      GROUP BY "Match"."competitionId"
    )
    SELECT
      "CareerStint"."playerId" AS "playerId",
      "Winner"."teamId" AS "teamId",
      "Team"."name" AS "teamName",
      "Competition"."id" AS "competitionId",
      "Competition"."location" AS "competitionLocation",
      "Competition"."organizer" AS "competitionOrganizer",
      "Competition"."season" AS "competitionSeason",
      "Federation"."slug" AS "federationSlug",
      "Tier"."slug" AS "tierSlug"
    FROM "CompetitionToTeam" AS "Winner"
    INNER JOIN "Competition"
      ON "Competition"."id" = "Winner"."competitionId"
    INNER JOIN "Tier"
      ON "Tier"."id" = "Competition"."tierId"
    INNER JOIN "Federation"
      ON "Federation"."id" = "Competition"."federationId"
    INNER JOIN "ChampionshipMatch"
      ON "ChampionshipMatch"."competitionId" = "Competition"."id"
    INNER JOIN "CareerStint"
      ON "CareerStint"."teamId" = "Winner"."teamId"
      AND "CareerStint"."starter" = true
      AND "CareerStint"."startedAt" <= "ChampionshipMatch"."championshipDate"
      AND (
        "CareerStint"."endedAt" IS NULL
        OR "CareerStint"."endedAt" >= "ChampionshipMatch"."championshipDate"
      )
    LEFT JOIN "Team"
      ON "Team"."id" = "Winner"."teamId"
    WHERE "Competition"."season" = ${season}
      AND "Competition"."status" = ${Constants.CompetitionStatus.COMPLETED}
      AND "Winner"."position" = 1
      AND "Winner"."teamId" IS NOT NULL
      AND "Tier"."slug" IN (${Prisma.join(PLAYER_HONOR_TIER_SLUGS)})
      AND "ChampionshipMatch"."championshipDate" <= ${endOfDay(publishedAt)}
  `;

  trophyRows.forEach((row) => {
    const player = playerStats.get(row.playerId);

    if (!player) {
      return;
    }

    player.trophyByCompetitionId.set(row.competitionId, {
      competitionId: row.competitionId,
      name: getMvpTournamentLabel({
        id: row.competitionId,
        location: row.competitionLocation,
        organizer: row.competitionOrganizer,
        season: row.competitionSeason,
        tier: { slug: row.tierSlug },
      }),
      teamId: row.teamId,
      teamName: row.teamName,
      weight: getTopPlayersOfYearEventWeight(row.tierSlug, row.federationSlug),
    });
  });

  return [...playerStats.values()]
    .filter(
      (player) =>
        player.maps >= TOP_PLAYERS_OF_YEAR_MIN_MAPS &&
        player.bigEventMaps >= TOP_PLAYERS_OF_YEAR_MIN_BIG_EVENT_MAPS,
    )
    .map((player) => {
      const notableRating = player.weightedRatingMaps
        ? player.weightedRatingSum / player.weightedRatingMaps
        : player.maps
          ? player.rawRatingSum / player.maps
          : 0;
      const actualRating = player.actualMaps ? player.actualRatingSum / player.actualMaps : 0;
      const pressureRating = player.pressureMaps
        ? player.pressureRatingSum / player.pressureMaps
        : notableRating;
      const bigEventRating = player.bigEventRatingMaps
        ? player.bigEventRatingSum / player.bigEventRatingMaps
        : notableRating;
      const summary = eventSummary.get(player.playerId);
      const sampleFactor = Math.min(1, player.maps / 45);
      const bigEventSampleFactor = Math.min(1, player.bigEventMaps / 28);
      const eliteSampleFactor = Math.min(1, player.eliteMaps / 24);
      const consistency = Math.min(1, (eventConsistency.get(player.playerId) || 0) / 6);
      const oppositionFactor = player.opponentEloMaps
        ? Math.max(-6, Math.min(8, (player.opponentEloSum / player.opponentEloMaps - 1800) / 45))
        : 0;
      const candidate = {
        ...player,
        actualRating,
        bigEventRating,
      } as TopPlayerOfYearCandidate;
      const bestEvent =
        summary?.bestEvent && isTopPlayersOfYearMeaningfulPeak(summary.bestEvent, candidate)
          ? summary.bestEvent
          : null;
      const weakEvent =
        summary?.weakEvent && isTopPlayersOfYearMeaningfulWeakness(summary.weakEvent, candidate)
          ? summary.weakEvent
          : null;

      return {
        playerId: player.playerId,
        playerName: player.playerName,
        playerAvatar: player.playerAvatar,
        playerCountryCode: player.playerCountryCode,
        playerAge: player.playerAge,
        playerRole: player.playerRole,
        teamId: player.teamId,
        teamName: player.teamName,
        teamBlazon: player.teamBlazon,
        maps: player.maps,
        actualMaps: player.actualMaps,
        actualRating,
        notableRating,
        mvpCount: player.mvpCount,
        eliteMaps: player.eliteMaps,
        bigEventMaps: player.bigEventMaps,
        bigEventRating,
        pressureRating,
        strongEventCount: summary?.strongEventCount || 0,
        weakEventCount: summary?.weakEventCount || 0,
        bestEvent,
        weakEvent,
        rmrEvent: rmrEventByPlayer.get(player.playerId) || null,
        signatureMatch: pressureMatchByPlayer.get(player.playerId) || null,
        teams: [...player.teamsById.values()].sort(
          (a, b) => b.maps - a.maps || a.name.localeCompare(b.name),
        ),
        mvpTournaments: player.mvpTournaments.sort(
          (a, b) => b.weight - a.weight || a.name.localeCompare(b.name),
        ),
        trophies: [...player.trophyByCompetitionId.values()].sort(
          (a, b) => b.weight - a.weight || a.name.localeCompare(b.name),
        ),
        score:
          player.score +
          (bigEventRating - 1) * 185 +
          (notableRating - 1) * 45 +
          (pressureRating - 1) * 35 +
          sampleFactor * 6 +
          bigEventSampleFactor * 28 +
          eliteSampleFactor * 16 +
          consistency * 16 +
          oppositionFactor +
          Math.min(6, player.weightedMaps / 22),
      } satisfies TopPlayerOfYearCandidate;
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.notableRating - a.notableRating ||
        b.mvpCount - a.mvpCount ||
        b.eliteMaps - a.eliteMaps ||
        a.playerName.localeCompare(b.playerName),
    )
    .slice(0, TOP_PLAYERS_OF_YEAR_SIZE);
}

function formatTopPlayersLinkedCompetitionList(
  competitions: Array<{ competitionId: number; name: string }>,
  maxItems = 3,
) {
  return formatLinkedList(
    competitions
      .slice(0, maxItems)
      .map((competition) => topPlayersCompetitionLink(competition.competitionId, competition.name)),
  );
}

export function isTopPlayersOfYearMeaningfulPeak(
  event: TopPlayerOfYearCandidate['bestEvent'],
  player: TopPlayerOfYearCandidate,
) {
  if (!event || event.maps < 2) {
    return false;
  }

  const hasMatchingMvp = player.mvpTournaments.some(
    (mvp) => mvp.competitionId === event.competitionId,
  );
  const clearsBaseline = event.rating >= player.actualRating + 0.04;
  const clearsStandaloneLevel = event.rating >= 1.15;

  return clearsStandaloneLevel && (clearsBaseline || hasMatchingMvp);
}

export function isTopPlayersOfYearMeaningfulWeakness(
  event: TopPlayerOfYearCandidate['weakEvent'],
  player: TopPlayerOfYearCandidate,
) {
  if (!event || event.maps < 2) {
    return false;
  }

  return event.rating <= player.actualRating - 0.1 || event.rating < 0.98;
}

function getTopPlayerRankingPayloadYear(
  item: { eventKey?: string | null; payload?: string | null },
  payload: Record<string, unknown>,
) {
  const payloadYear = Number(payload.year);

  if (Number.isFinite(payloadYear)) {
    return payloadYear;
  }

  const eventYear = item.eventKey?.match(/:top-players:(\d+)$/)?.[1];

  return eventYear ? Number(eventYear) : null;
}

async function getTopPlayersOfYearHistory(year: number) {
  const items = await DatabaseClient.prisma.newsItem.findMany({
    orderBy: [{ publishedAt: 'asc' }, { id: 'asc' }],
    select: {
      eventKey: true,
      payload: true,
    },
    where: {
      eventKey: {
        startsWith: `${AUTO_EVENT_PREFIX}:top-players:`,
      },
    },
  });
  const history = new Map<number, TopPlayerOfYearHistory>();

  items.forEach((item) => {
    if (!item.payload) {
      return;
    }

    let payload: Record<string, unknown>;

    try {
      payload = JSON.parse(item.payload) as Record<string, unknown>;
    } catch {
      return;
    }

    const itemYear = getTopPlayerRankingPayloadYear(item, payload);

    if (!itemYear || itemYear >= year || !Array.isArray(payload.ranking)) {
      return;
    }

    payload.ranking.forEach((entry) => {
      if (!entry || typeof entry !== 'object') {
        return;
      }

      const playerId = Number((entry as { playerId?: unknown }).playerId);
      const rank = Number((entry as { rank?: unknown }).rank);

      if (!Number.isFinite(playerId) || !Number.isFinite(rank)) {
        return;
      }

      const current =
        history.get(playerId) ||
        ({
          appearances: 0,
          bestRank: rank,
          firstYear: itemYear,
          years: [],
        } satisfies TopPlayerOfYearHistory);

      current.appearances += 1;
      current.bestRank = Math.min(current.bestRank, rank);
      current.firstYear = Math.min(current.firstYear, itemYear);
      current.years = [...new Set([...current.years, itemYear])].sort((a, b) => a - b);

      if (!current.lastAppearance || itemYear > current.lastAppearance.year) {
        current.lastAppearance = { rank, year: itemYear };
      }

      if (itemYear === year - 1) {
        current.previousYearRank = rank;
      }

      history.set(playerId, current);
    });
  });

  return history;
}

function getTopPlayersOfYearRankTone(rank: number) {
  if (rank === 1) return 'the top of the list';
  if (rank <= 3) return 'the podium';
  if (rank <= 7) return 'the Player of the Year chasing pack';
  if (rank <= 12) return 'the upper half';
  if (rank <= 16) return 'the No. 13-16 range';

  return 'the cutoff fight';
}

function getTopPlayersOfYearPlacementContext(event?: { placement?: number | null } | null) {
  if (event?.placement == null) {
    return null;
  }

  if (event.placement === 1) return 'during a title run';
  if (event.placement === 2) return 'as his team reached the final';
  if (event.placement <= 4) return 'during a deep run';
  if (event.placement >= 9) return 'as his team exited early';

  return null;
}

function getTopPlayersOfYearRatingColorLabel(rating: number) {
  return rating < 1 ? `a red ${formatRating(rating)}` : `a ${formatRating(rating)}`;
}

function getTopPlayersOfYearComparisonSentence(
  player: TopPlayerOfYearCandidate,
  rank: number,
  comparison: TopPlayerOfYearComparison | undefined,
  seed: number,
) {
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });
  const above = comparison?.above;
  const below = comparison?.below;
  const target = rank === 1 ? below : above || below;

  if (!target) {
    return `${playerLabel}'s final place came down to the balance of peak, sample, trophies and late-event form.`;
  }

  const targetLabel = playerLink({ id: target.playerId, name: target.playerName });
  const isAbove = target.playerId === above?.playerId;
  const relation = isAbove ? `behind ${targetLabel}` : `ahead of ${targetLabel}`;
  const sameTeam =
    player.teamId != null && target.teamId != null && player.teamId === target.teamId
      ? teamLink({ id: player.teamId, name: player.teamName })
      : null;
  const evidence = (() => {
    if (sameTeam) {
      return `the split inside ${sameTeam}, where ${formatRating(player.bigEventRating)} at big events sat next to ${targetLabel}'s ${formatRating(target.bigEventRating)}`;
    }

    if (player.weakEvent && target.bestEvent?.name === player.weakEvent.name) {
      return `${targetLabel}'s cleaner ${target.bestEvent.name} showing against ${playerLabel}'s ${formatRating(player.weakEvent.rating)}`;
    }

    if (isAbove && target.bigEventRating >= player.bigEventRating + 0.03) {
      return `${targetLabel}'s stronger big-event line, ${formatRating(target.bigEventRating)} to ${formatRating(player.bigEventRating)}`;
    }

    if (!isAbove && player.bigEventRating >= target.bigEventRating + 0.03) {
      return `${playerLabel}'s stronger big-event line, ${formatRating(player.bigEventRating)} to ${formatRating(target.bigEventRating)}`;
    }

    if (isAbove && target.mvpTournaments.length > player.mvpTournaments.length) {
      return `${targetLabel}'s heavier MVP record`;
    }

    if (!isAbove && player.mvpTournaments.length > target.mvpTournaments.length) {
      return `${playerLabel}'s heavier MVP record`;
    }

    if (isAbove && target.bestEvent && !player.bestEvent) {
      return `${targetLabel}'s clearer tournament peak`;
    }

    if (!isAbove && player.bestEvent && !target.bestEvent) {
      return `${playerLabel}'s clearer tournament peak`;
    }

    return `${playerLabel}'s mix of event strength, sample size and playoff form`;
  })();

  return pickVariant(
    [
      `The comparison ${relation} came down to ${evidence}.`,
      `That is where the gap ${relation} was drawn: ${evidence}.`,
      `Placed ${relation}, ${playerLabel}'s case was ultimately judged through ${evidence}.`,
      `${targetLabel} was the natural comparison point, and ${evidence} decided the order.`,
      `The nearby name on the list matters here: ${relation}, ${playerLabel} was separated by ${evidence}.`,
      `The final ordering around No. ${rank} leaned on ${evidence}.`,
      `Against ${targetLabel}, the decisive part of ${playerLabel}'s case was ${evidence}.`,
      `The head-to-head ranking read was less about one stat and more about ${evidence}.`,
      `${playerLabel}'s position ${relation} makes most sense through ${evidence}.`,
      `The line between the two players was thin enough that ${evidence} became important.`,
      `What kept ${playerLabel} ${relation} was ${evidence}.`,
      `The deciding argument near this part of the list was ${evidence}.`,
      `For this slot, ${evidence} mattered more than a simple full-year rating comparison.`,
      `That comparison is also why the rank stops here: ${evidence}.`,
      `The order around ${playerLabel} was shaped by ${evidence}.`,
      `In the end, ${evidence} was the cleanest way to separate ${playerLabel} from ${targetLabel}.`,
      `${playerLabel} did not land ${relation} by accident; ${evidence} gave the placement its logic.`,
      `The adjacent-player argument points back to ${evidence}.`,
      `${targetLabel}'s presence nearby puts the focus on ${evidence}.`,
      `The ranking call was close enough that ${evidence} had to carry real weight.`,
      `The comparison with ${targetLabel} is useful because it highlights ${evidence}.`,
      `${playerLabel}'s case ${relation} was built around ${evidence}.`,
      `The difference between the two resumes was not huge, but ${evidence} was hard to ignore.`,
      `The nearby slot was decided by the detail HLTV-style rankings usually care about most: ${evidence}.`,
      `Compared with ${targetLabel}, ${playerLabel}'s year was defined by ${evidence}.`,
      `The last layer of the argument was ${evidence}, which explains the order around him.`,
      `The ranking did not need a vague tiebreaker; ${evidence} provided a concrete one.`,
      `${playerLabel}'s place ${relation} follows from ${evidence}.`,
      `The surrounding names make the decision clearer, because ${evidence} stands out.`,
      `There was enough overlap with ${targetLabel}'s case that ${evidence} became the separator.`,
      `The article ends up pointing back to ${evidence} as the simplest explanation for No. ${rank}.`,
      `The slot is best understood through ${evidence}, especially next to ${targetLabel}.`,
      `The final comparison reads cleanly through ${evidence}.`,
      `The order was less about a single table line and more about ${evidence}.`,
      `${playerLabel}'s year holds this position because ${evidence}.`,
    ],
    seed,
  );
}

function getTopPlayersOfYearRoleNoun(player: TopPlayerOfYearCandidate) {
  return isAwper({ role: player.playerRole }) ? 'AWPer' : 'rifler';
}

function getTopPlayersOfYearCareerArcSentence(
  player: TopPlayerOfYearCandidate,
  rank: number,
  year: number,
  history: TopPlayerOfYearHistory | undefined,
  seed: number,
  canMentionFirstAppearance: boolean,
) {
  const playerLabel = playerLink({
    id: player.playerId,
    name: player.playerName,
  });
  const agePrefix = player.playerAge ? `${player.playerAge}-year-old ` : '';
  const roleNoun = getTopPlayersOfYearRoleNoun(player);

  if (!history) {
    if (!canMentionFirstAppearance) {
      return null;
    }

    return pickVariant(
      [
        `${playerLabel} makes his first LIGA Top 20 appearance, entering at No. ${rank} after a year that moved the ${agePrefix}${roleNoun} into sharper focus.`,
        `${playerLabel} reaches the year-end list for the first time, arriving at No. ${rank} after turning scattered promise into a full-season breakthrough.`,
        `${playerLabel} is a fresh name in the Top 20, with his No. ${rank} finish marking the first year his output demanded a place among the season's best.`,
      ],
      seed,
    );
  }

  const appearanceNumber = history.appearances + 1;
  const last = history.lastAppearance;
  const previousRank = history.previousYearRank;
  const previousBest = history.bestRank;
  const bestYear = history.years.find((pastYear) => {
    if (!last) return false;

    return pastYear === last.year && last.rank === previousBest;
  });
  const personalBest =
    rank < previousBest
      ? `a new personal best, beating his previous high of No. ${previousBest}${
          bestYear ? ` from ${bestYear}` : ''
        }`
      : rank === previousBest
        ? `matching his personal best of No. ${previousBest}`
        : null;

  if (previousRank) {
    const movement = previousRank - rank;

    if (movement > 0) {
      return pickVariant(
        [
          `${playerLabel} returns to the Top 20 for the ${Util.toOrdinalSuffix(
            appearanceNumber,
          )} time, climbing ${movement} place${movement === 1 ? '' : 's'} from No. ${previousRank} in ${year - 1} to No. ${rank}.`,
          `${playerLabel}'s latest appearance is an upgrade on last year: No. ${previousRank} in ${year - 1}, No. ${rank} now${personalBest ? `, and ${personalBest}` : ''}.`,
          `After landing No. ${previousRank} last year, ${playerLabel} pushes further up the list to No. ${rank}.`,
        ],
        seed + 1,
      );
    }

    if (movement < 0) {
      return pickVariant(
        [
          `${playerLabel} stays in the Top 20 for another year, slipping from No. ${previousRank} in ${year - 1} to No. ${rank} but keeping his place among the season's elite.`,
          `The ${agePrefix}${roleNoun} could not quite repeat last year's No. ${previousRank} finish, but No. ${rank} keeps him on the list for a ${Util.toOrdinalSuffix(
            appearanceNumber,
          )} time.`,
          `${playerLabel} takes a lower slot than his No. ${previousRank} finish from ${year - 1}, though another Top 20 year still underlines his staying power.`,
        ],
        seed + 2,
      );
    }

    return pickVariant(
      [
        `${playerLabel} repeats last year's No. ${rank} finish, giving him back-to-back seasons in the same lane of the Top 20.`,
        `For the second year running, ${playerLabel} lands at No. ${rank}, a rare bit of symmetry in a list that usually shifts around him.`,
        `${playerLabel} holds steady from ${year - 1}, matching his No. ${rank} finish with another year at the same level.`,
      ],
      seed + 3,
    );
  }

  if (last) {
    const yearsAway = year - last.year - 1;

    return pickVariant(
      [
        `${playerLabel} is back on the list for the first time since ${last.year}, returning at No. ${rank}${
          personalBest ? ` with ${personalBest}` : ''
        }.`,
        `After ${yearsAway > 0 ? `${yearsAway} year${yearsAway === 1 ? '' : 's'} away from` : 'missing'} the Top 20, ${playerLabel} reappears at No. ${rank}.`,
        `${playerLabel}'s ${Util.toOrdinalSuffix(
          appearanceNumber,
        )} Top 20 appearance arrives at No. ${rank}, ${last.year < year - 1 ? `ending a gap that stretched back to ${last.year}` : `one year after his previous run`}.`,
      ],
      seed + 4,
    );
  }

  return pickVariant(
    [
      `${playerLabel} adds another Top 20 year to his record, landing at No. ${rank}${
        personalBest ? ` and ${personalBest}` : ''
      }.`,
      `${playerLabel}'s ${Util.toOrdinalSuffix(
        appearanceNumber,
      )} appearance on the list comes at No. ${rank}.`,
    ],
    seed + 5,
  );
}

function getTopPlayersOfYearTeamStory(player: TopPlayerOfYearCandidate, seed: number) {
  const playerLabel = playerLink({
    id: player.playerId,
    name: player.playerName,
  });
  const teams = player.teams.slice(0, 3);

  if (!teams.length) {
    return pickVariant(
      [
        `${playerLabel}'s year did not belong to one long-running team story, which put the spotlight squarely on his own level.`,
        `${playerLabel}'s year was less about one club's rise and more about how often he delivered from server to server.`,
        `There was no single trophy run behind ${playerLabel}, only a season of performances that kept pulling attention back to him.`,
      ],
      seed,
    );
  }

  const teamList = formatLinkedList(
    teams.map((team) => teamLink({ id: team.id, name: team.name })),
  );

  if (player.teams.length > 1) {
    const primaryTeam = teams[0];
    const secondaryTeams = teams.slice(1);
    const secondaryList = formatLinkedList(
      secondaryTeams.map((team) => teamLink({ id: team.id, name: team.name })),
    );
    const primaryShare = player.actualMaps
      ? Math.round((primaryTeam.maps / player.actualMaps) * 100)
      : 0;

    return pickVariant(
      [
        `${playerLabel}'s year crossed team lines, with the form following him through spells at ${teamList}.`,
        `There was more than one badge attached to the year: ${playerLabel} played most often for ${teamLink(
          primaryTeam,
        )}${secondaryList ? ` and still left a mark for ${secondaryList}` : ''}.`,
        `${playerLabel} changed surroundings during the year, but the production did not disappear between ${teamList}.`,
        `${playerLabel} played most of his maps for ${teamLink(primaryTeam)}${
          primaryShare >= 60 ? `, roughly ${primaryShare}% of his maps` : ''
        }, with ${secondaryList || 'another stop'} giving the year a split-roster wrinkle.`,
      ],
      seed + player.teams.length,
    );
  }

  return pickVariant(
    [
      `Most of the evidence came in ${teamList} colors.`,
      `In ${teamList} colors, ${playerLabel} gave the year a steady individual thread.`,
      `${teamList} provided the backdrop, while ${playerLabel}'s best events supplied the headline material.`,
    ],
    seed,
  );
}

function getTopPlayersOfYearPrimaryStrength(player: TopPlayerOfYearCandidate, rank: number) {
  const bigEventDelta = player.bigEventRating - player.actualRating;
  const pressureDelta = player.pressureRating - player.actualRating;

  if (rank === 1 && player.bigEventRating >= player.actualRating - 0.02) return 'coronation';
  if (player.mvpTournaments.length >= 2) return 'award-collector';
  if (player.bestEvent && player.bestEvent.rating >= player.actualRating + 0.14)
    return 'signature-peak';
  if (pressureDelta >= 0.04) return 'big-stage-riser';
  if (player.weakEventCount === 0 && player.strongEventCount >= 4) return 'metronome';
  if (player.trophies.length >= 2) return 'trophy-engine';
  if (player.teams.length > 1) return 'reinvention';
  if (bigEventDelta >= 0.04) return 'big-event-proof';
  if (!player.mvpTournaments.length && player.trophies.length <= 1)
    return 'numbers-without-silverware';

  return 'quietly-elite';
}

function getTopPlayersOfYearCeilingSentence(
  player: TopPlayerOfYearCandidate,
  rank: number,
  seed: number,
) {
  const rankTone = getTopPlayersOfYearRankTone(rank);
  const weakPlacementContext = getTopPlayersOfYearPlacementContext(player.weakEvent);

  if (rank === 1) {
    return pickVariant(
      [
        `That blend of peak, consistency and silverware is what carried him all the way to No. 1.`,
        `The closest challengers could match one part of his year, but not the combination of big-event rating and award-winning tournaments.`,
        `He had the best mix at the top: a strong enough baseline, the right trophies and a tournament peak that mattered.`,
      ],
      seed,
    );
  }

  if (player.weakEvent) {
    return pickVariant(
      [
        `${topPlayersCompetitionLink(
          player.weakEvent.competitionId,
          player.weakEvent.name,
        )} was the roughest entry on the calendar, with ${getTopPlayersOfYearRatingColorLabel(
          player.weakEvent.rating,
        )} rating over ${mapCountLabel(
          player.weakEvent.maps,
        )}${weakPlacementContext ? ` ${weakPlacementContext}` : ''}.`,
        `The most obvious missed opportunity came at ${topPlayersCompetitionLink(
          player.weakEvent.competitionId,
          player.weakEvent.name,
        )}, where he slipped to ${getTopPlayersOfYearRatingColorLabel(
          player.weakEvent.rating,
        )} across ${mapCountLabel(
          player.weakEvent.maps,
        )}${weakPlacementContext ? ` ${weakPlacementContext}` : ''}.`,
        `That low point did not undo the season, but ${formatRating(
          player.weakEvent.rating,
        )} at ${topPlayersCompetitionLink(
          player.weakEvent.competitionId,
          player.weakEvent.name,
        )}${weakPlacementContext ? ` ${weakPlacementContext}` : ''} left him short of the players with cleaner elite-event records.`,
      ],
      seed + 1,
    );
  }

  if (!player.mvpTournaments.length) {
    return pickVariant(
      [
        `The missing piece was an MVP-level tournament, leaving the year solid but short on a single runaway peak.`,
        `Without an MVP medal, he needed repeated quality rather than one defining award run.`,
        `The year lacked the kind of runaway tournament that moved others higher, particularly against players with MVPs on elite stages.`,
      ],
      seed + 2,
    );
  }

  if (!player.trophies.length) {
    return pickVariant(
      [
        `His own level was stronger than the team results around it, which is why the ceiling stopped here.`,
        `A thinner trophy record kept the season from reading like a full Player of the Year challenge.`,
        `The numbers traveled further than the silverware, and that difference shaped the final slot.`,
      ],
      seed + 3,
    );
  }

  return pickVariant(
    [
      `What he missed was one extra heavyweight argument, whether that was an MVP, a better Major or a trophy run built around his numbers.`,
      `The players above him had one more thing to point to: a louder peak, a deeper playoff record or more silverware beside the same level.`,
      `There were not many holes, but there also was not quite enough overwhelming evidence to break into the next tier.`,
    ],
    seed + 4,
  );
}

function compactTopPlayersOfYearAnalysis(sentences: string[]) {
  const seen = new Set<string>();

  return sentences
    .filter((sentence) => {
      const normalized = sentence.trim();

      if (!normalized || seen.has(normalized)) {
        return false;
      }

      seen.add(normalized);
      return true;
    })
    .slice(0, 6)
    .join(' ');
}

function getTopPlayersOfYearOpeningSentence(
  player: TopPlayerOfYearCandidate,
  rank: number,
  year: number,
  seed: number,
) {
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });
  const teamLabel = player.teamId ? teamLink({ id: player.teamId, name: player.teamName }) : null;
  const roleNoun = getTopPlayersOfYearRoleNoun(player);
  const ageRole = player.playerAge ? `${player.playerAge}-year-old ${roleNoun}` : roleNoun;
  const placement = rank === 1 ? `finishes ${year} as LIGA's No. 1 player` : `places No. ${rank}`;
  const listName = `LIGA's Top 20 players of ${year}`;
  const shortReason = (() => {
    if (player.mvpTournaments.length >= 2) return 'a year stacked with MVP-level peaks';
    if (player.bestEvent) return `his standout run at ${player.bestEvent.name}`;
    if (player.pressureRating >= player.actualRating + 0.03) return 'his late-tournament level';
    if (player.trophies.length >= 2) return 'the trophies that came with his numbers';
    if (player.bigEventRating >= player.actualRating + 0.03)
      return 'how well his level held at bigger events';
    if (!player.trophies.length)
      return 'individual output that outgrew the team results around him';
    return 'a season that kept producing useful evidence';
  })();
  const teamTail = teamLabel ? ` in ${teamLabel} colors` : '';
  const roleTail = `, with the ${ageRole} leaning on ${shortReason}`;

  return pickVariant(
    [
      `${playerLabel} ${placement} in ${listName}${teamTail}${roleTail}.`,
      `${playerLabel} comes in at No. ${rank} in ${listName}${teamTail}, carried by ${shortReason}.`,
      `${playerLabel}'s ${year} campaign earns him No. ${rank} in ${listName}, a spot built on ${shortReason}.`,
      `No. ${rank} in ${listName} goes to ${playerLabel}, whose case rested on ${shortReason}.`,
      `${playerLabel} takes the No. ${rank} spot on ${listName} after a season defined by ${shortReason}.`,
      `${playerLabel} lands at No. ${rank} on the ${year} list, with ${shortReason} at the center of his argument.`,
      `${playerLabel} is ranked No. ${rank} for ${year}, turning ${shortReason} into a Top 20 finish.`,
      `${playerLabel} claims No. ${rank} in ${listName}${teamTail} after making ${shortReason} hard to ignore.`,
      `${playerLabel} settles into No. ${rank} on the year-end list, his place secured by ${shortReason}.`,
      `${playerLabel} reaches No. ${rank} in ${listName}, helped most by ${shortReason}.`,
      `${playerLabel}'s name appears at No. ${rank} on ${listName}, the reward for ${shortReason}.`,
      `${playerLabel} opens his article at No. ${rank} in ${listName}, where ${shortReason} did most of the lifting.`,
      `${playerLabel} is the No. ${rank} player of ${year}, a finish shaped by ${shortReason}.`,
      `${playerLabel} ends the year at No. ${rank}, with ${shortReason} separating him from the next group.`,
      `${playerLabel} breaks into the No. ${rank} slot on ${listName} thanks to ${shortReason}.`,
      `${playerLabel} holds No. ${rank} in the ${year} Top 20, his season pushed forward by ${shortReason}.`,
      `${playerLabel} makes No. ${rank} on ${listName}, and the route there began with ${shortReason}.`,
      `${playerLabel}'s final position is No. ${rank}, a ranking backed by ${shortReason}.`,
      `${playerLabel} finishes No. ${rank} among ${year}'s best, with ${shortReason} giving the year its shape.`,
      `${playerLabel} takes his place at No. ${rank}, where ${shortReason} outweighed the flaws around the year.`,
      `${playerLabel} arrives at No. ${rank} after building a case around ${shortReason}.`,
      `${playerLabel} slots in at No. ${rank} on ${listName}, the product of ${shortReason}.`,
      `${playerLabel} is placed No. ${rank} after a year whose strongest argument was ${shortReason}.`,
      `${playerLabel} finishes the countdown in No. ${rank}, leaning on ${shortReason}.`,
      `${playerLabel} earns the No. ${rank} position as ${shortReason} kept him in the Top 20 conversation.`,
      `${playerLabel}'s No. ${rank} finish comes from ${shortReason}, not from volume alone.`,
      `${playerLabel} takes No. ${rank} in ${listName} after giving the season a clear thread through ${shortReason}.`,
      `${playerLabel} places No. ${rank}, with ${shortReason} making his year read like more than steady numbers.`,
      `${playerLabel} is No. ${rank} for ${year}, a ranking made convincing by ${shortReason}.`,
      `${playerLabel} reaches the No. ${rank} rung after a campaign anchored by ${shortReason}.`,
      `${playerLabel} finishes at No. ${rank} in ${listName}; the headline was ${shortReason}.`,
      `${playerLabel} occupies No. ${rank} after a year in which ${shortReason} kept coming back into view.`,
      `${playerLabel} is the No. ${rank} name on the list, backed first by ${shortReason}.`,
      `${playerLabel} ends up No. ${rank}, with ${shortReason} doing more for his case than volume alone.`,
      `${playerLabel} makes the No. ${rank} spot his own through ${shortReason}.`,
      `${playerLabel} is listed at No. ${rank}, his season held together by ${shortReason}.`,
      `${playerLabel} reaches No. ${rank} after turning ${shortReason} into a year-end argument.`,
      `${playerLabel} closes ${year} at No. ${rank}, with ${shortReason} carrying the clearest weight.`,
      `${playerLabel} is placed No. ${rank} on the year-end ranking after a campaign powered by ${shortReason}.`,
      `${playerLabel} takes the No. ${rank} line in ${listName}${teamTail}, and ${shortReason} explains why.`,
    ],
    seed,
  );
}

function getTopPlayersOfYearRmrSentence(player: TopPlayerOfYearCandidate, seed: number) {
  if (!player.rmrEvent) {
    return null;
  }

  const event = player.rmrEvent;
  const eventLabel = topPlayersCompetitionLink(event.competitionId, event.name);
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });
  const placementLabel =
    event.placement != null
      ? `${Util.toOrdinalSuffix(event.placement)} place`
      : 'their final place';
  const ratingLabel = `${formatRating(event.rating)} over ${mapCountLabel(event.maps)}`;
  const texture =
    event.placement != null && event.placement <= 3 && event.rating >= 1.05
      ? 'made qualification look controlled'
      : event.placement != null && event.placement >= 8
        ? 'left more tension in the route than the team would have wanted'
        : event.rating < 1
          ? 'was more about surviving than starring'
          : 'kept the Major route on track';

  return pickVariant(
    [
      `The Major path started at ${eventLabel}, where ${playerLabel} posted ${ratingLabel} as ${placementLabel} ${texture}.`,
      `${eventLabel} was the first checkpoint, and ${playerLabel}'s ${ratingLabel} helped turn it into ${placementLabel}.`,
      `Before the Major itself, ${playerLabel} came through ${eventLabel} with ${ratingLabel}, a run that ${texture}.`,
      `${playerLabel}'s RMR did not disappear from the story: ${ratingLabel} at ${eventLabel}, ending in ${placementLabel}.`,
      `The RMR stage gave the year its first pressure test, with ${playerLabel} putting up ${ratingLabel} at ${eventLabel}.`,
      `At ${eventLabel}, ${playerLabel} gave his team ${ratingLabel}; whether smooth or tense, ${placementLabel} kept the campaign alive.`,
      `${eventLabel} set up the Major run, and ${playerLabel}'s ${ratingLabel} meant the qualifier was part of the case rather than a footnote.`,
      `The route through ${eventLabel} ${texture}, with ${playerLabel} averaging ${ratingLabel}.`,
      `${playerLabel} did his RMR work at ${eventLabel}, where ${ratingLabel} was enough for ${placementLabel}.`,
      `The year had an early Major checkpoint at ${eventLabel}: ${ratingLabel} from ${playerLabel} and ${placementLabel} for the team.`,
      `${eventLabel} was not the headline event, but ${playerLabel}'s ${ratingLabel} there helped frame what came next.`,
      `At the RMR, ${playerLabel} kept the story moving with ${ratingLabel} at ${eventLabel}.`,
      `${playerLabel}'s ${eventLabel} showing, ${ratingLabel}, gave the Major campaign a base to work from.`,
      `The Major route went through ${eventLabel}, where ${playerLabel} landed at ${ratingLabel} on the way to ${placementLabel}.`,
      `${eventLabel} mattered because it set the table; ${playerLabel} answered with ${ratingLabel}.`,
      `The qualifier was handled at ${eventLabel}, where ${playerLabel}'s ${ratingLabel} helped deliver ${placementLabel}.`,
      `${playerLabel} came out of ${eventLabel} with ${ratingLabel}, a useful sign before the calendar grew heavier.`,
      `There was RMR evidence too: ${playerLabel} averaged ${ratingLabel} at ${eventLabel}.`,
      `${eventLabel} gave ${playerLabel} an early chance to steady the year, and ${ratingLabel} did the job.`,
      `The first part of the Major story was ${eventLabel}, where ${playerLabel} turned in ${ratingLabel}.`,
      `RMR form can vanish in a Top 20 case, but ${playerLabel}'s ${ratingLabel} at ${eventLabel} belongs in the recap.`,
      `${playerLabel} helped get the Major route through ${eventLabel}, pairing ${ratingLabel} with ${placementLabel}.`,
      `${eventLabel} was either the warning light or the springboard, depending on the read, but ${playerLabel}'s ${ratingLabel} kept it relevant.`,
      `The road to the Major began with ${eventLabel}, and ${playerLabel}'s ${ratingLabel} made that step worth mentioning.`,
      `${playerLabel} did not leave the RMR empty-handed, finishing ${eventLabel} with ${ratingLabel}.`,
      `At ${eventLabel}, ${playerLabel} put down ${ratingLabel}; it was the kind of qualifier work that shaped the later Major story.`,
      `${eventLabel} was not a glamour stop, but ${playerLabel}'s ${ratingLabel} there helped decide how clean the route looked.`,
      `${playerLabel}'s year passed through ${eventLabel}, where ${ratingLabel} was attached to ${placementLabel}.`,
      `The RMR chapter came at ${eventLabel}: ${ratingLabel} for ${playerLabel}, with ${texture}.`,
      `${playerLabel} used ${eventLabel} to keep the Major door open, adding ${ratingLabel} before the bigger stage arrived.`,
      `In the RMR, ${playerLabel} finished ${eventLabel} at ${ratingLabel}, a small but useful piece of the year.`,
      `${eventLabel} gave the campaign its qualifier stress test, and ${playerLabel}'s ${ratingLabel} helped settle it.`,
      `${playerLabel}'s RMR line at ${eventLabel} was ${ratingLabel}, enough to keep the season's Major thread intact.`,
      `The qualifier piece was ${eventLabel}, where ${playerLabel} added ${ratingLabel} to the year-end file.`,
      `${playerLabel} came through the ${eventLabel} checkpoint with ${ratingLabel}, making the route to the Major feel ${event.placement != null && event.placement <= 3 ? 'clean' : 'earned'}.`,
    ],
    seed,
  );
}

function getTopPlayersOfYearWeakEventSentence(player: TopPlayerOfYearCandidate, seed: number) {
  if (!player.weakEvent) {
    return null;
  }

  const event = player.weakEvent;
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });
  const eventLabel = topPlayersCompetitionLink(event.competitionId, event.name);
  const placementContext = getTopPlayersOfYearPlacementContext(event);
  const ratingLabel = `${formatRating(event.rating)} over ${mapCountLabel(event.maps)}`;

  return pickVariant(
    [
      `The blemish was ${eventLabel}, where ${playerLabel} dropped to ${ratingLabel}${placementContext ? ` ${placementContext}` : ''}.`,
      `${eventLabel} kept the year from looking spotless, with ${playerLabel} finishing that stop at ${ratingLabel}${placementContext ? ` ${placementContext}` : ''}.`,
      `The low point came at ${eventLabel}: ${ratingLabel} from ${playerLabel}${placementContext ? ` ${placementContext}` : ''}.`,
      `${playerLabel}'s roughest tournament was ${eventLabel}, a ${ratingLabel} run that checked the ceiling of his case.`,
      `There was a dip to account for at ${eventLabel}, where ${playerLabel} managed ${ratingLabel}.`,
      `${eventLabel} was the event that pulled against the rest of the resume, as ${playerLabel} posted ${ratingLabel}.`,
      `The year was not clean all the way through; ${eventLabel} left ${playerLabel} with ${ratingLabel}.`,
      `${playerLabel} still had to carry ${eventLabel} in the final read, a ${ratingLabel} showing${placementContext ? ` ${placementContext}` : ''}.`,
      `If there was a counterargument, it started at ${eventLabel}, where ${playerLabel} ended on ${ratingLabel}.`,
      `${eventLabel} gave the ranking a reason to pause, even if ${playerLabel}'s stronger events around it did enough.`,
      `The clearest stumble was ${eventLabel}, where ${playerLabel}'s ${ratingLabel} sat below the rest of his year.`,
      `${playerLabel}'s weaker side showed at ${eventLabel}, a ${ratingLabel} tournament that had to be weighed against his peaks.`,
    ],
    seed,
  );
}

function getTopPlayersOfYearRoundLabel(
  match: NonNullable<TopPlayerOfYearCandidate['signatureMatch']>,
) {
  if (match.round == null) {
    return 'playoff series';
  }

  if (match.totalRounds != null) {
    return Util.parseCupRounds(match.round, match.totalRounds).toLocaleLowerCase();
  }

  return `round ${match.round}`;
}

function getTopPlayersOfYearMatchResultLabel(
  match: NonNullable<TopPlayerOfYearCandidate['signatureMatch']>,
) {
  const opponentLabel = match.opponentTeamName
    ? teamLink({ id: match.opponentTeamId, name: match.opponentTeamName })
    : 'the opposition';
  const scoreline =
    match.teamScore != null && match.opponentScore != null
      ? `${match.teamScore}-${match.opponentScore}`
      : null;

  if (match.won === true) {
    return scoreline ? `${scoreline} win over ${opponentLabel}` : `win over ${opponentLabel}`;
  }

  if (match.won === false) {
    return scoreline ? `${scoreline} loss to ${opponentLabel}` : `loss to ${opponentLabel}`;
  }

  return scoreline
    ? `${scoreline} series against ${opponentLabel}`
    : `series against ${opponentLabel}`;
}

function getTopPlayersOfYearSignatureSentence(player: TopPlayerOfYearCandidate, seed: number) {
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });

  if (player.signatureMatch) {
    const match = player.signatureMatch;
    const eventLabel = topPlayersCompetitionLink(match.competitionId, match.name);
    const roundLabel = getTopPlayersOfYearRoundLabel(match);
    const resultLabel = getTopPlayersOfYearMatchResultLabel(match);
    const ratingLabel = `${formatRating(match.rating)} over ${mapCountLabel(match.maps)}`;

    return pickVariant(
      [
        `The sharpest playoff snapshot came at ${eventLabel}, where ${playerLabel} posted ${ratingLabel} in a ${roundLabel} ${resultLabel}.`,
        `${eventLabel} supplied the match-level highlight: ${ratingLabel} from ${playerLabel} in a ${roundLabel} ${resultLabel}.`,
        `In the ${eventLabel} ${roundLabel}, ${playerLabel}'s ${ratingLabel} stood out from the ${resultLabel}.`,
        `${playerLabel}'s most useful late-event evidence was a ${ratingLabel} showing in the ${eventLabel} ${roundLabel}, a ${resultLabel}.`,
        `The playoffs gave him a clean reference point at ${eventLabel}: ${ratingLabel} in the ${roundLabel} ${resultLabel}.`,
        `When the bracket tightened at ${eventLabel}, ${playerLabel} answered with ${ratingLabel} in the ${roundLabel} ${resultLabel}.`,
        `${playerLabel} had a playoff line to point at too, putting up ${ratingLabel} during the ${eventLabel} ${roundLabel}.`,
        `The heaviest single series in his case was the ${eventLabel} ${roundLabel}, where ${ratingLabel} came in a ${resultLabel}.`,
        `${eventLabel} gave the article its match beat: ${playerLabel} at ${ratingLabel} in the ${roundLabel} ${resultLabel}.`,
        `${playerLabel}'s late-tournament form showed up in the ${eventLabel} ${roundLabel}, a ${resultLabel} backed by ${ratingLabel}.`,
        `There was a concrete playoff moment behind the numbers, with ${playerLabel} recording ${ratingLabel} in the ${eventLabel} ${roundLabel}.`,
        `The clearest bracket-stage proof came in the ${eventLabel} ${roundLabel}: ${ratingLabel} from ${playerLabel}.`,
        `${playerLabel} did some of his loudest work in a ${roundLabel} ${resultLabel} at ${eventLabel}, finishing it at ${ratingLabel}.`,
        `The ${eventLabel} ${roundLabel} put his year under brighter lights, and ${playerLabel} responded with ${ratingLabel}.`,
        `${playerLabel}'s best pressure series came at ${eventLabel}, where ${ratingLabel} framed the ${roundLabel} ${resultLabel}.`,
        `The story had a playoff anchor in ${eventLabel}'s ${roundLabel}, where ${playerLabel} delivered ${ratingLabel}.`,
        `${eventLabel} was where the match sample became more than background noise: ${ratingLabel} in a ${roundLabel} ${resultLabel}.`,
        `In one of the year's heavier matches, ${playerLabel} hit ${ratingLabel} at ${eventLabel}.`,
        `${playerLabel} found one of his best series under pressure at ${eventLabel}, posting ${ratingLabel} in the ${roundLabel}.`,
        `The ${roundLabel} at ${eventLabel} gave ${playerLabel} a proper article moment, a ${ratingLabel} series in a ${resultLabel}.`,
        `${playerLabel}'s playoff case included ${ratingLabel} at ${eventLabel}, the kind of series that keeps a ranking from feeling abstract.`,
        `At ${eventLabel}, the ${roundLabel} became a showcase for ${playerLabel}: ${ratingLabel} in a ${resultLabel}.`,
        `${playerLabel} added late-event weight with ${ratingLabel} in the ${eventLabel} ${roundLabel}.`,
        `The standout series was not hidden in groups; it came at ${eventLabel}, where ${playerLabel} put up ${ratingLabel}.`,
        `${playerLabel} gave the year a bracket-stage spike at ${eventLabel}, ending the ${roundLabel} at ${ratingLabel}.`,
        `The ${eventLabel} ${roundLabel} was one of the cleaner examples of ${playerLabel}'s level traveling into pressure matches.`,
        `${playerLabel}'s ${ratingLabel} in the ${eventLabel} ${roundLabel} was the sort of detail a Top 20 case needs.`,
        `A ${ratingLabel} ${eventLabel} ${roundLabel} performance gave ${playerLabel}'s year a late-tournament scene.`,
        `${playerLabel} turned the ${eventLabel} ${roundLabel} into a useful reference point with ${ratingLabel}.`,
        `The pressure-match line that jumps out is ${ratingLabel} from ${playerLabel} in the ${eventLabel} ${roundLabel}.`,
        `There was also a direct playoff hook: ${ratingLabel} at ${eventLabel} in a ${roundLabel} ${resultLabel}.`,
        `${playerLabel} did not need the reader to guess at his bracket form; ${eventLabel} gave him ${ratingLabel} in the ${roundLabel}.`,
        `The article's match beat comes from ${eventLabel}, where ${playerLabel}'s ${ratingLabel} carried real playoff weight.`,
      ],
      seed,
    );
  }

  if (player.mvpTournaments.length) {
    const mvpList = formatTopPlayersLinkedCompetitionList(player.mvpTournaments);

    return pickVariant(
      [
        `${mvpList} gave ${playerLabel} award weight, turning his best stretches into more than just strong stat lines.`,
        `The MVP recognition at ${mvpList} supplied the headline moment his season needed.`,
        `${playerLabel}'s MVP work at ${mvpList} made the peak of the year easy to identify.`,
        `The award trail ran through ${mvpList}, where ${playerLabel} converted form into silverware-level recognition.`,
        `His year had an MVP chapter at ${mvpList}, the kind of named peak that separates Top 20 cases.`,
        `${mvpList} was the tournament evidence with an award attached, and ${playerLabel} made it count.`,
        `${playerLabel}'s MVP${player.mvpTournaments.length === 1 ? '' : 's'} at ${mvpList} gave the season its clearest high point.`,
        `The difference between good form and a headline was ${mvpList}, where ${playerLabel} earned MVP honors.`,
      ],
      seed + 1,
    );
  }

  if (player.trophies.length) {
    return pickVariant(
      [
        `The team results gave the numbers weight too, especially the title run${player.trophies.length === 1 ? '' : 's'} at ${formatTopPlayersLinkedCompetitionList(player.trophies)}.`,
        `${playerLabel}'s production came with winning attached, including ${formatTopPlayersLinkedCompetitionList(player.trophies)}.`,
        `The trophy side of the case ran through ${formatTopPlayersLinkedCompetitionList(player.trophies)}, where his form had consequence.`,
        `Winning helped the case, with ${playerLabel} lifting ${formatTopPlayersLinkedCompetitionList(player.trophies)} during the year.`,
      ],
      seed + 2,
    );
  }

  return pickVariant(
    [
      `${playerLabel} did not have one trophy-lifting moment to lean on, so the case had to come from repeated high-level events.`,
      `Without a single defining award run, ${playerLabel}'s year needed its better events to stack up cleanly.`,
      `The thinner trophy record kept the ceiling in check, but ${playerLabel}'s own level still carried enough weight.`,
      `There was no easy award shortcut here; ${playerLabel} made the list through the amount of usable form he produced.`,
    ],
    seed + 3,
  );
}

function getTopPlayersOfYearSeasonSentence(player: TopPlayerOfYearCandidate, seed: number) {
  const playerLabel = playerLink({ id: player.playerId, name: player.playerName });
  const teamSentence = getTopPlayersOfYearTeamStory(player, seed + 1);
  const bestEventLabel = player.bestEvent
    ? topPlayersCompetitionLink(player.bestEvent.competitionId, player.bestEvent.name)
    : null;
  const bestEventText = player.bestEvent
    ? `${formatRating(player.bestEvent.rating)} across ${mapCountLabel(player.bestEvent.maps)} at ${bestEventLabel}`
    : `${formatRating(player.actualRating)} across ${mapCountLabel(player.actualMaps)}`;
  const bigEventText = `${formatRating(player.bigEventRating)} over ${mapCountLabel(player.bigEventMaps)} at big events`;
  const weakText = player.weakEvent
    ? `${topPlayersCompetitionLink(player.weakEvent.competitionId, player.weakEvent.name)} was the low point at ${formatRating(player.weakEvent.rating)}`
    : 'there was no single event that badly bent the year out of shape';

  if (!player.bestEvent) {
    return pickVariant(
      [
        `${teamSentence} Without one runaway tournament, ${playerLabel}'s case came from ${formatRating(player.actualRating)} across ${mapCountLabel(player.actualMaps)} and ${bigEventText}.`,
        `${playerLabel} did not have a single event doing all the work, so the value came from how often he kept the level intact.`,
        `The season was built more on repeat performances than one obvious spike, with ${bigEventText} giving the case its weight.`,
        `There was no one-stop peak to point at, but ${playerLabel} stayed relevant through ${formatRating(player.actualRating)} across ${mapCountLabel(player.actualMaps)}.`,
        `${playerLabel}'s year needed repeated good events to matter, and ${bigEventText} made that pattern credible.`,
        `The appeal was not a single tournament explosion; it was the amount of useful form ${playerLabel} carried through the year.`,
        `${weakText}, but the full read still had ${bigEventText} to support it.`,
        `The case was steadier than spectacular, centered on ${bigEventText} rather than one standout week.`,
        `${playerLabel} kept enough good maps on the board for the year to hold together without a named peak.`,
        `No single event took over the article, which left ${playerLabel}'s full-year ${formatRating(player.actualRating)} and bigger-event form to tell the story.`,
        `This was a volume-and-context case: ${formatRating(player.actualRating)} overall, ${bigEventText}, and enough late-event value to stay on the list.`,
        `${teamSentence} The year then became a question of whether the steady output was enough, and ${bigEventText} answered most of it.`,
      ],
      seed + 4,
    );
  }

  return pickVariant(
    [
      `${teamSentence} The season then found its strongest shape through ${bestEventText}, with ${bigEventText} keeping the wider case alive.`,
      `${playerLabel}'s year reads best as a climb from steady team work into ${bestEventText}.`,
      `The campaign did not rely on empty volume: ${bestEventText} gave it a peak, while ${bigEventText} kept it from being a one-event case.`,
      `Across the year, ${playerLabel} mixed ${bestEventText} with ${bigEventText}.`,
      `The main thread was simple enough: stay useful across the calendar, then spike with ${bestEventText}.`,
      `${playerLabel}'s strongest stretch was ${bestEventText}, but the ranking survived because the bigger-event line stayed at ${bigEventText}.`,
      `The year had a clear middle chapter in ${bestEventText}, and it was backed by ${bigEventText}.`,
      `Rather than one stray hot week, ${playerLabel} paired ${bestEventText} with a bigger-event sample of ${bigEventText}.`,
      `${playerLabel} gave the season a peak in ${bestEventText}; ${weakText}.`,
      `The best version of the year arrived with ${bestEventText}, and the rest of the calendar did enough not to waste it.`,
      `The case sharpened around ${bestEventText}, especially because ${bigEventText} held up behind it.`,
      `${playerLabel}'s year was not perfectly clean, but ${bestEventText} gave it a point of focus.`,
      `A Top 20 case needs a spine, and for ${playerLabel} it was ${bestEventText} plus ${bigEventText}.`,
      `The season moved from baseline value into a real peak through ${bestEventText}.`,
      `${playerLabel} was at his most convincing with ${bestEventText}, a stretch that made the rest of the numbers easier to trust.`,
      `The calendar kept returning to the same idea: ${playerLabel} was useful often, and at his best he reached ${bestEventText}.`,
      `The year did not ask readers to accept one flat rating line; ${bestEventText} was the clearest scene in it.`,
      `${playerLabel}'s best tournament evidence was ${bestEventText}, with ${bigEventText} showing the level traveled beyond that stop.`,
      `The story was strongest when the calendar reached ${bestEventLabel || 'his best events'}, where ${playerLabel} put together ${bestEventText}.`,
      `From event to event, ${playerLabel} kept enough form on the board for ${bestEventText} to become decisive.`,
      `${weakText}, but the better side of the year was still ${bestEventText}.`,
      `The season had texture: ${weakText}, while the high point came through ${bestEventText}.`,
      `${playerLabel}'s case worked because the best event was not isolated from everything else: ${bigEventText} backed it up.`,
      `The strongest proof was ${bestEventText}, and the supporting proof was the ${bigEventText} line.`,
      `The year had a natural peak at ${bestEventLabel || 'his best event'}, where ${playerLabel} reached ${bestEventText}.`,
      `${playerLabel} kept the year moving through ${bigEventText}, then gave it a headline with ${bestEventText}.`,
      `The stronger tournaments did not wash him away, as ${bigEventText} sat close enough to the full-year level.`,
      `There was a proper event story behind the ranking: ${bestEventText}, then enough follow-up form to keep it relevant.`,
      `${playerLabel}'s peak was not mysterious; it was ${bestEventText}.`,
      `The year had more than volume behind it because ${bestEventText} gave it a tournament scene.`,
      `${playerLabel} built his case around ${bestEventText}, while ${weakText}.`,
      `The balance of the year was peak plus survival: ${bestEventText}, with ${weakText}.`,
      `${teamSentence} From there, ${bestEventText} became the article's clearest performance marker.`,
      `The ranking case started with consistency and became convincing through ${bestEventText}.`,
      `${playerLabel}'s year had enough of a route to follow: team context first, ${bestEventText} as the peak, and ${bigEventText} as support.`,
    ],
    seed,
  );
}

export function buildTopPlayersOfYearAnalysis(
  player: TopPlayerOfYearCandidate,
  rank: number,
  year: number,
  history?: TopPlayerOfYearHistory,
  comparison?: TopPlayerOfYearComparison,
) {
  const seed = player.playerId * 31 + rank * 97;
  const openingSentence = getTopPlayersOfYearOpeningSentence(player, rank, year, seed);
  const comparisonSentence = getTopPlayersOfYearComparisonSentence(
    player,
    rank,
    comparison,
    seed + 15,
  );
  const careerSentence = getTopPlayersOfYearCareerArcSentence(
    player,
    rank,
    year,
    history,
    seed,
    year > 2026,
  );
  const rmrSentence = getTopPlayersOfYearRmrSentence(player, seed + 25);
  const weakEventSentence = getTopPlayersOfYearWeakEventSentence(player, seed + 30);
  const seasonSentence = getTopPlayersOfYearSeasonSentence(player, seed + 35);
  const signatureSentence = getTopPlayersOfYearSignatureSentence(player, seed + 45);

  return compactTopPlayersOfYearAnalysis([
    openingSentence,
    ...(careerSentence ? [careerSentence] : []),
    ...(rmrSentence ? [rmrSentence] : []),
    ...(weakEventSentence ? [weakEventSentence] : []),
    seasonSentence,
    signatureSentence,
    comparisonSentence,
  ]);
}

function buildTopPlayersOfYearEntry(_player: TopPlayerOfYearCandidate, rank: number) {
  return `::top-player-ranking{rank=${rank}}`;
}

async function buildTopPlayersOfYearDraft(
  publishedAt: Date,
  allMvps: CompetitionMvpSeed[],
): Promise<NewsDraft | null> {
  if (!isTopPlayersOfYearDate(publishedAt)) {
    return null;
  }

  const year = publishedAt.getFullYear();
  const ranking = await getTopPlayersOfYearCandidates(publishedAt, allMvps);
  const historyByPlayerId = await getTopPlayersOfYearHistory(year);

  if (ranking.length < TOP_PLAYERS_OF_YEAR_SIZE) {
    return null;
  }

  const leader = ranking[0];
  const rankingEntries = ranking.map((player, index) =>
    buildTopPlayersOfYearEntry(player, index + 1),
  );

  return {
    type: 'ARTICLE',
    topic: 'RANKINGS',
    headline: `Top 20 players of ${year}`,
    summary: `${leader.playerName} finishes the year as LIGA's number one player`,
    body: rankingEntries.join('\n\n'),
    image: playerImage(
      { avatar: leader.playerAvatar },
      { blazon: leader.teamBlazon || 'resources://blazonry/noteam.svg' },
    ),
    priority: 96,
    eventKey: `${AUTO_EVENT_PREFIX}:top-players:${year}`,
    payload: {
      flagCode: 'other',
      year,
      methodology: {
        minimumBigEventMaps: TOP_PLAYERS_OF_YEAR_MIN_BIG_EVENT_MAPS,
        minimumMaps: TOP_PLAYERS_OF_YEAR_MIN_MAPS,
        rankingSize: TOP_PLAYERS_OF_YEAR_SIZE,
      },
      relatedPlayers: ranking
        .map((player) =>
          toRelatedPlayer({
            id: player.playerId,
            name: player.playerName,
            avatar: player.playerAvatar,
            country: player.playerCountryCode ? { code: player.playerCountryCode } : null,
          }),
        )
        .filter(Boolean),
      relatedTeams: uniqueRelatedEntities(
        ranking.map((player) =>
          toRelatedTeam({
            id: player.teamId,
            name: player.teamName,
            blazon: player.teamBlazon,
          }),
        ),
      ),
      ranking: ranking.map((player, index) => ({
        rank: index + 1,
        playerId: player.playerId,
        playerName: player.playerName,
        playerAvatar: player.playerAvatar,
        teamId: player.teamId,
        teamName: player.teamName,
        rating: Number(formatRating(player.actualRating)),
        notableRating: Number(formatRating(player.notableRating)),
        bigEventRating: Number(formatRating(player.bigEventRating)),
        pressureRating: Number(formatRating(player.pressureRating)),
        score: Number(player.score.toFixed(2)),
        maps: player.actualMaps,
        notableMaps: player.maps,
        bigEventMaps: player.bigEventMaps,
        eliteMaps: player.eliteMaps,
        mvps: player.mvpCount,
        top20History: historyByPlayerId.get(player.playerId) || null,
        teams: player.teams,
        mvpTournaments: player.mvpTournaments.map((mvp) => ({
          competitionId: mvp.competitionId,
          name: mvp.name,
        })),
        trophies: player.trophies.map((trophy) => ({
          competitionId: trophy.competitionId,
          name: trophy.name,
          teamId: trophy.teamId,
          teamName: trophy.teamName,
        })),
        strongEvents: player.strongEventCount,
        weakEvents: player.weakEventCount,
        bestEvent: player.bestEvent
          ? {
              ...player.bestEvent,
              rating: Number(formatRating(player.bestEvent.rating)),
            }
          : null,
        weakEvent: player.weakEvent
          ? {
              ...player.weakEvent,
              rating: Number(formatRating(player.weakEvent.rating)),
            }
          : null,
        rmrEvent: player.rmrEvent
          ? {
              ...player.rmrEvent,
              rating: Number(formatRating(player.rmrEvent.rating)),
            }
          : null,
        signatureMatch: player.signatureMatch
          ? {
              ...player.signatureMatch,
              rating: Number(formatRating(player.signatureMatch.rating)),
            }
          : null,
        flagCode: toFlagCode(player.playerCountryCode),
        analysis: buildTopPlayersOfYearAnalysis(
          player,
          index + 1,
          year,
          historyByPlayerId.get(player.playerId),
          {
            above: ranking[index - 1] || null,
            below: ranking[index + 1] || null,
          },
        ),
      })),
    },
    publishedAt: new Date(startOfDay(publishedAt).getTime() + 20),
  };
}

async function getCompetitionMvpStoryDate(competitionId: number, fallback: Date) {
  const match = await DatabaseClient.prisma.match.findFirst({
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    select: {
      date: true,
    },
    where: {
      competitionId,
      status: Constants.MatchStatus.COMPLETED,
    },
  });

  return match?.date || fallback;
}

async function getCompetitionMvpContenders(competitionId: number, mvpPlayerId: number) {
  const stageCompetitionIds = await getCompetitionMvpStageCompetitionIds(competitionId);
  const rows = await DatabaseClient.prisma.$queryRaw<MvpContenderGameRow[]>`
    SELECT
      "MatchPlayerGameStat"."playerId" AS "playerId",
      "Player"."name" AS "playerName",
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."assists" AS "assists",
      "MatchPlayerGameStat"."deaths" AS "deaths"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Player"
      ON "Player"."id" = "MatchPlayerGameStat"."playerId"
    INNER JOIN "Match"
      ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    LEFT JOIN "CareerStint"
      ON "CareerStint"."playerId" = "MatchPlayerGameStat"."playerId"
      AND "CareerStint"."startedAt" <= "Match"."date"
      AND (
        "CareerStint"."endedAt" IS NULL
        OR "CareerStint"."endedAt" >= "Match"."date"
      )
      AND "CareerStint"."starter" = true
    INNER JOIN "MatchToTeam" AS "OwnTeam"
      ON "OwnTeam"."matchId" = "Match"."id"
      AND "OwnTeam"."teamId" = COALESCE("CareerStint"."teamId", "Player"."teamId")
    INNER JOIN "CompetitionToTeam" AS "Finalist"
      ON "Finalist"."competitionId" = ${competitionId}
      AND "Finalist"."teamId" = "OwnTeam"."teamId"
    WHERE "Match"."competitionId" IN (${Prisma.join(stageCompetitionIds)})
      AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."matchType" <> 'FACEIT_PUG'
      AND "Finalist"."position" <= 2
      AND "MatchPlayerGameStat"."playerId" <> ${mvpPlayerId}
  `;
  const contenders = new Map<number, MvpContender & { ratingSum: number }>();

  rows.forEach((row) => {
    const rating = Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists));

    if (!Number.isFinite(rating)) {
      return;
    }

    const contender =
      contenders.get(row.playerId) ||
      ({
        playerId: Number(row.playerId),
        playerName: row.playerName,
        rating: 0,
        ratingSum: 0,
        maps: 0,
      } satisfies MvpContender & { ratingSum: number });
    contender.ratingSum += rating;
    contender.maps += 1;
    contenders.set(row.playerId, contender);
  });

  return [...contenders.values()]
    .map(({ ratingSum, ...contender }) => ({
      ...contender,
      rating: contender.maps ? ratingSum / contender.maps : 0,
    }))
    .sort(
      (a, b) => b.rating - a.rating || b.maps - a.maps || a.playerName.localeCompare(b.playerName),
    )
    .slice(0, 3);
}

async function getLikelyBenchedPlayer(destinationId: number, targetId: number, publishedAt: Date) {
  const dayStart = startOfDay(publishedAt);
  const dayEnd = endOfDay(publishedAt);
  const recentBench = await DatabaseClient.prisma.player.findFirst({
    include: {
      careerStints: {
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 8,
      },
      country: true,
    },
    orderBy: [{ xp: 'desc' }, { elo: 'desc' }, { id: 'asc' }],
    where: {
      id: {
        not: targetId,
      },
      lastOfferAt: {
        gte: dayStart,
        lte: dayEnd,
      },
      starter: false,
      teamId: destinationId,
    },
  });

  if (recentBench) {
    return recentBench;
  }

  const stint = await DatabaseClient.prisma.careerStint.findFirst({
    include: {
      player: {
        include: {
          careerStints: {
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            take: 8,
          },
          country: true,
        },
      },
    },
    orderBy: [{ id: 'desc' }],
    where: {
      playerId: {
        not: targetId,
      },
      starter: false,
      startedAt: {
        gte: dayStart,
        lte: dayEnd,
      },
      teamId: destinationId,
    },
  });

  return stint?.player || null;
}

function getBackfillDeparture(
  transfers: TransferSeed[],
  currentTransfer: TransferSeed,
  destinationId: number,
  storyDate: Date,
  fallbackDate: Date,
) {
  return transfers
    .filter((transfer) => {
      if (transfer.id === currentTransfer.id || transfer.target.id === currentTransfer.target.id) {
        return false;
      }

      if (transfer.id > currentTransfer.id) {
        return false;
      }

      if (transfer.to?.id !== destinationId || !transfer.from || isNoTeam(transfer.from)) {
        return false;
      }

      return (
        startOfDay(getTransferStoryDate(transfer, fallbackDate)).getTime() ===
        startOfDay(storyDate).getTime()
      );
    })
    .sort((a, b) => b.id - a.id)[0];
}

async function getPlayerAggregateStats(
  playerId: number,
  teamId?: number | null,
  afterDate?: Date | null,
  beforeDate?: Date | null,
) {
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{
      assists: bigint | number | null;
      deaths: bigint | number | null;
      kills: bigint | number | null;
    }>
  >`
    SELECT
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."assists" AS "assists",
      "MatchPlayerGameStat"."deaths" AS "deaths"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."competitionId" IS NOT NULL
      AND "Match"."matchType" <> 'FACEIT_PUG'
      AND "MatchPlayerGameStat"."playerId" = ${playerId}
      ${afterDate ? Prisma.sql`AND "Match"."date" >= ${afterDate}` : Prisma.empty}
      ${beforeDate ? Prisma.sql`AND "Match"."date" <= ${endOfDay(beforeDate)}` : Prisma.empty}
      ${
        teamId
          ? Prisma.sql`AND EXISTS (
              SELECT 1
              FROM "MatchToTeam"
              WHERE "MatchToTeam"."matchId" = "MatchPlayerGameStat"."matchId"
                AND "MatchToTeam"."teamId" = ${teamId}
            )`
          : Prisma.empty
      }
  `;
  const ratings = rows
    .map((row) =>
      Util.getPlayerRating(
        Number(row.kills || 0),
        Number(row.deaths || 0),
        Number(row.assists || 0),
      ),
    )
    .filter(Number.isFinite);

  if (!ratings.length) {
    return null;
  }

  return {
    maps: ratings.length,
    rating: ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length,
  };
}

async function getRecentTeamTitles(
  teamId?: number | null,
  beforeDate?: Date,
  player?: {
    careerStints?: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter?: boolean | null;
      teamId?: number | null;
    }>;
  },
  afterDate?: Date | null,
) {
  if (!teamId) {
    return [];
  }

  const titleAfterDate = afterDate || null;

  return DatabaseClient.prisma.competitionToTeam
    .findMany({
      include: {
        competition: {
          include: {
            competitors: true,
            federation: true,
            matches: {
              orderBy: [{ date: 'desc' }, { id: 'desc' }],
              include: {
                competitors: true,
              },
              take: 1,
            },
            tier: {
              include: {
                league: true,
              },
            },
          },
        },
      },
      orderBy: [{ competitionId: 'desc' }, { id: 'desc' }],
      where: {
        position: 1,
        teamId,
        competition: {
          status: Constants.CompetitionStatus.COMPLETED,
          tier: {
            slug: {
              in: PLAYER_HONOR_TIER_SLUGS,
            },
          },
          matches: beforeDate
            ? {
                some: {
                  date: {
                    ...(titleAfterDate ? { gte: titleAfterDate } : {}),
                    lte: beforeDate,
                  },
                },
              }
            : undefined,
        },
      },
    })
    .then((titles) =>
      titles
        .filter((title) => !isExcludedTitleCompetition(title.competition))
        .filter((title) => {
          const championshipMatch = title.competition.matches[0];

          if (!championshipMatch) {
            return false;
          }

          let winnerTeamId = title.competition.competitors?.find(
            (competitor) => competitor.position === 1,
          )?.teamId;

          if (!winnerTeamId && championshipMatch.competitors.length >= 2) {
            const ordered = [...championshipMatch.competitors].sort(
              (a, b) => (b.score ?? 0) - (a.score ?? 0),
            );
            winnerTeamId = ordered[0]?.teamId;
          }

          if (winnerTeamId !== teamId) {
            return false;
          }

          if (!player) {
            return true;
          }

          const titleDate = championshipMatch.date;

          return Boolean(findCareerStintForTeam(player, teamId, new Date(titleDate))?.starter);
        }),
    );
}

async function getUpcomingTeamMatches(teamId?: number | null, publishedAt?: Date) {
  if (!teamId) {
    return [];
  }

  return DatabaseClient.prisma.match.findMany({
    include: {
      competition: {
        include: {
          federation: true,
          tier: {
            include: {
              league: true,
            },
          },
        },
      },
      competitors: {
        include: {
          team: true,
        },
      },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    take: 3,
    where: {
      competitors: {
        some: {
          teamId,
        },
      },
      date: {
        gt: publishedAt || new Date(),
      },
      matchType: {
        not: 'FACEIT_PUG',
      },
      status: {
        not: Constants.MatchStatus.COMPLETED,
      },
    },
  });
}

async function getQualifierMatches(competitionId: number) {
  return DatabaseClient.prisma.match.findMany({
    include: {
      competitors: {
        include: {
          team: {
            include: {
              country: true,
            },
          },
        },
      },
    },
    orderBy: [{ round: 'desc' }, { date: 'desc' }, { id: 'desc' }],
    where: {
      competitionId,
      status: Constants.MatchStatus.COMPLETED,
    },
  });
}

async function buildContractExpiryDraft(
  transfer: TransferSeed,
  previousTeam: NonNullable<TransferSeed['from']>,
  storyDate: Date,
  articleDate: Date,
  includeStatistics: boolean,
  isTopTeamTransfer: boolean,
  isTopFiveTeamTransfer: boolean,
): Promise<NewsDraft> {
  const target = transfer.target;
  const targetName = playerName(target);
  const targetLabel = playerLink(target);
  const previousTeamName = teamName(previousTeam);
  const previousTeamLabel = teamLink(previousTeam);
  const targetMajorWins = await getPlayerMajorWinCount(target, storyDate);
  const targetSecondDescriptorSentenceLabel = playerAgeLabel(
    target,
    targetLabel,
    true,
    targetMajorWins,
  );
  const targetLaterDescriptorSentenceLabel = playerAgeLabel(target, targetLabel, true);
  const continuousSpell = findContinuousCareerSpellForTeam(target, previousTeam.id, storyDate);
  const currentStint =
    continuousSpell?.currentStint || findCareerStintForTeam(target, previousTeam.id, storyDate);
  const wasBenchedAtExpiry = currentStint?.starter === false;
  const activeStint = wasBenchedAtExpiry
    ? findRecentStarterStintForTeam(target, previousTeam.id, currentStint?.startedAt)
    : currentStint;
  const stintDuration =
    formatContractDuration(continuousSpell?.startedAt || currentStint?.startedAt, storyDate) ||
    'time with the organization';
  const compoundDuration = formatDurationAsCompound(stintDuration);
  const benchDuration = wasBenchedAtExpiry
    ? formatBenchDuration(currentStint?.startedAt, storyDate)
    : null;
  const statsStint = activeStint || currentStint;
  const sourceStats =
    includeStatistics && target.id
      ? await getPlayerAggregateStats(
          target.id,
          previousTeam.id,
          statsStint ? new Date(statsStint.startedAt) : null,
          statsStint?.endedAt ? new Date(statsStint.endedAt) : storyDate,
        )
      : null;
  const titles = await getRecentTeamTitles(
    previousTeam.id,
    storyDate,
    target,
    statsStint ? new Date(statsStint.startedAt) : null,
  );
  const trophyList = formatCompetitionTitleList(titles);
  const headline = pickVariant(
    [
      `${targetName} becomes a free agent`,
      `${targetName} leaves ${previousTeamName}`,
      `${targetName} departs ${previousTeamName}`,
      `${targetName} enters free agency`,
      `${targetName} parts ways with ${previousTeamName}`,
      `${targetName} leaves after ${stintDuration}`,
      `${targetName} departs after ${stintDuration}`,
      `${targetName} hits free agency`,
      `${targetName} exits ${previousTeamName}`,
      `${targetName} moves on from ${previousTeamName}`,
      `${previousTeamName} part ways with ${targetName}`,
      `${targetName}'s ${previousTeamName} stint ends`,
      `${targetName}'s contract expires`,
      `${targetName} leaves as contract expires`,
      `${targetName} becomes available`,
      `${targetName} enters the open market`,
      `${targetName} ends ${previousTeamName} spell`,
      `${targetName}'s ${previousTeamName} tenure ends`,
      `${previousTeamName} release ${targetName}`,
      `${targetName} leaves after contract expiry`,
    ],
    transfer.id,
  );
  const summary = pickVariant(
    [
      `${targetName} becomes a free agent after leaving ${previousTeamName}.`,
      `${targetName} leaves ${previousTeamName} after ${stintDuration} with the organization.`,
      `${targetName} parts ways with ${previousTeamName} following the end of their contract.`,
      `${targetName} enters free agency after ${previousTeamName} opted not to extend their contract.`,
      `${targetName} departs ${previousTeamName} after ${stintDuration} on the roster.`,
      `${previousTeamName} part ways with ${targetName} as their contract comes to an end.`,
      `${targetName} is now a free agent following their departure from ${previousTeamName}.`,
      `${targetName} leaves ${previousTeamName} after the two sides did not agree on a contract extension.`,
      `${targetName} hits free agency after ${stintDuration} with ${previousTeamName}.`,
      `${targetName}'s spell with ${previousTeamName} comes to an end after ${stintDuration}.`,
      `${previousTeamName} allow ${targetName}'s contract to expire, sending the player into free agency.`,
      `${targetName} moves on from ${previousTeamName} after their contract was not renewed.`,
      `${targetName} becomes available as a free agent following the conclusion of their ${previousTeamName} contract.`,
      `${targetName}'s ${compoundDuration} tenure with ${previousTeamName} ends as their contract expires.`,
      `${targetName} leaves the ${previousTeamName} roster after the organization chose not to extend their deal.`,
      `${previousTeamName} and ${targetName} go their separate ways following ${stintDuration} together.`,
      `${targetName} enters the open market after their stint with ${previousTeamName} came to an end.`,
      `${targetName} departs ${previousTeamName} upon the expiration of their contract.`,
      `${targetName} is searching for a new team after ending a ${compoundDuration} spell with ${previousTeamName}.`,
      `${targetName} becomes a free agent as ${previousTeamName} elect against renewing their contract.`,
    ],
    transfer.id + 11,
  );
  const firstSentence = pickVariant(
    [
      `${targetLabel} leaves ${previousTeamLabel} after his contract expired following a ${compoundDuration} stint.`,
      `${targetLabel} departs ${previousTeamLabel} after ${stintDuration} as his contract comes to an end.`,
      `${targetLabel} leaves ${previousTeamLabel} following the expiration of his contract after ${stintDuration}.`,
      `${targetLabel} parts ways with ${previousTeamLabel} after his ${compoundDuration} contract ran its course.`,
      `${targetLabel} exits ${previousTeamLabel} after ${stintDuration} following the end of his contract.`,
      `${targetLabel} becomes a free agent after his contract with ${previousTeamLabel} expired following ${stintDuration}.`,
      `${targetLabel} moves on from ${previousTeamLabel} after ${stintDuration} as his deal expires.`,
      `${targetLabel} leaves ${previousTeamLabel} upon the expiration of his contract after ${stintDuration} with the team.`,
      `${targetLabel} departs ${previousTeamLabel} after a ${compoundDuration} spell as his contract reaches its end.`,
      `${targetLabel}'s ${compoundDuration} stint with ${previousTeamLabel} ends following the expiration of his contract.`,
      `${targetLabel} leaves ${previousTeamLabel} after spending ${stintDuration} with the organization, with his contract now expired.`,
      `${targetLabel} parts ways with ${previousTeamLabel} following ${stintDuration} as his contract expires.`,
      `${targetLabel} exits the ${previousTeamLabel} roster after his contract ended following ${stintDuration}.`,
      `${targetLabel} leaves ${previousTeamLabel} after a ${compoundDuration} tenure, with his contract having run out.`,
      `${targetLabel} departs ${previousTeamLabel} at the end of his contract following ${stintDuration} with the organization.`,
    ],
    transfer.id + 23,
  );
  const addon = wasBenchedAtExpiry
    ? pickVariant(
        [
          `${targetSecondDescriptorSentenceLabel} spent his final ${benchDuration || stintDuration} with ${previousTeamLabel} on the bench and will now be hoping for a new opportunity.`,
          `${targetSecondDescriptorSentenceLabel} had been on the bench for ${benchDuration || stintDuration} before his contract with ${previousTeamLabel} came to an end.`,
          `${targetSecondDescriptorSentenceLabel} enters free agency after spending the last ${benchDuration || stintDuration} on ${previousTeamLabel}'s bench.`,
          `${targetSecondDescriptorSentenceLabel} leaves ${previousTeamLabel} following ${benchDuration || stintDuration} on the sidelines and will now look for a fresh start.`,
          `${targetSecondDescriptorSentenceLabel} had spent ${benchDuration || stintDuration} out of the active lineup before becoming a free agent.`,
          `${targetSecondDescriptorSentenceLabel}'s departure comes after a ${formatDurationAsCompound(benchDuration || stintDuration)} spell on ${previousTeamLabel}'s bench.`,
          `${targetSecondDescriptorSentenceLabel} now hopes to find a new opportunity after spending his final ${benchDuration || stintDuration} at ${previousTeamLabel} on the bench.`,
          `${targetSecondDescriptorSentenceLabel} hits the open market after being sidelined from ${previousTeamLabel}'s active lineup for ${benchDuration || stintDuration}.`,
          `${targetSecondDescriptorSentenceLabel} sees his contract expiry end a ${formatDurationAsCompound(benchDuration || stintDuration)} spell on the bench and will now seek a new team.`,
          `${targetSecondDescriptorSentenceLabel} becomes available after spending the final ${benchDuration || stintDuration} of his ${previousTeamLabel} tenure on the bench.`,
        ],
        transfer.id + 31,
      )
    : pickVariant(
        [
          `${targetSecondDescriptorSentenceLabel}'s side of the decision remains unknown, with no clarity on whether he or ${previousTeamLabel} decided against extending the contract.`,
          `${targetSecondDescriptorSentenceLabel} leaves with it still unclear whether he or the organization opted against a contract extension.`,
          `${targetSecondDescriptorSentenceLabel} departs with the decision not to renew still unclear, as neither he nor ${previousTeamLabel} has been identified as the side behind it.`,
          `${targetSecondDescriptorSentenceLabel}'s stay with ${previousTeamLabel} ends without clarity on which side decided against extending the deal.`,
          `${targetSecondDescriptorSentenceLabel} leaves with no indication given as to whether he or ${previousTeamLabel} chose not to continue the partnership.`,
          `${targetSecondDescriptorSentenceLabel}'s lack of an extension remains unexplained, with neither side known to have made the decision.`,
          `${targetSecondDescriptorSentenceLabel} enters free agency with it still unknown whether he turned down an extension or ${previousTeamLabel} opted not to offer one.`,
          `${targetSecondDescriptorSentenceLabel} parts ways with ${previousTeamLabel} without either side indicating who decided against continuing.`,
          `${targetSecondDescriptorSentenceLabel} remained part of the active lineup until his contract expired, with the decision behind the lack of an extension unclear.`,
          `${targetSecondDescriptorSentenceLabel} leaves while still part of ${previousTeamLabel}'s active lineup, though it remains unknown which side decided against extending the deal.`,
        ],
        transfer.id + 37,
      );
  const statLine =
    sourceStats &&
    (wasBenchedAtExpiry
      ? titles.length
        ? pickVariant(
            [
              `Before moving to the bench, ${targetLabel} played ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel} and averaged a ${formatRating(sourceStats.rating)} rating, helping the team win ${trophyList}.`,
              `During their active stint with ${previousTeamLabel}, ${targetLabel} featured across ${mapCountLabel(sourceStats.maps)} with a ${formatRating(sourceStats.rating)} average and claimed ${titleNoun(titles.length)} at ${trophyList}.`,
              `Prior to being benched, ${targetLabel} recorded a ${formatRating(sourceStats.rating)} rating over ${mapCountLabel(sourceStats.maps)} while helping ${previousTeamLabel} to ${victoryNoun(titles.length)} at ${trophyList}.`,
              `${targetLabel} played ${mapCountLabel(sourceStats.maps)} during their time in ${previousTeamLabel}'s active lineup, averaging ${formatRating(sourceStats.rating)} and lifting ${titles.length === 1 ? 'a trophy' : 'trophies'} at ${trophyList}.`,
              `Across ${mapCountLabel(sourceStats.maps)} in ${previousTeamLabel}'s starting lineup, ${targetLabel} averaged ${formatRating(sourceStats.rating)} and contributed to ${titles.length === 1 ? 'a triumph' : 'triumphs'} at ${trophyList}.`,
            ],
            transfer.id + 41,
          )
        : pickVariant(
            [
              `Before moving to the bench, ${targetLabel} played ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel} and averaged a ${formatRating(sourceStats.rating)} rating.`,
              `During their active stint with ${previousTeamLabel}, ${targetLabel} featured across ${mapCountLabel(sourceStats.maps)} with a ${formatRating(sourceStats.rating)} average rating.`,
              `Prior to being benched, ${targetLabel} recorded a ${formatRating(sourceStats.rating)} rating across ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel}.`,
              `${targetLabel} played ${mapCountLabel(sourceStats.maps)} during their time in ${previousTeamLabel}'s active lineup, averaging a ${formatRating(sourceStats.rating)} rating.`,
              `Across ${mapCountLabel(sourceStats.maps)} in ${previousTeamLabel}'s starting lineup, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating before moving to the bench.`,
            ],
            transfer.id + 43,
          )
      : titles.length
        ? pickVariant(
            [
              `During their stint, ${targetLabel} played ${mapCountLabel(sourceStats.maps)} at a ${formatRating(sourceStats.rating)} average, helping ${previousTeamLabel} win ${trophyList}.`,
              `${targetLabel} featured across ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel} with a ${formatRating(sourceStats.rating)} rating and contributed to ${titles.length === 1 ? 'a victory' : 'victories'} at ${trophyList}.`,
              `Over the course of their ${previousTeamLabel} spell, ${targetLabel} averaged ${formatRating(sourceStats.rating)} across ${mapCountLabel(sourceStats.maps)} while helping the team claim ${trophyList}.`,
              `${targetLabel} leaves ${previousTeamLabel} after ${mapCountLabel(sourceStats.maps)} at a ${formatRating(sourceStats.rating)} average, with ${titleNoun(titles.length)} at ${trophyList} along the way.`,
              `Across ${mapCountLabel(sourceStats.maps)} in ${previousTeamLabel} colors, ${targetLabel} averaged ${formatRating(sourceStats.rating)} and helped secure ${titles.length === 1 ? 'a trophy' : 'trophies'} at ${trophyList}.`,
            ],
            transfer.id + 47,
          )
        : pickVariant(
            [
              `During their stint with ${previousTeamLabel}, ${targetLabel} played ${mapCountLabel(sourceStats.maps)} and averaged a ${formatRating(sourceStats.rating)} rating.`,
              `${targetLabel} featured across ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel}, posting a ${formatRating(sourceStats.rating)} average rating.`,
              `Over the course of their ${previousTeamLabel} stint, ${targetLabel} recorded a ${formatRating(sourceStats.rating)} rating across ${mapCountLabel(sourceStats.maps)}.`,
              `${targetLabel} leaves ${previousTeamLabel} having played ${mapCountLabel(sourceStats.maps)} at a ${formatRating(sourceStats.rating)} average.`,
              `Across ${mapCountLabel(sourceStats.maps)} in ${previousTeamLabel} colors, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating.`,
              `${targetLabel}'s stint with ${previousTeamLabel} saw them average ${formatRating(sourceStats.rating)} across ${mapCountLabel(sourceStats.maps)}.`,
              `Over ${mapCountLabel(sourceStats.maps)} for ${previousTeamLabel}, ${targetLabel} maintained a ${formatRating(sourceStats.rating)} average rating.`,
            ],
            transfer.id + 53,
          ));
  const finalLine = pickVariant(
    [
      `${targetLabel} now enters free agency with his next destination yet to be determined.`,
      `${targetLaterDescriptorSentenceLabel} is now free to explore his options as he searches for his next team.`,
      `${targetLabel}'s future remains open following the expiration of his ${previousTeamLabel} contract.`,
      `${targetLabel} now heads to the open market with no new team confirmed.`,
      `${targetLaterDescriptorSentenceLabel} is available as a free agent while he considers his next move.`,
      `${targetLabel} will now assess his options after bringing his time with ${previousTeamLabel} to an end.`,
      `No next destination has been announced for ${targetLabel} following his departure from ${previousTeamLabel}.`,
      `${targetLabel} is now looking for his next opportunity after entering free agency.`,
      `${targetLaterDescriptorSentenceLabel}'s next move remains unclear as he becomes available on the open market.`,
      `${targetLabel} is free to speak with interested teams as he weighs up his future.`,
      `${targetLabel} now faces an uncertain next chapter after his contract with ${previousTeamLabel} expired.`,
      `The former ${previousTeamLabel} player is now on the market with his next destination still unknown.`,
      `${targetLabel} will now look for a new home, with no agreement elsewhere announced so far.`,
      `${targetLaterDescriptorSentenceLabel} enters free agency without a confirmed landing spot.`,
      `${targetLabel}'s next step is yet to be revealed following the end of his ${previousTeamLabel} stint.`,
      `${targetLabel} is now available to interested organizations as he searches for a new project.`,
      `${targetLaterDescriptorSentenceLabel} will now consider his options before deciding on the next move of his career.`,
      `${targetLabel} remains without a team for the time being after leaving ${previousTeamLabel}.`,
      `${targetLabel}'s future is currently undecided as he begins his spell as a free agent.`,
      `${targetLaterDescriptorSentenceLabel} now turns his attention to finding a new team after his ${previousTeamLabel} chapter came to a close.`,
    ],
    transfer.id + 61,
  );
  const type = isTopTeamTransfer ? 'ARTICLE' : 'SHORT';

  return {
    type,
    topic: 'TRANSFERS',
    headline,
    summary,
    body: [[firstSentence, addon].join(' '), statLine, finalLine].filter(Boolean).join('\n\n'),
    image: playerImage(target, previousTeam),
    priority: 0,
    eventKey: `${AUTO_EVENT_PREFIX}:transfer:${transfer.id}`,
    payload: {
      transferId: transfer.id,
      goldenTransfer: isTopFiveTeamTransfer,
      playerId: target.id,
      teamId: previousTeam.id,
      teamIds: [previousTeam.id],
      flagCode: toFlagCode(target.country?.code),
      welcomeGraphic: getThankYouGraphic(previousTeam, target),
      relatedPlayers: [toRelatedPlayer(target)].filter(Boolean),
      relatedTeams: [toRelatedTeam(previousTeam)].filter(Boolean),
    },
    publishedAt: articleDate,
  };
}

function buildMatchDraft(
  match: MatchSeed,
  publishedAt: Date,
  allowedOceaniaFinalMatchIds?: Set<number>,
): NewsDraft | null {
  if (
    isQualifierCompetition(match.competition) ||
    isEseaNormalCompetition(match.competition) ||
    shouldSkipEseaOceaniaPlayoffMatch(match, allowedOceaniaFinalMatchIds)
  ) {
    return null;
  }

  const winner = match.competitors.find(
    (competitor) => competitor.result === Constants.MatchResult.WIN,
  );
  const loser = match.competitors.find(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );

  if (!winner?.team || !loser?.team) {
    return null;
  }

  const winnerName = teamName(winner.team);
  const loserName = teamName(loser.team);
  const competitionName = getCompetitionName(match);
  const line = scoreLine(match);
  const publishedLabel = format(publishedAt, Constants.Settings.calendar.calendarDateFormat);

  return {
    type: 'ARTICLE',
    topic: 'MATCHES',
    headline: `${winnerName} defeat ${loserName} in ${competitionName}`,
    summary: `${winnerName} claimed a ${line} win in ${getRoundLabel(match)}, adding another result to the ${competitionName} story.`,
    body: [
      `# ${winnerName} defeat ${loserName}`,
      '',
      `${winnerName} got the better of ${loserName}, closing the series ${line} and taking a valuable result in ${competitionName}.`,
      '',
      `The win gives ${winnerName} momentum as the season calendar keeps moving, while ${loserName} will need to respond quickly to avoid losing ground.`,
      '',
      `Published ${publishedLabel}.`,
    ].join('\n'),
    image: teamBlazon(winner.team),
    priority: 80,
    eventKey: `${AUTO_EVENT_PREFIX}:match:${match.id}`,
    payload: {
      matchId: match.id,
      competitionId: match.competitionId,
      teamIds: match.competitors.map((competitor) => competitor.teamId).filter(Boolean),
      flagCode: getCompetitionFlagCode(match.competition),
      relatedTeams: match.competitors
        .map((competitor) => toRelatedTeam(competitor.team))
        .filter(Boolean),
      showMatchPanel: isEseaPlayoffCompetition(match.competition),
    },
    publishedAt,
  };
}

function buildEseaDailyRecapDrafts(matches: MatchSeed[], publishedAt: Date): NewsDraft[] {
  const normalMatches = matches.filter((match) => isEseaNormalCompetition(match.competition));
  const regionOrder = [
    Constants.FederationSlug.ESPORTS_EUROPA,
    Constants.FederationSlug.ESPORTS_AMERICAS,
    Constants.FederationSlug.ESPORTS_ASIA,
    Constants.FederationSlug.ESPORTS_OCE,
  ];
  const recapConfigs = [
    {
      regions: regionOrder,
      tierSlug: Constants.TierSlug.LEAGUE_ADVANCED,
    },
    {
      regions: [Constants.FederationSlug.ESPORTS_EUROPA],
      tierSlug: Constants.TierSlug.LEAGUE_MAIN,
    },
  ];

  return recapConfigs
    .map((config): NewsDraft | null => {
      const divisionMatches = normalMatches.filter(
        (match) => match.competition.tier.slug === config.tierSlug,
      );

      if (!divisionMatches.length) {
        return null;
      }

      const firstMatch = divisionMatches[0];
      const day = firstMatch.round || 1;
      const divisionName = getEseaDivisionName(config.tierSlug);
      const resultLines = config.regions.flatMap((regionSlug) => {
        const regionMatches = divisionMatches.filter(
          (match) => match.competition.federation.slug === regionSlug,
        );

        if (!regionMatches.length) {
          return [];
        }

        return [
          '',
          `${getFederationLabel(regionSlug)}:`,
          ...regionMatches.map((match) => {
            const [home, away] = match.competitors;
            return `- ${teamName(home?.team)} ${home?.score ?? 0} - ${away?.score ?? 0} ${teamName(
              away?.team,
            )}`;
          }),
        ];
      });

      return {
        type: 'ARTICLE',
        topic: 'MATCHES',
        headline: `${divisionName} recap day ${day}`,
        summary:
          config.tierSlug === Constants.TierSlug.LEAGUE_ADVANCED
            ? `All regional ${divisionName} results from day ${day}, covering Europe, Americas, Asia and Oceania.`
            : `Europe's ${divisionName} results from day ${day}.`,
        body: [
          `# ${divisionName} recap day ${day}`,
          '',
          `The latest ${divisionName} matchday is complete. Here are the results by region.`,
          ...resultLines,
        ].join('\n'),
        image: getCompetitionLogo(firstMatch.competition),
        priority: 76,
        eventKey: `${AUTO_EVENT_PREFIX}:esea-recap:${config.tierSlug}:${format(
          publishedAt,
          'yyyy-MM-dd',
        )}:day-${day}`,
        payload: {
          flagCode: config.regions.length > 1 ? 'other' : 'eu',
          matchIds: divisionMatches.map((match) => match.id),
          relatedTeams: divisionMatches
            .flatMap((match) =>
              match.competitors.map((competitor) => toRelatedTeam(competitor.team)),
            )
            .filter(Boolean),
        },
        publishedAt,
      };
    })
    .filter(Boolean);
}

type BlastPlayerStatRow = {
  playerId: number;
  playerName: string;
  teamId: number | null;
  gameKey: number;
  kills: number;
  assists: number;
  deaths: number;
};

async function getBlastFinalsPlayerReports(matches: MatchSeed[]) {
  const matchIds = matches.map((match) => match.id);
  if (!matchIds.length) return new Map<number, MatchReportPlayer[]>();
  // User-played matches persist the same event data shown in the postmatch
  // modal; backfill it into the shared per-map table before writing prose.
  await backfillMissingMatchPlayerGameStats();

  const rows = await DatabaseClient.prisma.$queryRawUnsafe<BlastPlayerStatRow[]>(
    `
      SELECT
        stats."playerId" AS "playerId",
        player."name" AS "playerName",
        COALESCE(
          (
            SELECT stint."teamId"
            FROM "CareerStint" stint
            INNER JOIN "Match" historicalMatch ON historicalMatch."id" = stats."matchId"
            WHERE stint."playerId" = stats."playerId"
              AND stint."teamId" IS NOT NULL
              AND stint."startedAt" <= historicalMatch."date"
              AND (stint."endedAt" IS NULL OR stint."endedAt" >= historicalMatch."date")
            ORDER BY stint."startedAt" DESC, stint."id" DESC
            LIMIT 1
          ),
          player."teamId"
        ) AS "teamId",
        stats."matchId" AS "matchId",
        stats."gameKey" AS "gameKey",
        stats."kills" AS "kills",
        stats."assists" AS "assists",
        stats."deaths" AS "deaths"
      FROM "MatchPlayerGameStat" stats
      INNER JOIN "Player" player ON player."id" = stats."playerId"
      WHERE stats."matchId" IN (${matchIds.map(() => '?').join(',')})
    `,
    ...matchIds,
  );
  const rowsByMatch = new Map<number, Array<BlastPlayerStatRow & { matchId: number }>>();
  for (const row of rows as Array<BlastPlayerStatRow & { matchId: number }>) {
    rowsByMatch.set(row.matchId, [...(rowsByMatch.get(row.matchId) || []), row]);
  }
  const result = new Map<number, MatchReportPlayer[]>();

  for (const match of matches) {
    const matchRows = rowsByMatch.get(match.id) || [];
    const teamById = new Map(
      match.competitors
        .filter((competitor) => competitor.team)
        .map((competitor) => [competitor.teamId, competitor.team!]),
    );
    const mapByGameKey = new Map(match.games.map((game) => [game.id, game.map]));
    const reports: MatchReportPlayer[] = [];
    const playerRows = new Map<number, BlastPlayerStatRow[]>();

    for (const row of matchRows) {
      const team = row.teamId ? teamById.get(row.teamId) : null;
      if (!team) continue;
      playerRows.set(row.playerId, [...(playerRows.get(row.playerId) || []), row]);
      const mapName = mapByGameKey.get(row.gameKey);
      if (!mapName) continue;
      reports.push({
        id: row.playerId,
        name: row.playerName,
        team: {
          id: team.id,
          name: team.name,
          nationality: getNationalTeamReference(team.country),
        },
        kills: Number(row.kills),
        deaths: Number(row.deaths),
        assists: Number(row.assists),
        rating: Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists)),
        mapName,
      });
    }

    for (const [playerId, playerGameRows] of playerRows) {
      const first = playerGameRows[0];
      const team = first.teamId ? teamById.get(first.teamId) : null;
      if (!team) continue;
      const ratings = playerGameRows.map((row) =>
        Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists)),
      );
      reports.push({
        id: playerId,
        name: first.playerName,
        team: {
          id: team.id,
          name: team.name,
          nationality: getNationalTeamReference(team.country),
        },
        kills: playerGameRows.reduce((sum, row) => sum + Number(row.kills), 0),
        deaths: playerGameRows.reduce((sum, row) => sum + Number(row.deaths), 0),
        assists: playerGameRows.reduce((sum, row) => sum + Number(row.assists), 0),
        // This matches the series rating displayed by the existing postmatch modal.
        rating: ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length,
      });
    }
    result.set(match.id, reports);
  }

  return result;
}

function toBlastFinalsDailyMatch(
  match: MatchSeed,
  players: MatchReportPlayer[],
): BlastFinalsDailyMatch | null {
  const winner = match.competitors.find((entry) => entry.result === Constants.MatchResult.WIN);
  const loser = match.competitors.find((entry) => entry.result === Constants.MatchResult.LOSS);
  if (!winner?.team || !loser?.team) return null;
  const teams = new Map(match.competitors.map((entry) => [entry.teamId, entry.team]));
  const reportTeam = (team: NonNullable<typeof winner.team>) => ({
    id: team.id,
    name: team.name,
    elo: team.elo,
    nationality: getNationalTeamReference(team.country),
  });
  const maps = match.games
    .filter((game) => game.status === Constants.MatchStatus.COMPLETED)
    .map((game) => {
      const sorted = [...game.teams].sort(
        (left, right) => Number(right.score || 0) - Number(left.score || 0),
      );
      const mapWinner = sorted[0];
      const mapLoser = sorted[1];
      const winnerTeam = teams.get(mapWinner?.teamId);
      const loserTeam = teams.get(mapLoser?.teamId);
      if (!mapWinner || !mapLoser || !winnerTeam || !loserTeam) return null;
      return {
        name: game.map,
        winner: reportTeam(winnerTeam),
        loser: reportTeam(loserTeam),
        winnerScore: Number(mapWinner.score || 0),
        loserScore: Number(mapLoser.score || 0),
      };
    })
    .filter(Boolean);
  if (!maps.length) return null;

  return {
    id: match.id,
    date: match.date,
    payload: match.payload,
    roundLabel: Util.getMatchRoundLabel(match),
    winner: reportTeam(winner.team),
    loser: reportTeam(loser.team),
    winnerScore: Number(winner.score || 0),
    loserScore: Number(loser.score || 0),
    maps,
    players,
  };
}

async function buildBlastFinalsDailyDrafts(matches: MatchSeed[], publishedAt: Date) {
  const blastMatches = matches.filter(
    (match) => match.competition?.tier.slug === Constants.TierSlug.BLAST_FINALS,
  );
  if (!blastMatches.length) return [];
  const byCompetition = new Map<number, MatchSeed[]>();
  for (const match of blastMatches) {
    byCompetition.set(match.competitionId!, [
      ...(byCompetition.get(match.competitionId!) || []),
      match,
    ]);
  }
  const drafts: NewsDraft[] = [];

  for (const competitionMatches of byCompetition.values()) {
    const competition = competitionMatches[0].competition;
    const dayStart = startOfDay(publishedAt);
    const dayEnd = endOfDay(publishedAt);
    const incomplete = await DatabaseClient.prisma.match.count({
      where: {
        competitionId: competition.id,
        date: { gte: dayStart, lte: dayEnd },
        status: { not: Constants.MatchStatus.COMPLETED },
      },
    });
    if (incomplete) continue;

    const playerReports = await getBlastFinalsPlayerReports(competitionMatches);
    const dailyMatches = competitionMatches
      .map((match) => toBlastFinalsDailyMatch(match, playerReports.get(match.id) || []))
      .filter(Boolean) as BlastFinalsDailyMatch[];
    if (!dailyMatches.length) continue;

    const futureMatches = await DatabaseClient.prisma.match.findMany({
      where: {
        competitionId: competition.id,
        date: { gt: dayEnd },
      },
      include: {
        competitors: { include: { team: { include: { country: true } } } },
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: 12,
    });
    const upcoming: BlastFinalsFixture[] = futureMatches.map((match) => ({
      id: match.id,
      date: match.date,
      roundLabel: Util.getMatchRoundLabel({ ...match, competition }),
      teams: match.competitors.map((entry) => {
        if (!entry.team) return null;
        // When an old match day is regenerated from a progressed save, do not leak
        // a participant that was only determined by a later feeder match.
        const laterFeeder = futureMatches.some(
          (candidate) =>
            candidate.id !== match.id &&
            candidate.date > dayEnd &&
            candidate.date < match.date &&
            candidate.competitors.some((competitor) => competitor.teamId === entry.teamId),
        );
        return laterFeeder
          ? null
          : {
              id: entry.team.id,
              name: entry.team.name,
              flagCode: toFlagCode(entry.team.country.code),
            };
      }),
    }));
    const city = Util.getCompetitionHostingLocationCity(competition.location) || '';
    const name = getMvpTournamentLabel(competition);
    const article = buildBlastFinalsDailyArticle({
      competition: { id: competition.id, name, city, image: getCompetitionLogo(competition) },
      publishedAt,
      matches: dailyMatches,
      upcoming,
    });
    const goldenArticle = dailyMatches.some((match) => {
      try {
        const id = JSON.parse(match.payload) as { r?: number; s?: number };
        return id.s === Constants.BracketIdentifier.LOWER && id.r === 5;
      } catch {
        return false;
      }
    });
    drafts.push({
      type: 'ARTICLE',
      topic: 'COMPETITIONS',
      ...article,
      image: getCompetitionLogo(competition),
      priority: 88,
      eventKey: `${AUTO_EVENT_PREFIX}:blast-finals-daily:${competition.id}:${format(publishedAt, 'yyyy-MM-dd')}`,
      payload: {
        competitionId: competition.id,
        competitionLogo: getCompetitionLogo(competition),
        dashboardThumbnail: Util.getCompetitionThumbnail({
          tierSlug: competition.tier.slug,
          federationSlug: competition.federation.slug,
          organizer: competition.organizer,
        }),
        goldenArticle,
        hideArticleImage: true,
        matchIds: dailyMatches.map((match) => match.id),
        teamIds: uniqueRelatedEntities(
          competitionMatches.flatMap((match) => match.competitors.map((entry) => entry.team)),
        ).map((team) => team.id),
        flagCode: getCompetitionFlagCode(competition),
        relatedTeams: uniqueRelatedEntities(
          competitionMatches.flatMap((match) =>
            match.competitors.map((entry) => toRelatedTeam(entry.team)),
          ),
        ).filter(Boolean),
        showMatchPanel: true,
      },
      publishedAt,
    });
  }

  return drafts;
}

function getIemGroupLabel(tierSlug: string): 'Group A' | 'Group B' | undefined {
  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_A ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_A
  ) {
    return 'Group A';
  }
  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_GROUP_B ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_GROUP_B
  ) {
    return 'Group B';
  }
  return undefined;
}

async function buildIemEventDailyDrafts(matches: MatchSeed[], publishedAt: Date) {
  if (!matches.length) return [];
  const drafts: NewsDraft[] = [];
  const dayStart = startOfDay(publishedAt);
  const dayEnd = endOfDay(publishedAt);

  for (const config of IEM_EVENT_CONFIGS) {
    const tierSlugs: string[] = [config.groupA, config.groupB, config.playoffs];
    const eventMatches = matches.filter(
      (match) => match.competition && tierSlugs.includes(match.competition.tier.slug),
    );
    if (!eventMatches.length) continue;
    const season = eventMatches[0].competition.season;
    const eventCompetitions = await DatabaseClient.prisma.competition.findMany({
      where: {
        season,
        tier: { slug: { in: tierSlugs } },
      },
      include: {
        federation: true,
        tier: { include: { league: true } },
      },
      orderBy: { id: 'asc' },
    });
    const eventCompetitionIds = eventCompetitions.map((competition) => competition.id);
    const incomplete = await DatabaseClient.prisma.match.count({
      where: {
        competitionId: { in: eventCompetitionIds },
        date: { gte: dayStart, lte: dayEnd },
        status: { not: Constants.MatchStatus.COMPLETED },
      },
    });
    if (incomplete) continue;

    const playerReports = await getBlastFinalsPlayerReports(eventMatches);
    const dailyMatches = eventMatches
      .map((match) => {
        const report = toBlastFinalsDailyMatch(match, playerReports.get(match.id) || []);
        if (!report || !match.competition) return null;
        const tierSlug = match.competition.tier.slug;
        return {
          ...report,
          stage: tierSlug === config.playoffs ? 'playoffs' : 'groups',
          groupLabel: getIemGroupLabel(tierSlug),
        } as IemEventDailyMatch;
      })
      .filter(Boolean) as IemEventDailyMatch[];
    if (!dailyMatches.length) continue;

    const futureMatches = await DatabaseClient.prisma.match.findMany({
      where: {
        competitionId: { in: eventCompetitionIds },
        date: { gt: dayEnd },
      },
      include: {
        competition: { include: { tier: true } },
        competitors: { include: { team: { include: { country: true } } } },
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: 16,
    });
    const upcoming: IemEventFixture[] = futureMatches.map((match) => ({
      id: match.id,
      date: match.date,
      roundLabel: Util.getMatchRoundLabel(match),
      groupLabel: getIemGroupLabel(match.competition!.tier.slug),
      teams: match.competitors.map((entry) => {
        if (!entry.team) return null;
        const laterFeeder = futureMatches.some(
          (candidate) =>
            candidate.id !== match.id &&
            candidate.date > dayEnd &&
            candidate.date < match.date &&
            candidate.competitors.some((competitor) => competitor.teamId === entry.teamId),
        );
        return laterFeeder
          ? null
          : {
              id: entry.team.id,
              name: entry.team.name,
              flagCode: toFlagCode(entry.team.country.code),
            };
      }),
    }));
    const groupCompetitions = eventCompetitions.filter(
      (competition) =>
        competition.tier.slug === config.groupA || competition.tier.slug === config.groupB,
    );
    const groupsComplete =
      groupCompetitions.length === 2 &&
      groupCompetitions.every(
        (competition) => competition.status === Constants.CompetitionStatus.COMPLETED,
      );
    const currentHasPlayoffs = dailyMatches.some((match) => match.stage === 'playoffs');
    const representative =
      eventCompetitions.find(
        (competition) =>
          competition.tier.slug === (currentHasPlayoffs ? config.playoffs : config.groupA),
      ) || eventCompetitions[0];
    if (!representative) continue;
    const city = Util.getCompetitionHostingLocationCity(representative.location) || '';
    const eventName = `${config.name} ${getCompetitionYear(representative)}`;
    const article = buildIemEventDailyArticle({
      competition: { id: representative.id, name: eventName, city },
      publishedAt,
      matches: dailyMatches,
      upcoming,
      groupsComplete,
    });
    const finalMatch = dailyMatches.find((match) => {
      const label = match.roundLabel.toLowerCase();
      return match.stage === 'playoffs' && (label.includes('grand final') || label === 'final');
    });
    const logo = getCompetitionLogo(representative);
    drafts.push({
      type: 'ARTICLE',
      topic: 'COMPETITIONS',
      ...article,
      image: logo,
      priority: finalMatch ? 92 : 88,
      eventKey: `${AUTO_EVENT_PREFIX}:${config.key}-daily:${season}:${format(publishedAt, 'yyyy-MM-dd')}`,
      payload: {
        competitionId: representative.id,
        competitionLogo: logo,
        dashboardThumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
        goldenArticle: Boolean(finalMatch),
        hideArticleImage: true,
        matchIds: dailyMatches.map((match) => match.id),
        teamIds: uniqueRelatedEntities(
          eventMatches.flatMap((match) => match.competitors.map((entry) => entry.team)),
        ).map((team) => team.id),
        flagCode: getCompetitionFlagCode(eventMatches[0].competition),
        relatedTeams: uniqueRelatedEntities(
          eventMatches.flatMap((match) =>
            match.competitors.map((entry) => toRelatedTeam(entry.team)),
          ),
        ).filter(Boolean),
        showMatchPanel: true,
      },
      publishedAt,
    });
  }

  return drafts;
}

function toEslProLeagueMatch(
  match: MatchSeed,
  players: MatchReportPlayer[],
): EslProLeagueMatch | null {
  const report = toBlastFinalsDailyMatch(match, players);
  if (!report || !match.competition) return null;
  const winnerGroup = match.competition.competitors.find(
    (entry) => entry.teamId === report.winner.id,
  )?.group;
  const loserGroup = match.competition.competitors.find(
    (entry) => entry.teamId === report.loser.id,
  )?.group;
  return {
    ...report,
    group: winnerGroup && winnerGroup === loserGroup ? winnerGroup : undefined,
    round: match.round || 0,
  };
}

async function buildEslProLeagueDrafts(matches: MatchSeed[], publishedAt: Date) {
  const drafts: NewsDraft[] = [];
  const byCompetition = new Map<number, MatchSeed[]>();
  for (const match of matches) {
    if (!match.competitionId) continue;
    byCompetition.set(match.competitionId, [
      ...(byCompetition.get(match.competitionId) || []),
      match,
    ]);
  }

  for (const dailySeeds of byCompetition.values()) {
    const competition = dailySeeds[0].competition;
    if (!competition) continue;
    const isGroups = competition.tier.slug === Constants.TierSlug.LEAGUE_PRO;
    if (isGroups && competition.status !== Constants.CompetitionStatus.COMPLETED) continue;

    const incompleteToday = await DatabaseClient.prisma.match.count({
      where: {
        competitionId: competition.id,
        date: { gte: startOfDay(publishedAt), lte: endOfDay(publishedAt) },
        status: { not: Constants.MatchStatus.COMPLETED },
      },
    });
    if (incompleteToday) continue;

    const articleSeeds = isGroups
      ? ((await DatabaseClient.prisma.match.findMany({
          include: {
            competition: {
              include: {
                competitors: { include: { team: { include: { country: true } } } },
                federation: true,
                tier: { include: { league: true } },
              },
            },
            competitors: { include: { team: { include: { country: true } } } },
            games: {
              include: { teams: true },
              orderBy: [{ num: 'asc' }, { id: 'asc' }],
            },
          },
          orderBy: [{ date: 'asc' }, { id: 'asc' }],
          where: {
            competitionId: competition.id,
            status: Constants.MatchStatus.COMPLETED,
          },
        })) as MatchSeed[])
      : dailySeeds;
    const playerReports = await getBlastFinalsPlayerReports(articleSeeds);
    const articleMatches = articleSeeds
      .map((match) => toEslProLeagueMatch(match, playerReports.get(match.id) || []))
      .filter(Boolean) as EslProLeagueMatch[];
    if (!articleMatches.length) continue;

    const city = Util.getCompetitionHostingLocationCity(competition.location) || '';
    const name = `ESL Pro League ${getCompetitionYear(competition)}`;
    let article: ReturnType<typeof buildEslProLeagueGroupArticle>;
    let goldenArticle = false;
    if (isGroups) {
      const standings = competition.competitors
        .filter((entry) => entry.team && entry.group && entry.position)
        .map(
          (entry): EslProLeagueStanding => ({
            group: entry.group!,
            position: entry.position!,
            wins: entry.win || 0,
            losses: entry.loss || 0,
            team: {
              id: entry.team!.id,
              name: entry.team!.name,
              elo: entry.team!.elo,
              nationality: getNationalTeamReference(entry.team!.country),
            },
          }),
        );
      article = buildEslProLeagueGroupArticle({
        competition: { id: competition.id, name, city },
        matches: articleMatches,
        standings,
      });
    } else {
      article = buildEslProLeaguePlayoffArticle({
        competition: { id: competition.id, name, city },
        matches: articleMatches,
      });
      goldenArticle = articleMatches.some((match) => {
        const label = match.roundLabel.toLowerCase();
        return label.includes('grand final') || label === 'final';
      });
    }

    const logo = getCompetitionLogo(competition);
    drafts.push({
      type: 'ARTICLE',
      topic: 'COMPETITIONS',
      ...article,
      priority: goldenArticle ? 94 : 89,
      eventKey: isGroups
        ? `${AUTO_EVENT_PREFIX}:esl-pro-league-groups:${competition.id}`
        : `${AUTO_EVENT_PREFIX}:esl-pro-league-playoffs:${competition.id}:${format(publishedAt, 'yyyy-MM-dd')}`,
      image: logo,
      payload: {
        competitionId: competition.id,
        competitionLogo: logo,
        dashboardThumbnail: Util.getCompetitionThumbnail({
          tierSlug: competition.tier.slug,
          federationSlug: competition.federation.slug,
          organizer: competition.organizer,
        }),
        flagCode: getCompetitionFlagCode(competition),
        goldenArticle,
        hideArticleImage: true,
        matchIds: articleMatches
          .filter((match) => !isGroups || match.round > 1)
          .map((match) => match.id),
        relatedTeams: uniqueRelatedEntities(
          articleSeeds.flatMap((match) =>
            match.competitors.map((entry) => toRelatedTeam(entry.team)),
          ),
        ).filter(Boolean),
        showMatchPanel: true,
        teamIds: uniqueRelatedEntities(
          articleSeeds.flatMap((match) => match.competitors.map((entry) => entry.team)),
        ).map((team) => team.id),
      },
      publishedAt,
    });
  }
  return drafts;
}

async function buildFinalOnlyEventDrafts(matches: MatchSeed[], publishedAt: Date) {
  const drafts: NewsDraft[] = [];

  for (const config of FINAL_ONLY_EVENT_CONFIGS) {
    const eventMatches = matches.filter(
      (match) => match.competition?.tier.slug === config.tierSlug,
    );
    const byCompetition = new Map<number, MatchSeed[]>();
    for (const match of eventMatches) {
      byCompetition.set(match.competitionId!, [
        ...(byCompetition.get(match.competitionId!) || []),
        match,
      ]);
    }

    for (const competitionMatches of byCompetition.values()) {
      const competition = competitionMatches[0].competition;
      if (competition.status !== Constants.CompetitionStatus.COMPLETED) continue;
      const champion = competition.competitors.find((entry) => entry.position === 1);
      const runnerUp = competition.competitors.find((entry) => entry.position === 2);
      const finalMatch = competitionMatches.find((match) => {
        const winner = match.competitors.find(
          (entry) => entry.result === Constants.MatchResult.WIN,
        );
        const loser = match.competitors.find(
          (entry) => entry.result === Constants.MatchResult.LOSS,
        );
        return winner?.teamId === champion?.teamId && loser?.teamId === runnerUp?.teamId;
      });
      if (!finalMatch || !champion?.team || !runnerUp?.team) continue;

      const playerReports = await getBlastFinalsPlayerReports([finalMatch]);
      const report = toBlastFinalsDailyMatch(finalMatch, playerReports.get(finalMatch.id) || []);
      if (!report) continue;
      const city = Util.getCompetitionHostingLocationCity(competition.location) || '';
      const eventName = [config.name, city, getCompetitionYear(competition)]
        .filter(Boolean)
        .join(' ');
      const prizePool = Constants.PrizePool[config.tierSlug];
      const prizeFor = (position: number) =>
        Math.round(((prizePool?.total || 0) * (prizePool?.distribution[position - 1] || 0)) / 100);
      const article = buildEventFinalArticle({
        competition: { id: competition.id, name: eventName, city },
        match: report,
        winnerPrize: prizeFor(1),
        runnerUpPrize: prizeFor(2),
      });
      const logo = getCompetitionLogo(competition);
      drafts.push({
        type: 'ARTICLE',
        topic: 'COMPETITIONS',
        ...article,
        image: logo,
        priority: 90,
        eventKey: `${AUTO_EVENT_PREFIX}:${config.key}-winner:${competition.id}`,
        payload: {
          competitionId: competition.id,
          competitionLogo: logo,
          dashboardThumbnail: Util.getCompetitionThumbnail({
            tierSlug: competition.tier.slug,
            federationSlug: competition.federation.slug,
            organizer: competition.organizer,
          }),
          flagCode: getCompetitionFlagCode(competition),
          hideArticleImage: true,
          matchId: finalMatch.id,
          matchIds: [finalMatch.id],
          relatedTeams: [toRelatedTeam(champion.team), toRelatedTeam(runnerUp.team)].filter(
            Boolean,
          ),
          showMatchPanel: true,
          teamIds: [champion.teamId, runnerUp.teamId].filter(Boolean),
        },
        publishedAt,
      });
    }
  }

  return drafts;
}

async function buildMajorDailyDrafts(matches: MatchSeed[], publishedAt: Date) {
  const drafts: NewsDraft[] = [];
  const dayStart = startOfDay(publishedAt);
  const dayEnd = endOfDay(publishedAt);

  for (const config of MAJOR_STAGE_CONFIGS) {
    const stageMatches = matches.filter(
      (match) => match.competition?.tier.slug === config.tierSlug,
    );
    const byCompetition = new Map<number, MatchSeed[]>();
    for (const match of stageMatches) {
      byCompetition.set(match.competitionId!, [
        ...(byCompetition.get(match.competitionId!) || []),
        match,
      ]);
    }

    for (const competitionMatches of byCompetition.values()) {
      const competition = competitionMatches[0].competition;
      const incomplete = await DatabaseClient.prisma.match.count({
        where: {
          competitionId: competition.id,
          date: { gte: dayStart, lte: dayEnd },
          status: { not: Constants.MatchStatus.COMPLETED },
        },
      });
      if (incomplete) continue;

      const playerReports = await getBlastFinalsPlayerReports(competitionMatches);
      const recordByTeamId = new Map(
        competition.competitors.map((entry) => [
          entry.teamId,
          { wins: entry.win || 0, losses: entry.loss || 0 },
        ]),
      );
      const dailyMatches = competitionMatches
        .map((match) => {
          const report = toBlastFinalsDailyMatch(match, playerReports.get(match.id) || []);
          if (!report) return null;
          return {
            ...report,
            round: match.round || 0,
            roundLabel: Util.getMatchRoundLabel(match),
            winnerRecord: recordByTeamId.get(report.winner.id),
            loserRecord: recordByTeamId.get(report.loser.id),
          } as MajorDailyMatch;
        })
        .filter(Boolean) as MajorDailyMatch[];
      if (!dailyMatches.length) continue;

      const city = Util.getCompetitionHostingLocationCity(competition.location) || '';
      const eventName = [
        Util.getMajorEventDisplayName(competition.location, competition.organizer),
        getCompetitionYear(competition),
      ]
        .filter(Boolean)
        .join(' ');
      const article = buildMajorDailyArticle({
        competition: { id: competition.id, name: eventName, city },
        stage: config.stage,
        stageComplete: competition.status === Constants.CompetitionStatus.COMPLETED,
        matches: dailyMatches,
      });
      const grandFinal = dailyMatches.some((match) => {
        const label = match.roundLabel.toLowerCase();
        return config.stage === 'champions' && (label.includes('grand final') || label === 'final');
      });
      const logo = getCompetitionLogo(competition);
      drafts.push({
        type: 'ARTICLE',
        topic: 'COMPETITIONS',
        ...article,
        image: logo,
        priority: grandFinal ? 96 : 91,
        eventKey: `${AUTO_EVENT_PREFIX}:major-${config.stage}-daily:${competition.id}:${format(publishedAt, 'yyyy-MM-dd')}`,
        payload: {
          competitionId: competition.id,
          competitionLogo: logo,
          dashboardThumbnail: Util.getCompetitionThumbnail({
            tierSlug: competition.tier.slug,
            federationSlug: competition.federation.slug,
            organizer: competition.organizer,
          }),
          flagCode: getCompetitionFlagCode(competition),
          goldenArticle: grandFinal,
          hideArticleImage: true,
          matchIds: dailyMatches.map((match) => match.id),
          relatedTeams: uniqueRelatedEntities(
            competitionMatches.flatMap((match) =>
              match.competitors.map((entry) => toRelatedTeam(entry.team)),
            ),
          ).filter(Boolean),
          showMatchPanel: true,
          teamIds: uniqueRelatedEntities(
            competitionMatches.flatMap((match) => match.competitors.map((entry) => entry.team)),
          ).map((team) => team.id),
        },
        publishedAt,
      });
    }
  }

  return drafts;
}

async function buildRmrDailyDrafts(matches: MatchSeed[], publishedAt: Date) {
  const drafts: NewsDraft[] = [];
  const dayStart = startOfDay(publishedAt);
  const dayEnd = endOfDay(publishedAt);

  for (const config of RMR_DAILY_CONFIGS) {
    const eventMatches = matches.filter(
      (match) => match.competition?.tier.slug === config.tierSlug,
    );
    const byCompetition = new Map<number, MatchSeed[]>();
    for (const match of eventMatches) {
      byCompetition.set(match.competitionId!, [
        ...(byCompetition.get(match.competitionId!) || []),
        match,
      ]);
    }

    for (const competitionMatches of byCompetition.values()) {
      const competition = competitionMatches[0].competition;
      const incomplete = await DatabaseClient.prisma.match.count({
        where: {
          competitionId: competition.id,
          date: { gte: dayStart, lte: dayEnd },
          status: { not: Constants.MatchStatus.COMPLETED },
        },
      });
      if (incomplete) continue;

      const playerReports = await getBlastFinalsPlayerReports(competitionMatches);
      const recordByTeamId = new Map(
        competition.competitors.map((entry) => [
          entry.teamId,
          { wins: entry.win || 0, losses: entry.loss || 0 },
        ]),
      );
      const dailyMatches = competitionMatches
        .map((match) => {
          const report = toBlastFinalsDailyMatch(match, playerReports.get(match.id) || []);
          if (!report) return null;
          return {
            ...report,
            round: match.round || 0,
            roundLabel: Util.getMatchRoundLabel(match),
            winnerRecord: recordByTeamId.get(report.winner.id),
            loserRecord: recordByTeamId.get(report.loser.id),
          } as RmrDailyMatch;
        })
        .filter(Boolean) as RmrDailyMatch[];
      if (!dailyMatches.length) continue;

      const city = Util.getCompetitionHostingLocationCity(competition.location) || '';
      const eventName = [config.name, getCompetitionYear(competition)].filter(Boolean).join(' ');
      const majorStageByTeamId: Partial<Record<number, RmrMajorStage>> = {};
      if (competition.status === Constants.CompetitionStatus.COMPLETED) {
        competition.competitors.forEach((competitor) => {
          const position = competitor.position || 0;
          if (position < 1 || position > config.spots) return;
          majorStageByTeamId[competitor.teamId] =
            position <= config.legendsSpots ? 'legends' : 'challengers';
        });
      } else {
        dailyMatches.forEach((match) => {
          const record = match.winnerRecord;
          const label = match.roundLabel.toLowerCase();
          const qualifiedInAsia =
            config.kind === 'asia' &&
            (label.includes('upper semi') || label.includes('lower final'));
          if (qualifiedInAsia) {
            majorStageByTeamId[match.winner.id] = 'challengers';
            return;
          }
          if (!record || record.wins < 3) return;
          if ((config.kind === 'europe-a' || config.kind === 'europe-b') && record.losses === 0) {
            majorStageByTeamId[match.winner.id] = 'legends';
          } else if (
            ((config.kind === 'europe-a' || config.kind === 'europe-b') && record.losses === 2) ||
            (config.kind === 'americas' && record.losses === 1)
          ) {
            majorStageByTeamId[match.winner.id] = 'challengers';
          }
        });
      }
      const article = buildRmrDailyArticle({
        competition: { id: competition.id, name: eventName, city },
        kind: config.kind,
        majorStageByTeamId,
        stageComplete: competition.status === Constants.CompetitionStatus.COMPLETED,
        matches: dailyMatches,
      });
      const logo = getCompetitionLogo(competition);
      drafts.push({
        type: 'ARTICLE',
        topic: 'COMPETITIONS',
        ...article,
        image: logo,
        priority: competition.status === Constants.CompetitionStatus.COMPLETED ? 93 : 90,
        eventKey: `${AUTO_EVENT_PREFIX}:rmr-${config.kind}-daily:${competition.id}:${format(publishedAt, 'yyyy-MM-dd')}`,
        payload: {
          competitionId: competition.id,
          competitionLogo: logo,
          dashboardThumbnail: Util.getCompetitionThumbnail({
            tierSlug: competition.tier.slug,
            federationSlug: competition.federation.slug,
            organizer: competition.organizer,
          }),
          flagCode: getCompetitionFlagCode(competition),
          hideArticleImage: true,
          matchIds: dailyMatches.map((match) => match.id),
          relatedTeams: uniqueRelatedEntities(
            competitionMatches.flatMap((match) =>
              match.competitors.map((entry) => toRelatedTeam(entry.team)),
            ),
          ).filter(Boolean),
          rmrArticle: true,
          showMatchPanel: true,
          teamIds: uniqueRelatedEntities(
            competitionMatches.flatMap((match) => match.competitors.map((entry) => entry.team)),
          ).map((team) => team.id),
        },
        publishedAt,
      });
    }
  }

  return drafts;
}

async function buildQualifierDraft(
  competition: NewsCompetition,
  publishedAt: Date,
): Promise<NewsDraft | null> {
  if (competition.status !== Constants.CompetitionStatus.COMPLETED) {
    return null;
  }

  const matches = await getQualifierMatches(competition.id);
  const advancementEnd = Util.getTierAdvancementEnd(
    competition.tier.slug as Constants.TierSlug,
    competition.federation.slug as Constants.FederationSlug,
  );
  const qualifiedTeams = competition.competitors
    .filter(
      (competitor) =>
        !!advancementEnd && (competitor.position || 0) > 0 && competitor.position <= advancementEnd,
    )
    .sort((a, b) => (a.position || 0) - (b.position || 0));

  if (!qualifiedTeams.length) {
    return null;
  }

  const competitionName = competition.tier.name || competition.tier.league.name;
  const flagCode = getCompetitionFlagCode(competition);
  const resultLines = matches.slice(0, 12).map((match) => {
    const [home, away] = match.competitors;
    return `- ${teamName(home?.team)} ${home?.score ?? 0} - ${away?.score ?? 0} ${teamName(
      away?.team,
    )}`;
  });
  const qualifiedLines = qualifiedTeams.map((competitor) => {
    const teamFlag = toFlagCode(competitor.team?.country?.code) || flagCode;
    return `- :flag_${teamFlag}: ${teamName(competitor.team)}`;
  });

  return {
    type: 'SHORT',
    topic: 'COMPETITIONS',
    headline: `${competitionName} qualified teams decided`,
    summary: `${qualifiedTeams.map((competitor) => teamName(competitor.team)).join(', ')} secured spots through ${competitionName}.`,
    body: [
      `The final matches of ${competitionName} have wrapped, confirming the teams moving on.`,
      '',
      `Qualified teams:`,
      ...qualifiedLines,
      '',
      `Results:`,
      ...resultLines,
      '',
      `The qualifier produced a compact but important set of results, with every remaining series carrying immediate consequences.`,
    ].join('\n'),
    image: getCompetitionLogo(competition),
    priority: 72,
    eventKey: `${AUTO_EVENT_PREFIX}:qualifier:${competition.id}`,
    payload: {
      competitionId: competition.id,
      flagCode,
      qualifiedTeams: qualifiedTeams.map((competitor) => ({
        id: competitor.team.id,
        name: competitor.team.name,
        blazon: competitor.team.blazon,
        flagCode: toFlagCode(competitor.team.country?.code) || flagCode,
      })),
      relatedTeams: qualifiedTeams
        .map((competitor) => toRelatedTeam(competitor.team))
        .filter(Boolean),
    },
    publishedAt,
  };
}

const RMR_OPEN_QUALIFIER_SLUGS = [
  Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1,
  Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_2,
  Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_3,
  Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_4,
  Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1,
  Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_2,
  Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_1,
  Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_2,
  Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_1,
  Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_2,
  Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_1,
  Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_2,
] as const;

const RMR_TIER_SLUGS = [
  Constants.TierSlug.MAJOR_EUROPE_RMR_A,
  Constants.TierSlug.MAJOR_EUROPE_RMR_B,
  Constants.TierSlug.MAJOR_AMERICAS_RMR,
  Constants.TierSlug.MAJOR_ASIA_RMR,
] as const;

const ESEA_ADVANCED_PROMOTION_SLOTS = [
  { federationSlug: Constants.FederationSlug.ESPORTS_EUROPA, label: 'Europe', slots: 8 },
  { federationSlug: Constants.FederationSlug.ESPORTS_AMERICAS, label: 'Americas', slots: 4 },
  { federationSlug: Constants.FederationSlug.ESPORTS_ASIA, label: 'Asia', slots: 3 },
  { federationSlug: Constants.FederationSlug.ESPORTS_OCE, label: 'Oceania', slots: 1 },
] as const;

async function buildEseaAdvancedConcludedDraft(
  season: number,
  publishedAt: Date,
): Promise<NewsDraft | null> {
  const [regionalPlayoffs, eslProLeague] = await Promise.all([
    DatabaseClient.prisma.competition.findMany({
      include: {
        competitors: {
          include: { team: { include: { country: true } } },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
        },
        federation: true,
        matches: {
          include: { competitors: true },
          orderBy: [{ date: 'desc' }, { id: 'desc' }],
          where: { status: Constants.MatchStatus.COMPLETED },
        },
        tier: { include: { league: true } },
      },
      where: {
        season,
        tier: { slug: Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS },
      },
    }),
    DatabaseClient.prisma.competition.findFirst({
      include: {
        competitors: {
          include: { team: { include: { country: true } } },
          orderBy: { id: 'asc' },
        },
        federation: true,
        tier: { include: { league: true } },
      },
      where: {
        season,
        federation: { slug: Constants.FederationSlug.ESPORTS_WORLD },
        tier: { slug: Constants.TierSlug.LEAGUE_PRO },
      },
    }),
  ]);

  if (!eslProLeague || regionalPlayoffs.length !== ESEA_ADVANCED_PROMOTION_SLOTS.length) {
    return null;
  }

  const playoffsByFederation = new Map(
    regionalPlayoffs.map((competition) => [competition.federation.slug, competition]),
  );
  if (
    ESEA_ADVANCED_PROMOTION_SLOTS.some((region) => {
      const competition = playoffsByFederation.get(region.federationSlug);
      return !competition || competition.status !== Constants.CompetitionStatus.COMPLETED;
    })
  ) {
    return null;
  }

  const retainedTeams = eslProLeague.competitors.flatMap((competitor) =>
    competitor.team ? [competitor.team] : [],
  );
  const completeField = new Map(retainedTeams.map((team) => [team.id, team]));
  const promotedByFederation = new Map<string, typeof retainedTeams>();

  for (const region of ESEA_ADVANCED_PROMOTION_SLOTS) {
    const competition = playoffsByFederation.get(region.federationSlug)!;
    const promoted: typeof retainedTeams = [];

    for (const competitor of competition.competitors) {
      const candidate = competitor.team;
      if (!candidate || completeField.has(candidate.id) || candidate.parentTeamId) continue;
      if ([...completeField.values()].some((team) => team.parentTeamId === candidate.id)) continue;

      promoted.push(candidate);
      completeField.set(candidate.id, candidate);
      if (promoted.length === region.slots) break;
    }

    if (promoted.length !== region.slots) return null;
    promotedByFederation.set(region.federationSlug, promoted);
  }

  const allPromotedTeams = ESEA_ADVANCED_PROMOTION_SLOTS.flatMap(
    (region) => promotedByFederation.get(region.federationSlug) || [],
  );
  const allTeams = [...completeField.values()];
  if (allPromotedTeams.length !== 16 || allTeams.length !== 32) return null;

  const startEntry = await DatabaseClient.prisma.calendar.findFirst({
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    where: {
      payload: String(eslProLeague.id),
      type: Constants.CalendarEntry.COMPETITION_START,
    },
  });
  const city =
    Util.getCompetitionHostingLocationCity(eslProLeague.location) ||
    'a location yet to be announced';
  const seasonLabel = eslProLeague.season || season;
  const eplLink = competitionLink(eslProLeague, `ESL Pro League Season ${seasonLabel}`);
  const eplNameLink = competitionLink(eslProLeague, 'ESL Pro League');
  const teamLine = (team: (typeof allTeams)[number]) =>
    `- :flag_${toFlagCode(team.country?.code) || 'other'}: ${teamLink(team)}`;
  const body: string[] = [
    `The latest season of **ESEA Advanced** has come to a close across all four regions, with 16 teams earning promotion to the upcoming season of ${eplNameLink}, hosted in **${city}**.`,
    '',
    'Across Europe, the Americas, Asia and Oceania, four regional divisions were contested, each offering a predetermined number of promotion spots to ESL Pro League.',
    '',
    `The promoted sides will join those who had previously secured their participation, completing the team list for ${eplLink}.`,
  ];

  for (const region of ESEA_ADVANCED_PROMOTION_SLOTS) {
    const competition = playoffsByFederation.get(region.federationSlug)!;
    const placements = competition.competitors.filter(
      (competitor) => competitor.team && (competitor.position || 0) > 0,
    );
    const winner = placements.find((competitor) => competitor.position === 1)?.team;
    const runnerUp = placements.find((competitor) => competitor.position === 2)?.team;
    if (!winner || !runnerUp) return null;

    const grandFinal = competition.matches.find((match) => {
      const teamIds = new Set(match.competitors.map((competitor) => competitor.teamId));
      return teamIds.has(winner.id) && teamIds.has(runnerUp.id);
    });
    const winnerResult = grandFinal?.competitors.find(
      (competitor) => competitor.teamId === winner.id,
    );
    const runnerUpResult = grandFinal?.competitors.find(
      (competitor) => competitor.teamId === runnerUp.id,
    );
    if (winnerResult?.score == null || runnerUpResult?.score == null) return null;

    const promoted = promotedByFederation.get(region.federationSlug)!;
    const divisionLink = competitionLink(competition, `ESEA Advanced ${region.label}`);
    const score = `${winnerResult.score}-${runnerUpResult.score}`;
    if (region !== ESEA_ADVANCED_PROMOTION_SLOTS[0]) {
      body.push('', '::article-divider');
    }
    body.push('', `## ${region.label}`, '');

    if (region.federationSlug === Constants.FederationSlug.ESPORTS_EUROPA) {
      body.push(
        `The European division offered the largest number of promotion spots, with eight teams securing their participation in the upcoming season of ESL Pro League.`,
        '',
        `${teamLink(winner)} emerged victorious from ${divisionLink}, claiming the title following a ${score} victory over ${teamLink(runnerUp)} in the grand final.`,
        '',
        'Alongside the champions, seven further teams earned promotion through their performances in the division.',
      );
    } else if (region.federationSlug === Constants.FederationSlug.ESPORTS_AMERICAS) {
      body.push(
        'In the Americas, four teams secured promotion to ESL Pro League following the conclusion of the regional division.',
        '',
        `${teamLink(winner)} were crowned champions of ${divisionLink}, overcoming ${teamLink(runnerUp)} in a ${score} grand final.`,
        '',
        'The division winners will be joined by three further sides in the upcoming season of ESL Pro League.',
      );
    } else if (region.federationSlug === Constants.FederationSlug.ESPORTS_ASIA) {
      body.push(
        `Three promotion spots were on offer in the Asian division, with ${teamLink(winner)} claiming the regional title following their ${score} victory over ${teamLink(runnerUp)} in the grand final.`,
        '',
        'The champions will make the step up to ESL Pro League alongside two further teams from the division.',
      );
    } else {
      body.push(
        'Unlike the other three regional divisions, ESEA Advanced Oceania offered just one promotion spot, reserved for the winner of the competition.',
        '',
        `${teamLink(winner)} secured their participation in ESL Pro League after defeating ${teamLink(runnerUp)} ${score} in the grand final, bringing their campaign to a close with both the regional title and promotion.`,
      );
    }

    const promotedTeamsLead =
      region.slots === 1
        ? `The team promoted from ${divisionLink} is:`
        : `The teams promoted from ${divisionLink} are as follows:`;
    body.push('', promotedTeamsLead, '', ...promoted.map(teamLine));
  }

  const scheduleSentence = startEntry
    ? `The 16 promoted sides will join the previously confirmed participants when the upcoming season begins on ${format(startEntry.date, 'MMMM d')} in **${city}**.`
    : `The 16 promoted sides will join the previously confirmed participants in the upcoming season, which is set to take place in **${city}**.`;
  const prizePool = Constants.PrizePool[Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]?.total || 0;
  body.push(
    '',
    '::article-divider',
    '',
    '## ESL Pro League',
    '',
    `With the conclusion of all four ESEA Advanced divisions, the team list for ${eplLink} has now been finalized.`,
    '',
    scheduleSentence,
    '',
    `The complete team list for ${eplLink} is as follows:`,
    '',
    ...allTeams.sort((a, b) => b.elo - a.elo || a.id - b.id).map(teamLine),
    '',
    `::rmr-closing{With the field now complete, attention turns to the upcoming season of ESL Pro League, where the newly promoted sides will compete alongside the established participants for the title and a share of the $${prizePool.toLocaleString('en-US')} prize pool.}`,
  );

  return {
    type: 'ARTICLE',
    topic: 'COMPETITIONS',
    headline: 'ESL Pro League team list finalized following ESEA Advanced',
    summary:
      'Sixteen teams have secured promotion to ESL Pro League following the conclusion of ESEA Advanced.',
    body: body.join('\n'),
    image: 'resources://news/competitions/epl.png',
    priority: 90,
    eventKey: `${AUTO_EVENT_PREFIX}:esea-advanced-concluded:${season}`,
    payload: {
      centeredArticleContent: true,
      competitionId: eslProLeague.id,
      competitionLogo: getCompetitionLogo(eslProLeague),
      dashboardThumbnail: Util.getCompetitionThumbnail({
        tierSlug: eslProLeague.tier.slug,
        federationSlug: eslProLeague.federation.slug,
        organizer: eslProLeague.organizer,
      }),
      flagCode: 'other',
      rmrTeamLists: true,
      teamIds: allTeams.map((team) => team.id),
      relatedTeams: uniqueRelatedEntities(allTeams.map((team) => toRelatedTeam(team))),
    },
    publishedAt,
  };
}

async function buildRmrOpenQualifiersConcludedDraft(
  season: number,
  publishedAt: Date,
): Promise<NewsDraft | null> {
  const competitions = await DatabaseClient.prisma.competition.findMany({
    include: {
      competitors: {
        include: {
          team: { include: { country: true } },
        },
      },
      federation: true,
      tier: { include: { league: true } },
    },
    where: {
      season,
      tier: {
        slug: {
          in: [
            ...RMR_OPEN_QUALIFIER_SLUGS,
            ...RMR_TIER_SLUGS,
            Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
          ],
        },
      },
    },
  });
  const bySlug = new Map(competitions.map((competition) => [competition.tier.slug, competition]));
  const qualifiers = RMR_OPEN_QUALIFIER_SLUGS.map((slug) => bySlug.get(slug));

  if (
    qualifiers.some(
      (competition) => !competition || competition.status !== Constants.CompetitionStatus.COMPLETED,
    )
  ) {
    return null;
  }

  const qualifiedTeams = (slug: (typeof RMR_OPEN_QUALIFIER_SLUGS)[number]) => {
    const competition = bySlug.get(slug);
    const advancementEnd = Util.getMajorOpenQualifierAdvancementEnd(slug);

    return (competition?.competitors || [])
      .filter(
        (competitor) =>
          competitor.team &&
          (competitor.position || 0) > 0 &&
          competitor.position! <= advancementEnd,
      )
      .sort((a, b) => (a.position || 0) - (b.position || 0))
      .map((competitor) => competitor.team!);
  };
  const teamLine = (team: ReturnType<typeof qualifiedTeams>[number]) =>
    `- :flag_${toFlagCode(team.country?.code) || 'other'}: ${teamLink(team)}`;
  const qualifierSection = (label: string, slug: (typeof RMR_OPEN_QUALIFIER_SLUGS)[number]) => [
    '',
    `**${label}:**`,
    '',
    ...qualifiedTeams(slug).map(teamLine),
  ];
  const europeQualifierSlugs = RMR_OPEN_QUALIFIER_SLUGS.slice(0, 4);
  const americasQualifierSlugs = RMR_OPEN_QUALIFIER_SLUGS.slice(4, 6);
  const europeQualified = europeQualifierSlugs.flatMap(qualifiedTeams);
  const americasQualified = americasQualifierSlugs.flatMap(qualifiedTeams);
  const [europeInvitePool, americasInvitePool] = await Promise.all([
    getMajorDirectInvitePool(
      Constants.FederationSlug.ESPORTS_EUROPA,
      Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1,
      16,
    ),
    getMajorDirectInvitePool(
      Constants.FederationSlug.ESPORTS_AMERICAS,
      Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1,
      8,
    ),
  ]);
  const inviteIds = [...europeInvitePool, ...americasInvitePool].map((team) => team.id);
  const inviteTeams = await DatabaseClient.prisma.team.findMany({
    include: { country: true },
    where: { id: { in: inviteIds } },
  });
  const invitesById = new Map(inviteTeams.map((team) => [team.id, team]));
  const europeInvited = europeInvitePool.flatMap((team) => {
    const hydrated = invitesById.get(team.id);
    return hydrated ? [hydrated] : [];
  });
  const americasInvited = americasInvitePool.flatMap((team) => {
    const hydrated = invitesById.get(team.id);
    return hydrated ? [hydrated] : [];
  });

  if (europeInvited.length !== 16 || americasInvited.length !== 8) return null;

  const majorReference = bySlug.get(Constants.TierSlug.MAJOR_CHALLENGERS_STAGE);
  const europeRmrA = bySlug.get(Constants.TierSlug.MAJOR_EUROPE_RMR_A);
  const europeRmrB = bySlug.get(Constants.TierSlug.MAJOR_EUROPE_RMR_B);
  const americasRmr = bySlug.get(Constants.TierSlug.MAJOR_AMERICAS_RMR);
  const asiaRmr = bySlug.get(Constants.TierSlug.MAJOR_ASIA_RMR);
  if (!majorReference || !europeRmrA || !europeRmrB || !americasRmr || !asiaRmr) return null;

  const majorName = [
    Util.getMajorEventDisplayName(majorReference.location, majorReference.organizer),
    2025 + season,
  ]
    .filter(Boolean)
    .join(' ');
  const majorLink = competitionLink(majorReference, majorName);
  const europeRmrLinks = `${competitionLink(europeRmrA, 'Europe RMR A')} and ${competitionLink(europeRmrB, 'Europe RMR B')}`;
  const americasRmrLink = competitionLink(americasRmr, 'Americas RMR');
  const asiaRmrLink = competitionLink(asiaRmr, 'Asia RMR');
  const allTeams = [
    ...europeInvited,
    ...europeQualified,
    ...americasInvited,
    ...americasQualified,
    ...RMR_OPEN_QUALIFIER_SLUGS.slice(6).flatMap(qualifiedTeams),
  ];

  return {
    type: 'ARTICLE',
    topic: 'COMPETITIONS',
    headline: pickVariant(
      [
        'RMR team lists finalized',
        'RMR open qualifiers conclude',
        'All RMR participants confirmed',
        'RMR fields locked in',
        'RMR team lists complete',
        'RMR open qualifiers come to a close',
        '32 teams advance to RMRs',
        'Regional RMR lineups confirmed',
        'RMR qualification fields set',
        'RMR participants determined',
      ],
      season,
    ),
    summary: 'The final participants of the regional RMR tournaments have been determined.',
    body: [
      `The open qualification process for the upcoming ${majorLink} has come to a close, with 32 teams securing their participation in their respective Regional Major Ranking tournaments.`,
      '',
      'Across Europe, the Americas, Asia, China and Oceania, a total of 12 open qualifiers were held to determine the remaining participants of the regional RMR tournaments.',
      '',
      `The qualified sides in Europe and the Americas will join those who had previously received direct invitations, while the ${asiaRmrLink} field has been determined entirely through open qualification.`,
      '',
      `## ${europeRmrLinks}`,
      '',
      'The European qualification process consisted of four open qualifiers, with four teams advancing from each iteration.',
      '',
      `A total of 16 teams secured their participation through the open qualification stage, joining the previously invited sides in ${europeRmrLinks}.`,
      '',
      `The team lists for ${europeRmrLinks} are as follows:`,
      '',
      '**Invited teams:**',
      '',
      ...europeInvited.map(teamLine),
      ...qualifierSection('Open Qualifier #1', Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1),
      ...qualifierSection('Open Qualifier #2', Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_2),
      ...qualifierSection('Open Qualifier #3', Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_3),
      ...qualifierSection('Open Qualifier #4', Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_4),
      '',
      `## ${americasRmrLink}`,
      '',
      `In the Americas, eight teams earned their spots at the ${americasRmrLink} through two separate open qualifiers, each offering four qualification berths.`,
      '',
      'The qualified sides will join the directly invited teams in their bid to secure a spot at the upcoming Major.',
      '',
      `The team list for the ${americasRmrLink} is as follows:`,
      '',
      '**Invited teams:**',
      '',
      ...americasInvited.map(teamLine),
      ...qualifierSection('Open Qualifier #1', Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1),
      ...qualifierSection('Open Qualifier #2', Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_2),
      '',
      `## ${asiaRmrLink}`,
      '',
      `The qualification process for the ${asiaRmrLink} was divided into three subregions, with two open qualifiers taking place across each of Asia, China and Oceania.`,
      '',
      'Four teams secured their participation through the Asian open qualifiers, while the Chinese and Oceanic qualifiers produced two participants each.',
      '',
      `Unlike the European and American RMRs, the ${asiaRmrLink} features no directly invited teams, with all eight participants having earned their spots through the open qualification stage.`,
      '',
      `The team list for the ${asiaRmrLink} is as follows:`,
      ...qualifierSection('Asia Open Qualifier #1', Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_1),
      ...qualifierSection('Asia Open Qualifier #2', Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_2),
      ...qualifierSection(
        'China Open Qualifier #1',
        Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_1,
      ),
      ...qualifierSection(
        'China Open Qualifier #2',
        Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_2,
      ),
      ...qualifierSection(
        'Oceania Open Qualifier #1',
        Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_1,
      ),
      ...qualifierSection(
        'Oceania Open Qualifier #2',
        Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_2,
      ),
      '',
      `::rmr-closing{With the team lists for ${europeRmrLinks}, the ${americasRmrLink}, and the ${asiaRmrLink} now finalized, the Major qualification cycle moves into its final stage, where the participating sides will compete for a spot at the ${majorLink}.}`,
    ].join('\n'),
    image: 'resources://news/competitions/rmr-article.png',
    priority: 90,
    eventKey: `${AUTO_EVENT_PREFIX}:rmr-open-qualifiers-concluded:${season}`,
    payload: {
      centeredArticleContent: true,
      competitionId: majorReference.id,
      flagCode: 'other',
      rmrTeamLists: true,
      teamIds: allTeams.map((team) => team.id),
      relatedTeams: uniqueRelatedEntities(allTeams.map((team) => toRelatedTeam(team))),
    },
    publishedAt,
  };
}

const MAJOR_EVENT_PLANNED_DURATION_DAYS = 21;

async function buildMajorTeamListFinalizedDraft(
  season: number,
  publishedAt: Date,
): Promise<NewsDraft | null> {
  const competitions = await DatabaseClient.prisma.competition.findMany({
    include: {
      competitors: {
        include: { team: { include: { country: true } } },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      },
      federation: true,
      tier: { include: { league: true } },
    },
    where: {
      season,
      tier: {
        slug: {
          in: [
            ...RMR_TIER_SLUGS,
            Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
            Constants.TierSlug.MAJOR_LEGENDS_STAGE,
            Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
          ],
        },
      },
    },
  });
  const bySlug = new Map(competitions.map((competition) => [competition.tier.slug, competition]));
  const rmrCompetitions = RMR_TIER_SLUGS.map((slug) => bySlug.get(slug));
  if (
    rmrCompetitions.some(
      (competition) => !competition || competition.status !== Constants.CompetitionStatus.COMPLETED,
    )
  ) {
    return null;
  }

  const challengers = bySlug.get(Constants.TierSlug.MAJOR_CHALLENGERS_STAGE);
  const legends = bySlug.get(Constants.TierSlug.MAJOR_LEGENDS_STAGE);
  const champions = bySlug.get(Constants.TierSlug.MAJOR_CHAMPIONS_STAGE);
  const europeA = bySlug.get(Constants.TierSlug.MAJOR_EUROPE_RMR_A);
  const europeB = bySlug.get(Constants.TierSlug.MAJOR_EUROPE_RMR_B);
  const americas = bySlug.get(Constants.TierSlug.MAJOR_AMERICAS_RMR);
  const asia = bySlug.get(Constants.TierSlug.MAJOR_ASIA_RMR);
  if (!challengers || !legends || !champions || !europeA || !europeB || !americas || !asia) {
    return null;
  }

  const publishedTwoTwoReports = await Promise.all(
    [
      { competition: europeA, kind: 'europe-a' },
      { competition: europeB, kind: 'europe-b' },
    ].map(({ competition, kind }) =>
      DatabaseClient.prisma.newsItem.findFirst({
        select: { id: true },
        where: {
          body: { contains: '## 2-2 Matches' },
          eventKey: { startsWith: `${AUTO_EVENT_PREFIX}:rmr-${kind}-daily:${competition.id}:` },
        },
      }),
    ),
  );
  if (publishedTwoTwoReports.some((article) => !article)) return null;

  const placedTeams = (competition: typeof europeA, start: number, end: number) =>
    competition.competitors
      .filter(
        (competitor) =>
          competitor.team &&
          (competitor.position || 0) >= start &&
          (competitor.position || 0) <= end,
      )
      .sort((a, b) => (a.position || 0) - (b.position || 0) || a.id - b.id)
      .map((competitor) => competitor.team!);
  const legendsTeams = [
    ...placedTeams(europeA, 1, 4),
    ...placedTeams(europeB, 1, 3),
    ...placedTeams(americas, 1, 1),
  ];
  const challengersTeams = [
    ...placedTeams(europeA, 5, 8),
    ...placedTeams(europeB, 4, 8),
    ...placedTeams(americas, 2, 5),
    ...placedTeams(asia, 1, 3),
  ];
  const allTeams = [...legendsTeams, ...challengersTeams];
  if (
    legendsTeams.length !== 8 ||
    challengersTeams.length !== 16 ||
    new Set(allTeams.map((team) => team.id)).size !== 24
  ) {
    return null;
  }

  const [startEntry, completedEndEntry] = await Promise.all([
    DatabaseClient.prisma.calendar.findFirst({
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      where: {
        payload: String(challengers.id),
        type: Constants.CalendarEntry.COMPETITION_START,
      },
    }),
    DatabaseClient.prisma.calendar.findFirst({
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      where: {
        payload: String(champions.id),
        type: Constants.CalendarEntry.COMPETITION_END,
      },
    }),
  ]);
  if (!startEntry) return null;

  const majorName = [
    Util.getMajorEventDisplayName(challengers.location, challengers.organizer),
    getCompetitionYear(challengers),
  ]
    .filter(Boolean)
    .join(' ');
  const majorLink = competitionLink(challengers, majorName);
  const legendsLink = competitionLink(legends, 'Legends Stage');
  const challengersLink = competitionLink(challengers, 'Challengers Stage');
  const city =
    Util.getCompetitionHostingLocationCity(challengers.location) ||
    'a location yet to be announced';
  const endDate =
    completedEndEntry?.date || addDays(startEntry.date, MAJOR_EVENT_PLANNED_DURATION_DAYS);
  const startLabel =
    startEntry.date.getFullYear() === endDate.getFullYear()
      ? format(startEntry.date, 'MMMM d')
      : format(startEntry.date, 'MMMM d, yyyy');
  const endLabel = format(endDate, 'MMMM d, yyyy');
  const prizePool = Constants.PrizePool[Constants.TierSlug.MAJOR_CHAMPIONS_STAGE]?.total || 0;
  const teamLine = (team: (typeof allTeams)[number]) =>
    `- :flag_${toFlagCode(team.country?.code) || 'other'}: ${teamLink(team)}`;
  const logo = getCompetitionLogo(challengers);

  return {
    type: 'ARTICLE',
    topic: 'COMPETITIONS',
    headline: `${majorName} team list finalized`,
    summary: `All 24 participants of the upcoming Major have been determined following the conclusion of the regional RMR tournaments.`,
    body: [
      `The qualification cycle for ${majorLink} has come to a close, with its final participants now confirmed.`,
      '',
      `Eight teams have secured direct passage to the ${legendsLink}, while the remaining 16 sides will begin their campaigns in the ${challengersLink}, where they will compete for the eight remaining ${legendsLink} spots.`,
      '',
      `The complete team list for ${majorLink} is as follows:`,
      '',
      `## ${legendsLink}`,
      '',
      ...legendsTeams.map(teamLine),
      '',
      `## ${challengersLink}`,
      '',
      ...challengersTeams.map(teamLine),
      '',
      `::rmr-closing{${majorLink} is set to take place in **${city}** from ${startLabel} to ${endLabel}, with the 24 participating sides competing to win the event and a share of the $${prizePool.toLocaleString('en-US')} prize pool.}`,
    ].join('\n'),
    image: logo,
    priority: 95,
    eventKey: `${AUTO_EVENT_PREFIX}:major-team-list-finalized:${season}`,
    payload: {
      centeredArticleContent: true,
      competitionId: challengers.id,
      competitionLogo: logo,
      dashboardThumbnail: Util.getCompetitionThumbnail({
        tierSlug: challengers.tier.slug,
        federationSlug: challengers.federation.slug,
        organizer: challengers.organizer,
      }),
      flagCode: getCompetitionFlagCode(challengers),
      goldenArticle: true,
      hideArticleImage: true,
      linkHeadlineToCompetition: true,
      linkImageToCompetition: true,
      rmrTeamLists: true,
      teamIds: allTeams.map((team) => team.id),
      relatedTeams: uniqueRelatedEntities(allTeams.map((team) => toRelatedTeam(team))),
    },
    publishedAt,
  };
}

function buildEseaMainEuropeWinnerDraft(match: MatchSeed, publishedAt: Date): NewsDraft | null {
  const competition = match.competition;

  if (
    competition.status !== Constants.CompetitionStatus.COMPLETED ||
    competition.tier.slug !== Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS ||
    competition.federation.slug !== Constants.FederationSlug.ESPORTS_EUROPA
  ) {
    return null;
  }

  const winner = match.competitors.find(
    (competitor) => competitor.result === Constants.MatchResult.WIN,
  );
  const runnerUp = match.competitors.find(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );

  if (!winner?.team || !runnerUp?.team) return null;

  const placements = competition.competitors
    .filter((competitor) => competitor.team && (competitor.position || 0) > 0)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const champion = placements.find((competitor) => competitor.position === 1);
  const secondPlace = placements.find((competitor) => competitor.position === 2);

  if (champion?.teamId !== winner.teamId || secondPlace?.teamId !== runnerUp.teamId) return null;

  const advancementEnd = Util.getTierAdvancementEnd(
    competition.tier.slug as Constants.TierSlug,
    competition.federation.slug as Constants.FederationSlug,
  );
  const promotedTeams = placements.filter(
    (competitor) => (competitor.position || 0) <= advancementEnd,
  );
  const prizePool = Constants.PrizePool[competition.tier.slug];
  const winnerScore = winner.score ?? 0;
  const runnerUpScore = runnerUp.score ?? 0;
  const score = `${winnerScore}-${runnerUpScore}`;
  const resultVerb =
    runnerUpScore === winnerScore - 1 ? 'edged out' : runnerUpScore === 0 ? 'stomped' : 'beaten';
  const promotionLines = promotedTeams.map((competitor) => {
    const position = competitor.position || 0;
    const percentage = prizePool?.distribution[position - 1] || 0;
    const prize = ((prizePool?.total || 0) * percentage) / 100;
    const flagCode = toFlagCode(competitor.team.country?.code) || 'other';
    const tiedTeams = promotedTeams.filter((entry) => entry.position === position);
    const firstPlacement = promotedTeams.findIndex((entry) => entry.position === position) + 1;
    const placementLabel =
      tiedTeams.length > 1
        ? `${firstPlacement}-${firstPlacement + tiedTeams.length - 1}th`
        : `${firstPlacement}.`;

    return `${placementLabel} :flag_${flagCode}: ${teamLink(competitor.team)} - ${Math.round(prize).toLocaleString('en-US')}$`;
  });

  return {
    type: 'ARTICLE',
    topic: 'COMPETITIONS',
    headline: `${winner.team.name} win ESEA Main`,
    summary: `${winner.team.name} beat ${runnerUp.team.name} ${score} in the grand final to win ESEA Main Europe.`,
    body: [
      `${teamLink(winner.team)} have ${resultVerb} ${teamLink(runnerUp.team)} ${score} in the grand final to win ${competitionLink(competition, 'ESEA Main')} in Europe.`,
      '',
      '::match-panel',
      '',
      'The following teams have secured promotion to **ESEA Advanced** next season:',
      '',
      ...promotionLines.flatMap((line) => [line, '']),
    ].join('\n'),
    image: getCompetitionLogo(competition),
    priority: 70,
    eventKey: `${AUTO_EVENT_PREFIX}:esea-main-europe-winner:${competition.id}`,
    payload: {
      competitionId: competition.id,
      matchId: match.id,
      showMatchPanel: true,
      linkHeadlineToCompetition: true,
      linkImageToCompetition: true,
      flagCode: toFlagCode(winner.team.country?.code),
      competitionLogo: getCompetitionLogo(competition),
      hideArticleImage: true,
      teamIds: promotedTeams.map((competitor) => competitor.teamId).filter(Boolean),
      relatedTeams: promotedTeams
        .map((competitor) => toRelatedTeam(competitor.team))
        .filter(Boolean),
    },
    publishedAt,
  };
}

async function buildCompetitionMvpDraft(
  mvp: CompetitionMvpSeed,
  allMvps: CompetitionMvpSeed[],
  publishedAt: Date,
): Promise<NewsDraft | null> {
  const competitionName = getMvpTournamentLabel(mvp.competition);
  const tournamentReference = competitionLink(mvp.competition, competitionName);
  const sameTournamentReference = getMvpTournamentLabel(mvp.competition, { genericMajor: true });
  const player = await DatabaseClient.prisma.player.findFirst({
    include: {
      country: true,
    },
    where: {
      id: mvp.playerId,
    },
  });
  const playerDisplayName = playerName(mvp.player);
  const playerLabel = playerLink(mvp.player);
  const playerDescriptor = playerAgeLabel(player, playerLabel);
  const playerDescriptorStart = playerAgeLabel(player, playerLabel, true);
  const teamLabel = teamLink(mvp.team);
  const teamDisplayName = teamName(mvp.team);
  const seed = mvp.competitionId * 97 + mvp.playerId;
  const storyDate = await getCompetitionMvpStoryDate(mvp.competitionId, publishedAt);
  const year = getCompetitionYear(mvp.competition);
  const chronologicalMvps = allMvps.filter(
    (item) =>
      (item.competition.season || 0) < (mvp.competition.season || 0) ||
      ((item.competition.season || 0) === (mvp.competition.season || 0) &&
        item.competitionId <= mvp.competitionId),
  );
  const playerMvps = chronologicalMvps.filter((item) => item.playerId === mvp.playerId);
  const currentYearMvps = playerMvps.filter(
    (item) => getCompetitionYear(item.competition) === year,
  );
  const previousCareerMvpCount = Math.max(0, playerMvps.length - 1);
  const currentCareerMvpCount = playerMvps.length;
  const currentYearMvpCount = currentYearMvps.length;
  const tournamentMvpCount = playerMvps.filter((item) => {
    if (Util.isMajorStageTier(mvp.competition.tier.slug)) {
      return Util.isMajorStageTier(item.competition.tier.slug);
    }

    return (
      getMvpTournamentLabel(item.competition, { genericMajor: true }).toLocaleLowerCase() ===
      sameTournamentReference.toLocaleLowerCase()
    );
  }).length;
  const careerTotals = chronologicalMvps.reduce<
    Map<number, { count: number; id: number; name: string }>
  >((acc, item) => {
    const entry = acc.get(item.playerId) || {
      count: 0,
      id: item.playerId,
      name: playerName(item.player),
    };
    entry.count += 1;
    acc.set(item.playerId, entry);
    return acc;
  }, new Map());
  const tiedPlayer = [...careerTotals.entries()]
    .filter(
      ([playerId, entry]) => playerId !== mvp.playerId && entry.count === currentCareerMvpCount,
    )
    .sort((a, b) => a[1].name.localeCompare(b[1].name))[0]?.[1];
  const tiedPlayerLabel = tiedPlayer ? playerLink(tiedPlayer) : null;
  const overtakenPlayer = [...careerTotals.entries()]
    .filter(
      ([playerId, entry]) =>
        playerId !== mvp.playerId &&
        entry.count === currentCareerMvpCount - 1 &&
        previousCareerMvpCount === entry.count,
    )
    .sort((a, b) => a[1].name.localeCompare(b[1].name))[0]?.[1];
  const overtakenPlayerLabel = overtakenPlayer ? playerLink(overtakenPlayer) : null;
  const contenders = await getCompetitionMvpContenders(mvp.competitionId, mvp.playerId);
  const closestContender = contenders[0] || null;
  const closestContenderLabel = closestContender
    ? playerLink({ id: closestContender.playerId, name: closestContender.playerName })
    : null;
  const headline = pickVariant(
    [
      `${playerDisplayName} named MVP at ${competitionName}`,
      `${playerDisplayName} named ${competitionName} MVP`,
      `${playerDisplayName} wins MVP at ${competitionName}`,
      `${playerDisplayName} claims ${competitionName} MVP`,
      `${playerDisplayName} earns MVP honors at ${competitionName}`,
      `${playerDisplayName} crowned MVP of ${competitionName}`,
      `${playerDisplayName} takes home ${competitionName} MVP`,
      `${playerDisplayName} secures MVP award at ${competitionName}`,
      `${playerDisplayName} voted MVP at ${competitionName}`,
      `${playerDisplayName} takes ${competitionName} MVP honors`,
      `${playerDisplayName} lands MVP award at ${competitionName}`,
      `${playerDisplayName} awarded MVP at ${competitionName}`,
      `${playerDisplayName} finishes ${competitionName} as MVP`,
      `${playerDisplayName} collects ${competitionName} MVP award`,
      `${playerDisplayName} emerges as ${competitionName} MVP`,
      `${playerDisplayName} picks up MVP honors at ${competitionName}`,
      `${playerDisplayName} earns ${competitionName} MVP award`,
      `${playerDisplayName} walks away with ${competitionName} MVP`,
      `${playerDisplayName} takes MVP honors at ${competitionName}`,
    ],
    seed,
  );
  const summary =
    previousCareerMvpCount === 0
      ? pickVariant(
          [
            `${playerDisplayName} wins the first MVP medal of his career`,
            `${playerDisplayName} claims his first career MVP award`,
            `${playerDisplayName} earns his maiden MVP medal`,
            `${playerDisplayName} secures his first-ever MVP honor`,
            `${playerDisplayName} opens his career MVP account`,
            `${playerDisplayName} becomes an MVP winner for the first time`,
          ],
          seed + 7,
        )
      : currentYearMvpCount <= 1
        ? pickVariant(
            [
              `${playerDisplayName} claims his first MVP medal of ${year}`,
              `${playerDisplayName} earns his first MVP honor of ${year}`,
              `${playerDisplayName} opens his ${year} MVP account`,
              `${playerDisplayName} gets on the board with his first MVP of ${year}`,
              `${playerDisplayName} returns to MVP-winning ways with his first of ${year}`,
            ],
            seed + 11,
          )
        : pickVariant(
            [
              `${playerDisplayName} clinches his ${Util.toOrdinalSuffix(currentYearMvpCount)} MVP medal of ${year}`,
              `${playerDisplayName} claims his ${Util.toOrdinalSuffix(currentYearMvpCount)} MVP honor of ${year}`,
              `${playerDisplayName} adds another MVP medal to his ${year} haul`,
              `${playerDisplayName} makes it ${currentYearMvpCount} MVP medals in ${year}`,
              `${playerDisplayName} continues his ${year} run with another MVP honor`,
            ],
            seed + 13,
          );
  const firstSentence =
    mvp.placement === 2
      ? pickVariant(
          [
            `${playerLabel} claimed the ${tournamentReference} MVP despite ${teamLabel} falling short in the grand final.`,
            `${playerLabel}'s individual performances were enough to earn MVP honors even as ${teamLabel} finished runners-up at ${tournamentReference}.`,
            `${playerLabel} walked away with the ${tournamentReference} MVP despite missing out on the trophy in the final.`,
            `${playerLabel} secured the MVP medal despite ${teamLabel}'s loss in the ${tournamentReference} title decider.`,
            `${playerLabel} finished ${tournamentReference} as its most valuable player despite ${teamLabel} settling for second place.`,
          ],
          seed + 17,
        )
      : closestContender && Math.abs(mvp.rating - closestContender.rating) <= 0.04
        ? pickVariant(
            [
              `${playerLabel} claimed the ${tournamentReference} MVP after narrowly edging ${closestContenderLabel} in a closely contested race.`,
              `${playerLabel} added the MVP medal to ${teamLabel}'s ${tournamentReference} title after finishing just ahead of ${closestContenderLabel}.`,
              `${playerLabel} came out on top in a tight MVP battle with ${closestContenderLabel} as ${teamLabel} lifted the ${tournamentReference} trophy.`,
              `${playerLabel} narrowly beat ${closestContenderLabel} to MVP honors following ${teamLabel}'s victory at ${tournamentReference}.`,
              `${playerLabel} edged out ${closestContenderLabel} for the ${tournamentReference} MVP as ${teamLabel} completed their championship run.`,
            ],
            seed + 19,
          )
        : pickVariant(
            [
              `${playerLabel} capped off ${teamLabel}'s title run at ${tournamentReference} with a dominant individual showing that left little doubt over the MVP award.`,
              `${playerLabel} was the standout performer throughout ${teamLabel}'s victorious ${tournamentReference} campaign, comfortably securing MVP honors.`,
              `${playerLabel} led ${teamLabel} to the ${tournamentReference} trophy while establishing himself as the clear choice for MVP.`,
              `${playerLabel} paired ${teamLabel}'s ${tournamentReference} victory with a commanding performance that earned him the MVP medal.`,
              `${playerLabel} stood above the rest during ${teamLabel}'s championship run at ${tournamentReference} and walked away with MVP honors.`,
              `${playerLabel}'s standout performances throughout ${tournamentReference} made him the obvious MVP choice after ${teamLabel} secured the title.`,
            ],
            seed + 23,
          );
  const contenderSentence = (() => {
    if (mvp.placement === 2) {
      return pickVariant(
        [
          `${teamLabel} could not convert the final, but ${playerDescriptor}'s performances throughout the tournament made him the clear MVP favorite.`,
          `Despite losing the title decider, ${playerDescriptor} remained the standout performer across the tournament.`,
          `${playerDescriptorStart} missed out on the trophy but still finished the event as its standout individual performer.`,
        ],
        seed + 29,
      );
    }

    if (!contenders.length) {
      return null;
    }

    if (closestContender && Math.abs(mvp.rating - closestContender.rating) <= 0.04) {
      const ratingDifference = Math.abs(mvp.rating - closestContender.rating).toFixed(2);

      return mvp.rating >= closestContender.rating
        ? pickVariant(
            [
              `${closestContenderLabel} pushed him close throughout the event, ultimately finishing just ${ratingDifference} rating points behind ${playerDescriptor}.`,
              `Only ${ratingDifference} rating points separated ${playerDescriptor} from ${closestContenderLabel} after a closely contested battle for the award.`,
              `${closestContenderLabel} came close to denying ${playerDescriptor} the medal, with only ${ratingDifference} rating points separating the pair.`,
            ],
            seed + 31,
          )
        : pickVariant(
            [
              `Despite posting a lower rating than ${closestContenderLabel}, ${playerDescriptor} edged the MVP race after facing tougher opposition throughout the tournament.`,
              `${closestContenderLabel} held the higher rating, though ${playerDescriptor}'s performances against tougher opponents ultimately swung the MVP race.`,
              `${playerDescriptorStart} claimed the medal despite a lower rating than ${closestContenderLabel}, with the strength of his opposition proving an important factor.`,
            ],
            seed + 37,
          );
    }

    if (contenders.length >= 3) {
      const names = contenders
        .slice(0, 3)
        .map((contender) => playerLink({ id: contender.playerId, name: contender.playerName }));

      return pickVariant(
        [
          `${formatLinkedList(names)} were also in contention, but ${playerDescriptor} comfortably outperformed the chasing pack.`,
          `${formatLinkedList(names)} emerged as the closest challengers, but ${playerDescriptor} finished well clear of all three.`,
          `${playerDescriptorStart} faced competition from ${formatLinkedList(names)}, but comfortably separated himself from the field.`,
          `${formatLinkedList(names)} rounded out the main MVP candidates, with ${playerDescriptor} finishing comfortably ahead of the trio.`,
        ],
        seed + 41,
      );
    }

    return null;
  })();
  const statSentence = pickVariant(
    [
      `They posted a ${formatRating(mvp.rating)} average rating across ${mapCountLabel(mvp.maps)}.`,
      `They averaged a ${formatRating(mvp.rating)} rating over ${mapCountLabel(mvp.maps)}.`,
      `They finished the tournament with a ${formatRating(mvp.rating)} rating across ${mapCountLabel(mvp.maps)}.`,
      `They maintained an average rating of ${formatRating(mvp.rating)} through ${mapCountLabel(mvp.maps)}.`,
      `They wrapped up the event with a ${formatRating(mvp.rating)} rating across ${mapCountLabel(mvp.maps)}.`,
    ],
    seed + 43,
  );
  const specialSentences = [
    tournamentMvpCount > 1
      ? pickVariant(
          [
            `This marks the ${Util.toOrdinalSuffix(tournamentMvpCount)} time he has earned MVP honors at ${sameTournamentReference}.`,
            `This is now his ${Util.toOrdinalSuffix(tournamentMvpCount)} MVP medal from ${sameTournamentReference}.`,
            `He has now claimed MVP honors at ${sameTournamentReference} for the ${Util.toOrdinalSuffix(tournamentMvpCount)} time.`,
            `He now boasts ${tournamentMvpCount} MVP medals from ${sameTournamentReference}.`,
          ],
          seed + 47,
        )
      : null,
    tiedPlayer
      ? pickVariant(
          [
            `${playerLabel} now draws level with ${tiedPlayerLabel} on ${currentCareerMvpCount} career MVP medals.`,
            `${playerLabel}'s latest award sees him tie ${tiedPlayerLabel} with ${currentCareerMvpCount} MVPs apiece.`,
            `The medal moves ${playerLabel} level with ${tiedPlayerLabel} at ${currentCareerMvpCount} MVPs.`,
          ],
          seed + 53,
        )
      : null,
    overtakenPlayer
      ? pickVariant(
          [
            `${playerLabel} moves ahead of ${overtakenPlayerLabel} in the MVP standings with ${currentCareerMvpCount} career awards.`,
            `${playerLabel} overtakes ${overtakenPlayerLabel} in total MVP medals, bringing his tally to ${currentCareerMvpCount}.`,
            `The latest award moves ${playerLabel} past ${overtakenPlayerLabel} with ${currentCareerMvpCount} career MVPs.`,
          ],
          seed + 59,
        )
      : null,
    previousCareerMvpCount === 0
      ? pickVariant(
          [
            `${playerLabel} finally breaks through with his first career MVP medal at ${tournamentReference}.`,
            `${playerLabel} celebrates his first-ever MVP honor after his standout run at ${tournamentReference}.`,
            `${playerLabel} opens his MVP account with a career-first award at ${tournamentReference}.`,
            `${playerLabel}'s wait for an MVP comes to an end with his first award at ${tournamentReference}.`,
          ],
          seed + 61,
        )
      : null,
  ].filter(Boolean);

  return {
    type: 'ARTICLE',
    topic: 'COMPETITIONS',
    headline,
    summary,
    body: [firstSentence, contenderSentence, statSentence, ...specialSentences]
      .filter(Boolean)
      .join('\n\n'),
    image: playerImage(mvp.player, mvp.team),
    priority: 84,
    eventKey: `${AUTO_EVENT_PREFIX}:competition-mvp:${mvp.competitionId}`,
    payload: {
      competitionId: mvp.competitionId,
      playerId: mvp.playerId,
      teamId: mvp.teamId,
      flagCode: toFlagCode(player?.country?.code || mvp.player.country?.code),
      mvpGraphic: {
        medal: 'resources://competitions/mvp.png',
        playerImage: playerImage(mvp.player, mvp.team),
        tournamentLogo: getCompetitionLogo(mvp.competition),
      },
      relatedPlayers: [toRelatedPlayer(mvp.player)].filter(Boolean),
      relatedTeams: [toRelatedTeam(mvp.team)].filter(Boolean),
    },
    publishedAt: new Date(startOfDay(storyDate).getTime() + mvp.competitionId),
  };
}

async function buildTransferDraft(
  transfer: TransferSeed,
  transfers: TransferSeed[],
  topTeamIds: Set<number>,
  topFiveTeamIds: Set<number>,
  transferShortTeamIds: Set<number>,
  publishedAt: Date,
  includeStatistics: boolean,
): Promise<NewsDraft | null> {
  const destination = transfer.from;
  const seller = transfer.to;
  const target = transfer.target;
  const destinationIsTop = !!destination && topTeamIds.has(destination.id);
  const sellerIsTop = !!seller && topTeamIds.has(seller.id);
  const isTopTeamTransfer = destinationIsTop || sellerIsTop;
  const isTopFiveTeamTransfer =
    (!!destination && topFiveTeamIds.has(destination.id)) ||
    (!!seller && topFiveTeamIds.has(seller.id));
  const destinationIsShortEligible = !!destination && transferShortTeamIds.has(destination.id);
  const sellerIsShortEligible = !!seller && transferShortTeamIds.has(seller.id);
  const isShortEligibleTransfer = destinationIsShortEligible || sellerIsShortEligible;
  const latestOffer = transfer.offers[0];
  const isAcademyPromotion =
    latestOffer?.offerType === 'ACADEMY_PROMOTION' ||
    latestOffer?.offerType === 'ACADEMY_PROMOTION_USER';
  const isContractExpiry = transfer.status === Constants.TransferStatus.EXPIRED;
  const storyDate = isContractExpiry
    ? transfer.target.lastOfferAt || publishedAt
    : getTransferStoryDate(transfer, publishedAt);

  if (startOfDay(storyDate).getTime() !== startOfDay(publishedAt).getTime()) {
    return null;
  }

  const articleDate = new Date(startOfDay(storyDate).getTime() + transfer.id);
  const isFreeAgentSigning =
    isNoTeam(seller) || (!!destination && !!seller && destination.id === seller.id);

  if (!isTopTeamTransfer && !isShortEligibleTransfer) {
    return null;
  }

  if (isContractExpiry && destination && !isNoTeam(destination)) {
    return buildContractExpiryDraft(
      transfer,
      destination,
      storyDate,
      articleDate,
      includeStatistics,
      isTopTeamTransfer,
      isTopFiveTeamTransfer,
    );
  }

  const targetName = playerName(target);
  const destinationName = teamName(destination);
  const sellerName = teamName(seller);
  const targetLabel = playerLink(target);
  const destinationLabel = teamLink(destination);
  const sellerLabel = teamLink(seller);
  const targetMajorWins = await getPlayerMajorWinCount(target, storyDate);
  const targetSecondDescriptorLabel = playerAgeLabel(target, targetLabel, false, targetMajorWins);
  const targetSecondDescriptorSentenceLabel = playerAgeLabel(
    target,
    targetLabel,
    true,
    targetMajorWins,
  );
  const targetLaterDescriptorLabel = playerAgeLabel(target, targetLabel);
  const targetLaterDescriptorSentenceLabel = playerAgeLabel(target, targetLabel, true);
  const mainTeam = destination || seller;
  const backfillDeparture = destination
    ? getBackfillDeparture(transfers, transfer, destination.id, storyDate, publishedAt)
    : null;
  const benchedPlayer = destination
    ? await getLikelyBenchedPlayer(destination.id, target.id, storyDate)
    : null;
  const backfillPlayerLabel = playerLink(backfillDeparture?.target);
  const backfillDestinationLabel = teamLink(backfillDeparture?.from);
  const benchedName = playerName(benchedPlayer);
  const benchedLabel = playerLink(benchedPlayer);
  const benchedMajorWins = await getPlayerMajorWinCount(benchedPlayer, storyDate);
  const benchedAgeLabel = playerAgeLabel(benchedPlayer, benchedLabel, false, benchedMajorWins);
  const benchedAgeSentenceLabel = playerAgeLabel(
    benchedPlayer,
    benchedLabel,
    true,
    benchedMajorWins,
  );
  const fee = latestOffer?.cost || 0;
  const includeDetailedStats = isTopTeamTransfer;
  const includeShortSourceStats = seededNumber(transfer.id, 83) > 0.45;
  const includeShortBenchedStats = seededNumber(transfer.id, 89) > 0.45;
  const shouldIncludeSourceStats = includeDetailedStats || includeShortSourceStats;
  const shouldIncludeBenchedStats = includeDetailedStats || includeShortBenchedStats;
  const freeAgentPreviousStint =
    isTopTeamTransfer && isFreeAgentSigning
      ? findPreviousCareerStint(target, destination?.id, storyDate)
      : null;
  const statsSourceTeam = !isFreeAgentSigning ? seller : freeAgentPreviousStint?.team;
  const statsSourceTeamId = statsSourceTeam?.id || freeAgentPreviousStint?.teamId || null;
  const statsSourceLabel = teamLink(statsSourceTeam);
  const currentSourceStint =
    !isFreeAgentSigning && statsSourceTeamId && target.id
      ? findCareerStintForTeam(target, statsSourceTeamId, storyDate)
      : null;
  const isSignedFromBench = Boolean(
    !isFreeAgentSigning && seller && currentSourceStint?.starter === false,
  );
  const activeSourceStint =
    isSignedFromBench && statsSourceTeamId
      ? findRecentStarterStintForTeam(target, statsSourceTeamId, currentSourceStint?.startedAt)
      : null;
  const sourceStint =
    statsSourceTeamId && target.id
      ? activeSourceStint || currentSourceStint || freeAgentPreviousStint
      : null;
  const sourceSpell =
    statsSourceTeamId && target.id
      ? findContinuousCareerSpellForTeam(target, statsSourceTeamId, storyDate)
      : null;
  const sourceStintDuration = formatContractDuration(
    sourceSpell?.startedAt || sourceStint?.startedAt,
    storyDate,
  );
  const benchDuration = isSignedFromBench
    ? formatBenchDuration(currentSourceStint?.startedAt, storyDate)
    : null;
  const benchedStint = benchedPlayer
    ? findRecentStarterStintForTeam(benchedPlayer, destination?.id, storyDate)
    : null;
  const sourceStats =
    includeStatistics && shouldIncludeSourceStats && target.id && statsSourceTeamId
      ? await getPlayerAggregateStats(
          target.id,
          statsSourceTeamId,
          sourceStint ? new Date(sourceStint.startedAt) : null,
          sourceStint?.endedAt ? new Date(sourceStint.endedAt) : storyDate,
        )
      : null;
  const benchedStats =
    includeStatistics && shouldIncludeBenchedStats && benchedPlayer?.id
      ? await getPlayerAggregateStats(
          benchedPlayer.id,
          destination?.id,
          benchedStint ? new Date(benchedStint.startedAt) : null,
          benchedStint?.endedAt ? new Date(benchedStint.endedAt) : storyDate,
        )
      : null;
  const sellerTitles = await getRecentTeamTitles(
    isFreeAgentSigning ? null : seller?.id,
    storyDate,
    target,
    sourceSpell?.startedAt || sourceStint?.startedAt
      ? new Date(sourceSpell?.startedAt || sourceStint?.startedAt || storyDate)
      : null,
  );
  const benchedStintEnd = benchedStint?.endedAt ? new Date(benchedStint.endedAt) : storyDate;
  const benchedStintDuration = benchedStint
    ? formatBenchDuration(benchedStint.startedAt, benchedStintEnd)
    : null;
  const benchedTitles =
    benchedStats && benchedPlayer && benchedStint
      ? await getRecentTeamTitles(
          destination?.id,
          benchedStintEnd,
          benchedPlayer,
          new Date(benchedStint.startedAt),
        )
      : [];
  const upcomingMatches = await getUpcomingTeamMatches(destination?.id, storyDate);
  const destinationPlayers = destination?.players || [];
  const sellerPlayers = seller?.players || [];
  const destinationStarters = destinationPlayers.filter((player) => player.starter);
  const destinationBench = destinationPlayers.filter((player) => !player.starter);
  const destinationIdentity = getTeamIdentity(destinationStarters);
  const sellerIdentity = getTeamIdentity(sellerPlayers.filter((player) => player.starter));
  const playerFirstWithSeller = [
    `${targetName} transfers to ${destinationName} from ${sellerName}`,
    `${targetName} completes ${destinationName} move`,
    `${targetName} completes transfer to ${destinationName}`,
    `${targetName} seals ${destinationName} move`,
    `${targetName} moves to ${destinationName}`,
    `${targetName} arrives at ${destinationName}`,
    `${targetName} leaves ${sellerName} for ${destinationName}`,
    `${targetName} joins ${destinationName} from ${sellerName}`,
    `${targetName} departs ${sellerName} to join ${destinationName}`,
  ];
  const playerFirstFreeAgent = [
    `${targetName} signs with ${destinationName}`,
    `${targetName} lands ${destinationName} deal`,
    `${targetName} completes ${destinationName} move`,
    `${targetName} seals ${destinationName} move`,
    `${targetName} moves to ${destinationName}`,
    `${targetName} arrives at ${destinationName}`,
  ];
  const teamFirstWithSeller = [
    `${destinationName} sign ${targetName} from ${sellerName}`,
    `${destinationName} complete ${targetName} signing`,
    `${destinationName} announce ${targetName} signing`,
    `${destinationName} confirm ${targetName} arrival`,
    `${destinationName} complete ${targetName} move from ${sellerName}`,
  ];
  const teamFirstFreeAgent = [
    `${destinationName} sign ${targetName}`,
    `${destinationName} land ${targetName}`,
    `${destinationName} secure ${targetName}`,
    `${destinationName} recruit ${targetName}`,
    `${destinationName} bring in ${targetName}`,
    `${destinationName} add ${targetName}`,
    `${destinationName} acquire ${targetName}`,
    `${destinationName} capture ${targetName}`,
    `${destinationName} seal ${targetName} deal`,
    `${destinationName} add ${targetName} to ranks`,
  ];
  const replacementTitles = [
    `${targetName} replaces ${benchedName} on ${destinationName}`,
    `${destinationName} replace ${benchedName} with ${targetName}`,
    `${destinationName} bring in ${targetName} as ${benchedName} is benched`,
  ];
  const academyPromotionTitles = [
    `${targetName} promoted to ${destinationName}`,
    `${targetName} makes the leap from ${sellerName} to ${destinationName}`,
    `${destinationName} welcomes academy standout ${targetName}`,
    `${targetName} earns promotion to ${destinationName}`,
    `From ${sellerName} to ${destinationName}: ${targetName} takes the next step`,
    `${targetName} joins ${destinationName} following ${sellerName} success`,
    `${destinationName} announces promotion of ${targetName}`,
    `${targetName} graduates from ${sellerName} to ${destinationName}`,
    `${targetName} takes the next step with ${destinationName}`,
    `${sellerName} talent ${targetName} secures ${destinationName} spot`,
    `${destinationName} promote ${targetName} from their academy`,
  ];
  const baseTitlePool = destination
    ? [
        ...(isFreeAgentSigning ? playerFirstFreeAgent : playerFirstWithSeller),
        ...(isFreeAgentSigning ? teamFirstFreeAgent : teamFirstWithSeller),
      ]
    : [`${targetName} leaves ${sellerName}`, `${targetName} enters free agency`];
  const canUseReplacementTitle = Boolean(destination && benchedPlayer && transfer.id % 5 === 0);
  const baseHeadline = canUseReplacementTitle
    ? pickVariant(replacementTitles, transfer.id)
    : pickVariant(baseTitlePool, transfer.id);
  const headline = isAcademyPromotion
    ? pickVariant(academyPromotionTitles, transfer.id)
    : !canUseReplacementTitle && benchedPlayer && transfer.id % 6 === 0
      ? `${baseHeadline}, ${benchedName} benched`
      : !canUseReplacementTitle && benchedPlayer && transfer.id % 6 === 1
        ? `${baseHeadline}, as ${benchedName} is benched`
        : baseHeadline;
  const feeLine =
    fee > 0 && !isFreeAgentSigning
      ? `The deal is understood to be worth ${fee.toLocaleString('en-US')}.`
      : null;
  const freeAgentOpeners = [
    `${targetLabel} joins ${destinationLabel} as a free agent as the organization hopes to improve its roster with the newest addition.`,
    `${destinationLabel} have added ${targetLabel} on a free transfer, giving the team a new piece to work with before the next run of matches.`,
    `${targetLabel} has linked up with ${destinationLabel} without a transfer fee, adding fresh depth to the lineup.`,
    `${destinationLabel} turn to ${targetLabel} as their latest free-agent pickup in a bid to sharpen the roster.`,
    `${targetLabel} arrives at ${destinationLabel} as a free agent, with the team looking for an immediate boost.`,
    `${destinationLabel} hopes to improve by bringing in ${targetLabel}.`,
    `${destinationLabel} have strengthened their roster with the free-agent signing of ${targetLabel}.`,
    `${targetLabel} joins ${destinationLabel} on a free transfer as the team looks to add depth ahead of upcoming fixtures.`,
    `${destinationLabel} have brought in ${targetLabel} as a free agent in an effort to bolster the lineup.`,
    `${targetLabel} has completed a free-agent move to ${destinationLabel}, giving the side additional depth.`,
    `${destinationLabel} add ${targetLabel} to the roster without a transfer fee as they look to improve their squad.`,
    `${targetLabel} becomes ${destinationLabel}'s latest addition after joining the club as a free agent.`,
    `${destinationLabel} have secured the services of ${targetLabel} on a free transfer.`,
    `${targetLabel} has agreed to join ${destinationLabel} as the organization continues to reshape its roster.`,
    `${destinationLabel} bolster their options with the arrival of free agent ${targetLabel}.`,
  ];
  const transferOpeners = [
    `${targetLabel} joins ${destinationLabel} from ${sellerLabel} as ${destinationLabel} look to strengthen their roster.`,
    `${destinationLabel} have completed a move for ${targetLabel} from ${sellerLabel}, adding a new name to their active lineup.`,
    `${targetLabel} has left ${sellerLabel} for ${destinationLabel} in one of the latest roster moves on the market.`,
    `${destinationLabel} bring in ${targetLabel} from ${sellerLabel}, hoping the signing gives them a cleaner look in upcoming matches.`,
    `${targetLabel} makes the switch from ${sellerLabel} to ${destinationLabel} as both teams adjust their lineups.`,
    `${targetLabel} has joined ${destinationLabel} from ${sellerLabel} as the organization looks to reinforce its roster.`,
    `${destinationLabel} have secured ${targetLabel} from ${sellerLabel} in their latest move to strengthen the lineup.`,
    `${targetLabel} has completed a switch from ${sellerLabel} to ${destinationLabel} ahead of the next stretch of competition.`,
    `${destinationLabel} have brought ${targetLabel} over from ${sellerLabel}, adding fresh firepower to their squad.`,
    `${targetLabel} leaves ${sellerLabel} behind for a new chapter with ${destinationLabel}.`,
    `${destinationLabel} turn to ${targetLabel} from ${sellerLabel} as their newest roster addition.`,
    `${targetLabel} has made the jump from ${sellerLabel} to ${destinationLabel} as the roster takes on a new look.`,
    `${destinationLabel} bring ${targetLabel} into the fold following a move from ${sellerLabel}.`,
    `${destinationLabel} have moved for ${targetLabel} from ${sellerLabel} as they look to bolster their active lineup.`,
    `${destinationLabel} welcome ${targetLabel} from ${sellerLabel} as part of their latest roster adjustment.`,
    `${destinationLabel} reinforce their roster with ${targetLabel}, who arrives from ${sellerLabel}.`,
  ];
  const signedFromBenchOpeners = [
    `${destinationLabel} have signed ${targetLabel} from ${sellerLabel}'s bench, handing them a return to active competition.`,
    `${targetLabel} leaves ${sellerLabel}'s bench to join ${destinationLabel} as part of their active lineup.`,
    `${destinationLabel} have brought in ${targetLabel} from ${sellerLabel}, where they had been previously benched.`,
    `${targetLabel} makes the move from ${sellerLabel}'s bench to a starting opportunity with ${destinationLabel}.`,
    `${destinationLabel} have picked up ${targetLabel} from ${sellerLabel}'s inactive setup and added them to their roster.`,
    `${targetLabel} departs the sidelines at ${sellerLabel} to link up with ${destinationLabel}.`,
    `${destinationLabel} have moved for benched ${targetLabel} from ${sellerLabel}, giving them a fresh opportunity in the lineup.`,
    `${targetLabel} joins ${destinationLabel} after spending their recent spell on ${sellerLabel}'s bench.`,
    `${destinationLabel} add ${targetLabel} from ${sellerLabel}'s bench as they reshape their active roster.`,
    `${targetLabel} swaps a bench role at ${sellerLabel} for a place in ${destinationLabel}'s lineup.`,
    ...(benchDuration
      ? [
          `${targetLabel} joins ${destinationLabel} after spending ${benchDuration} on ${sellerLabel}'s bench.`,
          `${destinationLabel} have brought in ${targetLabel} following ${benchDuration} on the sidelines with ${sellerLabel}.`,
          `${targetLabel} leaves ${sellerLabel} for ${destinationLabel} after ${benchDuration} out of the active lineup.`,
          `${destinationLabel} give ${targetLabel} a fresh opportunity after ${benchDuration} on ${sellerLabel}'s bench.`,
          `${targetLabel} returns to active competition with ${destinationLabel} after spending ${benchDuration} on the bench at ${sellerLabel}.`,
        ]
      : []),
  ];
  const freeAgentBackfillOpeners = [
    `${targetLabel} joins ${destinationLabel} as a free agent to fill the gap left by ${backfillPlayerLabel}.`,
    `${destinationLabel} have brought in free agent ${targetLabel} following ${backfillPlayerLabel}'s departure to ${backfillDestinationLabel}.`,
    `${targetLabel} has linked up with ${destinationLabel} after ${backfillPlayerLabel}'s departure opened a spot in the lineup.`,
    `${destinationLabel} turn to ${targetLabel} on a free transfer after ${backfillPlayerLabel} completed a move to ${backfillDestinationLabel}.`,
    `${targetLabel} arrives at ${destinationLabel} without a transfer fee, taking the place vacated by ${backfillPlayerLabel}.`,
    `${destinationLabel} have filled the gap left by ${backfillPlayerLabel}'s move to ${backfillDestinationLabel} with the signing of ${targetLabel}.`,
    `${targetLabel} steps into the opening left by ${backfillPlayerLabel} after joining ${destinationLabel} as a free agent.`,
    `${destinationLabel} add free agent ${targetLabel} after ${backfillPlayerLabel} left the lineup to join ${backfillDestinationLabel}.`,
    `${targetLabel} becomes ${destinationLabel}'s latest addition, filling the roster spot vacated by ${backfillPlayerLabel}.`,
    `${targetLabel} comes into the ${destinationLabel} lineup in the wake of ${backfillPlayerLabel}'s departure to ${backfillDestinationLabel}.`,
    `${destinationLabel} move quickly to replace ${backfillPlayerLabel} with the free-agent signing of ${targetLabel}.`,
    `${targetLabel} fills the vacancy at ${destinationLabel} created by ${backfillPlayerLabel}'s recent move to ${backfillDestinationLabel}.`,
    `The departure of ${backfillPlayerLabel} makes way for ${targetLabel}, who joins ${destinationLabel} on a free transfer.`,
    `${destinationLabel} restore their active lineup with ${targetLabel} after ${backfillPlayerLabel} moved on.`,
    `${backfillPlayerLabel}'s switch to ${backfillDestinationLabel} opens the door for free agent ${targetLabel} to join ${destinationLabel}.`,
  ];
  const transferBackfillOpeners = [
    `${targetLabel} joins ${destinationLabel} from ${sellerLabel} to fill the gap left by ${backfillPlayerLabel}.`,
    `${destinationLabel} have signed ${targetLabel} from ${sellerLabel} following ${backfillPlayerLabel}'s departure to ${backfillDestinationLabel}.`,
    `${targetLabel} makes the switch from ${sellerLabel} to ${destinationLabel} after ${backfillPlayerLabel}'s departure opened a spot in the lineup.`,
    `${destinationLabel} turn to ${targetLabel} from ${sellerLabel} after ${backfillPlayerLabel} completed a move to ${backfillDestinationLabel}.`,
    `${targetLabel} arrives from ${sellerLabel} to take the place vacated by ${backfillPlayerLabel}.`,
    `${destinationLabel} have filled the gap left by ${backfillPlayerLabel}'s move to ${backfillDestinationLabel} with the signing of ${targetLabel} from ${sellerLabel}.`,
    `${targetLabel} steps into the opening left by ${backfillPlayerLabel} after making the move from ${sellerLabel}.`,
    `${destinationLabel} bring in ${targetLabel} from ${sellerLabel} after ${backfillPlayerLabel} left the lineup for ${backfillDestinationLabel}.`,
    `${targetLabel} becomes ${destinationLabel}'s latest signing, filling the roster spot vacated by ${backfillPlayerLabel}.`,
    `${targetLabel} moves from ${sellerLabel} into the ${destinationLabel} lineup in the wake of ${backfillPlayerLabel}'s departure to ${backfillDestinationLabel}.`,
    `${destinationLabel} move quickly to replace ${backfillPlayerLabel} by bringing in ${targetLabel} from ${sellerLabel}.`,
    `${targetLabel} fills the vacancy at ${destinationLabel} created by ${backfillPlayerLabel}'s recent transfer to ${backfillDestinationLabel}.`,
    `${backfillPlayerLabel}'s departure makes way for ${targetLabel}, who arrives at ${destinationLabel} from ${sellerLabel}.`,
    `${destinationLabel} replenish their lineup with ${targetLabel} from ${sellerLabel} after ${backfillPlayerLabel} moved on.`,
    `${backfillPlayerLabel}'s switch to ${backfillDestinationLabel} opens the door for ${targetLabel} to join ${destinationLabel} from ${sellerLabel}.`,
  ];
  const departureOpeners = [
    `${targetLabel} is now available after leaving ${sellerLabel}.`,
    `${targetLabel} has departed ${sellerLabel}, putting another name into the free-agent pool.`,
    `${sellerLabel} move forward without ${targetLabel} after the player's exit from the roster.`,
  ];
  const academyPromotionOpeners = [
    `${targetLabel} has officially been promoted from ${sellerLabel} and will now represent ${destinationLabel}.`,
    `After an impressive stint in ${sellerLabel}, ${targetLabel} has earned a promotion to ${destinationLabel}.`,
    `${targetLabel} is taking the next step in their career, moving up from ${sellerLabel} to ${destinationLabel}.`,
    `${destinationLabel} has officially promoted ${targetLabel} from its ${sellerLabel} roster to the main lineup.`,
    `Following strong performances in ${sellerLabel}, ${targetLabel} has secured a spot on ${destinationLabel}.`,
    `From academy prospect to main roster player, ${targetLabel} has officially joined ${destinationLabel}.`,
    `${targetLabel} has completed their journey through ${sellerLabel} and is now set to compete for ${destinationLabel}.`,
    `${destinationLabel} has welcomed ${targetLabel} to its starting lineup following a successful spell in ${sellerLabel}.`,
    `Having proven their potential in ${sellerLabel}, ${targetLabel} has earned the opportunity to represent ${destinationLabel}.`,
    `${targetLabel} makes the leap to the highest level of the organization, earning a promotion from ${sellerLabel} to ${destinationLabel}.`,
  ];
  const sourceLine =
    isAcademyPromotion && destination && seller
      ? pickVariant(academyPromotionOpeners, transfer.id + 17)
      : isSignedFromBench && destination && seller
        ? pickVariant(signedFromBenchOpeners, transfer.id + 17)
        : backfillDeparture && destination
          ? pickVariant(
              isFreeAgentSigning ? freeAgentBackfillOpeners : transferBackfillOpeners,
              transfer.id + 17,
            )
          : !isFreeAgentSigning && seller
            ? pickVariant(transferOpeners, transfer.id + 17)
            : destination
              ? pickVariant(freeAgentOpeners, transfer.id + 17)
              : pickVariant(departureOpeners, transfer.id + 17);
  const hasAwperLine = Boolean(
    destination && benchedPlayer && isAwper(target) && isAwper(benchedPlayer),
  );
  const targetStatsDescriptorLabel = hasAwperLine
    ? targetLaterDescriptorLabel
    : targetSecondDescriptorLabel;
  const targetStatsDescriptorSentenceLabel = hasAwperLine
    ? targetLaterDescriptorSentenceLabel
    : targetSecondDescriptorSentenceLabel;
  const statLine =
    sourceStats && statsSourceTeam
      ? pickVariant(
          isSignedFromBench
            ? [
                `Before moving to the bench, ${targetStatsDescriptorLabel} averaged a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}.`,
                `Prior to being benched, ${targetLabel} posted a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} with ${statsSourceLabel}.`,
                `${targetStatsDescriptorSentenceLabel} recorded a ${formatRating(sourceStats.rating)} average across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} before being moved out of ${statsSourceLabel}'s active lineup.`,
                `Before their spell on the bench, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}.`,
                `${targetLabel} had posted a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} with ${statsSourceLabel} before being benched.`,
                `During their previous run in ${statsSourceLabel}'s active lineup, ${targetStatsDescriptorLabel} averaged a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `${targetLabel} leaves ${statsSourceLabel} having previously averaged a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} before moving to the bench.`,
                `Prior to their benching, ${targetStatsDescriptorLabel} registered a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} in ${statsSourceLabel} colors.`,
                `${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} during their last stint in ${statsSourceLabel}'s starting lineup.`,
                `Before dropping out of the active roster, ${targetLabel} recorded a ${formatRating(sourceStats.rating)} average across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}.`,
                `${targetStatsDescriptorSentenceLabel} had accumulated a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} before ${statsSourceLabel} moved them to the bench.`,
                `${targetLabel}'s most recent active stint with ${statsSourceLabel} saw them average a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `Before spending time on the sidelines, ${targetLabel} posted a ${formatRating(sourceStats.rating)} average across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}.`,
                `${targetLabel} entered their bench spell at ${statsSourceLabel} with a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} played in the active lineup.`,
                `${targetStatsDescriptorSentenceLabel} averaged a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} in ${statsSourceLabel}'s lineup before eventually being benched.`,
              ]
            : [
                `${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} during the ${statsSourceLabel} stint.`,
                `${targetLabel} posted an average rating of ${formatRating(sourceStats.rating)} over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} with ${statsSourceLabel}.`,
                `During the ${statsSourceLabel} stint, ${targetLabel} recorded a ${formatRating(sourceStats.rating)} average rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `${targetLabel} finished their spell with ${statsSourceLabel} with a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `Across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating.`,
                `${targetLabel} registered a ${formatRating(sourceStats.rating)} average rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} during their stint with ${statsSourceLabel}.`,
                `In ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} played for ${statsSourceLabel}, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating.`,
                `${targetLabel} maintained a ${formatRating(sourceStats.rating)} average rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} while representing ${statsSourceLabel}.`,
                `During their run with ${statsSourceLabel}, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `${targetLabel} put up a ${formatRating(sourceStats.rating)} average rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} in ${statsSourceLabel} colors.`,
                `${targetLabel} produced a ${formatRating(sourceStats.rating)} rating on average across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} for ${statsSourceLabel}.`,
                `Over the course of ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} with ${statsSourceLabel}, ${targetLabel} averaged a ${formatRating(sourceStats.rating)} rating.`,
                `${targetLabel} ended their ${statsSourceLabel} tenure averaging a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
                `${targetLabel} recorded a ${formatRating(sourceStats.rating)} rating across ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'} during their spell with ${statsSourceLabel}.`,
                `The ${statsSourceLabel} stint saw ${targetLabel} average a ${formatRating(sourceStats.rating)} rating over ${sourceStats.maps} map${sourceStats.maps === 1 ? '' : 's'}.`,
              ],
          transfer.id + 31,
        )
      : null;
  const standardSourceStatsAddonLine =
    sourceStats && destination
      ? pickVariant(
          {
            GREAT: [
              `${targetStatsDescriptorSentenceLabel} will look to carry their strong form into their new surroundings.`,
              `${targetStatsDescriptorSentenceLabel} hopes to maintain their level of performance under the new banner.`,
              `${targetStatsDescriptorSentenceLabel} will aim to build on their impressive form with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to keep their momentum going in the new jersey.`,
              `${targetStatsDescriptorSentenceLabel} will look to continue delivering at a high level for ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes their strong run of form carries over to the new lineup.`,
              `${targetStatsDescriptorSentenceLabel} will aim to replicate their previous performances with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to remain a consistent performer in their new colors.`,
              `${targetStatsDescriptorSentenceLabel} will look to pick up where they left off after joining ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to bring the same level of impact to their new team.`,
            ],
            GOOD: [
              `${targetStatsDescriptorSentenceLabel} will look to take another step forward under the new banner.`,
              `${targetStatsDescriptorSentenceLabel} hopes to further develop their game with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} will aim to improve on their previous level in the new lineup.`,
              `${targetStatsDescriptorSentenceLabel} hopes the move can help elevate their performances further.`,
              `${targetStatsDescriptorSentenceLabel} will look to build on their solid showing with ${statsSourceLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to reach another level in their new surroundings.`,
              `${targetStatsDescriptorSentenceLabel} will aim to continue progressing as part of ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes the new environment can bring further improvement.`,
              `${targetStatsDescriptorSentenceLabel} will look to build on their previous form in the ${destinationLabel} jersey.`,
              `${targetStatsDescriptorSentenceLabel} hopes to raise their level after making the switch to ${destinationLabel}.`,
            ],
            MIXED: [
              `${targetStatsDescriptorSentenceLabel} will look to sharpen their game under the new banner.`,
              `${targetStatsDescriptorSentenceLabel} hopes to develop further in their new surroundings.`,
              `${targetStatsDescriptorSentenceLabel} will aim to strengthen their performances with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes the move provides an opportunity to take their game forward.`,
              `${targetStatsDescriptorSentenceLabel} will look to make further strides as part of the new lineup.`,
              `${targetStatsDescriptorSentenceLabel} hopes to refine their game during their time with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} will aim to unlock more of their potential under the new banner.`,
              `${targetStatsDescriptorSentenceLabel} hopes a change of scenery can help improve their level.`,
              `${targetStatsDescriptorSentenceLabel} will look to grow into a stronger contributor for ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to make progress and establish themselves in the new lineup.`,
            ],
            POOR: [
              `${targetStatsDescriptorSentenceLabel} will look to rediscover their form with ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes a fresh start can help turn their performances around.`,
              `${targetStatsDescriptorSentenceLabel} will aim to bounce back in their new surroundings.`,
              `${targetStatsDescriptorSentenceLabel} hopes the move to ${destinationLabel} can spark an upturn in form.`,
              `${targetStatsDescriptorSentenceLabel} will look to get back on track under the new banner.`,
              `${targetStatsDescriptorSentenceLabel} hopes a new environment can help them regain their footing.`,
              `${targetStatsDescriptorSentenceLabel} will aim to put their previous struggles behind them at ${destinationLabel}.`,
              `${targetStatsDescriptorSentenceLabel} hopes to find renewed form after making the switch.`,
              `${targetStatsDescriptorSentenceLabel} will look to reset and improve upon their recent performances.`,
              `${targetStatsDescriptorSentenceLabel} hopes their new chapter with ${destinationLabel} can bring stronger results.`,
            ],
          }[getRatingBucket(sourceStats.rating)],
          transfer.id + 41,
        )
      : null;
  const sourceStatsAddonLine =
    isAcademyPromotion && sourceStats && destination
      ? pickVariant(
          [
            `${targetLaterDescriptorSentenceLabel} hopes to continue developing while representing ${destinationLabel}.`,
            `Now wearing ${destinationLabel}'s jersey, ${targetLaterDescriptorLabel} is looking to take their game to the next level.`,
            `${targetLaterDescriptorSentenceLabel} aims to build on their progress and reach new heights with ${destinationLabel}.`,
            `Representing ${destinationLabel} marks a new chapter for ${targetLaterDescriptorLabel}, who is eager to develop further.`,
            `${targetLaterDescriptorSentenceLabel} will look to sharpen their skills and establish themselves in ${destinationLabel}'s lineup.`,
            `With a spot on ${destinationLabel} secured, ${targetLaterDescriptorLabel} hopes to continue growing as a player.`,
            `${targetLaterDescriptorSentenceLabel} is determined to make the most of this opportunity and further improve under ${destinationLabel}'s banner.`,
            `Having earned their place on ${destinationLabel}, ${targetLaterDescriptorLabel} now sets their sights on reaching their full potential.`,
            `${targetLaterDescriptorSentenceLabel} enters this new chapter with the ambition of improving further and proving themselves at the highest level.`,
            `Donning ${destinationLabel}'s jersey for the first time, ${targetLaterDescriptorLabel} hopes to continue their upward trajectory and make a lasting impact.`,
          ],
          transfer.id + 41,
        )
      : standardSourceStatsAddonLine;
  const sourceStatsParagraph = [statLine, sourceStatsAddonLine].filter(Boolean).join(' ') || null;
  const awperLine = hasAwperLine
    ? pickVariant(
        [
          `${destinationLabel} will retain their AWP setup, with ${targetSecondDescriptorLabel} replacing fellow sniper ${benchedLabel}.`,
          `${destinationLabel} have found their new AWPer, bringing in ${targetSecondDescriptorLabel} to take over from ${benchedLabel}.`,
          `${targetSecondDescriptorSentenceLabel} steps into the AWP role for ${destinationLabel}, replacing fellow AWPer ${benchedLabel}.`,
          `${destinationLabel} keep the AWP position unchanged in structure, with ${targetSecondDescriptorLabel} coming in for ${benchedLabel}.`,
          `${destinationLabel} have opted for an AWP change, replacing ${benchedLabel} with ${targetSecondDescriptorLabel}.`,
          `${targetSecondDescriptorSentenceLabel} takes over ${destinationLabel}'s AWP duties from ${benchedLabel}.`,
          `${destinationLabel} remain committed to the AWP role as ${targetSecondDescriptorLabel} replaces ${benchedLabel} in the lineup.`,
          `${targetSecondDescriptorSentenceLabel} joins ${destinationLabel} as the new AWPer, taking the place of ${benchedLabel}.`,
          `${destinationLabel} make a direct change in the AWP position, bringing ${targetSecondDescriptorLabel} in for ${benchedLabel}.`,
          `${targetSecondDescriptorSentenceLabel} is set to assume AWP responsibilities for ${destinationLabel} following ${benchedLabel}'s departure.`,
          `${destinationLabel} swap one AWPer for another, with ${targetSecondDescriptorLabel} arriving to replace ${benchedLabel}.`,
        ],
        transfer.id + 43,
      )
    : null;
  const trophyList = formatCompetitionTitleList(sellerTitles);
  const sourceDurationLabel = sourceStintDuration || 'their time';
  const sourceStintLabel = sourceStintDuration ? `${sourceStintDuration} stint` : 'time';
  const titlesLine = sellerTitles.length
    ? pickVariant(
        [
          `${targetLabel} leaves ${sellerLabel} after ${sourceDurationLabel} with the team, a spell that included silverware at ${trophyList}.`,
          `${targetLabel} moves on from ${sellerLabel} after ${sourceDurationLabel}, having won ${trophyList} with the team.`,
          `${targetLabel}'s ${sourceStintLabel} with ${sellerLabel} included title success at ${trophyList}.`,
          `${targetLabel} exits ${sellerLabel} after ${sourceDurationLabel}, during which they helped the team win ${trophyList}.`,
          `${targetLabel} departs ${sellerLabel} after ${sourceDurationLabel} and silverware at ${trophyList}.`,
          `${targetLabel}'s time with ${sellerLabel} ends after ${sourceDurationLabel}, with trophies claimed at ${trophyList}.`,
          `The ${sellerLabel} chapter closes for ${targetLabel} after ${sourceDurationLabel}, a run that featured success at ${trophyList}.`,
          `${targetLabel} leaves ${sellerLabel} after ${sourceDurationLabel} as a title winner with victories at ${trophyList}.`,
          `${targetLabel} moves on from ${sellerLabel} after ${sourceDurationLabel}, adding ${trophyList} to their list of achievements along the way.`,
          `${targetLabel}'s departure from ${sellerLabel} comes after ${sourceDurationLabel} together and title wins at ${trophyList}.`,
        ],
        transfer.id + 47,
      )
    : null;
  const identityLine =
    sellerIdentity.isNational && destinationIdentity.isInternational && destination
      ? pickVariant(
          [
            `The move also sees ${targetLabel} transition from a largely national lineup into ${destinationLabel}'s international roster.`,
            `${targetLabel} will also have to adjust from a domestic roster environment to ${destinationLabel}'s international lineup.`,
            `The switch brings a new challenge for ${targetLabel}, who moves from a more national setup into ${destinationLabel}'s international roster.`,
            `${targetLabel} now faces the task of adapting from a predominantly national team to ${destinationLabel}'s multinational lineup.`,
            `The move marks a shift for ${targetLabel} from a more locally focused roster to ${destinationLabel}'s international setup.`,
            `${targetLabel} will need to adapt to a more international environment after leaving ${sellerLabel}'s largely national lineup.`,
            `The transfer also takes ${targetLabel} from a familiar national core into ${destinationLabel}'s more internationally composed roster.`,
            `${targetLabel} enters a different team environment, moving from a mostly national lineup to ${destinationLabel}'s international squad.`,
            `The switch to ${destinationLabel} also requires ${targetLabel} to adjust to an international roster after playing in a more national setup.`,
            `${targetLabel} trades a predominantly national team structure for ${destinationLabel}'s international lineup, adding another layer of adaptation to the move.`,
          ],
          transfer.id + 53,
        )
      : sellerIdentity.isInternational && destinationIdentity.isNational && destination
        ? pickVariant(
            [
              `The move also gives ${targetLabel} the chance to return to a national lineup with ${destinationLabel}.`,
              `${targetLabel} will now be able to compete in a more familiar national setup once again.`,
              `The switch sees ${targetLabel} return to a national roster after time spent in an international lineup.`,
              `${targetLabel} now gets the opportunity to play within a national core again at ${destinationLabel}.`,
              `The move brings ${targetLabel} back into a predominantly national environment with ${destinationLabel}.`,
              `${targetLabel} will once again be part of a national lineup following the move to ${destinationLabel}.`,
              `The transfer offers ${targetLabel} a return to a more familiar national team structure.`,
              `${targetLabel} now rejoins a national setup, moving away from the international roster environment at ${sellerLabel}.`,
              `The switch allows ${targetLabel} to return to playing alongside a largely national core.`,
              `${targetLabel} will now have the opportunity to settle back into a national roster with ${destinationLabel}.`,
            ],
            transfer.id + 59,
          )
        : null;
  const regionLine =
    seller?.country?.continent?.code &&
    destination?.country?.continent?.code &&
    seller.country.continent.code !== destination.country.continent.code
      ? `${targetLabel} will be changing regions as well, moving from ${seller.country.continent.name} to ${destination.country.continent.name}.`
      : null;
  const benchedStatsLine = benchedPlayer
    ? benchedStats
      ? pickVariant(
          {
            GREAT: [
              `${benchedLabel} moves to the bench despite averaging a strong ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} steps out of the starting lineup after posting a ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${destinationLabel} move ${benchedLabel} to the bench despite a ${formatRating(benchedStats.rating)} average across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} heads to the bench after maintaining a ${formatRating(benchedStats.rating)} rating through ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} with ${destinationLabel}.`,
              `${benchedLabel} is shifted to the bench despite producing a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} leaves the active lineup with a ${formatRating(benchedStats.rating)} average from ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} played for ${destinationLabel}.`,
              `The change sends ${benchedLabel} to the bench after a strong ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} gives up their starting spot despite recording a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${destinationLabel} bench ${benchedLabel} after ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} in which they averaged a ${formatRating(benchedStats.rating)} rating.`,
              `${benchedLabel} moves out of the lineup while carrying a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
            ],
            GOOD: [
              `${benchedLabel} moves to the bench after posting a solid ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} steps aside from the active lineup with a ${formatRating(benchedStats.rating)} average over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${destinationLabel} move ${benchedLabel} to the bench following a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} heads to the bench after recording a respectable ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} is removed from the starting lineup after averaging ${formatRating(benchedStats.rating)} across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} takes a place on the bench after putting up a ${formatRating(benchedStats.rating)} rating through ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `The roster change sees ${benchedLabel} benched after a ${formatRating(benchedStats.rating)} average across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} leaves the active five having registered a ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${destinationLabel} shift ${benchedLabel} to the bench after a solid ${benchedStats.maps}-map run at a ${formatRating(benchedStats.rating)} rating.`,
              `${benchedLabel} moves out of the lineup after delivering a ${formatRating(benchedStats.rating)} average across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
            ],
            MIXED: [
              `${benchedLabel} moves to the bench after averaging a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} steps out of the lineup following a ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${destinationLabel} move ${benchedLabel} to the bench after ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} at a ${formatRating(benchedStats.rating)} average.`,
              `${benchedLabel} heads to the bench after posting a ${formatRating(benchedStats.rating)} rating throughout ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} is shifted out of the active lineup after recording a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} takes a place on the bench following a ${benchedStats.maps}-map stint at a ${formatRating(benchedStats.rating)} rating.`,
              `The change sees ${benchedLabel} leave the starting lineup after averaging ${formatRating(benchedStats.rating)} over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} moves to the sidelines after registering a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${destinationLabel} bench ${benchedLabel} following a ${formatRating(benchedStats.rating)} average over their last ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} drops out of the active lineup after a ${benchedStats.maps}-map spell at a ${formatRating(benchedStats.rating)} rating.`,
            ],
            POOR: [
              `${benchedLabel} moves to the bench after struggling to a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${benchedLabel} drops out of the starting lineup after posting a ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${destinationLabel} move ${benchedLabel} to the bench following a difficult ${benchedStats.maps}-map stretch at a ${formatRating(benchedStats.rating)} rating.`,
              `${benchedLabel} heads to the bench after managing a ${formatRating(benchedStats.rating)} average across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} is removed from the active lineup after recording a ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} takes a place on the bench after a challenging run that produced a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `The roster change sees ${benchedLabel} benched following a ${formatRating(benchedStats.rating)} average over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'}.`,
              `${benchedLabel} loses their starting spot after posting a ${formatRating(benchedStats.rating)} rating across ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} for ${destinationLabel}.`,
              `${destinationLabel} shift ${benchedLabel} to the bench after their ${formatRating(benchedStats.rating)} rating over ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} fell short of expectations.`,
              `${benchedLabel} moves out of the active lineup following a difficult spell of ${benchedStats.maps} map${benchedStats.maps === 1 ? '' : 's'} at a ${formatRating(benchedStats.rating)} rating.`,
            ],
          }[getRatingBucket(benchedStats.rating)],
          transfer.id + 61,
        )
      : !awperLine
        ? pickVariant(
            [
              `${benchedLabel} is set to move to the bench as ${destinationLabel} open up a spot for their new signing.`,
              `${benchedLabel} is expected to step down from the active lineup to make way for ${targetLabel}.`,
              `${destinationLabel} are expected to move ${benchedLabel} to the bench following the arrival of ${targetLabel}.`,
              `${benchedLabel} is set to give up their place in the starting lineup as ${destinationLabel} accommodate the new addition.`,
              `${benchedLabel} is expected to shift to the bench as ${destinationLabel} reshape their active roster.`,
              `The signing is set to send ${benchedLabel} to the bench as ${destinationLabel} adjust their lineup.`,
              `${benchedLabel} is expected to make way in the active roster following ${destinationLabel}'s latest addition.`,
              `${destinationLabel} are set to bench ${benchedLabel} to create room for the incoming ${targetLabel}.`,
              `${benchedLabel} is expected to step aside from the starting lineup as the new signing slots into the roster.`,
              `The roster change is expected to see ${benchedLabel} move to the bench to accommodate ${targetLabel}.`,
              `${benchedLabel} is set to leave the active five as ${destinationLabel} make space for their newest recruit.`,
              `${destinationLabel}'s latest signing is expected to result in ${benchedLabel} moving to the bench.`,
              `${benchedLabel} is poised to move to the sidelines as ${destinationLabel} integrate their new addition.`,
              `The arrival of ${targetLabel} is expected to push ${benchedLabel} to the bench in ${destinationLabel}'s updated lineup.`,
              `${benchedLabel} is set to exit the starting lineup as ${destinationLabel} make room for their latest roster addition.`,
            ],
            transfer.id + 62,
          )
        : null
    : null;
  const benchedTrophyList = formatCompetitionTitleList(benchedTitles);
  const benchedWonMultipleTitles = benchedTitles.length !== 1;
  const benchedStintAddonLine =
    benchedStats && benchedStintDuration
      ? benchedTitles.length
        ? pickVariant(
            [
              `${benchedAgeSentenceLabel} helped ${destinationLabel} to ${benchedWonMultipleTitles ? 'victories' : 'a victory'} at ${benchedTrophyList} during their ${benchedStintDuration} with the team.`,
              `During their ${benchedStintDuration} stint, ${benchedAgeLabel} helped ${destinationLabel} ${benchedWonMultipleTitles ? 'claim titles' : 'claim a title'} at ${benchedTrophyList}.`,
              `${benchedAgeSentenceLabel} leaves the active lineup having helped ${destinationLabel} win ${benchedTrophyList} over a ${benchedStintDuration} spell.`,
              `${benchedAgeSentenceLabel} was part of ${destinationLabel}'s title-winning ${benchedWonMultipleTitles ? 'runs' : 'run'} at ${benchedTrophyList} during their ${benchedStintDuration} on the roster.`,
              `${benchedAgeSentenceLabel} contributed to ${destinationLabel}'s ${benchedWonMultipleTitles ? 'triumphs' : 'triumph'} at ${benchedTrophyList} across a ${benchedStintDuration} stint.`,
              `${benchedAgeSentenceLabel}'s ${benchedStintDuration} in ${destinationLabel}'s active lineup included ${benchedWonMultipleTitles ? 'victories' : 'a victory'} at ${benchedTrophyList}.`,
              `Over their ${benchedStintDuration} with ${destinationLabel}, ${benchedAgeLabel} helped the side lift ${benchedWonMultipleTitles ? 'trophies' : 'a trophy'} at ${benchedTrophyList}.`,
              `The stint also brought silverware for ${benchedAgeLabel}, who helped ${destinationLabel} secure ${benchedTrophyList} during their ${benchedStintDuration} together.`,
              `${benchedAgeSentenceLabel} departs the active roster after a ${benchedStintDuration} spell that featured ${benchedWonMultipleTitles ? 'title wins' : 'a title win'} at ${benchedTrophyList}.`,
              `${benchedAgeSentenceLabel}'s ${benchedStintDuration} run with ${destinationLabel} saw the team come out on top at ${benchedTrophyList}.`,
            ],
            transfer.id + 63,
          )
        : pickVariant(
            [
              `${benchedAgeSentenceLabel} spent ${benchedStintDuration} in ${destinationLabel}'s active lineup.`,
              `${benchedAgeSentenceLabel}'s spell in ${destinationLabel}'s starting roster lasted ${benchedStintDuration}.`,
              `${benchedAgeSentenceLabel} had been part of ${destinationLabel}'s active roster for ${benchedStintDuration}.`,
              `${benchedAgeSentenceLabel} now moves out of the lineup after a ${benchedStintDuration} stint with ${destinationLabel}.`,
              `The benching brings an end to ${benchedAgeLabel}'s ${benchedStintDuration} run in ${destinationLabel}'s active five.`,
              `${benchedAgeSentenceLabel} spent a total of ${benchedStintDuration} competing as part of ${destinationLabel}'s active lineup.`,
              `${benchedAgeSentenceLabel}'s time in ${destinationLabel}'s starting roster spanned ${benchedStintDuration}.`,
              `${benchedAgeSentenceLabel} had occupied a place in ${destinationLabel}'s active lineup for ${benchedStintDuration} before the change.`,
              `The roster move ends a ${benchedStintDuration} active stint for ${benchedAgeLabel} at ${destinationLabel}.`,
              `${benchedAgeSentenceLabel} steps onto the bench following ${benchedStintDuration} as part of ${destinationLabel}'s starting lineup.`,
            ],
            transfer.id + 64,
          )
      : null;
  const benchedLine = [benchedStatsLine, benchedStintAddonLine].filter(Boolean).join(' ') || null;
  const upcomingLine = upcomingMatches.length
    ? (() => {
        const match = upcomingMatches[0];
        const opponent = match.competitors.find(
          (competitor) => competitor.teamId !== destination?.id,
        );
        const opponentLabel = opponent?.team ? teamLink(opponent.team) : 'their next opponent';
        const competitionName = match.competition
          ? competitionLink(match.competition)
          : 'their next competition';
        return pickVariant(
          [
            `The new roster will make its debut against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel}'s revamped lineup will first take the server against ${opponentLabel} in ${competitionName}.`,
            `The new-look roster is set to debut against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel} will unveil their new lineup against ${opponentLabel} in ${competitionName}.`,
            `The roster's first outing will come against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel}'s new five will get their first test against ${opponentLabel} in ${competitionName}.`,
            `The refreshed lineup will make its first appearance against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel}'s new roster will be put to the test against ${opponentLabel} in ${competitionName}.`,
            `The rebuilt lineup will first see action against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel} will field their new roster for the first time against ${opponentLabel} in ${competitionName}.`,
            `The new lineup's competitive debut will come against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel}'s latest roster iteration will open against ${opponentLabel} in ${competitionName}.`,
            `The revamped squad will begin its run against ${opponentLabel} in ${competitionName}.`,
            `${destinationLabel}'s new-look side will face ${opponentLabel} in ${competitionName} for its first official outing.`,
            `The first challenge for ${destinationLabel}'s new roster will be ${opponentLabel} in ${competitionName}.`,
          ],
          transfer.id + 71,
        );
      })()
    : null;
  const rosterLines = destination
    ? [
        `${destinationLabel} are now:`,
        '',
        ...destinationStarters.map(
          (player) => `- :flag_${toFlagCode(player.country?.code) || 'xx'}: ${playerLink(player)}`,
        ),
        '',
        ...destinationBench.map(
          (player) =>
            `- :flag_${toFlagCode(player.country?.code) || 'xx'}: ${playerLink(player)} *(benched)*`,
        ),
      ]
    : [];
  const rosterBlock = rosterLines.length ? rosterLines.join('\n') : null;
  const paragraphs = [
    sourceLine,
    feeLine,
    awperLine,
    sourceStatsParagraph,
    titlesLine,
    identityLine,
    regionLine,
    benchedLine,
    upcomingLine,
    rosterBlock,
  ].filter((line) => line != null);
  const type = isTopTeamTransfer ? 'ARTICLE' : 'SHORT';

  return {
    type,
    topic: 'TRANSFERS',
    headline,
    summary: destination
      ? isTopTeamTransfer
        ? pickVariant(
            [
              `${targetName} is at the center of a notable roster move involving ${destinationName}.`,
              `${targetName} headlines the latest roster change at ${destinationName}.`,
              `${targetName} becomes the latest piece in ${destinationName}'s roster shake-up.`,
              `${destinationName} make a significant roster move with the addition of ${targetName}.`,
              `${targetName} lands at ${destinationName} in one of the latest moves among the game's leading sides.`,
              `${targetName} is involved in a notable lineup change at ${destinationName}.`,
              `${destinationName} turn to ${targetName} in their latest high-profile roster move.`,
              `${targetName} takes center stage in ${destinationName}'s latest lineup adjustment.`,
              `${targetName} joins ${destinationName} as the ranked side reshapes its roster.`,
              `${destinationName} add ${targetName} in a move involving one of the scene's established teams.`,
              `${targetName} becomes part of ${destinationName}'s latest push to refresh their lineup.`,
              `A notable roster change sees ${targetName} link up with ${destinationName}.`,
              `${targetName} joins the ranks of ${destinationName} in a significant change to their lineup.`,
              `${destinationName} shake up their roster with the arrival of ${targetName}.`,
              `${targetName} is the focal point of ${destinationName}'s latest roster overhaul.`,
              `${destinationName} bring ${targetName} aboard as they make changes at the upper end of the rankings.`,
              `${targetName} enters the fold at ${destinationName} in another notable move on the competitive scene.`,
              `${targetName} is on the move as ${destinationName} alter their ranked roster.`,
              `${destinationName} make their latest move in the competitive rankings with the addition of ${targetName}.`,
              `${targetName} finds a new home at ${destinationName} as the organization refreshes its lineup.`,
            ],
            transfer.id + 73,
          )
        : pickVariant(
            [
              `${targetName} has changed teams in the latest round of roster moves.`,
              `${targetName} is on the move after joining a new team.`,
              `${targetName} has found a new home in the latest transfer window.`,
              `${targetName} makes the switch to a new organization.`,
              `${targetName} is set for a new chapter after changing teams.`,
              `${targetName} has completed a move to a new lineup.`,
              `${targetName} joins a new team as the transfer market continues to move.`,
              `${targetName} has landed at a new organization following their latest move.`,
              `${targetName} switches sides in the latest roster change.`,
              `${targetName} is headed to a new team following a transfer.`,
              `${targetName} has made their next move on the competitive scene.`,
              `${targetName} links up with a new roster in the latest transfer activity.`,
              `${targetName} begins a fresh chapter with a new organization.`,
              `${targetName} has secured a place on a new roster.`,
              `${targetName} moves on to a new team in the latest lineup shuffle.`,
              `${targetName} is among the latest names to change teams.`,
              `${targetName} takes the next step in their career with a new roster.`,
              `${targetName} has switched organizations as teams continue adjusting their lineups.`,
              `${targetName} joins a new setup following the latest market movement.`,
              `${targetName} is the subject of another move in the ongoing roster shuffle.`,
            ],
            transfer.id + 79,
          )
      : `${targetName} has left ${sellerName} and is now available.`,
    body: paragraphs.join('\n\n'),
    image: playerImage(target, mainTeam),
    priority: 0,
    eventKey: `${AUTO_EVENT_PREFIX}:transfer:${transfer.id}`,
    payload: {
      transferId: transfer.id,
      goldenTransfer: isTopFiveTeamTransfer,
      playerId: target.id,
      teamId: destination?.id || seller?.id,
      teamIds: [destination?.id, isFreeAgentSigning ? null : seller?.id].filter(Boolean),
      flagCode: toFlagCode(target.country?.code),
      welcomeGraphic: getWelcomeGraphic(destination, target),
      relatedPlayers: [toRelatedPlayer(target), toRelatedPlayer(benchedPlayer)].filter(Boolean),
      relatedTeams: [
        toRelatedTeam(destination),
        isFreeAgentSigning ? null : toRelatedTeam(seller),
      ].filter(Boolean),
    },
    publishedAt: articleDate,
  };
}

export async function createMapPoolRotationItem(args: {
  activeMaps: MapPoolNewsEntry[];
  demotedMap: MapPoolNewsEntry;
  gameVersionSlug: Constants.Game;
  profileSeason?: number | null;
  promotedMap: MapPoolNewsEntry;
  publishedAt: Date;
}) {
  const promotedSlug = args.promotedMap.gameMap.name;
  const demotedSlug = args.demotedMap.gameMap.name;
  const promotedName = stylizeMapName(promotedSlug);
  const demotedName = stylizeMapName(demotedSlug);
  const seed = (args.profileSeason || 0) * 131 + args.promotedMap.id * 17 + args.demotedMap.id;
  const articleDate = startOfDay(args.publishedAt);
  const lastSeason = args.profileSeason ? Math.max(1, args.profileSeason - 1) : null;
  const previousPlayedYear = await getMapLastPlayedYear(promotedSlug, articleDate);
  const usage = await getMapSeasonUsage(lastSeason, demotedSlug);
  const outgoingStartedAt = await getMapFirstPlayedInCurrentSpell(demotedSlug, lastSeason);
  const outgoingDuration =
    formatBenchDuration(outgoingStartedAt, articleDate) ||
    (lastSeason ? `season ${lastSeason}` : 'the last season');
  const returningDuration = previousPlayedYear
    ? formatBenchDuration(new Date(previousPlayedYear, 0, 1), articleDate) || 'time'
    : null;
  const returningDurationCompound = returningDuration
    ? formatDurationAsCompound(returningDuration)
    : null;
  const outgoingDurationCompound = formatDurationAsCompound(outgoingDuration);
  const dateLabel = formatNewsDate(articleDate);
  const finalPool = args.activeMaps
    .slice()
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
    .map((map) => ({
      name: stylizeMapName(map.gameMap.name),
      slug: map.gameMap.name,
    }));
  const previousPool = args.activeMaps
    .filter((map) => map.id !== args.promotedMap.id)
    .concat(args.demotedMap)
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
    .map((map) => map.gameMap.name);
  const mapUsage = await getMapUsageCounts(lastSeason, previousPool);
  const fillMaps = (text: string, first = promotedName, second = demotedName) =>
    text.replace(/MAP/g, () => {
      const value = first;
      first = second;
      return value;
    });
  const headline = fillMaps(
    pickVariant(
      [
        'MAP replaces MAP in the Active Duty map pool.',
        'MAP takes the place of MAP in the Active Duty pool.',
        'MAP enters the Active Duty pool in place of MAP.',
        'MAP has replaced MAP in the Active Duty map pool.',
        'MAP joins the Active Duty pool as MAP is removed.',
        'MAP rotates into the Active Duty pool, replacing MAP.',
        'MAP is added to the Active Duty pool at the expense of MAP.',
        'MAP returns to the Active Duty pool in place of MAP.',
        'MAP makes its way into the Active Duty pool as MAP drops out.',
        'MAP swaps into the Active Duty pool for MAP.',
        'MAP is introduced to the Active Duty pool, replacing MAP.',
        "MAP takes over MAP's spot in the Active Duty map pool.",
        'MAP moves into the Active Duty pool while MAP moves out.',
        `${demotedName} is rotated out of the Active Duty pool in favor of ${promotedName}.`,
        `${demotedName} makes way for ${promotedName} in the Active Duty pool.`,
        'The Active Duty pool sees MAP replace MAP.',
        'The latest map pool change brings MAP in for MAP.',
        'MAP becomes part of the Active Duty pool, with MAP departing.',
        'The Active Duty rotation sees MAP take the place of MAP.',
        `${demotedName} is swapped out for ${promotedName} in the Active Duty map pool.`,
      ],
      seed,
    ),
  ).replace(/\./g, '');
  const summary = pickVariant(
    [
      'Valve has once again made changes to the map pool following the end of the season.',
      'Valve has opted for another map pool adjustment after the season came to a close.',
      'The conclusion of the season has brought another map pool shake-up from Valve.',
      'Valve is ringing in another map pool change following the end of the season.',
      'Another season has ended, and Valve has responded with a fresh map pool update.',
      'Valve has used the offseason to make another change to the Active Duty pool.',
      'The map pool is changing again as Valve makes another post-season adjustment.',
      "Valve has introduced another map pool change in the wake of the season's conclusion.",
      'The end of the season has once again prompted Valve to refresh the map pool.',
      'Valve has moved to shake up the Active Duty pool following the latest season.',
      'Another map pool rotation is here as Valve makes changes after the season.',
      'Valve has once again taken the opportunity to alter the map pool between seasons.',
      'The offseason brings another Active Duty pool change from Valve.',
      'Valve has made another tweak to the competitive map pool after the season wrapped up.',
      'With the season now over, Valve has opted to make another change to the map rotation.',
      'Valve has once again refreshed the map pool heading into the next stretch of competition.',
      'The competitive map pool is getting another update following the end of the season.',
      'Valve has chosen the post-season window for another Active Duty pool shake-up.',
      'The latest season has concluded with Valve making another adjustment to the map pool.',
      'Valve is changing up the map rotation once again after the conclusion of the season.',
    ],
    seed + 11,
  );
  const firstSentence = fillMaps(
    pickVariant(
      [
        'Valve have announced that MAP will replace MAP following the end of the current season on DATE.',
        'Valve have announced that MAP will take the place of MAP in the Active Duty pool following the end of the current season on DATE.',
        'Valve have confirmed that MAP will replace MAP once the current season concludes on DATE.',
        'MAP will replace MAP in the Active Duty map pool after the current season ends on DATE, Valve have announced.',
        'Valve are set to swap MAP for MAP following the conclusion of the current season on DATE.',
        'Valve have revealed that MAP will enter the Active Duty pool in place of MAP when the season ends on DATE.',
        'The Active Duty pool will see MAP replace MAP following the end of the current season on DATE.',
        'Valve have confirmed a map pool rotation that will see MAP come in for MAP after the season concludes on DATE.',
        "MAP is set to take over MAP's spot in the Active Duty pool once the current season wraps up on DATE.",
        "Valve will rotate MAP into the Active Duty pool for MAP following the season's conclusion on DATE.",
        'Valve have announced a post-season map pool change, with MAP replacing MAP on DATE.',
        'MAP will join the Active Duty pool at the expense of MAP after the current season comes to an end on DATE.',
        'Valve have opted to bring MAP into the Active Duty pool for MAP following the DATE conclusion of the current season.',
        'The end of the current season on DATE will bring a change to the Active Duty pool, with MAP replacing MAP.',
        "Valve have unveiled their next Active Duty pool adjustment, as MAP will replace MAP following the season's end on DATE.",
      ],
      seed + 23,
    ),
  ).replace(/DATE/g, dateLabel);
  const secondSentence = previousPlayedYear
    ? pickVariant(
        [
          `${promotedName} returns to the Active Duty pool after a ${returningDurationCompound} hiatus, having been removed in ${previousPlayedYear} in favor of ${demotedName}.`,
          `${promotedName} makes its return to the map pool following ${returningDuration} away, after being replaced by ${demotedName} in ${previousPlayedYear}.`,
          `${promotedName} is back in the Active Duty pool for the first time since ${previousPlayedYear}, when it made way for ${demotedName}.`,
          `${promotedName} returns after ${returningDuration} out of rotation, having last been removed from the pool in ${previousPlayedYear} for ${demotedName}.`,
          `${promotedName} rejoins the competitive map pool following a ${returningDurationCompound} absence that began when ${demotedName} replaced it in ${previousPlayedYear}.`,
          `${promotedName} makes its comeback to the Active Duty pool after being out since ${previousPlayedYear}, when it was swapped out for ${demotedName}.`,
          `${promotedName} returns to competitive rotation after ${returningDuration} on the sidelines, having exited the pool in ${previousPlayedYear} in favor of ${demotedName}.`,
          `${promotedName} is set to re-enter the Active Duty pool after a ${returningDurationCompound} break, with its previous removal coming in ${previousPlayedYear} for ${demotedName}.`,
          `${promotedName} returns to the map pool after ${returningDuration} away from Active Duty, having been replaced by ${demotedName} back in ${previousPlayedYear}.`,
          `${promotedName} rejoins the rotation following a ${returningDurationCompound} hiatus, ending an absence that began when it was removed for ${demotedName} in ${previousPlayedYear}.`,
        ],
        seed + 31,
      )
    : pickVariant(
        [
          `${promotedName} enters the Active Duty pool, replacing ${demotedName} after its ${outgoingDurationCompound} spell in the rotation.`,
          `${promotedName} joins the map pool in place of ${demotedName}, which had been part of the rotation for ${outgoingDuration}.`,
          `${promotedName} is added to the Active Duty pool as ${demotedName} departs following a ${outgoingDurationCompound} stint.`,
          `${promotedName} takes a place in the competitive map pool, replacing ${demotedName} after ${outgoingDuration} in the rotation.`,
          `${promotedName} moves into the Active Duty pool while ${demotedName} exits after spending ${outgoingDuration} in the map pool.`,
          `${promotedName} joins the competitive rotation in place of ${demotedName}, ending the latter's ${outgoingDurationCompound} run in the pool.`,
          `${promotedName} is brought into the Active Duty pool as ${demotedName} makes way after ${outgoingDuration} in rotation.`,
          `${promotedName} enters the map pool at the expense of ${demotedName}, which had occupied a spot for ${outgoingDuration}.`,
          `${promotedName} becomes part of the Active Duty rotation as ${demotedName} drops out following a ${outgoingDurationCompound} stint.`,
          `${promotedName} rotates into the Active Duty pool for ${demotedName}, bringing the outgoing map's ${outgoingDurationCompound} spell to an end.`,
        ],
        seed + 37,
      );
  const rankLabel = Util.toOrdinalSuffix(usage.rank);
  const statisticSentence = pickVariant(
    [
      `The departing ${demotedName} was played ${usage.count} times over the course of the last season, making it the ${rankLabel}-most played map in the pool.`,
      `${demotedName} featured ${usage.count} times throughout the previous season, ranking as the ${rankLabel}-most played map.`,
      `The outgoing ${demotedName} was picked ${usage.count} times last season, placing it ${rankLabel} in terms of overall play frequency.`,
      `${demotedName} leaves the pool after being played ${usage.count} times during the last season, the ${rankLabel}-highest total among all maps.`,
      `Over the previous season, ${demotedName} was played ${usage.count} times, making it the ${rankLabel}-most frequently played map.`,
      `The leaving ${demotedName} appeared ${usage.count} times across last season and finished as the ${rankLabel}-most played map in the rotation.`,
      `${demotedName} saw ${usage.count} plays during the previous season, ranking ${rankLabel} among the most frequently played maps.`,
      `The outgoing ${demotedName} was used ${usage.count} times throughout the season, enough to make it the ${rankLabel}-most played map.`,
      `${demotedName} exits the pool after recording ${usage.count} plays last season, placing it ${rankLabel} in the map usage standings.`,
      `The departing ${demotedName} featured in ${usage.count} matches during the previous season, making it the ${rankLabel}-most played map overall.`,
      `${demotedName} was played ${usage.count} times over the last season and ranked ${rankLabel} in total usage across the pool.`,
      `The map being removed saw ${usage.count} plays throughout the previous season, finishing as the ${rankLabel}-most played in rotation.`,
      `${demotedName} leaves Active Duty after appearing ${usage.count} times last season, the ${rankLabel}-most among the available maps.`,
      `Across the last season, ${demotedName} was selected ${usage.count} times, ranking as the ${rankLabel}-most played map in the pool.`,
      `The outgoing ${demotedName} accumulated ${usage.count} plays during the previous season, placing it ${rankLabel} on the season's map frequency list.`,
    ],
    seed + 41,
  );
  const finalPoolBlock = [
    'The new map pool is:',
    '',
    ...finalPool.map((map) => `- ${map.name}`),
  ].join('\n');

  return createDrafts([
    {
      type: 'ARTICLE',
      topic: 'COMPETITIONS',
      headline,
      summary,
      body: [
        firstSentence,
        '',
        `::map-image{map="${promotedSlug}" icon="${formatMapIconName(promotedSlug)}"}`,
        '',
        secondSentence,
        '',
        statisticSentence,
        '',
        '::map-usage-chart',
        '',
        finalPoolBlock,
      ].join('\n'),
      image: null,
      priority: 78,
      eventKey: `${AUTO_EVENT_PREFIX}:map-pool:${args.profileSeason || 0}:${promotedSlug}:${demotedSlug}`,
      payload: {
        flagCode: 'other',
        gameVersionSlug: args.gameVersionSlug,
        promotedMap: promotedSlug,
        demotedMap: demotedSlug,
        hideArticleImage: true,
        activeMaps: finalPool.map((map) => map.slug),
        mapUsage,
      },
      publishedAt: articleDate,
    },
  ]);
}

async function createDrafts(drafts: NewsDraft[]) {
  const eventKeys = drafts.map((draft) => draft.eventKey);
  const existingItems = await DatabaseClient.prisma.newsItem.findMany({
    select: {
      eventKey: true,
      id: true,
    },
    where: {
      eventKey: {
        in: eventKeys,
      },
    },
  });
  const existingItemsByEventKey = new Map(existingItems.map((item) => [item.eventKey, item]));
  const created = [];

  for (const draft of drafts) {
    const existing = existingItemsByEventKey.get(draft.eventKey);

    if (existing) {
      continue;
    }

    const item = await DatabaseClient.prisma.newsItem.create({
      data: {
        ...draft,
        payload: draft.payload ? JSON.stringify(draft.payload) : null,
      },
    });

    created.push(item);
  }

  return created;
}

type RetirementStint = {
  id: number;
  teamId: number | null;
  starter: boolean;
  startedAt: Date;
  endedAt: Date | null;
  team: {
    id: number;
    name: string;
    slug: string;
    blazon: string | null;
  } | null;
};

async function getRetirementTop20History(playerId: number) {
  const items = await DatabaseClient.prisma.newsItem.findMany({
    orderBy: [{ publishedAt: 'asc' }, { id: 'asc' }],
    select: { eventKey: true, payload: true },
    where: { eventKey: { startsWith: `${AUTO_EVENT_PREFIX}:top-players:` } },
  });
  const finishes: Array<{ rank: number; year: number }> = [];

  for (const item of items) {
    if (!item.payload) continue;

    try {
      const payload = JSON.parse(item.payload) as Record<string, unknown>;
      const year = getTopPlayerRankingPayloadYear(item, payload);
      const ranking = Array.isArray(payload.ranking) ? payload.ranking : [];
      const entry = ranking.find(
        (candidate) =>
          candidate &&
          typeof candidate === 'object' &&
          Number((candidate as { playerId?: unknown }).playerId) === playerId,
      ) as { rank?: unknown } | undefined;
      const rank = Number(entry?.rank);

      if (year && Number.isFinite(rank)) finishes.push({ rank, year });
    } catch {
      // Older or manually authored news can have non-JSON payloads.
    }
  }

  if (!finishes.length) return null;
  const bestRank = Math.min(...finishes.map((finish) => finish.rank));

  return {
    appearances: finishes.length,
    bestRank,
    bestYears: finishes.filter((finish) => finish.rank === bestRank).map((finish) => finish.year),
  };
}

async function getRetirementMajorHistory(playerId: number, stints: RetirementStint[]) {
  const playedMatches = await DatabaseClient.prisma.$queryRaw<Array<{ matchId: number }>>`
    SELECT DISTINCT "matchId"
    FROM "MatchPlayerGameStat"
    WHERE "playerId" = ${playerId}
  `;
  const playedMatchIds = playedMatches.map((match) => Number(match.matchId));
  if (!playedMatchIds.length) {
    return { appearances: 0, playoffAppearances: 0, wins: [], deepestMatch: null };
  }

  const competitions = await DatabaseClient.prisma.competition.findMany({
    include: {
      competitors: { include: { team: true } },
      federation: true,
      matches: {
        include: { competitors: { include: { team: true } }, players: { select: { id: true } } },
        orderBy: [{ round: 'desc' }, { date: 'desc' }, { id: 'desc' }],
        where: { id: { in: playedMatchIds } },
      },
      tier: { include: { league: true } },
    },
    where: {
      matches: { some: { id: { in: playedMatchIds } } },
      tier: {
        slug: {
          in: [
            Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
            Constants.TierSlug.MAJOR_LEGENDS_STAGE,
            Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
          ],
        },
      },
    },
  });
  // Challengers, Legends and Champions are separate Competition records, but
  // together they form one Major edition. Older saves can have missing or
  // stage-specific location/organizer values, so those fields must not split a
  // single edition into multiple appearances.
  const eventKey = (competition: (typeof competitions)[number]) =>
    `${competition.federationId}:${competition.season ?? 0}`;
  const appearances = new Set(competitions.map(eventKey)).size;
  const playoffCompetitions = competitions.filter(
    (competition) => competition.tier.slug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
  );
  const wins = playoffCompetitions.filter((competition) => {
    const winningTeamId = competition.competitors.find(
      (competitor) => competitor.position === 1,
    )?.teamId;

    return Boolean(
      winningTeamId &&
        competition.matches.some(
          (match) =>
            findCareerStintForTeam({ careerStints: stints }, winningTeamId, match.date)?.starter,
        ),
    );
  });
  const deepestMatch = playoffCompetitions
    .flatMap((competition) => competition.matches.map((match) => ({ competition, match })))
    .sort(
      (a, b) =>
        (b.match.round ?? 0) - (a.match.round ?? 0) ||
        b.match.date.getTime() - a.match.date.getTime(),
    )
    .map(({ competition, match }) => {
      const ownTeamId = stints.find(
        (stint) =>
          stint.starter &&
          stint.startedAt <= match.date &&
          (!stint.endedAt || stint.endedAt >= startOfDay(match.date)),
      )?.teamId;
      const own = match.competitors.find((competitor) => competitor.teamId === ownTeamId);
      const opponent = match.competitors.find((competitor) => competitor.teamId !== ownTeamId);

      if (!own || !opponent || (own.score ?? 0) >= (opponent.score ?? 0)) return null;

      return {
        opponent: opponent.team,
        score: `${own.score ?? 0}-${opponent.score ?? 0}`,
        stage: Util.getMatchRoundLabel({ ...match, competition }).toLocaleLowerCase(),
      };
    })
    .find(Boolean);

  return { appearances, playoffAppearances: playoffCompetitions.length, wins, deepestMatch };
}

function buildRetirementMajorSentence(
  age: number | null,
  history: Awaited<ReturnType<typeof getRetirementMajorHistory>>,
  seed: number,
) {
  if (!history.appearances) return null;
  const subject = age ? `The ${age}-year-old` : 'The veteran';
  const appearances = `${history.appearances} Major${history.appearances === 1 ? '' : 's'}`;
  const winningCities = history.wins.map(
    (win) => Util.getCompetitionHostingLocationCity(win.location) || win.location || 'the Major',
  );

  if (winningCities.length === 1) {
    return pickVariant(
      [
        `${subject} has participated in ${appearances}, winning his only title in ${winningCities[0]}.`,
        `${subject} has attended ${appearances}, with his sole triumph coming in ${winningCities[0]}.`,
        `${subject} has competed at ${appearances}, lifting the trophy once in ${winningCities[0]}.`,
        `${subject} has made ${history.appearances} Major appearances, winning his lone championship in ${winningCities[0]}.`,
        `${subject} has featured at ${appearances}, with ${winningCities[0]} producing his only title.`,
        `${subject} has taken part in ${appearances}, winning the event once in ${winningCities[0]}.`,
        `${subject} has played at ${appearances}, claiming his only trophy in ${winningCities[0]}.`,
        `${subject} has reached ${appearances} over his career, with his lone victory coming in ${winningCities[0]}.`,
        `${subject} has appeared at ${appearances}, winning his one and only title in ${winningCities[0]}.`,
        `${subject} has competed on the Major stage ${history.appearances} times, lifting the trophy once in ${winningCities[0]}.`,
        `${subject} has participated in ${history.appearances} editions of the Major, with ${winningCities[0]} marking his only championship.`,
        `${subject} has made ${history.appearances} trips to the Major stage, winning on one occasion in ${winningCities[0]}.`,
        `${subject} has been present at ${appearances}, with his only successful title run coming in ${winningCities[0]}.`,
        `${subject} has accumulated ${history.appearances} Major appearances, winning the trophy once in ${winningCities[0]}.`,
        `${subject} has contested ${appearances}, with his sole championship arriving in ${winningCities[0]}.`,
        `${subject} has qualified for ${appearances}, turning one of those appearances into a title in ${winningCities[0]}.`,
        `${subject} has competed at ${appearances} throughout his career, winning his only crown in ${winningCities[0]}.`,
        `${subject} has ${history.appearances} Major appearances to his name, with ${winningCities[0]} standing as his lone title-winning run.`,
        `${subject} has taken to the Major stage ${history.appearances} times, winning once in ${winningCities[0]}.`,
        `${subject} has played in ${appearances}, with his only championship coming at the event in ${winningCities[0]}.`,
      ],
      seed + 31,
    );
  }

  if (winningCities.length > 1) {
    const cities = formatLinkedList(winningCities);
    return pickVariant(
      [
        `${subject} has participated in ${appearances}, claiming titles in ${cities}.`,
        `${subject} has attended ${appearances}, lifting trophies in ${cities}.`,
        `${subject} has made ${history.appearances} Major appearances, winning championships in ${cities}.`,
        `${subject} has featured at ${appearances}, with title runs coming in ${cities}.`,
        `${subject} has played at ${appearances}, collecting titles in ${cities}.`,
        `${subject} has taken part in ${appearances}, winning multiple times with victories in ${cities}.`,
        `${subject} has reached the Major stage ${history.appearances} times, converting appearances into victories in ${cities}.`,
        `${subject} has appeared at ${appearances}, winning trophies at the events held in ${cities}.`,
        `${subject} has competed on the Major stage ${history.appearances} times, emerging victorious in ${cities}.`,
        `${subject} has participated in ${history.appearances} editions of the Major, winning in ${cities}.`,
        `${subject} has made ${history.appearances} trips to the Major stage, lifting trophies in ${cities}.`,
        `${subject} has been present at ${appearances}, with championship runs in ${cities}.`,
        `${subject} has accumulated ${history.appearances} Major appearances and titles earned in ${cities}.`,
        `${subject} has contested ${appearances}, coming out on top in ${cities}.`,
        `${subject} has qualified for ${appearances}, winning the tournament in ${cities}.`,
        `${subject} has competed at ${appearances} throughout his career, securing titles in ${cities}.`,
        `${subject} has ${history.appearances} Major appearances to his name, including championship runs in ${cities}.`,
        `${subject} has taken to the Major stage ${history.appearances} times, winning in ${cities}.`,
        `${subject} has played in ${appearances}, adding trophies from ${cities} to his career record.`,
      ],
      seed + 31,
    );
  }

  if (history.playoffAppearances) {
    const playoffSummary = pickVariant(
      [
        `${subject} has participated in ${appearances}, reaching the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has attended ${appearances} and reached the knockout stage ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has competed at ${appearances}, making the playoffs on ${history.playoffAppearances} occasion${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has made ${history.appearances} Major appearances and advanced to the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has featured at ${appearances}, including ${history.playoffAppearances} playoff run${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has taken part in ${appearances}, progressing beyond the group stage ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has played at ${appearances}, making ${history.playoffAppearances} playoff appearance${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has reached the Major stage ${history.appearances} times and made the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has appeared at ${appearances}, advancing to the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has competed on the Major stage ${history.appearances} times, reaching the playoffs on ${history.playoffAppearances} occasion${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has participated in ${history.appearances} editions of the Major, making the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has made ${history.appearances} trips to the Major stage, reaching the knockout rounds ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has been present at ${appearances}, with ${history.playoffAppearances} playoff appearance${history.playoffAppearances === 1 ? '' : 's'} to his name.`,
        `${subject} has accumulated ${history.appearances} Major appearances and ${history.playoffAppearances} playoff berth${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has contested ${appearances}, making the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has qualified for ${appearances}, reaching the playoffs on ${history.playoffAppearances} occasion${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has competed at ${appearances} throughout his career, advancing to the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has ${history.appearances} Major appearances to his name, including ${history.playoffAppearances} playoff run${history.playoffAppearances === 1 ? '' : 's'}.`,
        `${subject} has taken to the Major stage ${history.appearances} times and reached the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'}.`,
      ],
      seed + 31,
    );
    const deepestRun = history.deepestMatch
      ? ` His deepest run ended in the ${history.deepestMatch.stage} against ${teamLink(history.deepestMatch.opponent)}, where his team lost ${history.deepestMatch.score}.`
      : '';

    return `${playoffSummary}${deepestRun}`;
  }

  return pickVariant(
    [
      `${subject} has participated in ${appearances}, never reaching the playoffs in those appearances.`,
      `${subject} has attended ${appearances} but did not advance to the playoff stage in any of them.`,
      `${subject} has competed at ${appearances}, with none of those runs progressing to the playoffs.`,
      `${subject} has made ${history.appearances} Major appearances without ever reaching the knockout stage.`,
      `${subject} has featured at ${appearances}, though each campaign ended before the playoffs.`,
      `${subject} has taken part in ${appearances} without making a playoff appearance.`,
      `${subject} has played at ${appearances}, but never progressed beyond the pre-playoff stages.`,
      `${subject} has reached the Major stage ${history.appearances} times, with all of those campaigns ending before the playoffs.`,
      `${subject} has appeared at ${appearances} without advancing to the knockout rounds.`,
      `${subject} has competed on the Major stage ${history.appearances} times but never reached the playoffs.`,
      `${subject} has participated in ${history.appearances} editions of the Major, falling short of the playoffs on each occasion.`,
      `${subject} has made ${history.appearances} trips to the Major stage without securing a playoff berth.`,
      `${subject} has been present at ${appearances}, though none of those appearances resulted in a playoff run.`,
      `${subject} has accumulated ${history.appearances} Major appearances, with his teams unable to reach the playoffs in any of them.`,
      `${subject} has contested ${appearances} without ever advancing to the knockout portion of the event.`,
      `${subject} has qualified for ${appearances}, but each appearance ended before the playoff stage.`,
      `${subject} has competed at ${appearances} throughout his career without making it into the playoffs.`,
      `${subject} has ${history.appearances} Major appearances to his name, though no playoff berths came from those campaigns.`,
      `${subject} has taken to the Major stage ${history.appearances} times, with every attempt ending short of the playoffs.`,
      `${subject} has played in ${appearances}, but a place in the playoffs eluded him on each occasion.`,
    ],
    seed + 31,
  );
}

function buildRetirementAchievementSentences(
  mvps: CompetitionMvpSeed[],
  top20: Awaited<ReturnType<typeof getRetirementTop20History>>,
  seed: number,
) {
  const sentences: string[] = [];

  if (mvps.length === 1) {
    const mvp = mvps[0];
    const event = competitionLink(mvp.competition, getMvpTournamentLabel(mvp.competition));
    sentences.push(
      pickVariant(
        [
          `In his career, he earned an MVP at ${event} after posting a standout ${formatRating(mvp.rating)} rating across ${mvp.maps} maps.`,
          `His career included one MVP award, secured at ${event} with a ${formatRating(mvp.rating)} average over ${mvp.maps} maps.`,
          `He claimed his sole career MVP at ${event}, where he averaged ${formatRating(mvp.rating)} across ${mvp.maps} maps.`,
          `His lone MVP medal came at ${event} after a ${formatRating(mvp.rating)}-rated performance over ${mvp.maps} maps.`,
          `He earned the only MVP of his career at ${event}, posting a ${formatRating(mvp.rating)} rating across ${mvp.maps} maps.`,
          `${event} produced his sole career MVP, with a ${formatRating(mvp.rating)} average across ${mvp.maps} maps.`,
          `He walked away from ${event} with his only MVP medal after averaging ${formatRating(mvp.rating)} over ${mvp.maps} maps.`,
          `His standout run at ${event} earned him his lone MVP, backed by a ${formatRating(mvp.rating)} rating across ${mvp.maps} maps.`,
          `He collected one MVP during his career, coming at ${event} after a ${formatRating(mvp.rating)} average over ${mvp.maps} maps.`,
          `His only MVP honor arrived at ${event}, where he registered a ${formatRating(mvp.rating)} rating across ${mvp.maps} maps.`,
          `He secured his sole individual MVP accolade at ${event} with a ${formatRating(mvp.rating)} average over ${mvp.maps} maps.`,
          `The highlight of his individual awards came at ${event}, where a ${formatRating(mvp.rating)} rating across ${mvp.maps} maps earned him MVP.`,
          `He finished his career with one MVP to his name, earned at ${event} after averaging ${formatRating(mvp.rating)} over ${mvp.maps} maps.`,
          `His lone MVP-winning campaign came at ${event}, where he posted ${formatRating(mvp.rating)} across ${mvp.maps} maps.`,
          `He added an MVP medal to his career at ${event} following a ${formatRating(mvp.rating)}-rated run over ${mvp.maps} maps.`,
          `${event} marked the only occasion he earned MVP honors, after recording ${formatRating(mvp.rating)} across ${mvp.maps} maps.`,
          `He was named MVP once during his career, doing so at ${event} with a ${formatRating(mvp.rating)} average across ${mvp.maps} maps.`,
          `His sole MVP award followed a standout ${event} run in which he averaged ${formatRating(mvp.rating)} over ${mvp.maps} maps.`,
          `He claimed career MVP honors at ${event} after putting up a ${formatRating(mvp.rating)} rating through ${mvp.maps} maps.`,
          `His only MVP medal came courtesy of a ${formatRating(mvp.rating)} average across ${mvp.maps} maps at ${event}.`,
        ],
        seed + 41,
      ),
    );
  } else if (mvps.length > 1) {
    const notable = mvps.slice().sort((a, b) => b.score - a.score)[0];
    const event = competitionLink(notable.competition, getMvpTournamentLabel(notable.competition));
    sentences.push(
      pickVariant(
        [
          `He earned multiple MVPs over the course of his career, most notably at ${event}.`,
          `His career included several MVP medals, with ${event} standing out among them.`,
          `He collected multiple MVP awards during his career, headlined by his triumph at ${event}.`,
          `His individual résumé features several MVPs, including a notable one at ${event}.`,
          `He was named MVP on multiple occasions, with ${event} among his most significant honors.`,
          `Several MVP medals came his way throughout his career, most notably at ${event}.`,
          `His career produced multiple MVP-winning performances, with ${event} serving as one of the highlights.`,
          `He added numerous MVP awards to his name, including a standout accolade at ${event}.`,
          `He finished his career with multiple MVPs, with the award at ${event} among the most prominent.`,
          `His individual success included several MVP honors, led by his performance at ${event}.`,
          `He claimed MVP honors on multiple occasions, with ${event} marking a particularly notable achievement.`,
          `His trophy cabinet also includes several MVP medals, most notably the one earned at ${event}.`,
          `He built up multiple MVP awards across his career, with ${event} providing one of the defining moments.`,
          `He enjoyed repeated individual success during his career, earning several MVPs including one at ${event}.`,
          `His list of individual accolades includes multiple MVP medals, highlighted by ${event}.`,
          `He was a multiple-time MVP winner, with his ${event} award standing among his biggest individual achievements.`,
          `His career saw him collect several MVP honors, including a memorable award at ${event}.`,
          `He earned MVP recognition multiple times, with ${event} featuring prominently among those successes.`,
          `He leaves behind a career containing several MVP medals, most notably from ${event}.`,
          `His individual honors span multiple MVP awards, with ${event} representing one of the most significant.`,
        ],
        seed + 41,
      ),
    );
  }

  if (top20) {
    const bestYear = top20.bestYears[0];
    sentences.push(
      top20.appearances === 1
        ? pickVariant(
            [
              `He made the Top 20 list once during his career, reaching No. ${top20.bestRank} in ${bestYear}.`,
              `His lone Top 20 appearance came in ${bestYear}, when he finished at No. ${top20.bestRank}.`,
              `He featured in the Top 20 once, earning the No. ${top20.bestRank} spot in ${bestYear}.`,
              `His career included one Top 20 placement, with a No. ${top20.bestRank} finish in ${bestYear}.`,
              `He broke into the Top 20 on one occasion, placing No. ${top20.bestRank} in ${bestYear}.`,
              `His only appearance in the Top 20 came in ${bestYear} at No. ${top20.bestRank}.`,
              `He earned a single Top 20 placement during his career, finishing No. ${top20.bestRank} in ${bestYear}.`,
              `${bestYear} marked his lone Top 20 appearance, where he was ranked No. ${top20.bestRank}.`,
              `He reached the Top 20 once in his career, landing at No. ${top20.bestRank} in ${bestYear}.`,
              `His sole Top 20 recognition arrived in ${bestYear} with a No. ${top20.bestRank} placement.`,
              `He was named among the Top 20 players once, taking the No. ${top20.bestRank} position in ${bestYear}.`,
              `His career saw one Top 20 inclusion, which came at No. ${top20.bestRank} in ${bestYear}.`,
              `He entered the Top 20 rankings once, finishing ${bestYear} in the No. ${top20.bestRank} spot.`,
              `His only Top 20 finish was recorded in ${bestYear}, when he placed No. ${top20.bestRank}.`,
              `He secured one career Top 20 appearance, reaching No. ${top20.bestRank} in ${bestYear}.`,
              `He appeared on the Top 20 list once, earning the No. ${top20.bestRank} ranking in ${bestYear}.`,
              `His sole year among the Top 20 came in ${bestYear}, where he finished No. ${top20.bestRank}.`,
              `He made a single appearance in the Top 20, placing No. ${top20.bestRank} for ${bestYear}.`,
              `${bestYear} produced his only Top 20 recognition, with a final ranking of No. ${top20.bestRank}.`,
              `He cracked the Top 20 once during his career, reaching a career placement of No. ${top20.bestRank} in ${bestYear}.`,
            ],
            seed + 47,
          )
        : pickVariant(
            [
              `He made the Top 20 list ${top20.appearances} times, with his highest placement being No. ${top20.bestRank} in ${bestYear}.`,
              `He featured in the Top 20 on ${top20.appearances} occasions, peaking at No. ${top20.bestRank} in ${bestYear}.`,
              `His career included ${top20.appearances} Top 20 appearances, highlighted by a No. ${top20.bestRank} finish in ${bestYear}.`,
              `He was ranked among the Top 20 ${top20.appearances} times, reaching a career-best No. ${top20.bestRank} in ${bestYear}.`,
              `He earned ${top20.appearances} Top 20 placements throughout his career, with No. ${top20.bestRank} in ${bestYear} marking his highest.`,
              `His ${top20.appearances} appearances in the Top 20 were headlined by a No. ${top20.bestRank} ranking in ${bestYear}.`,
              `He broke into the Top 20 ${top20.appearances} times, recording his best finish of No. ${top20.bestRank} in ${bestYear}.`,
              `Across his career, he made ${top20.appearances} Top 20 lists and peaked at No. ${top20.bestRank} in ${bestYear}.`,
              `He secured ${top20.appearances} Top 20 appearances, with his strongest placement coming at No. ${top20.bestRank} in ${bestYear}.`,
              `His career saw him named among the Top 20 on ${top20.appearances} occasions, including a peak of No. ${top20.bestRank} in ${bestYear}.`,
              `He finished inside the Top 20 ${top20.appearances} times, reaching his highest position of No. ${top20.bestRank} in ${bestYear}.`,
              `He accumulated ${top20.appearances} Top 20 placements, with ${bestYear} producing his career-best ranking of No. ${top20.bestRank}.`,
              `He appeared on the Top 20 list ${top20.appearances} times, topping out at No. ${top20.bestRank} in ${bestYear}.`,
              `His individual record includes ${top20.appearances} Top 20 appearances, led by a No. ${top20.bestRank} finish in ${bestYear}.`,
              `He achieved ${top20.appearances} Top 20 rankings during his career, with his peak coming at No. ${top20.bestRank} in ${bestYear}.`,
              `He was included in the Top 20 ${top20.appearances} times, reaching a high of No. ${top20.bestRank} in ${bestYear}.`,
              `He collected ${top20.appearances} Top 20 appearances over his career, with No. ${top20.bestRank} in ${bestYear} standing as his best result.`,
              `His ${top20.appearances} Top 20 finishes included a career-high No. ${top20.bestRank} placement in ${bestYear}.`,
              `He reached the Top 20 on ${top20.appearances} occasions, with his strongest year ending in a No. ${top20.bestRank} ranking.`,
              `His career produced ${top20.appearances} Top 20 appearances, with his highest position coming at No. ${top20.bestRank} in ${bestYear}.`,
            ],
            seed + 47,
          ),
    );
    if (top20.bestYears.length > 1) {
      const repeatedYears = top20.bestYears.slice(1);
      const yearList = formatLinkedList(repeatedYears.map(String));
      sentences.push(
        pickVariant(
          [
            `He matched that career-best ranking again in ${yearList}, making it another time he reached No. ${top20.bestRank}.`,
            `The same No. ${top20.bestRank} placement was repeated in ${yearList}, giving him multiple finishes at his career-high position.`,
            `He also reached No. ${top20.bestRank} in ${yearList}, matching the best ranking of his career.`,
            `That peak was not a one-off, as he returned to the No. ${top20.bestRank} spot again in ${yearList}.`,
            `He achieved his career-best No. ${top20.bestRank} ranking on multiple occasions, doing so in ${formatLinkedList(top20.bestYears.map(String))}.`,
          ],
          seed + 49,
        ),
      );
    }
  }

  return sentences;
}

type RetirementArticleStint = RetirementStint & {
  stats: Awaited<ReturnType<typeof getPlayerAggregateStats>>;
  titles: Awaited<ReturnType<typeof getRecentTeamTitles>>;
};

const RETIREMENT_OPENING_TEMPLATES = [
  'PLAYER’s final active roster appearance came with TEAM before he stepped away from competition.',
  'PLAYER’s final appearance on an active roster came with TEAM before he stepped away from competitive play.',
  'PLAYER last represented TEAM before bringing his competitive career to a close.',
  'TEAM marked the final stop in PLAYER’s competitive career before his retirement.',
  'PLAYER concluded his time in active competition as a member of TEAM.',
  'PLAYER’s last stint on an active roster was with TEAM before his departure from competition.',
  'PLAYER represented TEAM during the closing chapter of his competitive career.',
  'PLAYER brought his competitive journey to an end following his time with TEAM.',
  'TEAM served as PLAYER’s final competitive home before he stepped away from active play.',
  'PLAYER spent the final stage of his playing career on the roster of TEAM.',
  'PLAYER’s competitive career came to a close following his tenure with TEAM.',
  'PLAYER made his last active roster appearance with TEAM before retiring from competition.',
  'TEAM was the last organization PLAYER represented during his competitive career.',
  'PLAYER closed out his competitive playing career with TEAM.',
  'Before stepping away from competition, PLAYER was last part of TEAM’s active roster.',
  'PLAYER’s time as an active competitor ended following his spell with TEAM.',
  'PLAYER entered retirement after concluding his final roster stint with TEAM.',
  'The final chapter of PLAYER’s competitive journey unfolded under the banner of TEAM.',
  'PLAYER finished his tenure as an active player with TEAM before leaving competition behind.',
  'PLAYER’s career as an active competitor reached its conclusion with TEAM.',
];

const RETIREMENT_SINGLE_STINT_TEMPLATES = [
  'Across his DURATION stint wearing TEAM’s colors, the AGE-year-old played MAPS maps, averaging a RATING rating.',
  'During his DURATION tenure with TEAM, the AGE-year-old contested MAPS maps, recording an average rating of RATING.',
  'Throughout his DURATION spell under the TEAM banner, the AGE-year-old played MAPS maps and registered an average rating of RATING.',
  'Over the course of his DURATION stay with TEAM, the AGE-year-old accumulated MAPS maps with an average rating of RATING.',
  'The AGE-year-old spent DURATION representing TEAM, playing MAPS maps and averaging a RATING rating.',
  'In his DURATION run with TEAM, the AGE-year-old made MAPS map appearances, posting an average rating of RATING.',
  'The AGE-year-old’s DURATION tenure with TEAM saw him compete across MAPS maps, averaging a RATING rating.',
  'Representing TEAM for DURATION, the AGE-year-old recorded a RATING average rating across MAPS maps.',
  'During the DURATION he spent on TEAM’s roster, the AGE-year-old played MAPS maps and maintained an average rating of RATING.',
  'Across MAPS maps played during his DURATION stint with TEAM, the AGE-year-old averaged a RATING rating.',
  'The AGE-year-old concluded his DURATION spell with TEAM having played MAPS maps and recorded an average rating of RATING.',
  'Wearing TEAM’s colors for DURATION, the AGE-year-old registered an average rating of RATING over MAPS maps.',
  'His DURATION association with TEAM saw the AGE-year-old contest MAPS maps, finishing with an average rating of RATING.',
  'The AGE-year-old featured in MAPS maps throughout his DURATION tenure with TEAM, posting a RATING average rating.',
  'During his DURATION chapter with TEAM, the AGE-year-old competed in MAPS maps, averaging a RATING rating.',
  'The AGE-year-old’s DURATION spell representing TEAM yielded MAPS maps played and an average rating of RATING.',
  'Over his DURATION period on TEAM’s active roster, the AGE-year-old recorded a RATING average rating across MAPS maps.',
  'Having represented TEAM for DURATION, the AGE-year-old finished his competitive career with MAPS maps played and an average rating of RATING.',
  'The AGE-year-old amassed MAPS map appearances during his DURATION stint with TEAM, registering an average rating of RATING.',
  'His DURATION journey under the TEAM banner saw the AGE-year-old play MAPS maps, concluding his tenure with an average rating of RATING.',
];

const RETIREMENT_MAJOR_TEMPLATES = [
  'During his time with the team, he participated in MAJORS Majors, OUTCOME.',
  'Throughout his tenure, he competed at MAJORS Majors, OUTCOME.',
  'His spell with the team included MAJORS Major appearances, OUTCOME.',
  'Representing the team at MAJORS Majors, he OUTCOME.',
  'Over the course of his tenure, he attended MAJORS Majors, OUTCOME.',
  'His time on the roster saw him compete at MAJORS Majors, OUTCOME.',
  'Across MAJORS Major campaigns with the team, he OUTCOME.',
  'He featured in MAJORS Majors during his stint, OUTCOME.',
  'While representing the team, he made MAJORS Major appearances, OUTCOME.',
  'His competitive tenure included participation in MAJORS Majors, OUTCOME.',
  'The player contested MAJORS Majors under the team’s banner, OUTCOME.',
  'His Major record with the team consisted of MAJORS appearances, OUTCOME.',
  'During his spell on the roster, he took part in MAJORS Majors, OUTCOME.',
  'Across his MAJORS Major appearances for the team, he OUTCOME.',
  'His journey with the team featured MAJORS Major campaigns, OUTCOME.',
  'He represented the team across MAJORS Majors, OUTCOME.',
  'Throughout his time on the active roster, he competed in MAJORS Majors, OUTCOME.',
  'His stint yielded MAJORS Major appearances, OUTCOME.',
  'At Major level, he represented the team on MAJORS occasions, OUTCOME.',
  'He concluded his tenure with MAJORS Major appearances to his name, OUTCOME.',
];

const RETIREMENT_TROPHY_TEMPLATES = [
  'He was fortunate enough to lift COUNT trophies during his time with the team, TITLE_CLAUSE.',
  'His tenure with the team yielded COUNT trophies, TITLE_CLAUSE.',
  'During his time on the roster, he secured COUNT tournament victories, TITLE_CLAUSE.',
  'He enjoyed trophy success on COUNT occasions with the team, TITLE_CLAUSE.',
  'His spell with the team saw him claim COUNT titles, TITLE_CLAUSE.',
  'Throughout his tenure, he lifted COUNT trophies under the team’s banner, TITLE_CLAUSE.',
  'He added COUNT trophies to his competitive résumé during his stint, TITLE_CLAUSE.',
  'His time with the team was highlighted by COUNT tournament victories, TITLE_CLAUSE.',
  'Together with his teammates, he secured COUNT championship titles, TITLE_CLAUSE.',
  'He emerged victorious at COUNT tournaments during his tenure, TITLE_CLAUSE.',
  'His competitive journey with the team brought him COUNT trophies, TITLE_CLAUSE.',
  'While representing the team, he claimed silverware on COUNT occasions, TITLE_CLAUSE.',
  'He concluded his stint with COUNT tournament titles to his name, TITLE_CLAUSE.',
  'Among his achievements with the team were COUNT trophy victories, TITLE_CLAUSE.',
  'His time on the active roster saw him celebrate COUNT tournament triumphs, TITLE_CLAUSE.',
  'He experienced championship success on COUNT occasions during his spell with the team, TITLE_CLAUSE.',
  'Representing the team, he managed to secure COUNT trophies, TITLE_CLAUSE.',
  'His list of accomplishments with the team featured COUNT tournament victories, TITLE_CLAUSE.',
  'Over the course of his tenure, he stood victorious at COUNT tournaments, TITLE_CLAUSE.',
  'He walked away from his time with the team having secured COUNT trophies, TITLE_CLAUSE.',
];

const RETIREMENT_LATER_STINT_TEMPLATES = [
  'Later in YEAR, he went on to join TEAM, spending DURATION with the team and averaging a RATING rating across MAPS maps.',
  'Later that year, he made the move to TEAM, where he recorded an average rating of RATING across MAPS maps during his DURATION stint.',
  'He subsequently joined TEAM in YEAR, representing the team for DURATION and posting an average rating of RATING over MAPS maps.',
  'His next destination came in YEAR with TEAM, where he spent DURATION, averaging a RATING rating across MAPS maps.',
  'In YEAR, he embarked on a new chapter with TEAM, playing MAPS maps over DURATION and recording an average rating of RATING.',
  'He found a new competitive home in TEAM later in YEAR, registering a RATING average rating across MAPS maps during his DURATION tenure.',
  'Later in YEAR, he linked up with TEAM, representing the side for DURATION and averaging a RATING rating over MAPS maps.',
  'His competitive journey continued with TEAM in YEAR, where his DURATION stint saw him play MAPS maps with an average rating of RATING.',
  'A move to TEAM followed later in YEAR, with his DURATION spell yielding MAPS maps played and an average rating of RATING.',
  'In YEAR, he transitioned to TEAM, spending DURATION on the roster and recording an average rating of RATING across MAPS maps.',
  'TEAM became his next competitive home in YEAR, with the player averaging a RATING rating across MAPS maps throughout his DURATION stay.',
  'He continued his playing career under the TEAM banner in YEAR, posting an average rating of RATING over MAPS maps during his DURATION tenure.',
  'Later in YEAR, he took his talents to TEAM, where he contested MAPS maps over DURATION, averaging a RATING rating.',
  'His next career chapter saw him join TEAM in YEAR, representing the team for DURATION and registering an average rating of RATING across MAPS maps.',
  'He donned TEAM’s colors later in YEAR, spending DURATION with the side and averaging a RATING rating across MAPS maps.',
  'In YEAR, he moved on to TEAM, with his DURATION tenure producing MAPS map appearances and an average rating of RATING.',
  'His career path led him to TEAM later in YEAR, where he played MAPS maps over the course of DURATION, recording an average rating of RATING.',
  'He became part of TEAM’s roster in YEAR, maintaining an average rating of RATING across MAPS maps during his DURATION spell.',
  'The next stop in his competitive journey came with TEAM in YEAR, where he spent DURATION and posted a RATING average rating over MAPS maps.',
  'Later in YEAR, he began a DURATION stint with TEAM, ultimately recording an average rating of RATING across MAPS maps.',
];

const RETIREMENT_CAREER_OVERVIEW_TEMPLATES = [
  'During his time competing at the professional level, he represented COUNT teams, with his final stint coming with TEAM.',
  'Throughout his professional career, he featured for COUNT teams, concluding his competitive journey with TEAM.',
  'Over the course of his professional career, he represented COUNT different teams, with TEAM serving as his final competitive home.',
  'His professional career saw him represent COUNT teams, the last of which was TEAM.',
  'Across his years in professional competition, he played for COUNT teams before bringing his career to a close with TEAM.',
  'He represented COUNT teams throughout his professional playing career, with his final roster stint coming with TEAM.',
  'His journey through professional competition took him across COUNT teams, eventually concluding with TEAM.',
  'During his career as a professional player, he wore the colors of COUNT teams, with TEAM being his last.',
  'His time in the professional scene encompassed stints with COUNT teams, culminating in his tenure with TEAM.',
  'Having represented COUNT teams throughout his professional career, he made his final competitive appearances with TEAM.',
  'His professional journey featured spells with COUNT different teams, with the closing chapter unfolding under the TEAM banner.',
  'He competed under the banners of COUNT teams throughout his career, ultimately stepping away from competition following his stint with TEAM.',
  'His career at the professional level included COUNT different teams, with his final destination being TEAM.',
  'Throughout his time as an active professional, he represented COUNT teams before concluding his playing career with TEAM.',
  'His professional playing career spanned COUNT teams, ending with his tenure on TEAM’s roster.',
  'Over the course of his competitive journey, he donned the colors of COUNT professional teams, the last being TEAM.',
  'He accumulated stints with COUNT teams during his professional career, with TEAM marking his final stop.',
  'His path through the professional scene saw him feature for COUNT teams, eventually closing out his career with TEAM.',
  'Across his professional playing days, he represented COUNT different teams, spending the final chapter of his career with TEAM.',
  'Before stepping away from professional competition, he represented a total of COUNT teams, with TEAM being the final organization he played for.',
];

const RETIREMENT_FINAL_TROPHY_TEMPLATES = [
  'During his final stint with TEAM, he managed to lift COUNT trophies, TITLE_CLAUSE.',
  'His final chapter in professional competition saw him secure COUNT trophies with TEAM, TITLE_CLAUSE.',
  'Before stepping away from competition, he claimed COUNT tournament victories with TEAM, TITLE_CLAUSE.',
  'His tenure with TEAM brought him COUNT additional trophies, TITLE_CLAUSE.',
  'He rounded off his professional career with COUNT tournament victories under the TEAM banner, TITLE_CLAUSE.',
  'While representing TEAM, he enjoyed championship success on COUNT occasions, TITLE_CLAUSE.',
  'His final spell as an active player yielded COUNT trophies, TITLE_CLAUSE.',
  'He added COUNT trophies to his career tally during his time with TEAM, TITLE_CLAUSE.',
  'The closing chapter of his competitive journey featured COUNT tournament triumphs with TEAM, TITLE_CLAUSE.',
  'His last stint in professional competition saw him lift silverware on COUNT occasions, TITLE_CLAUSE.',
  'He experienced further trophy success with TEAM, securing COUNT titles before his retirement, TITLE_CLAUSE.',
  'His time on TEAM’s roster was highlighted by COUNT tournament victories, TITLE_CLAUSE.',
  'Before bringing his playing career to a close, he secured COUNT championship titles with TEAM, TITLE_CLAUSE.',
  'His final tenure in the professional scene produced COUNT trophy victories, TITLE_CLAUSE.',
  'Wearing TEAM’s colors, he emerged victorious at COUNT tournaments, TITLE_CLAUSE.',
  'He concluded his time with TEAM having claimed COUNT trophies, TITLE_CLAUSE.',
  'Among the achievements of his final roster stint were COUNT tournament victories, TITLE_CLAUSE.',
  'His last competitive chapter brought him championship success on COUNT occasions, TITLE_CLAUSE.',
  'Together with his teammates at TEAM, he lifted COUNT trophies before stepping away from professional play, TITLE_CLAUSE.',
  'His final stop in professional competition proved fruitful in terms of silverware, with COUNT tournament victories, TITLE_CLAUSE.',
];

const RETIREMENT_FINAL_NO_TROPHY_TEMPLATES = [
  'During his final stint with TEAM, he was unable to add any trophies to his name.',
  'His final chapter in professional competition came to a close without any tournament victories.',
  'Throughout his tenure with TEAM, he was unable to secure any silverware.',
  'His time with TEAM did not yield any championship titles before his retirement.',
  'He concluded his professional career without having lifted a trophy with TEAM.',
  'His final spell as an active player did not produce any tournament victories.',
  'Despite his time spent representing TEAM, trophy success eluded him during his final stint.',
  'He was unable to secure a tournament title under the TEAM banner before stepping away from competition.',
  'The closing chapter of his competitive journey passed without any additions to his trophy cabinet.',
  'His last tenure in professional competition ended without any silverware to show for it.',
  'He departed TEAM without having experienced championship success with the roster.',
  'His time wearing TEAM’s colors did not result in any trophy victories.',
  'Before bringing his competitive career to a close, he was unable to claim a title with TEAM.',
  'His final roster stint proved fruitless in terms of silverware.',
  'He finished his tenure with TEAM without securing a tournament victory.',
  'No championship titles were secured during his final spell in the professional scene.',
  'His stint with TEAM ultimately came to an end without any trophy success.',
  'He stepped away from professional competition having failed to lift silverware during his final tenure.',
  'Tournament success remained elusive throughout his time on TEAM’s roster.',
  'His final competitive chapter concluded without a trophy victory under the TEAM banner.',
];

const RETIREMENT_BENCH_TEMPLATES = [
  'In DATE, he was benched by TEAM, solidifying his decision to retire from professional competition.',
  'TEAM moved him to the bench in DATE, ultimately cementing his decision to step away from competitive play.',
  'His benching in DATE by TEAM marked a turning point in his decision to retire.',
  'In DATE, he was moved to TEAM’s inactive roster, reinforcing his decision to bring his playing career to a close.',
  'Following his removal from TEAM’s active lineup in DATE, he ultimately decided to retire from competition.',
  'His time on TEAM’s active roster came to an end in DATE, with his subsequent benching solidifying his retirement decision.',
  'TEAM relegated him to the bench in DATE, further influencing his decision to step away from the professional scene.',
  'In DATE, he found himself on TEAM’s bench, ultimately deciding to close the chapter on his competitive career.',
  'His move to TEAM’s inactive roster in DATE preceded his decision to retire from professional play.',
  'Having been benched by TEAM in DATE, he eventually opted to bring his competitive career to an end.',
  'In DATE, TEAM removed him from its starting lineup, a development that ultimately contributed to his retirement.',
  'His professional playing career approached its conclusion in DATE, when TEAM moved him to the bench.',
  'The decision by TEAM to bench him in DATE further cemented his intentions to retire from competition.',
  'After being sidelined by TEAM in DATE, he made the decision to step away from professional play.',
  'His active playing days with TEAM came to an end in DATE following his benching, paving the way for his retirement.',
  'In DATE, his tenure on TEAM’s active roster ended with a move to the bench, preceding his eventual retirement.',
  'He was placed on TEAM’s inactive roster in DATE, a development that reinforced his decision to retire.',
  'His benching by TEAM in DATE marked the beginning of the closing chapter of his professional career.',
  'Following TEAM’s decision to move him out of its active lineup in DATE, he opted to call time on his playing career.',
  'In DATE, TEAM benched the player, marking his final departure from active competition before his retirement.',
];

const RETIREMENT_INTERVIEW_INTRO_TEMPLATES = [
  'When we spoke to PLAYER in an interview, he had the following to say:',
  'Speaking to us in an interview, PLAYER stated:',
  'In an interview with us, PLAYER shared the following:',
  'During our conversation with PLAYER, he had the following to say:',
  'When we caught up with PLAYER, he shared the following remarks:',
  'In our interview with PLAYER, he offered the following insight:',
  'PLAYER spoke to us about his retirement, stating:',
  'When discussing his departure from professional competition with us, PLAYER remarked:',
  'Reflecting on his competitive career during our interview, PLAYER said:',
  'In a conversation with us, PLAYER shared his thoughts:',
  'When asked about his decision to retire, PLAYER responded:',
  'Speaking with us about the conclusion of his playing career, PLAYER stated:',
  'PLAYER offered the following perspective during our interview:',
  'We spoke with PLAYER about his retirement, to which he had the following to say:',
  'During an interview with us, PLAYER reflected on his competitive journey:',
  'When we had the opportunity to speak with PLAYER, he shared the following:',
  'Discussing his retirement in an interview with us, PLAYER remarked:',
  'PLAYER shared the following thoughts when we spoke to him:',
  'As part of our interview with PLAYER, he offered the following remarks:',
  'Reflecting on his time in professional competition, PLAYER told us:',
];

const RETIREMENT_INTERVIEW_QUOTES = [
  'I knew I was going to retire at some point, and I felt like this was the right time.',
  'It wasn’t an easy decision to make, but deep down, I knew it would be best to stop now.',
  'Who knows? Maybe you’ll see me in a VALORANT team soon [laughs].',
  'I just don’t have the same passion for competing that I used to. Once you lose that, it’s difficult to keep going.',
  'I’ve been thinking about retirement for a while now, and I finally felt ready to make that decision.',
  'There are things outside of the game that I want to focus on. I’ve sacrificed a lot to compete professionally, and it’s time to prioritize other things.',
  'I still love the game, but I don’t think I have the motivation to put in the hours required to compete at this level anymore.',
  'I felt like I had reached a point in my career where I couldn’t give much more. I’m happy with what I’ve accomplished.',
  'The constant traveling, practicing and competing eventually caught up with me. I think it’s time to experience something different.',
  'I don’t necessarily see this as the end of my involvement in esports. I could see myself coaching or doing something behind the scenes in the future.',
  'I wasn’t performing at the level I expected of myself anymore, and I didn’t want to continue playing just for the sake of it.',
  'At some point, you have to ask yourself whether you’re still enjoying what you’re doing. For me, the answer had changed.',
  'I’d rather step away now and look back fondly on my career than continue playing until I completely lose my love for the game.',
  'I’ve had some incredible experiences throughout my career, but I feel like I’m ready for whatever comes next.',
  'I want to spend more time with the people closest to me. Being a professional player doesn’t always give you that opportunity.',
  'I considered continuing for a little longer, but I didn’t feel like starting over with another team was the right move for me.',
  'Maybe I’ll regret it in a few months and start grinding FACEIT again [laughs]. For now, though, I’m comfortable with my decision.',
  'I’ve always been interested in pursuing other opportunities, and retiring gives me the freedom to finally explore them.',
  'There wasn’t one particular moment that made me decide to retire. It was more of a feeling that gradually developed over time.',
  'It’s strange knowing that I won’t be competing anymore, but every player reaches this point eventually. I’m grateful for the journey.',
];

function fillRetirementTemplate(template: string, values: Record<string, string | number>) {
  return Object.entries(values)
    .reduce((result, [key, value]) => result.split(key).join(String(value)), template)
    .replace(/\b1 Majors\b/g, '1 Major')
    .replace(/\b1 maps\b/g, '1 map')
    .replace(/\b1 map appearances\b/g, '1 map appearance')
    .replace(/\b1 teams\b/g, '1 team')
    .replace(/\b1 trophies\b/g, '1 trophy')
    .replace(/\b1 tournament victories\b/g, '1 tournament victory')
    .replace(/\b1 championship titles\b/g, '1 championship title')
    .replace(/\b1 trophy victories\b/g, '1 trophy victory')
    .replace(/\b1 tournament titles\b/g, '1 tournament title')
    .replace(/\b1 tournament triumphs\b/g, '1 tournament triumph')
    .replace(/\b1 titles\b/g, '1 title')
    .replace(/\b1 occasions\b/g, 'one occasion');
}

function retirementTrophyClause(titles: RetirementArticleStint['titles'], seed: number) {
  const list = formatCompetitionTitleList(titles);

  if (titles.length !== 1) return `including ${list}`;
  return pickVariant(
    [`namely ${list}`, `that being ${list}`, `courtesy of a victory at ${list}`],
    seed,
  );
}

function retirementMajorOutcome(history: Awaited<ReturnType<typeof getRetirementMajorHistory>>) {
  if (history.wins.length) {
    return `reaching the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'} and winning ${history.wins.length} of them`;
  }
  if (history.playoffAppearances) {
    return `reaching the playoffs ${history.playoffAppearances} time${history.playoffAppearances === 1 ? '' : 's'} without lifting the trophy`;
  }
  return 'failing to make any deep runs';
}

async function buildRetirementStoryContent(args: {
  player: {
    id: number;
    name: string;
    age: number | null;
    starter: boolean;
    team: RetirementStint['team'];
    careerStints: RetirementStint[];
  };
  relatedTeam: RetirementStint['team'];
  publishedAt: Date;
  majorHistory: Awaited<ReturnType<typeof getRetirementMajorHistory>>;
  careerMvps: CompetitionMvpSeed[];
  top20History: Awaited<ReturnType<typeof getRetirementTop20History>>;
}) {
  const activeStints = args.player.careerStints
    .filter((stint) => stint.starter && stint.team)
    .slice()
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.id - b.id);
  const stints: RetirementArticleStint[] = await Promise.all(
    activeStints.map(async (stint) => {
      const endedAt = stint.endedAt || args.publishedAt;
      const [stats, titles] = await Promise.all([
        getPlayerAggregateStats(args.player.id, stint.teamId, stint.startedAt, endedAt),
        getRecentTeamTitles(
          stint.teamId,
          endedAt,
          { careerStints: args.player.careerStints },
          stint.startedAt,
        ),
      ]);
      return { ...stint, stats, titles };
    }),
  );
  const finalStint = stints[stints.length - 1] || null;
  const relatedTeam = args.relatedTeam || finalStint?.team || null;
  const playerLabel = playerLink(args.player);
  const teamLabel = teamLink(relatedTeam);
  const opening = relatedTeam
    ? fillRetirementTemplate(pickVariant(RETIREMENT_OPENING_TEMPLATES, args.player.id + 11), {
        PLAYER: playerLabel,
        TEAM: teamLabel,
      })
    : `${playerLabel} has stepped away from professional competition.`;
  const paragraphs: string[] = [];
  const shortParagraphs: string[] = [];

  if (stints.length) {
    const first = stints[0];
    const firstEnd = first.endedAt || args.publishedAt;
    const firstStats = first.stats;
    if (first.team && firstStats) {
      const singleStintTemplate = pickVariant(
        RETIREMENT_SINGLE_STINT_TEMPLATES,
        args.player.id + 17,
      )
        .replace(/The AGE-year-old/g, args.player.age ? 'The AGE-year-old' : 'The veteran')
        .replace(/the AGE-year-old/g, args.player.age ? 'the AGE-year-old' : 'the veteran');
      const firstSentence = fillRetirementTemplate(singleStintTemplate, {
        AGE: args.player.age || '',
        DURATION: formatContractDuration(first.startedAt, firstEnd) || 'career-long',
        MAPS: firstStats.maps,
        RATING: formatRating(firstStats.rating),
        TEAM: teamLink(first.team),
      });
      const majorSentence =
        stints.length === 1 && args.majorHistory.appearances
          ? fillRetirementTemplate(pickVariant(RETIREMENT_MAJOR_TEMPLATES, args.player.id + 23), {
              MAJORS: args.majorHistory.appearances,
              OUTCOME: retirementMajorOutcome(args.majorHistory),
            })
          : '';
      const firstCareerParagraph = [firstSentence, majorSentence].filter(Boolean).join(' ');
      paragraphs.push(firstCareerParagraph);
      if (stints.length === 1) shortParagraphs.push(firstCareerParagraph);
    }

    if (stints.length === 1 && first.titles.length) {
      const trophySentence = fillRetirementTemplate(
        pickVariant(RETIREMENT_TROPHY_TEMPLATES, args.player.id + 29),
        {
          COUNT: first.titles.length,
          TITLE_CLAUSE: retirementTrophyClause(first.titles, args.player.id + 31),
        },
      );
      paragraphs.push(trophySentence);
      shortParagraphs.push(trophySentence);
    }

    if (stints.length > 1) {
      stints.slice(1).forEach((stint, index) => {
        if (!stint.team || !stint.stats) return;
        paragraphs.push(
          fillRetirementTemplate(
            pickVariant(RETIREMENT_LATER_STINT_TEMPLATES, args.player.id + 37 + index),
            {
              DURATION:
                formatContractDuration(stint.startedAt, stint.endedAt || args.publishedAt) ||
                'his time',
              MAPS: stint.stats.maps,
              RATING: formatRating(stint.stats.rating),
              TEAM: teamLink(stint.team),
              YEAR: stint.startedAt.getFullYear(),
            },
          ),
        );
      });
      const distinctTeams = new Set(stints.map((stint) => stint.teamId).filter(Boolean)).size;
      if (finalStint?.team) {
        const overviewSentence = fillRetirementTemplate(
          pickVariant(RETIREMENT_CAREER_OVERVIEW_TEMPLATES, args.player.id + 43),
          { COUNT: distinctTeams, TEAM: teamLink(finalStint.team) },
        );
        paragraphs.push(overviewSentence);
        shortParagraphs.push(overviewSentence);
        const careerStats = stints.reduce(
          (total, stint) => ({
            maps: total.maps + (stint.stats?.maps || 0),
            weightedRating:
              total.weightedRating + (stint.stats ? stint.stats.rating * stint.stats.maps : 0),
          }),
          { maps: 0, weightedRating: 0 },
        );
        if (careerStats.maps) {
          shortParagraphs.push(
            `Across those stints, he played ${mapCountLabel(careerStats.maps)} at an average rating of ${formatRating(careerStats.weightedRating / careerStats.maps)}.`,
          );
        }
        const careerMajorSentence = buildRetirementMajorSentence(
          args.player.age,
          args.majorHistory,
          args.player.id + 45,
        );
        if (careerMajorSentence) {
          paragraphs.push(careerMajorSentence);
          shortParagraphs.push(careerMajorSentence);
        }
        const finalTrophySentence = finalStint.titles.length
          ? fillRetirementTemplate(
              pickVariant(RETIREMENT_FINAL_TROPHY_TEMPLATES, args.player.id + 47),
              {
                COUNT: finalStint.titles.length,
                TEAM: teamLink(finalStint.team),
                TITLE_CLAUSE: retirementTrophyClause(finalStint.titles, args.player.id + 49),
              },
            )
          : fillRetirementTemplate(
              pickVariant(RETIREMENT_FINAL_NO_TROPHY_TEMPLATES, args.player.id + 47),
              { TEAM: teamLink(finalStint.team) },
            );
        paragraphs.push(finalTrophySentence);
        shortParagraphs.push(finalTrophySentence);
      }
    }
  }

  const benchStint = args.player.careerStints
    .filter((stint) => !stint.starter && stint.teamId === relatedTeam?.id)
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0];
  if (benchStint && relatedTeam) {
    const benchSentence = fillRetirementTemplate(
      pickVariant(RETIREMENT_BENCH_TEMPLATES, args.player.id + 53),
      {
        DATE: format(benchStint.startedAt, 'MMMM yyyy'),
        TEAM: teamLink(relatedTeam),
      },
    );
    paragraphs.push(benchSentence);
    shortParagraphs.push(benchSentence);
  }

  const accolades = buildRetirementAchievementSentences(
    args.careerMvps,
    args.top20History,
    args.player.id,
  );
  if (accolades.length) {
    paragraphs.push(`**Individual accolades**\n\n${accolades.join(' ')}`);
    shortParagraphs.push(accolades.join(' '));
  }

  const interviewIntro = fillRetirementTemplate(
    pickVariant(RETIREMENT_INTERVIEW_INTRO_TEMPLATES, args.player.id + 59),
    { PLAYER: playerLabel },
  );
  const quote = pickVariant(RETIREMENT_INTERVIEW_QUOTES, args.player.id + 61);
  paragraphs.push(`${interviewIntro}\n\n> “${quote}”`);

  return {
    body: [opening, ...paragraphs].filter(Boolean).join('\n\n'),
    shortBody: [opening, ...shortParagraphs].filter(Boolean).join('\n\n'),
    careerHistory: stints.map((stint) => ({
      endedAt: (stint.endedAt || args.publishedAt).toISOString(),
      maps: stint.stats?.maps ?? null,
      rating: stint.stats ? Number(formatRating(stint.stats.rating)) : null,
      startedAt: stint.startedAt.toISOString(),
      team: stint.team
        ? { id: stint.team.id, name: stint.team.name, blazon: stint.team.blazon }
        : null,
    })),
  };
}

/** Creates the single retirement story appropriate for an NPC's final career situation. */
export async function createNpcRetirementItem(args: { playerId: number; publishedAt: Date }) {
  const player = await DatabaseClient.prisma.player.findFirst({
    where: { id: args.playerId },
    select: {
      id: true,
      name: true,
      age: true,
      avatar: true,
      starter: true,
      team: {
        select: {
          id: true,
          name: true,
          slug: true,
          blazon: true,
        },
      },
      country: { select: { code: true } },
      careerStints: {
        orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          teamId: true,
          starter: true,
          startedAt: true,
          endedAt: true,
          team: {
            select: {
              id: true,
              name: true,
              slug: true,
              blazon: true,
            },
          },
        },
      },
    },
  });

  if (!player) return null;

  const [topTeamIds, transferShortTeamIds] = await Promise.all([
    getTopTeamIds(),
    getTransferShortTeamIds(),
  ]);
  const currentTeam = player.team;
  const lastStint =
    player.careerStints
      .slice()
      .reverse()
      .find((stint) => stint.team) || null;
  const lastTeam = lastStint?.team || null;
  const currentTeamIsTop = !!currentTeam && topTeamIds.has(currentTeam.id);
  const lastTeamIsTop = !!lastTeam && topTeamIds.has(lastTeam.id);
  const currentTeamIsShortEligible = !!currentTeam && transferShortTeamIds.has(currentTeam.id);
  const lastTeamIsShortEligible = !!lastTeam && transferShortTeamIds.has(lastTeam.id);
  const [majorHistory, careerMvps, top20History] = await Promise.all([
    getRetirementMajorHistory(player.id, player.careerStints),
    findCompetitionMvps({ playerId: player.id }),
    getRetirementTop20History(player.id),
  ]);
  const hasArticleLevelAchievement = Boolean(
    majorHistory.wins.length || careerMvps.length || top20History,
  );
  // The final team determines visibility in the same way as transfer coverage:
  // top-30 teams and players with elite individual/career honors receive an
  // article; players whose current or most recent team is short-eligible receive
  // a short; lower-visibility retirements are not shown.
  const type =
    currentTeamIsTop || (!currentTeam && lastTeamIsTop) || hasArticleLevelAchievement
      ? 'ARTICLE'
      : currentTeamIsShortEligible || (!currentTeam && lastTeamIsShortEligible)
        ? 'SHORT'
        : null;
  if (!type) return null;

  const relatedTeam = currentTeam || lastTeam;
  // A retirement announced while the player is still on a team gets that
  // team's farewell treatment, whether it is a top-story article or a short.
  // Teamless last-stint coverage stays deliberately minimal for now.
  const thankYouGraphic = currentTeam ? getThankYouGraphic(currentTeam, player) : null;
  const publishedAt = new Date(startOfDay(args.publishedAt).getTime() + player.id);
  const isRetirementShort = type === 'SHORT';
  const headline = retirementHeadline(player.name, player.id);
  const summary = retirementSummary(player.name, player.id);
  const retirementContent = await buildRetirementStoryContent({
    player,
    relatedTeam,
    publishedAt,
    majorHistory,
    careerMvps,
    top20History,
  });
  const body = isRetirementShort ? retirementContent.shortBody : retirementContent.body;
  const [item] = await createDrafts([
    {
      type,
      topic: 'TRANSFERS',
      headline,
      summary,
      body,
      image: playerImage(player, relatedTeam || undefined),
      priority: type === 'ARTICLE' ? 10 : 0,
      eventKey: `${AUTO_EVENT_PREFIX}:retirement:${player.id}`,
      payload: {
        playerId: player.id,
        teamId: relatedTeam?.id,
        teamIds: relatedTeam ? [relatedTeam.id] : [],
        flagCode: toFlagCode(player.country?.code),
        welcomeGraphic: thankYouGraphic,
        retirementCareerHistory: isRetirementShort ? undefined : retirementContent.careerHistory,
        relatedPlayers: [toRelatedPlayer(player)].filter(Boolean),
        relatedTeams: [toRelatedTeam(relatedTeam)].filter(Boolean),
      },
      publishedAt,
    },
  ]);

  return item || null;
}

export async function generateAutomaticItems(date?: Date) {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile?.simulateNpcMatchStats) {
    return [];
  }

  const publishedAt = date || profile?.date || new Date();
  const topTeamIds = await getTopTeamIds();
  // Both rankings use the same Elo/id ordering within this generation pass.
  const topFiveTeamIds = new Set([...topTeamIds].slice(0, 5));
  const transferShortTeamIds = await getTransferShortTeamIds();
  const includeStatistics = Boolean(profile?.simulateNpcMatchStats);
  const completedMatches = await getRecentCompletedMatches(publishedAt);
  // Keep BLAST coverage independent of the general 100-match daily cap: busy
  // league days must not silently omit one of the event's completed matches.
  const completedBlastFinalsMatches = await getCompletedBlastFinalsMatches(publishedAt);
  // IEM group coverage spans two separate competition records and later moves
  // into a third playoff record, so load the event stages independently too.
  const completedIemEventMatches = await getCompletedIemEventMatches(publishedAt);
  const completedFinalOnlyEventMatches = await getCompletedFinalOnlyEventMatches(publishedAt);
  const completedMajorStageMatches = await getCompletedMajorStageMatches(publishedAt);
  const completedRmrMatches = await getCompletedRmrMatches(publishedAt);
  const completedEslProLeagueMatches = await getCompletedEslProLeagueMatches(publishedAt);

  const transfers = await getCompletedTransfersForNews();
  const allMvps = includeStatistics ? await findCompetitionMvps({}) : [];
  // Existing articles are immutable: createDrafts already discards these
  // keys. Avoid reconstructing their statistics, graphics and prose first.
  // Keep the complete transfer/MVP arrays for unpublished stories' context.
  const existingItems = await DatabaseClient.prisma.newsItem.findMany({
    where: {
      OR: [
        { eventKey: { startsWith: `${AUTO_EVENT_PREFIX}:transfer:` } },
        { eventKey: { startsWith: `${AUTO_EVENT_PREFIX}:competition-mvp:` } },
      ],
    },
    select: { eventKey: true },
  });
  const publishedKeys = new Set(existingItems.map((item) => item.eventKey));
  const mvpSeeds = includeStatistics
    ? await getCompetitionMvpSeedsForNews(
        publishedAt,
        allMvps.filter(
          (mvp) => !publishedKeys.has(`${AUTO_EVENT_PREFIX}:competition-mvp:${mvp.competitionId}`),
        ),
      )
    : [];
  const transferDrafts = (
    await Promise.all(
      transfers
        .filter((transfer) => !publishedKeys.has(`${AUTO_EVENT_PREFIX}:transfer:${transfer.id}`))
        .map((transfer) =>
          buildTransferDraft(
            transfer,
            transfers,
            topTeamIds,
            topFiveTeamIds,
            transferShortTeamIds,
            publishedAt,
            includeStatistics,
          ),
        ),
    )
  ).filter(Boolean) as NewsDraft[];
  const mvpDrafts = (
    await Promise.all(mvpSeeds.map((mvp) => buildCompetitionMvpDraft(mvp, allMvps, publishedAt)))
  ).filter(Boolean) as NewsDraft[];
  const topPlayersOfYearDraft = includeStatistics
    ? await buildTopPlayersOfYearDraft(publishedAt, allMvps)
    : null;
  const eseaMainWinnerDrafts = completedMatches
    .map((match) => buildEseaMainEuropeWinnerDraft(match, publishedAt))
    .filter(Boolean) as NewsDraft[];
  const blastFinalsDailyDrafts = await buildBlastFinalsDailyDrafts(
    completedBlastFinalsMatches,
    publishedAt,
  );
  const iemEventDailyDrafts = await buildIemEventDailyDrafts(completedIemEventMatches, publishedAt);
  const finalOnlyEventDrafts = await buildFinalOnlyEventDrafts(
    completedFinalOnlyEventMatches,
    publishedAt,
  );
  const majorDailyDrafts = await buildMajorDailyDrafts(completedMajorStageMatches, publishedAt);
  const rmrDailyDrafts = await buildRmrDailyDrafts(completedRmrMatches, publishedAt);
  const eslProLeagueDrafts = await buildEslProLeagueDrafts(
    completedEslProLeagueMatches,
    publishedAt,
  );
  const eseaAdvancedConcludedDraft = await buildEseaAdvancedConcludedDraft(
    profile.season || 0,
    publishedAt,
  );
  const rmrOpenQualifiersConcludedDraft = await buildRmrOpenQualifiersConcludedDraft(
    profile.season || 0,
    publishedAt,
  );
  const majorTeamListFinalizedDraft = await buildMajorTeamListFinalizedDraft(
    profile.season || 0,
    publishedAt,
  );

  return createDrafts(
    [
      ...transferDrafts,
      ...mvpDrafts,
      ...eseaMainWinnerDrafts,
      ...blastFinalsDailyDrafts,
      ...iemEventDailyDrafts,
      ...finalOnlyEventDrafts,
      ...majorDailyDrafts,
      ...rmrDailyDrafts,
      ...eslProLeagueDrafts,
      topPlayersOfYearDraft,
      eseaAdvancedConcludedDraft,
      rmrOpenQualifiersConcludedDraft,
      majorTeamListFinalizedDraft,
    ].filter(Boolean),
  );
}

export async function generatePrototypeItems() {
  return generateAutomaticItems();
}

export async function clearPrototypeItems() {
  return DatabaseClient.prisma.newsItem.deleteMany({
    where: {
      OR: [
        {
          eventKey: {
            startsWith: `${PROTOTYPE_EVENT_PREFIX}:`,
          },
        },
        {
          eventKey: {
            startsWith: `${AUTO_EVENT_PREFIX}:`,
          },
        },
      ],
    },
  });
}

export function getDefaultNewsQuery(): Prisma.NewsItemFindManyArgs {
  return {
    orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
  };
}

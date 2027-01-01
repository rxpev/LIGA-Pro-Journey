/**
 * World generation.
 *
 * @module
 */
import * as Sqrl from 'squirrelly';
import fs from 'node:fs';
import path from 'node:path';
import * as Autofill from './autofill';
import * as Simulator from './simulator';
import * as WindowManager from './window-manager';
import * as Engine from './engine';
import * as News from './news';
import { syncLeagueSchedule } from '@liga/backend/prisma/seeds/030-leagues';
import Tournament from '@liga/shared/tournament';
import DatabaseClient from './database-client';
import { insertScheduledMatches, ScheduledMatch } from './scheduled-match-writes';
import {
  numericUpdateBatches,
  matchStatUpsertBatches,
  matchPlayerLinkBatches,
  matchPlayerLinkRowBatches,
  matchEventInsertBatches,
} from './simulation-bulk-writes';
import getLocale from './locale';
import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  differenceInDays,
  endOfDay,
  format,
  setDay,
  startOfDay,
  subDays,
} from 'date-fns';
import {
  chunk,
  compact,
  differenceBy,
  flatten,
  groupBy,
  random,
  sample,
  shuffle,
  sortBy,
} from 'lodash';
import { Calendar, Player, Prisma, PrismaClient } from '@prisma/client';
import {
  Constants,
  Chance,
  Bot,
  Eagers,
  is,
  Util,
  UserOfferSettings,
  TierSlug,
  UserRole,
} from '@liga/shared';
import { computeLifetimeStats } from './faceitstats';
import { FACEIT_LEVEL_TEN_MIN_ELO } from './levels';
import { seedGroupsByWorldRanking } from './world-ranking-group-seeding';
import {
  applyCareerPeakTierFloor,
  FaceitRecruitmentPlan,
  getFollowUpPermanentOfferChance,
  getFaceitRecruitmentPlan,
  isFaceitRecruitmentSpotFit,
  rollFaceitTrialGoal,
  rollFaceitTrialSeries,
  shouldOfferPermanentDeal,
  shouldOfferFollowUpPermanentDeal,
} from './faceit-recruitment';
import * as LeagueStats from './leaguestats';
import * as XpEconomy from '@liga/backend/lib/xp-economy';
import { getNpcRetirementChance } from '@liga/backend/lib/retirement';
import { readRetirementEvidence } from './retirement-evidence';
import { backfillCompetitionLocations } from './competition-locations';
import {
  getTrialFailureResponse,
  getTrialIncomingContent,
  getTrialReminderResponse,
  getTrialSuccessResponse,
  getTrialSuccessResponseTier,
} from '@liga/locale/en/trial';
import {
  getPlayerPerformanceCoachMessage,
  PlayerPerformanceMessageContext,
  PlayerPerformanceMessageValues,
} from '@liga/locale/en/player-performance';
import {
  getDirectContractChatMessage,
  getTrialContractChatMessage,
  getTrialContractDecisionMessage,
  rollContractClauses,
  rollDirectContractMonths,
  rollTrialContractTerms,
  TrialSuccessResponse,
} from './trial-contract-offer';
import { upsertCompetitionMvp } from './competition-mvps';
import {
  backfillMissingMatchPlayerGameStats,
  invalidateMatchPlayerGameStatBackfill,
} from './match-player-game-stats';
import {
  evaluateUserPerformance,
  getUserPerformanceBenchEligibility,
  reviewUserPerformance,
  USER_PERFORMANCE_SETTINGS,
  UserPerformanceEvaluation,
  UserPerformanceReview,
} from './user-performance';
import {
  getCoachTierFromTeamTier,
  getMajorOpenQualifierCoachMessage,
  getMajorOpenQualifierCoachSubject,
  getMajorOpenQualifierConfig,
  hasSecuredMajorOpenQualifierPlace,
  MajorOpenQualifierCoachOutcome,
} from './major-open-qualifier-coach-messages';
import {
  getMajorRmrCoachMessage,
  getMajorRmrCoachOutcome,
  getMajorRmrCoachSubject,
  getMajorRmrConfig,
  MajorRmrCoachOutcome,
} from './major-rmr-coach-messages';
import {
  getMajorChallengersCoachOutcome,
  getMajorChallengersCoachOutcomeMessage,
  getMajorChallengersCoachMessage,
  getMajorChallengersCoachSubject,
  getMajorChallengersRegion,
  MajorChallengersCoachOutcome,
} from './major-challengers-coach-messages';
import {
  getMajorLegendsCoachOutcome,
  getMajorLegendsCoachSubject,
  getMajorLegendsOutcomeMessage,
  getMajorLegendsStartMessage,
  MajorLegendsCoachOutcome,
  MajorLegendsEntryPath,
} from './major-legends-coach-messages';
import {
  getMajorPlayoffsCoachMessage,
  getMajorPlayoffsCoachSubject,
  MajorPlayoffsCoachOutcome,
} from './major-playoffs-coach-messages';
import {
  EseaCashCupCoachOutcome,
  getEseaCashCupCoachMessage,
  getEseaCashCupCoachSubject,
} from './esea-cash-cup-coach-messages';
import {
  ESEA_PLAYOFF_TIER_TO_REGULAR_TIER,
  ESEA_REGULAR_TIER_TO_PLAYOFF_TIER,
  selectEseaPlayoffQualifiers,
} from './esea-playoff-qualification';
import {
  EseaOceaniaCoachOutcome,
  getEseaOceaniaCoachMessage,
  getEseaOceaniaCoachSubject,
} from './esea-oceania-coach-messages';
import {
  EseaAsiaOpenCoachOutcome,
  getEseaAsiaOpenCoachMessage,
  getEseaAsiaOpenCoachSubject,
  getEseaAsiaOpenRegularSeasonOutcome,
} from './esea-asia-open-coach-messages';
import {
  EseaAsiaAdvancedCoachOutcome,
  getEseaAsiaAdvancedCoachMessage,
  getEseaAsiaAdvancedCoachSubject,
  getEseaAsiaAdvancedRegularSeasonOutcome,
} from './esea-asia-advanced-coach-messages';
import {
  EseaEuAmericasOpenCoachOutcome,
  getEseaEuAmericasOpenCoachMessage,
  getEseaEuAmericasOpenCoachSubject,
  getEseaEuAmericasOpenRegion,
} from './esea-eu-americas-open-coach-messages';
import {
  EseaEuAmericasIntermediateCoachOutcome,
  getEseaEuAmericasIntermediateCoachMessage,
  getEseaEuAmericasIntermediateCoachSubject,
  getEseaEuAmericasIntermediateRegion,
  getEseaEuAmericasIntermediateRegularSeasonOutcome,
} from './esea-eu-americas-intermediate-coach-messages';
import {
  EseaEuAmericasAdvancedCoachOutcome,
  getEseaEuAmericasAdvancedCoachMessage,
  getEseaEuAmericasAdvancedCoachSubject,
  getEseaEuAmericasAdvancedRegion,
  getEseaEuAmericasAdvancedRegularSeasonOutcome,
} from './esea-eu-americas-advanced-coach-messages';
import {
  EseaEuAmericasMainCoachOutcome,
  getEseaEuAmericasMainCoachMessage,
  getEseaEuAmericasMainCoachSubject,
  getEseaEuAmericasMainRegion,
  getEseaEuAmericasMainRegularSeasonOutcome,
} from './esea-eu-americas-main-coach-messages';
import {
  getIemCologneQualifierCoachMessage,
  getIemCologneQualifierCoachSubject,
  IemCologneQualifierCoachOutcome,
} from './iem-cologne-qualifier-coach-messages';
import {
  getIemKrakowQualifierCoachMessage,
  getIemKrakowQualifierCoachSubject,
  IemKrakowQualifierCoachOutcome,
} from './iem-krakow-qualifier-coach-messages';
import {
  getIemCologneCoachMessage,
  getIemCologneCoachSubject,
  IemCologneCoachOutcome,
  IemCologneGroupEliminationStage,
} from './iem-cologne-coach-messages';
import {
  BlastFinalsCoachOutcome,
  BlastFinalsEliminationStage,
  getBlastFinalsCoachMessage,
  getBlastFinalsCoachSubject,
  getBlastFinalsOpeningRankFromConversation,
} from './blast-finals-coach-messages';
import {
  EslChallengerCoachOutcome,
  getEslChallengerCoachMessage,
  getEslChallengerCoachSubject,
  getEslChallengerGroupOutcome,
  getEslChallengerRegion,
} from './esl-challenger-coach-messages';
import {
  EPL_RETENTION_SLOTS,
  EslProLeagueCoachOutcome,
  getEslProLeagueCoachMessage,
  getEslProLeagueCoachSubject,
  getEslProLeagueGroupOutcome,
  getEslProLeagueOpeningRankFromConversation,
  getEslProLeagueRegion,
  getEslProLeagueRegionalRetentionRank,
} from './esl-pro-league-coach-messages';
import {
  CctGlobalFinalsCoachOutcome,
  getCctGlobalFinalsCoachMessage,
  getCctGlobalFinalsCoachSubject,
  getCctGlobalFinalsRegion,
} from './cct-global-finals-coach-messages';
import {
  getIemKrakowCoachMessage,
  getIemKrakowCoachSubject,
  IemKrakowCoachOutcome,
  IemKrakowGroupEliminationStage,
} from './iem-krakow-coach-messages';
import {
  CctSeriesCoachOutcome,
  getCctOceaniaGroupOutcome,
  getCctSeriesCoachMessage,
  getCctSeriesCoachSubject,
  getCctSeriesRegion,
  getCctSeriesSwissOutcome,
} from './cct-series-coach-messages';
import {
  filterNpcTransferCompatibleCandidates,
  getLowerLeaguePromotionCandidateScore,
  getNpcTransferCompatibilityScore,
  getNpcTransferCompatibilityScoreForIdentity,
  getNpcTransferRegionIdentity,
  getNpcTransferRecruitmentPolicy,
  getNpcTransferTeamIdentity,
  getUserOfferFitBucket,
  getUserOfferFitScore,
  isNpcTransferAffinityCountry,
  isNpcTransferCompatible,
  isNpcTransferCompatibleForIdentity,
  isNpcTransferFederationMatch,
  isNpcTransferNationalAffinityCandidate,
  sortNpcTransferCandidatesByFit,
  inferNpcTransferRecruitmentPolicy,
  serializeNpcTransferRecruitmentPolicy,
  USER_OFFER_FIT_BUCKET_WEIGHTS,
  UserOfferFitBucket,
} from './npc-transfer-identity';
import {
  getPassiveCareerLevel,
  getPassivePermanentOfferChance,
  getOfficialScoutingPlan,
  getOfficialScoutingQuality,
  getOfficialScoutingTierMultiplier,
  getOfficialScoutingCompetitionPrestige,
  resolveOfficialScoutingMarket,
  summarizeOfficialScoutingMaps,
  hasOfficialScoutingCapacity,
  OfficialScoutingEvidence,
  OfficialScoutingMapEvidence,
} from './passive-scouting';
import {
  ACADEMY_MERIT_COOLDOWN_DAYS,
  ACADEMY_MERIT_MIN_STINT_DAYS,
  ACADEMY_PROMOTION_COOLDOWN_DAYS,
  ACADEMY_PROMOTION_MAX_PER_YEAR,
  ACADEMY_PROMOTION_MIN_MAPS,
  ACADEMY_PROMOTION_MIN_STINT_DAYS,
  ACADEMY_VACANCY_MIN_RATING,
  AcademyPromotionClause,
  academyRolesMatch,
  getOppositionAdjustedAcademyRating,
  getAcademyMeritCoachMessage,
  getAcademyMeritOfferReason,
  getAcademyMeritPromotion,
  getAcademyPromotionScore,
  getAcademyRecruitmentAgeScore,
  getAcademyUserClause,
  getAcademyVacancyDecisionScore,
  isAcademyCareerEligible,
  isAcademyAgeMoveAllowed,
  isAcademyGuaranteeMet,
  shouldPromoteAcademyPlayer,
} from './academy-system';

type SimulatedTeam = {
  id: number;
  players: Array<{
    id: number;
    xp: number;
    starter: boolean;
    role?: string | null;
    careerStints: Array<{
      endedAt?: Date | string | null;
      startedAt: Date | string;
      starter: boolean;
      teamId?: number | null;
    }>;
  }>;
  careerStints?: Array<{
    endedAt?: Date | string | null;
    startedAt: Date | string;
    starter: boolean;
    teamId?: number | null;
    player: {
      id: number;
      xp: number;
      starter: boolean;
      role?: string | null;
      careerStints: Array<{
        endedAt?: Date | string | null;
        startedAt: Date | string;
        starter: boolean;
        teamId?: number | null;
      }>;
    };
  }>;
};

const IEM_QUALIFIER_SIZE: Partial<Record<Constants.FederationSlug, number>> = {
  [Constants.FederationSlug.ESPORTS_EUROPA]: 111,
  [Constants.FederationSlug.ESPORTS_AMERICAS]: 112,
  [Constants.FederationSlug.ESPORTS_ASIA]: 50,
  [Constants.FederationSlug.ESPORTS_OCE]: 36,
};

function getRegionalMajorFederation(tierSlug: string) {
  if (
    [
      Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_1,
      Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_2,
    ].includes(tierSlug as Constants.TierSlug)
  ) {
    return Constants.FederationSlug.ESPORTS_OCE;
  }
  if (
    [
      Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_1,
      Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_2,
      Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_1,
      Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_2,
      Constants.TierSlug.MAJOR_ASIA_RMR,
    ].includes(tierSlug as Constants.TierSlug)
  ) {
    return Constants.FederationSlug.ESPORTS_ASIA;
  }
  if (
    [
      Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1,
      Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_2,
      Constants.TierSlug.MAJOR_AMERICAS_RMR,
    ].includes(tierSlug as Constants.TierSlug)
  ) {
    return Constants.FederationSlug.ESPORTS_AMERICAS;
  }
  if (
    [
      Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1,
      Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_2,
      Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_3,
      Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_4,
      Constants.TierSlug.MAJOR_EUROPE_RMR_A,
      Constants.TierSlug.MAJOR_EUROPE_RMR_B,
    ].includes(tierSlug as Constants.TierSlug)
  ) {
    return Constants.FederationSlug.ESPORTS_EUROPA;
  }
  return null;
}
type SimulatedCompetitor = {
  id: number;
  result?: number | null;
  score?: number | null;
  team: SimulatedTeam;
};

const NPC_MATCHDAY_INCLUDE = {
  competitors: {
    include: {
      team: {
        include: {
          players: {
            include: {
              careerStints: {
                select: { startedAt: true, endedAt: true, starter: true, teamId: true },
              },
            },
          },
        },
      },
    },
  },
  competition: {
    select: {
      season: true,
      federationId: true,
      federation: true,
      tier: { include: { league: true } },
    },
  },
  games: {
    include: { teams: true },
    orderBy: { num: 'asc' as const },
  },
} satisfies Prisma.MatchInclude;

type NpcMatchdayRecord = Prisma.MatchGetPayload<{ include: typeof NPC_MATCHDAY_INCLUDE }>;
type MatchWriteCollector = Map<
  Parameters<typeof numericUpdateBatches>[0],
  Parameters<typeof numericUpdateBatches>[1]
>;
/**
 * Row-level writes of several independent NPC matches, gathered so the batch
 * commit sends a few multi-row statements instead of several statements per
 * match. Rows keep match order, so auto-increment ids and row order in every
 * table are exactly what the per-match statements produced.
 */
type NpcMatchBulkWrites = {
  links: Array<{ matchId: number; playerIds: number[] }>;
  games: Array<{ matchId: number; gameIds: number[] }>;
  events: Array<Prisma.MatchEventUncheckedCreateInput>;
  stats: ReturnType<typeof buildSimulatedMatchPlayerGameStats>;
};
type DeferredNpcMatchPersistence = {
  kind: 'deferred-npc-match-persistence';
  matchId: number;
  teamIds: number[];
  createTransaction: (
    collector?: MatchWriteCollector,
    bulk?: NpcMatchBulkWrites,
  ) => Prisma.PrismaPromise<unknown>[];
};

function createNpcMatchBulkWriteStatements(
  bulk: NpcMatchBulkWrites,
  client: Pick<typeof DatabaseClient.prisma, 'game' | '$executeRaw'> = DatabaseClient.prisma,
): Prisma.PrismaPromise<unknown>[] {
  const statements: Prisma.PrismaPromise<unknown>[] = [];
  statements.push(
    ...matchPlayerLinkRowBatches(bulk.links).map((statement) => client.$executeRaw(statement)),
  );
  const games = bulk.games.filter((entry) => entry.gameIds.length);
  if (games.length) {
    statements.push(
      client.game.updateMany({
        where: {
          OR: games.map((entry) => ({ id: { in: entry.gameIds }, matchId: entry.matchId })),
        },
        data: { status: Constants.MatchStatus.COMPLETED },
      }),
    );
  }
  statements.push(
    ...matchEventInsertBatches(bulk.events, 4000).map((statement) => client.$executeRaw(statement)),
  );
  statements.push(
    ...matchStatUpsertBatches(bulk.stats).map((statement) => client.$executeRaw(statement)),
  );
  return statements;
}

function isDeferredNpcMatchPersistence(value: unknown): value is DeferredNpcMatchPersistence {
  return (
    (value as DeferredNpcMatchPersistence | undefined)?.kind === 'deferred-npc-match-persistence'
  );
}

const NPC_TRANSFER_TEAM_INCLUDE = {
  ...Eagers.team.include,
  parentTeam: true,
  academyTeams: true,
  country: {
    include: {
      continent: true,
    },
  },
  players: {
    include: {
      country: {
        include: {
          continent: true,
        },
      },
    },
  },
} satisfies Prisma.TeamInclude;

type NpcTransferTeam = Prisma.TeamGetPayload<{ include: typeof NPC_TRANSFER_TEAM_INCLUDE }>;

// Teamless NPCs who have never represented a team are only eligible for a
// team when they have reached FACEIT level 10. Regens are created above this
// threshold, while ordinary unproven FACEIT players stay out of team pools.
const NPC_TEAMLESS_CANDIDATE_ELIGIBILITY: Prisma.PlayerWhereInput = {
  OR: [
    { careerStints: { some: { teamId: { not: null } } } },
    { elo: { gte: FACEIT_LEVEL_TEN_MIN_ELO } },
  ],
};

const NPC_RETIREMENT_CHECK_MIN_DAYS = 45;
const NPC_RETIREMENT_CHECK_MAX_DAYS = 75;
const CAREER_COMPLETION_TIER_SLUGS = [
  TierSlug.IEM_COLOGNE_PLAYOFFS,
  TierSlug.IEM_KRAKOW_PLAYOFFS,
  TierSlug.BLAST_FINALS,
  TierSlug.MAJOR_CHAMPIONS_STAGE,
];
const NPC_REGEN_INTAKE_OFFSETS_DAYS = [45, 105, 165, 225, 285, 345];
// Process a demand-sized intake while keeping a pathological backlog from
// monopolising one calendar tick. The old fixed four-player batch could not
// catch up with several simultaneous vacancies and overfilled tiny demands.
const NPC_REGEN_INTAKE_MAX_BATCH_SIZE = 12;
let npcUrgentRegenInProgress = false;
const REGEN_AVATAR_URL_PREFIX = 'resources://regens/';
const REGEN_NAMES_FILENAME = 'names.txt';
// Calendar simulation often handles several matchdays from the same
// competition. Reusing its already-restored tournament avoids repeatedly
// parsing and rebuilding the same large snapshot. The serialized value is
// retained as a version check so an out-of-band database update is never
// hidden by the cache.
const recordedTournamentCache = new Map<
  number,
  {
    serialized: string;
    tournament: Tournament;
  }
>();
let recordedTournamentCacheHits = 0;
let recordedTournamentCacheMisses = 0;
const REGEN_REGION_SETTINGS = {
  asia_east: {
    avatarDirectory: 'asia_east',
    namePool: 'asia_east',
    countryCodes: ['CN', 'HK', 'JP', 'KR', 'MN', 'TW'],
    elo: [2200, 3150],
    xp: [20, 50],
  },
  asia_southeast: {
    avatarDirectory: 'asia_southeast',
    namePool: 'asia_southeast',
    countryCodes: ['ID', 'MY', 'PH', 'SG'],
    elo: [2200, 3150],
    xp: [20, 50],
  },
  asia_south: {
    avatarDirectory: 'asia_south',
    namePool: 'asia_south',
    countryCodes: ['BD', 'IN', 'PK'],
    elo: [2200, 3150],
    xp: [20, 50],
  },
  asia_mena: {
    avatarDirectory: 'asia_mena',
    namePool: 'middle_east',
    countryCodes: ['IR', 'IQ', 'JO', 'LB', 'PS'],
    elo: [2200, 3150],
    xp: [20, 50],
  },
  oceania: {
    avatarDirectory: 'oceania',
    namePool: 'oce',
    countryCodes: ['AU', 'NZ'],
    elo: [2200, 3000],
    xp: [20, 40],
  },
  south_america: {
    avatarDirectory: 'southamerica',
    namePool: 'south_america',
    countryCodes: ['AR', 'BR', 'CL', 'CO', 'CU', 'HN', 'MX', 'PA', 'UY', 'VE'],
    elo: [2300, 3400],
    xp: [20, 60],
  },
  north_america: {
    // North America temporarily shares the European portrait pool until it
    // receives a dedicated set of regen images.
    avatarDirectory: 'europe',
    namePool: 'north_america',
    countryCodes: ['CA', 'US'],
    elo: [2200, 3300],
    xp: [20, 50],
  },
  cis: {
    // Kazakhstan, Uzbekistan, Kyrgyzstan and Azerbaijan are stored in the
    // Asian continent in some saves, but remain valid CIS nationalities.
    namePool: 'cis',
    countryCodes: ['RU', 'UA', 'BY', 'KZ', 'UZ', 'GE', 'AM', 'AZ', 'TM', 'TJ', 'KG', 'MD'],
    elo: [2200, 3500],
    xp: [20, 55],
  },
  europe: {
    avatarDirectory: 'europe',
    namePool: 'europe',
    countryCodes: [],
    elo: [2300, 4200],
    xp: [20, 65],
  },
} as const satisfies Record<
  string,
  {
    avatarDirectory?: string;
    namePool?: string;
    countryCodes: readonly string[];
    elo: readonly [number, number];
    xp: readonly [number, number];
  }
>;
type RegenRegion = keyof typeof REGEN_REGION_SETTINGS;
const REGEN_EXPLICIT_COUNTRY_CODES = Object.values(REGEN_REGION_SETTINGS).flatMap(
  (region) => region.countryCodes,
);
const REGEN_COUNTRY_FILTER: Prisma.CountryWhereInput = {
  OR: [
    { code: { in: REGEN_EXPLICIT_COUNTRY_CODES } },
    // "eu" is the game's synthetic mixed-region nationality, not a country.
    { AND: [{ continent: { code: 'EU' } }, { code: { not: 'eu' } }] },
  ],
};
const REGEN_RIFLE_PERSONALITIES = [
  Constants.PersonalityTemplate.LURK,
  Constants.PersonalityTemplate.ALURK,
  Constants.PersonalityTemplate.PLURK,
  Constants.PersonalityTemplate.ARIFLE,
  Constants.PersonalityTemplate.RIFLE,
  Constants.PersonalityTemplate.PRIFLE,
  Constants.PersonalityTemplate.ENTRY,
];
const REGEN_SNIPER_PERSONALITIES = [
  Constants.PersonalityTemplate.ASNIPER,
  Constants.PersonalityTemplate.SNIPER,
  Constants.PersonalityTemplate.PSNIPER,
];
type RegenAvatar = {
  region: RegenRegion;
  url: string;
};
let regenAvatarPool: RegenAvatar[] | null = null;
let regenNamePools: Map<string, string[]> | null = null;

function getRegenRegionForCountry(country: { code: string; continent: { code: string } }) {
  const countryCode = country.code.toUpperCase();
  const explicitRegion = (Object.keys(REGEN_REGION_SETTINGS) as RegenRegion[]).find((region) => {
    const countryCodes: readonly string[] = REGEN_REGION_SETTINGS[region].countryCodes;
    return countryCodes.includes(countryCode);
  });

  return explicitRegion || (country.continent.code.toUpperCase() === 'EU' ? 'europe' : null);
}
type SimulatedMatch = {
  id: number;
  date: Date;
  competitors: Array<SimulatedCompetitor | null>;
  games: Array<SimulatedGame>;
};
type SimulatedGame = {
  id: number;
  map?: string | null;
  num: number;
  teams: Array<{
    id: number;
    score?: number | null;
    teamId?: number | null;
  }>;
};

type SimulatedMapInput = {
  game: SimulatedGame;
  score: Simulator.MapScore;
};

type SimulatedParticipant = SimulatedTeam['players'][number] & {
  performanceWeight: number;
};

type SimulatedMatchPlayerGameStat = {
  playerId: number;
  matchId: number;
  gameKey: number;
  kills: number;
  assists: number;
  deaths: number;
};

const simulatedMatchCompetitorsSelect = {
  id: true,
  result: true,
  score: true,
  seed: true,
  team: {
    select: {
      id: true,
      players: {
        select: {
          id: true,
          xp: true,
          starter: true,
          role: true,
          careerStints: {
            select: {
              endedAt: true,
              startedAt: true,
              starter: true,
              teamId: true,
            },
          },
        },
      },
      careerStints: {
        select: {
          endedAt: true,
          startedAt: true,
          starter: true,
          teamId: true,
          player: {
            select: {
              id: true,
              xp: true,
              starter: true,
              role: true,
              careerStints: {
                select: {
                  endedAt: true,
                  startedAt: true,
                  starter: true,
                  teamId: true,
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.MatchToTeamSelect;

const simulatedMatchGamesSelect = {
  id: true,
  num: true,
  teams: {
    select: {
      id: true,
      score: true,
      teamId: true,
    },
  },
} satisfies Prisma.GameSelect;

const SIMULATED_WEAPONS = [
  'ak47',
  'm4a1',
  'm4a1_silencer',
  'galilar',
  'famas',
  'mp9',
  'mac10',
  'usp_silencer',
  'glock',
];
const SIMULATED_BACKFILL_MATCH_BATCH_SIZE = 25;

function isDateWithinCareerStint(
  date: Date,
  stint: { endedAt?: Date | string | null; startedAt: Date | string; teamId?: number | null },
  teamId: number,
) {
  const start = new Date(stint.startedAt);
  start.setHours(0, 0, 0, 0);
  const end = stint.endedAt ? new Date(stint.endedAt) : null;
  end?.setHours(23, 59, 59, 999);

  return stint.teamId === teamId && start <= date && (!end || end >= date);
}

function getSimulatedLineup(team: SimulatedTeam, matchDate: Date): Array<SimulatedParticipant> {
  const appendUniquePlayers = <T extends { id: number }>(target: T[], candidates: T[]) => {
    const seen = new Set(target.map((player) => player.id));

    for (const player of candidates) {
      if (seen.has(player.id)) continue;
      target.push(player);
      seen.add(player.id);

      if (target.length >= Constants.Application.SQUAD_MIN_LENGTH) {
        break;
      }
    }

    return target;
  };
  const teamStintPlayers = (team.careerStints ?? [])
    .filter((stint) => isDateWithinCareerStint(matchDate, stint, team.id))
    .sort((a, b) => {
      if (Number(b.starter) !== Number(a.starter)) {
        return Number(b.starter) - Number(a.starter);
      }

      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
    });
  const historicalByPlayer = new Map<number, (typeof teamStintPlayers)[number]>();

  teamStintPlayers.forEach((stint) => {
    if (!historicalByPlayer.has(stint.player.id)) {
      historicalByPlayer.set(stint.player.id, stint);
    }
  });

  const teamHistoricalLineup = Array.from(historicalByPlayer.values())
    .sort((a, b) => {
      if (Number(b.starter) !== Number(a.starter)) {
        return Number(b.starter) - Number(a.starter);
      }

      return (b.player.xp ?? 0) - (a.player.xp ?? 0);
    })
    .map((stint) => ({
      ...stint.player,
      starter: stint.starter,
    }));
  const playerHistoricalLineup = team.players
    .map((player) => ({
      player,
      stint: player.careerStints
        ?.filter((stint) => isDateWithinCareerStint(matchDate, stint, team.id))
        .sort((a, b) => Number(b.starter) - Number(a.starter))[0],
    }))
    .filter((entry): entry is typeof entry & { stint: NonNullable<typeof entry.stint> } =>
      Boolean(entry.stint),
    )
    .sort((a, b) => {
      if (Number(b.stint.starter) !== Number(a.stint.starter)) {
        return Number(b.stint.starter) - Number(a.stint.starter);
      }

      return (b.player.xp ?? 0) - (a.player.xp ?? 0);
    })
    .map((entry) => ({
      ...entry.player,
      starter: entry.stint.starter,
    }));
  const nearbyHistoricalLineup = (team.careerStints ?? [])
    .filter((stint) => stint.teamId === team.id && new Date(stint.startedAt) <= matchDate)
    .sort((a, b) => {
      if (Number(b.starter) !== Number(a.starter)) {
        return Number(b.starter) - Number(a.starter);
      }

      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
    })
    .reduce<Array<(typeof teamHistoricalLineup)[number]>>((acc, stint) => {
      if (acc.some((player) => player.id === stint.player.id)) {
        return acc;
      }

      acc.push({
        ...stint.player,
        starter: stint.starter,
      });
      return acc;
    }, []);
  const lineup = appendUniquePlayers(
    appendUniquePlayers(
      appendUniquePlayers([...teamHistoricalLineup], playerHistoricalLineup),
      nearbyHistoricalLineup,
    ),
    team.players,
  );
  const sortedPlayers = lineup.sort((a, b) => {
    if (Number(b.starter) !== Number(a.starter)) {
      return Number(b.starter) - Number(a.starter);
    }

    return (b.xp ?? 0) - (a.xp ?? 0);
  });

  return sortedPlayers.slice(0, Constants.Application.SQUAD_MIN_LENGTH).map((player) => {
    const roleBoost = player.role === Constants.PlayerRole.SNIPER ? 1.08 : 1;
    return {
      ...player,
      performanceWeight: Math.max(1, 25 + (player.xp ?? 0) * 1.8) * roleBoost,
    };
  });
}

function rollWeighted<T extends { performanceWeight: number }>(items: Array<T>) {
  const total = items.reduce((sum, item) => sum + item.performanceWeight, 0);
  let roll = random(0, Math.max(1, Math.round(total * 1000))) / 1000;

  for (const item of items) {
    roll -= item.performanceWeight;
    if (roll <= 0) {
      return item;
    }
  }

  return items[items.length - 1];
}

function getRoundWinnerIds(homeId: number, awayId: number, homeScore: number, awayScore: number) {
  const winnerId = homeScore > awayScore ? homeId : awayId;
  const loserId = winnerId === homeId ? awayId : homeId;
  const winnerScore = Math.max(homeScore, awayScore);
  const loserScore = Math.min(homeScore, awayScore);

  // Regulation maps must end on the winning team's thirteenth round. Keeping
  // that round last prevents shuffled event data from showing a map continue
  // after one team has already won.
  if (winnerScore === 13) {
    return shuffle([
      ...Array(winnerScore - 1).fill(winnerId),
      ...Array(loserScore).fill(loserId),
    ]).concat(winnerId);
  }

  // CS2 overtime is MR3: regulation reaches 12-12, tied OT periods add 3-3,
  // and the deciding period ends when the winner takes four rounds.
  if (winnerScore >= 16 && (winnerScore - 16) % 3 === 0) {
    const tiedOvertimePeriods = (winnerScore - 16) / 3;
    const regulation = shuffle([...Array(12).fill(homeId), ...Array(12).fill(awayId)]);
    const tiedPeriods = Array.from({ length: tiedOvertimePeriods }).flatMap(() =>
      shuffle([...Array(3).fill(homeId), ...Array(3).fill(awayId)]),
    );
    const decidingLoserRounds = Math.max(0, loserScore - (12 + tiedOvertimePeriods * 3));
    const decidingPeriod = shuffle([
      ...Array(3).fill(winnerId),
      ...Array(decidingLoserRounds).fill(loserId),
    ]).concat(winnerId);

    return [...regulation, ...tiedPeriods, ...decidingPeriod];
  }

  const winners = [...Array(homeScore).fill(homeId), ...Array(awayScore).fill(awayId)];

  return shuffle(winners);
}

function getRoundDeaths(isRoundWinner: boolean, lineupLength: number) {
  if (lineupLength <= 0) {
    return 0;
  }

  if (isRoundWinner) {
    const deaths = Chance.roll({
      0: 24,
      1: 28,
      2: 24,
      3: 16,
      4: 8,
    });

    return Math.min(Number(deaths), Math.max(0, lineupLength - 1));
  }

  if (random(0, 100) < 74) {
    return lineupLength;
  }

  return random(Math.max(1, lineupLength - 3), Math.max(1, lineupLength - 1));
}

function buildSimulatedMatchEvents({
  away,
  home,
  maps,
  matchDate,
  matchId,
  requiredPlayer,
  requiredTeamId,
  forcedPlayerStats,
}: {
  away: SimulatedCompetitor;
  home: SimulatedCompetitor;
  maps: Array<SimulatedMapInput>;
  matchDate: Date;
  matchId: number;
  requiredPlayer?: SimulatedTeam['players'][number] | null;
  requiredTeamId?: number | null;
  forcedPlayerStats?: { playerId: number; kills: number; deaths: number; assists: number };
}) {
  const lineups = {
    [home.team.id]: getSimulatedLineup(home.team, matchDate),
    [away.team.id]: getSimulatedLineup(away.team, matchDate),
  };
  if (requiredPlayer && requiredTeamId != null) {
    const requiredTeam = [home.team, away.team].find((team) => team.id === requiredTeamId);
    const lineup = requiredTeam ? lineups[requiredTeam.id] : undefined;

    if (lineup && !lineup.some((player) => player.id === requiredPlayer.id)) {
      const roleBoost = requiredPlayer.role === Constants.PlayerRole.SNIPER ? 1.08 : 1;
      const participant = {
        ...requiredPlayer,
        performanceWeight: Math.max(1, 25 + (requiredPlayer.xp ?? 0) * 1.8) * roleBoost,
      };

      if (lineup.length >= Constants.Application.SQUAD_MIN_LENGTH) {
        lineup[lineup.length - 1] = participant;
      } else {
        lineup.push(participant);
      }
    }
  }
  const events: Array<Prisma.MatchEventUncheckedCreateInput> = [];

  if (!lineups[home.team.id].length || !lineups[away.team.id].length) {
    return { events, playerIds: [] };
  }

  for (const map of maps) {
    const homeScore = map.score[home.team.id] ?? 0;
    const awayScore = map.score[away.team.id] ?? 0;
    const roundWinnerIds = getRoundWinnerIds(home.id, away.id, homeScore, awayScore);
    const mapStart = new Date(matchDate.getTime() + map.game.num * 2 * 60 * 60 * 1000);

    roundWinnerIds.forEach((winnerId, roundIdx) => {
      events.push({
        half: Math.floor(roundIdx / 12),
        matchId,
        gameId: map.game.id,
        payload: JSON.stringify({
          type: 'simulated_round',
          score: map.score,
        }),
        result: winnerId === home.id ? 'SFUI_Notice_CT_Win' : 'SFUI_Notice_Terrorists_Win',
        timestamp: new Date(mapStart.getTime() + roundIdx * 90 * 1000),
        winnerId,
      });
    });

    roundWinnerIds.forEach((winnerId, roundIdx) => {
      const winnerTeamId = winnerId === home.id ? home.team.id : away.team.id;
      const loserTeamId = winnerTeamId === home.team.id ? away.team.id : home.team.id;
      const roundTeams = [
        {
          attackers: lineups[winnerTeamId].map((player) => ({
            ...player,
            performanceWeight: player.performanceWeight * 1.08,
          })),
          victims: shuffle(lineups[loserTeamId]).slice(
            0,
            getRoundDeaths(false, lineups[loserTeamId].length),
          ),
        },
        {
          attackers: lineups[loserTeamId].map((player) => ({
            ...player,
            performanceWeight: player.performanceWeight * 0.96,
          })),
          victims: shuffle(lineups[winnerTeamId]).slice(
            0,
            getRoundDeaths(true, lineups[winnerTeamId].length),
          ),
        },
      ];

      let killIdx = 0;

      for (const pair of roundTeams) {
        for (const victim of pair.victims) {
          const attacker = rollWeighted(pair.attackers);
          const timestamp = new Date(
            mapStart.getTime() + roundIdx * 90 * 1000 + (killIdx + 1) * 9000,
          );
          const weapon =
            attacker.role === Constants.PlayerRole.SNIPER && random(0, 100) < 55
              ? 'awp'
              : (sample(SIMULATED_WEAPONS) ?? 'ak47');
          const headshot = weapon === 'awp' ? random(0, 100) < 18 : random(0, 100) < 43;

          events.push({
            attackerId: attacker.id,
            half: Math.floor(roundIdx / 12),
            headshot,
            matchId,
            gameId: map.game.id,
            payload: JSON.stringify({
              type: 'playerkilled',
              simulated: true,
            }),
            timestamp,
            victimId: victim.id,
            weapon,
          });

          if (random(0, 100) < 27) {
            const assistPool = pair.attackers.filter((player) => player.id !== attacker.id);
            const assist = assistPool.length ? rollWeighted(assistPool) : null;

            if (assist) {
              events.push({
                assistId: assist.id,
                half: Math.floor(roundIdx / 12),
                matchId,
                gameId: map.game.id,
                payload: JSON.stringify({
                  type: 'playerassisted',
                  simulated: true,
                }),
                timestamp: new Date(timestamp.getTime() + 1000),
                victimId: victim.id,
              });
            }
          }

          killIdx += 1;
        }
      }
    });
  }

  // Historical matches may belong to a previous team after a career move.
  // Only inject the user's forced statistics when that team is in this match.
  if (forcedPlayerStats && requiredTeamId != null && lineups[requiredTeamId]) {
    const opponentTeamId = requiredTeamId === home.team.id ? away.team.id : home.team.id;
    const opponentLineup = lineups[opponentTeamId];
    const teammateLineup = lineups[requiredTeamId].filter(
      (player) => player.id !== forcedPlayerStats.playerId,
    );
    const involvesForcedPlayer = (event: Prisma.MatchEventUncheckedCreateInput) =>
      event.attackerId === forcedPlayerStats.playerId ||
      event.assistId === forcedPlayerStats.playerId ||
      event.victimId === forcedPlayerStats.playerId;
    const retainedEvents = events.filter((event) => !involvesForcedPlayer(event));

    maps.forEach((map, mapIndex) => {
      const mapStart = new Date(matchDate.getTime() + (mapIndex + 1) * 2 * 60 * 60 * 1000);
      for (let index = 0; index < forcedPlayerStats.kills; index += 1) {
        retainedEvents.push({
          attackerId: forcedPlayerStats.playerId,
          gameId: map.game.id,
          half: Math.floor(index / 12),
          headshot: index % 3 === 0,
          matchId,
          payload: JSON.stringify({ type: 'playerkilled', simulated: true, forced: true }),
          timestamp: new Date(mapStart.getTime() + (index + 1) * 1000),
          victimId: opponentLineup[index % opponentLineup.length]?.id,
          weapon: 'ak47',
        });
      }
      for (let index = 0; index < forcedPlayerStats.deaths; index += 1) {
        retainedEvents.push({
          attackerId: opponentLineup[index % opponentLineup.length]?.id,
          gameId: map.game.id,
          half: Math.floor(index / 12),
          headshot: index % 4 === 0,
          matchId,
          payload: JSON.stringify({ type: 'playerkilled', simulated: true, forced: true }),
          timestamp: new Date(mapStart.getTime() + (forcedPlayerStats.kills + index + 1) * 1000),
          victimId: forcedPlayerStats.playerId,
          weapon: 'ak47',
        });
      }
      for (let index = 0; index < forcedPlayerStats.assists; index += 1) {
        retainedEvents.push({
          assistId: forcedPlayerStats.playerId,
          attackerId: teammateLineup[index % teammateLineup.length]?.id,
          gameId: map.game.id,
          half: Math.floor(index / 12),
          matchId,
          payload: JSON.stringify({ type: 'playerassisted', simulated: true, forced: true }),
          timestamp: new Date(
            mapStart.getTime() +
              (forcedPlayerStats.kills + forcedPlayerStats.deaths + index + 1) * 1000,
          ),
          victimId: opponentLineup[(index + forcedPlayerStats.kills) % opponentLineup.length]?.id,
        });
      }
    });

    events.length = 0;
    events.push(...retainedEvents);
  }

  return {
    events,
    playerIds: Array.from(
      new Set([...lineups[home.team.id], ...lineups[away.team.id]].map((player) => player.id)),
    ),
  };
}

/**
 * Persisting the event stream is necessary for detailed match views. Keep the
 * aggregate table in sync here as well so the calendar never has to rescan all
 * completed matches to derive player statistics later.
 */
function buildSimulatedMatchPlayerGameStats(events: Array<Prisma.MatchEventUncheckedCreateInput>) {
  const statsByPlayerGame = new Map<string, SimulatedMatchPlayerGameStat>();

  const apply = (
    playerId: number | null | undefined,
    event: Prisma.MatchEventUncheckedCreateInput,
    field: 'kills' | 'assists' | 'deaths',
  ) => {
    if (playerId == null) return;

    const gameKey = event.gameId ?? -event.matchId;
    const key = `${playerId}:${event.matchId}:${gameKey}`;
    const stat = statsByPlayerGame.get(key) || {
      playerId,
      matchId: event.matchId,
      gameKey,
      kills: 0,
      assists: 0,
      deaths: 0,
    };
    stat[field] += 1;
    statsByPlayerGame.set(key, stat);
  };

  for (const event of events) {
    apply(event.attackerId, event, 'kills');
    apply(event.assistId, event, 'assists');
    // Assist events share the victim with their kill event, but do not
    // represent an additional death. This deliberately mirrors the legacy SQL
    // backfill calculation.
    if (event.assistId == null) {
      apply(event.victimId, event, 'deaths');
    }
  }

  return Array.from(statsByPlayerGame.values());
}

/**
 * Prisma 5.1 does not expose createMany for this SQLite model. Insert a safe,
 * parameterized batch instead of issuing one SQL statement for every round,
 * kill, and assist event.
 */
function createSimulatedMatchEventBatches(
  events: Array<Prisma.MatchEventUncheckedCreateInput>,
  client: Pick<Prisma.TransactionClient, '$executeRaw'> = DatabaseClient.prisma,
) {
  return matchEventInsertBatches(events).map((statement) => client.$executeRaw(statement));
}

function createSimulatedMatchPlayerGameStatUpserts(
  events: Array<Prisma.MatchEventUncheckedCreateInput>,
  client: Pick<Prisma.TransactionClient, '$executeRaw'> = DatabaseClient.prisma,
) {
  return matchStatUpsertBatches(buildSimulatedMatchPlayerGameStats(events)).map((statement) =>
    client.$executeRaw(statement),
  );
}

function getLegacyBackfillMapScores(
  home: SimulatedCompetitor,
  away: SimulatedCompetitor,
  games: Array<SimulatedGame>,
  activeMapNames: Array<string>,
) {
  const uniqueExistingMaps = Array.from(new Set(games.map((game) => game.map).filter(Boolean)));
  const seriesMapNames =
    games.length > 1 && uniqueExistingMaps.length < games.length
      ? shuffle(activeMapNames.length ? activeMapNames : uniqueExistingMaps).slice(0, games.length)
      : games.map((game) => game.map);

  if (games.length === 1) {
    const hasStoredScore = home.score != null && away.score != null;
    const fallbackWinnerId =
      home.result === Constants.MatchResult.WIN ? home.team.id : away.team.id;
    const fallbackLoserRounds = random(0, 11);
    const score = {
      [home.team.id]: hasStoredScore
        ? home.score
        : fallbackWinnerId === home.team.id
          ? 13
          : fallbackLoserRounds,
      [away.team.id]: hasStoredScore
        ? away.score
        : fallbackWinnerId === away.team.id
          ? 13
          : fallbackLoserRounds,
    };

    return [{ game: games[0], map: seriesMapNames[0] || games[0].map || 'de_dust2', score }];
  }

  const mapWinnerIds = getValidSeriesMapWinnerIds(home, away, games.length);

  return mapWinnerIds.map((winnerId, index) => {
    const loserRounds = random(0, 11);

    return {
      game: games[index],
      map: seriesMapNames[index] || games[index].map || 'de_dust2',
      score: {
        [home.team.id]: winnerId === home.team.id ? 13 : loserRounds,
        [away.team.id]: winnerId === away.team.id ? 13 : loserRounds,
      },
    };
  });
}

function getValidSeriesMapWinnerIds(
  home: SimulatedCompetitor,
  away: SimulatedCompetitor,
  maxMaps: number,
) {
  const homeMapWins = home.score ?? (home.result === Constants.MatchResult.WIN ? 1 : 0);
  const awayMapWins = away.score ?? (away.result === Constants.MatchResult.WIN ? 1 : 0);
  const playedMapCount = Math.max(1, Math.min(maxMaps, homeMapWins + awayMapWins));
  const seriesWinnerId =
    homeMapWins === awayMapWins
      ? home.result === Constants.MatchResult.WIN
        ? home.team.id
        : away.team.id
      : homeMapWins > awayMapWins
        ? home.team.id
        : away.team.id;
  const finalMapWinnerId =
    playedMapCount > 1
      ? seriesWinnerId
      : home.result === Constants.MatchResult.WIN
        ? home.team.id
        : away.team.id;
  const remainingHomeWins = Math.max(0, homeMapWins - (finalMapWinnerId === home.team.id ? 1 : 0));
  const remainingAwayWins = Math.max(0, awayMapWins - (finalMapWinnerId === away.team.id ? 1 : 0));
  const priorMapWinnerIds = shuffle([
    ...Array(remainingHomeWins).fill(home.team.id),
    ...Array(remainingAwayWins).fill(away.team.id),
  ]).slice(0, Math.max(0, playedMapCount - 1));

  return [...priorMapWinnerIds, finalMapWinnerId];
}

function getStoredLegacyBackfillMapScores(
  home: SimulatedCompetitor,
  away: SimulatedCompetitor,
  games: Array<SimulatedGame>,
  activeMapNames: Array<string>,
) {
  const storedMaps = games
    .map((game) => {
      const homeTeam = game.teams.find((team) => team.teamId === home.team.id);
      const awayTeam = game.teams.find((team) => team.teamId === away.team.id);

      if (!homeTeam || !awayTeam || homeTeam.score == null || awayTeam.score == null) {
        return null;
      }

      return {
        game,
        score: {
          [home.team.id]: homeTeam.score,
          [away.team.id]: awayTeam.score,
        } as Simulator.MapScore,
      };
    })
    .filter(Boolean);

  if (storedMaps.length) {
    return storedMaps;
  }

  return getLegacyBackfillMapScores(home, away, games, activeMapNames).filter((map) => !!map.game);
}

function getExpectedSimulatedPlayerIds(
  home: SimulatedCompetitor,
  away: SimulatedCompetitor,
  matchDate: Date,
) {
  return Array.from(
    new Set([
      ...getSimulatedLineup(home.team, matchDate).map((player) => player.id),
      ...getSimulatedLineup(away.team, matchDate).map((player) => player.id),
    ]),
  ).sort((a, b) => a - b);
}

function areSameNumberSet(a: Array<number>, b: Array<number>) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function getSimulatedBackfillBatchWhere(
  where: Prisma.MatchWhereInput,
  after?: { date: Date; id: number },
): Prisma.MatchWhereInput {
  if (!after) {
    return where;
  }

  return {
    AND: [
      where,
      {
        OR: [
          {
            date: {
              gt: after.date,
            },
          },
          {
            date: after.date,
            id: {
              gt: after.id,
            },
          },
        ],
      },
    ],
  };
}

export async function legacyBackfillNpcMatchStats(
  onProgress?: (progress: { completed: number; total: number; percent: number }) => void,
) {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile || profile.simulateNpcMatchStats) {
    return { completed: 0, total: 0 };
  }

  const configuredGame = Util.loadSettings(profile.settings).general.game;
  const activeMapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: configuredGame,
      },
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: {
      gameMap: true,
    },
  });
  const activeMapNames = activeMapPool.map((poolEntry) => poolEntry.gameMap.name);
  const where: Prisma.MatchWhereInput = {
    status: Constants.MatchStatus.COMPLETED,
    competitionId: { not: null },
    events: { none: {} },
  };
  const total = await DatabaseClient.prisma.match.count({ where });
  let completed = 0;
  let after: { date: Date; id: number } | undefined;

  onProgress?.({ completed, total, percent: total ? 0 : 100 });

  while (true) {
    const matches = await DatabaseClient.prisma.match.findMany({
      where: getSimulatedBackfillBatchWhere(where, after),
      select: {
        id: true,
        date: true,
        competitors: {
          select: simulatedMatchCompetitorsSelect,
          orderBy: {
            seed: 'asc',
          },
        },
        games: {
          select: simulatedMatchGamesSelect,
          orderBy: {
            num: 'asc',
          },
        },
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: SIMULATED_BACKFILL_MATCH_BATCH_SIZE,
    });

    if (!matches.length) {
      break;
    }

    for (const match of matches as Array<SimulatedMatch>) {
      after = { date: match.date, id: match.id };
      const [home, away] = match.competitors;

      if (!home?.team || !away?.team || !match.games.length) {
        completed += 1;
        onProgress?.({ completed, total, percent: total ? (completed / total) * 100 : 100 });
        continue;
      }

      const maps = getLegacyBackfillMapScores(home, away, match.games, activeMapNames).filter(
        (map) => !!map.game,
      );
      const simulatedStats = buildSimulatedMatchEvents({
        away,
        home,
        maps,
        matchDate: match.date,
        matchId: match.id,
      });
      const transaction: Prisma.PrismaPromise<unknown>[] = [
        DatabaseClient.prisma.match.update({
          where: { id: match.id },
          data: {
            players: simulatedStats.playerIds.length
              ? {
                  connect: simulatedStats.playerIds.map((id) => ({ id })),
                }
              : undefined,
            games: {
              update: maps.map(({ game, map, score }) => ({
                where: { id: game.id },
                data: {
                  map,
                  status: Constants.MatchStatus.COMPLETED,
                  teams: {
                    update: game.teams.map((team) => ({
                      where: { id: team.id },
                      data: {
                        score: score[team.teamId ?? 0],
                        result: Simulator.getMatchResult(team.teamId ?? 0, score),
                      },
                    })),
                  },
                },
              })),
            },
          },
        }),
      ];

      if (simulatedStats.events.length) {
        transaction.push(
          ...createSimulatedMatchEventBatches(simulatedStats.events),
          ...createSimulatedMatchPlayerGameStatUpserts(simulatedStats.events),
        );
      }

      await DatabaseClient.prisma.$transaction(transaction);

      completed += 1;
      onProgress?.({ completed, total, percent: total ? (completed / total) * 100 : 100 });
    }
  }

  await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: {
      simulateNpcMatchStats: true,
    },
  });

  return { completed, total };
}

export async function repairMissingLegacyBackfillNpcMatchStats() {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile?.simulateNpcMatchStats) {
    return { repaired: 0 };
  }

  const configuredGame = Util.loadSettings(profile.settings).general.game;
  const activeMapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: configuredGame,
      },
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: {
      gameMap: true,
    },
  });
  const activeMapNames = activeMapPool.map((poolEntry) => poolEntry.gameMap.name);
  const where: Prisma.MatchWhereInput = {
    status: Constants.MatchStatus.COMPLETED,
    competitionId: { not: null },
    events: { none: {} },
  };
  let repaired = 0;
  let after: { date: Date; id: number } | undefined;

  while (true) {
    const matches = await DatabaseClient.prisma.match.findMany({
      where: getSimulatedBackfillBatchWhere(where, after),
      select: {
        id: true,
        date: true,
        competitors: {
          select: simulatedMatchCompetitorsSelect,
          orderBy: {
            seed: 'asc',
          },
        },
        games: {
          select: simulatedMatchGamesSelect,
          orderBy: {
            num: 'asc',
          },
        },
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: SIMULATED_BACKFILL_MATCH_BATCH_SIZE,
    });

    if (!matches.length) {
      break;
    }

    for (const match of matches as Array<SimulatedMatch>) {
      after = { date: match.date, id: match.id };
      const [home, away] = match.competitors;

      if (!home?.team || !away?.team || !match.games.length) {
        continue;
      }

      const maps = getLegacyBackfillMapScores(home, away, match.games, activeMapNames).filter(
        (map) => !!map.game,
      );
      const simulatedStats = buildSimulatedMatchEvents({
        away,
        home,
        maps,
        matchDate: match.date,
        matchId: match.id,
      });
      const transaction: Prisma.PrismaPromise<unknown>[] = [
        DatabaseClient.prisma.match.update({
          where: { id: match.id },
          data: {
            players: simulatedStats.playerIds.length
              ? {
                  connect: simulatedStats.playerIds.map((id) => ({ id })),
                }
              : undefined,
            games: {
              update: maps.map(({ game, map, score }) => ({
                where: { id: game.id },
                data: {
                  map,
                  status: Constants.MatchStatus.COMPLETED,
                  teams: {
                    update: game.teams.map((team) => ({
                      where: { id: team.id },
                      data: {
                        score: score[team.teamId ?? 0],
                        result: Simulator.getMatchResult(team.teamId ?? 0, score),
                      },
                    })),
                  },
                },
              })),
            },
          },
        }),
      ];

      if (simulatedStats.events.length) {
        transaction.push(
          ...createSimulatedMatchEventBatches(simulatedStats.events),
          ...createSimulatedMatchPlayerGameStatUpserts(simulatedStats.events),
        );
      }

      await DatabaseClient.prisma.$transaction(transaction);
      repaired += 1;
    }
  }

  return { repaired };
}

export async function repairLegacyBackfillSeriesMaps() {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile?.simulateNpcMatchStats) {
    return { repaired: 0 };
  }

  const configuredGame = Util.loadSettings(profile.settings).general.game;
  const activeMapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: configuredGame,
      },
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: {
      gameMap: true,
    },
  });
  const activeMapNames = activeMapPool.map((poolEntry) => poolEntry.gameMap.name);

  if (!activeMapNames.length) {
    return { repaired: 0 };
  }

  const matches = await DatabaseClient.prisma.match.findMany({
    where: {
      status: Constants.MatchStatus.COMPLETED,
      competitionId: { not: null },
      events: { some: {} },
      games: {
        some: {},
      },
    },
    select: {
      games: {
        select: {
          id: true,
          num: true,
        },
        orderBy: {
          num: 'asc',
        },
      },
    },
  });
  const tx: Prisma.PrismaPromise<unknown>[] = [];

  matches.forEach((match) => {
    if (match.games.length <= 1) {
      return;
    }

    const seriesMapNames = shuffle(activeMapNames).slice(0, match.games.length);

    match.games.forEach((game, index) => {
      tx.push(
        DatabaseClient.prisma.game.update({
          where: { id: game.id },
          data: {
            map:
              seriesMapNames[index] || activeMapNames[index % activeMapNames.length] || 'de_dust2',
          },
        }),
      );
    });
  });

  if (!tx.length) {
    return { repaired: 0 };
  }

  await DatabaseClient.prisma.$transaction(tx);

  return { repaired: tx.length };
}

export async function repairLegacyBackfillSimulatedLineups() {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile?.simulateNpcMatchStats) {
    return { repaired: 0 };
  }

  const configuredGame = Util.loadSettings(profile.settings).general.game;
  const activeMapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: configuredGame,
      },
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: {
      gameMap: true,
    },
  });
  const activeMapNames = activeMapPool.map((poolEntry) => poolEntry.gameMap.name);
  const where: Prisma.MatchWhereInput = {
    status: Constants.MatchStatus.COMPLETED,
    competitionId: { not: null },
    events: {
      some: {
        payload: {
          contains: 'simulated',
        },
      },
    },
  };
  let repaired = 0;
  let after: { date: Date; id: number } | undefined;

  while (true) {
    const matches = await DatabaseClient.prisma.match.findMany({
      where: getSimulatedBackfillBatchWhere(where, after),
      select: {
        id: true,
        date: true,
        competitors: {
          select: simulatedMatchCompetitorsSelect,
          orderBy: {
            seed: 'asc',
          },
        },
        games: {
          select: simulatedMatchGamesSelect,
          orderBy: {
            num: 'asc',
          },
        },
        players: {
          select: {
            id: true,
          },
        },
      },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: SIMULATED_BACKFILL_MATCH_BATCH_SIZE,
    });

    if (!matches.length) {
      break;
    }

    for (const match of matches as Array<SimulatedMatch & { players: Array<{ id: number }> }>) {
      after = { date: match.date, id: match.id };
      const [home, away] = match.competitors;

      if (!home?.team || !away?.team || !match.games.length) {
        continue;
      }

      const currentPlayerIds = match.players.map((player) => player.id).sort((a, b) => a - b);
      const expectedPlayerIds = getExpectedSimulatedPlayerIds(home, away, match.date);

      if (!expectedPlayerIds.length || areSameNumberSet(currentPlayerIds, expectedPlayerIds)) {
        continue;
      }

      const maps = getStoredLegacyBackfillMapScores(home, away, match.games, activeMapNames);
      const simulatedStats = buildSimulatedMatchEvents({
        away,
        home,
        maps,
        matchDate: match.date,
        matchId: match.id,
      });

      await DatabaseClient.prisma.$transaction([
        DatabaseClient.prisma.matchEvent.deleteMany({
          where: {
            matchId: match.id,
          },
        }),
        DatabaseClient.prisma.matchPlayerGameStat.deleteMany({
          where: {
            matchId: match.id,
          },
        }),
        DatabaseClient.prisma.match.update({
          where: { id: match.id },
          data: {
            players: {
              set: simulatedStats.playerIds.map((id) => ({ id })),
            },
          },
        }),
        ...createSimulatedMatchEventBatches(simulatedStats.events),
        ...createSimulatedMatchPlayerGameStatUpserts(simulatedStats.events),
      ]);
      // Summary rows were deleted above; the next stats backfill must rescan.
      invalidateMatchPlayerGameStatBackfill();

      repaired += 1;
    }
  }

  return { repaired };
}

/**
 * Bumps the current season number by one.
 *
 * @function
 */
export async function bumpSeasonNumber() {
  const profile = await DatabaseClient.prisma.profile.findFirst();
  return DatabaseClient.prisma.profile.update({
    where: {
      id: profile.id,
    },
    data: {
      season: {
        increment: 1,
      },
    },
  });
}

/**
 * Rotates one active map with one reserve map for the configured game.
 *
 * @function
 */
export async function rotateMapPoolForNewSeason() {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile || (profile.season ?? 0) <= 1) {
    Engine.Runtime.Instance.log.info(
      'Season start: skipping map pool rotation for initial season (season=%d).',
      profile?.season ?? 0,
    );
    return Promise.resolve();
  }

  const gameVersionSlug = Util.loadSettings(profile.settings).general.game;
  const mapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: gameVersionSlug,
      },
    },
    include: {
      gameMap: true,
    },
  });

  const activeMaps = mapPool.filter((poolEntry) => poolEntry.position != null);
  const reserveMaps = mapPool.filter((poolEntry) => poolEntry.position == null);

  const demotedMap = sample(activeMaps);
  const promotedMap = sample(reserveMaps);

  if (!demotedMap || !promotedMap) {
    Engine.Runtime.Instance.log.warn(
      'Skipping map pool rotation for %s. Active maps: %d, reserve maps: %d.',
      gameVersionSlug,
      activeMaps.length,
      reserveMaps.length,
    );
    return Promise.resolve();
  }

  await DatabaseClient.prisma.$transaction([
    DatabaseClient.prisma.mapPool.update({
      where: {
        id: demotedMap.id,
      },
      data: {
        position: null,
      },
    }),
    DatabaseClient.prisma.mapPool.update({
      where: {
        id: promotedMap.id,
      },
      data: {
        position: demotedMap.position,
      },
    }),
  ]);

  const updatedActiveMaps = activeMaps
    .filter((map) => map.id !== demotedMap.id)
    .concat({ ...promotedMap, position: demotedMap.position });

  await News.createMapPoolRotationItem({
    activeMaps: updatedActiveMaps,
    demotedMap,
    gameVersionSlug,
    profileSeason: profile.season,
    promotedMap,
    publishedAt: profile.date || new Date(),
  });

  Engine.Runtime.Instance.log.info(
    'Rotated map pool for %s: moved %s into active and %s into reserve.',
    gameVersionSlug,
    promotedMap.gameMap.name,
    demotedMap.gameMap.name,
  );
}

/**
 * Creates competitions at the start of a new season.
 *
 * @function
 */
export async function createCompetitions() {
  // grab current profile
  const profile = await DatabaseClient.prisma.profile.findFirst();
  const today = profile?.date || new Date();

  // loop through autofill entries and create competitions
  const autofill = Autofill.Items.filter((item) => item.on === Constants.CalendarEntry.SEASON_START)
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const priority = {
        [Constants.TierSlug.LEAGUE_PRO]: 0,
        [Constants.TierSlug.LEAGUE_ADVANCED]: 1,
        [Constants.TierSlug.LEAGUE_MAIN]: 2,
        [Constants.TierSlug.LEAGUE_INTERMEDIATE]: 3,
        [Constants.TierSlug.LEAGUE_OPEN]: 4,
      } as Partial<Record<Constants.TierSlug, number>>;

      const pa = priority[a.item.tierSlug as Constants.TierSlug] ?? 100;
      const pb = priority[b.item.tierSlug as Constants.TierSlug] ?? 100;
      return pa - pb || a.idx - b.idx;
    })
    .map(({ item }) => item);
  const tiers = await DatabaseClient.prisma.tier.findMany({
    where: {
      slug: {
        in: autofill.map((item) => item.tierSlug),
      },
    },
    include: Eagers.tier.include,
  });

  const competitions = [];

  for (const item of autofill) {
    const tier = tiers.find((tier) => tier.slug === item.tierSlug);
    if (!tier) continue;

    const created = await Promise.all(
      tier.league.federations.map(async (federation) => {
        if (
          tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE &&
          !Util.isLeagueTierEnabledForFederation(
            tier.slug as Constants.TierSlug,
            federation.slug as Constants.FederationSlug,
          )
        ) {
          return Promise.resolve();
        }

        const regionalMajorFederation = getRegionalMajorFederation(tier.slug);
        if (regionalMajorFederation && federation.slug !== regionalMajorFederation) {
          return Promise.resolve();
        }

        const majorStageTiers = [
          Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
          Constants.TierSlug.MAJOR_LEGENDS_STAGE,
          Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
        ];

        if (
          tier.league.slug === Constants.LeagueSlug.ESPORTS_MAJOR &&
          federation.slug === Constants.FederationSlug.ESPORTS_WORLD &&
          !majorStageTiers.includes(tier.slug as Constants.TierSlug)
        ) {
          return Promise.resolve();
        }

        if (
          majorStageTiers.includes(tier.slug as Constants.TierSlug) &&
          federation.slug !== Constants.FederationSlug.ESPORTS_WORLD
        ) {
          return Promise.resolve();
        }

        if (
          [Constants.TierSlug.CCT_SERIES, Constants.TierSlug.CCT_SERIES_PLAYOFFS].includes(
            tier.slug as Constants.TierSlug,
          ) &&
          federation.slug === Constants.FederationSlug.ESPORTS_OCE
        ) {
          return Promise.resolve();
        }

        if (
          [Constants.TierSlug.CCT_OCE_SERIES, Constants.TierSlug.CCT_OCE_PLAYOFFS].includes(
            tier.slug as Constants.TierSlug,
          ) &&
          federation.slug !== Constants.FederationSlug.ESPORTS_OCE
        ) {
          return Promise.resolve();
        }

        // collect teams and create the competition
        const teams = await Autofill.parse(item, tier, federation);
        const competition = await DatabaseClient.prisma.competition.create({
          data: {
            status: Constants.CompetitionStatus.SCHEDULED,
            season: profile.season,
            federation: {
              connect: {
                id: federation.id,
              },
            },
            tier: {
              connect: {
                id: tier.id,
              },
            },
            competitors: {
              create: teams.map((team) => ({ teamId: team.id })),
            },
          },
          include: {
            tier: true,
          },
        });

        // bail early if this competition relies on
        // a trigger to schedule its start date
        if (competition.tier.triggerOffsetDays) {
          return Promise.resolve();
        }

        // create the calendar entry for when this competition starts
        Engine.Runtime.Instance.log.debug(
          'Scheduling start date for %s - %s...',
          federation.name,
          tier.name,
        );

        return DatabaseClient.prisma.calendar.create({
          data: {
            date: addDays(today, tier.league.startOffsetDays).toISOString(),
            type: Constants.CalendarEntry.COMPETITION_START,
            payload: competition.id.toString(),
          },
        });
      }),
    );

    competitions.push(created);
  }

  await Autofill.reconcileAcademyTournamentIntegrity(profile.season ?? 0);
  await backfillCompetitionLocations(DatabaseClient.prisma as unknown as PrismaClient);

  return competitions;
}

function getSwissMatchSeriesLength(match: Clux.Match, tournament: Tournament) {
  if (!tournament.swiss || match.p[1] < 0) {
    return 1;
  }

  const { options, records } = tournament.swiss.metadata();

  const isDeciderMatch = match.p.some((seed) => {
    if (seed < 1) {
      return false;
    }

    const record = records[seed];

    if (!record) {
      return false;
    }

    const canAdvance = record.wins + 1 >= options.maxWins;
    const canBeEliminated = record.losses + 1 >= options.maxLosses;
    return canAdvance || canBeEliminated;
  });

  return isDeciderMatch ? 3 : 1;
}

const SUCCESSIVE_ROUND_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.BLAST_FINALS,
  Constants.TierSlug.CCT_GLOBAL_FINALS,
  Constants.TierSlug.CCT_OCE_PLAYOFFS,
  Constants.TierSlug.CCT_OCE_SERIES,
  Constants.TierSlug.CCT_SERIES_PLAYOFFS,
  Constants.TierSlug.ESEA_CASH_CUP,
  Constants.TierSlug.ESL_CHALLENGER,
  Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  Constants.TierSlug.IEM_COLOGNE_GROUP_A,
  Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER,
  Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
  Constants.TierSlug.IEM_KRAKOW_GROUP_A,
  Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER,
  Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
  Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
  Constants.TierSlug.LEAGUE_PRO,
  Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
]);

const THREE_MATCHES_PER_WEEK_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.LEAGUE_OPEN,
  Constants.TierSlug.LEAGUE_INTERMEDIATE,
  Constants.TierSlug.LEAGUE_MAIN,
  Constants.TierSlug.LEAGUE_ADVANCED,
]);

const DOUBLE_ELIMINATION_TIERS = new Set<Constants.TierSlug>([Constants.TierSlug.BLAST_FINALS]);

const IEM_GROUP_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.IEM_COLOGNE_GROUP_A,
  Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  Constants.TierSlug.IEM_KRAKOW_GROUP_A,
  Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  Constants.TierSlug.MAJOR_ASIA_RMR,
]);

const GROUP_SWISS_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.CCT_OCE_SERIES,
  Constants.TierSlug.ESL_CHALLENGER,
  Constants.TierSlug.LEAGUE_PRO,
]);

const SEEDED_TOURNAMENT_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.BLAST_FINALS,
  Constants.TierSlug.CCT_GLOBAL_FINALS,
  Constants.TierSlug.CCT_OCE_PLAYOFFS,
  Constants.TierSlug.CCT_SERIES,
  Constants.TierSlug.CCT_SERIES_PLAYOFFS,
  Constants.TierSlug.ESL_CHALLENGER,
  Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  Constants.TierSlug.IEM_COLOGNE_GROUP_A,
  Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
  Constants.TierSlug.IEM_KRAKOW_GROUP_A,
  Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
  Constants.TierSlug.LEAGUE_OPEN,
  Constants.TierSlug.LEAGUE_INTERMEDIATE,
  Constants.TierSlug.LEAGUE_MAIN,
  Constants.TierSlug.LEAGUE_ADVANCED,
  Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
  Constants.TierSlug.LEAGUE_PRO,
  Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
  Constants.TierSlug.MAJOR_ASIA_RMR,
  Constants.TierSlug.MAJOR_AMERICAS_RMR,
  Constants.TierSlug.MAJOR_EUROPE_RMR_A,
  Constants.TierSlug.MAJOR_EUROPE_RMR_B,
  Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
  Constants.TierSlug.MAJOR_LEGENDS_STAGE,
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
]);

const MAJOR_RMR_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.MAJOR_EUROPE_RMR_A,
  Constants.TierSlug.MAJOR_EUROPE_RMR_B,
  Constants.TierSlug.MAJOR_AMERICAS_RMR,
  Constants.TierSlug.MAJOR_ASIA_RMR,
]);

function getMajorOpenQualifierDecidingRound(
  tierSlug: Constants.TierSlug,
  federationSlug: Constants.FederationSlug,
  fieldSize: number,
) {
  if (!tierSlug.startsWith('major:') || !tierSlug.includes('open-qualifier')) {
    return undefined;
  }

  const advancingTeams = Util.getTierAdvancementEnd(tierSlug, federationSlug);
  return advancingTeams
    ? Util.getSingleEliminationQualificationRound(fieldSize, advancingTeams)
    : undefined;
}

function hasCompletedQualificationRound(tournament: Tournament, decidingRound?: number) {
  if (!decidingRound || !tournament.brackets) {
    return false;
  }

  const decidingMatches = tournament.brackets
    .rounds()
    .find(
      (round) =>
        round[0]?.id.s === Constants.BracketIdentifier.UPPER && round[0]?.id.r === decidingRound,
    );
  return Boolean(decidingMatches?.length && decidingMatches.every((match) => Boolean(match.m)));
}

async function cancelMatchesAfterQualificationRound(competitionId: number, decidingRound: number) {
  const futureMatches = (
    await DatabaseClient.prisma.match.findMany({
      where: {
        competitionId,
        status: { not: Constants.MatchStatus.COMPLETED },
      },
      select: { id: true, payload: true },
    })
  ).filter((match) => {
    const matchId = JSON.parse(match.payload) as { r?: number };
    return Number(matchId.r) > decidingRound;
  });

  if (!futureMatches.length) {
    return;
  }

  await DatabaseClient.prisma.calendar.deleteMany({
    where: {
      completed: false,
      payload: { in: futureMatches.map((match) => String(match.id)) },
      type: {
        in: [Constants.CalendarEntry.MATCHDAY_NPC, Constants.CalendarEntry.MATCHDAY_USER],
      },
    },
  });
}

const ESEA_DIVISION_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.LEAGUE_OPEN,
  Constants.TierSlug.LEAGUE_INTERMEDIATE,
  Constants.TierSlug.LEAGUE_MAIN,
  Constants.TierSlug.LEAGUE_ADVANCED,
  Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
]);

const ESEA_REGULAR_SEASON_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.LEAGUE_OPEN,
  Constants.TierSlug.LEAGUE_INTERMEDIATE,
  Constants.TierSlug.LEAGUE_MAIN,
  Constants.TierSlug.LEAGUE_ADVANCED,
]);

const ESEA_OCEANIA_RELEGATION_PAYLOAD = JSON.stringify({
  type: Constants.ESEA_OCEANIA_RELEGATION_MATCH,
});

function isEseaOceaniaAdvancedCompetition(competition: {
  federation: { slug: string };
  tier: { slug: string };
}) {
  return (
    competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED &&
    competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE
  );
}

function isEseaOceaniaRelegationPayload(payload?: string | null) {
  if (!payload) return false;
  try {
    return JSON.parse(payload)?.type === Constants.ESEA_OCEANIA_RELEGATION_MATCH;
  } catch {
    return false;
  }
}

const LEAGUE_PLAYOFF_TIER_TO_DIVISION: Partial<Record<Constants.TierSlug, Constants.TierSlug>> = {
  ...ESEA_PLAYOFF_TIER_TO_REGULAR_TIER,
  [Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]: Constants.TierSlug.LEAGUE_PRO,
};

function getEseaPlayoffQualifierTeamIds(
  competition: {
    competitors: Array<{ id: number; teamId: number | null }>;
    federation: { slug: string };
    tier: { slug: string };
  },
  tournament: Tournament,
) {
  const playoffTierSlug =
    ESEA_REGULAR_TIER_TO_PLAYOFF_TIER[competition.tier.slug as Constants.TierSlug];
  if (!playoffTierSlug) return new Set<number>();

  const playoffSize = Util.getLeagueTierSize(
    playoffTierSlug,
    competition.federation.slug as Constants.FederationSlug,
    0,
  );
  if (!playoffSize) return new Set<number>();

  const teamBySeed = new Map<number, number>();
  const groupBySeed = new Map<number, number>();
  for (const competitor of competition.competitors) {
    const seed = tournament.getSeedByCompetitorId(competitor.id);
    const group = tournament.getGroupByCompetitorId(competitor.id);
    if (seed != null && competitor.teamId != null) teamBySeed.set(seed, competitor.teamId);
    if (seed != null && typeof group === 'number') groupBySeed.set(seed, group);
  }

  const standings = tournament.$base.results().flatMap((standing) => {
    const teamId = teamBySeed.get(standing.seed);
    const group = groupBySeed.get(standing.seed);
    return teamId != null && group != null && typeof standing.gpos === 'number'
      ? [{ teamId, group, groupPosition: standing.gpos }]
      : [];
  });

  return new Set(
    selectEseaPlayoffQualifiers(standings, playoffSize).map((standing) => standing.teamId),
  );
}

type TournamentCompetitor = Prisma.CompetitionToTeamGetPayload<{
  include: {
    team: true;
  };
}>;

function sortCompetitorsByWorldRanking<T extends TournamentCompetitor>(competitors: T[]): T[] {
  return sortBy(competitors, [
    (competitor) => -(competitor.team?.elo ?? 0),
    (competitor) => competitor.teamId,
    (competitor) => competitor.id,
  ]);
}

function seedIemPlayoffCompetitors<T extends TournamentCompetitor>(competitors: T[]): T[] {
  if (competitors.length !== 6) {
    return competitors;
  }

  return [
    competitors[0],
    competitors[3],
    competitors[1],
    competitors[2],
    competitors[4],
    competitors[5],
  ].filter(Boolean) as T[];
}

function seedSwissPlayoffCompetitors<T extends TournamentCompetitor>(competitors: T[]): T[] {
  const unbeaten = sortBy(
    competitors.filter((competitor) => (competitor.win ?? 0) === 3 && (competitor.loss ?? 0) === 0),
    ['position', 'id'],
  );
  const twoLosses = sortBy(
    competitors.filter((competitor) => (competitor.win ?? 0) === 3 && (competitor.loss ?? 0) === 2),
    ['position', 'id'],
  );

  if (unbeaten.length < 2 || twoLosses.length < 2) {
    return competitors;
  }

  const middle = sortBy(
    competitors.filter(
      (competitor) => !unbeaten.includes(competitor) && !twoLosses.includes(competitor),
    ),
    ['loss', 'position', 'id'],
  );

  if (competitors.length === 8) {
    return [
      unbeaten[0],
      unbeaten[1],
      middle[0],
      middle[1],
      middle[2],
      middle[3],
      twoLosses[1],
      twoLosses[0],
    ].filter(Boolean) as T[];
  }

  return [...unbeaten, ...middle, ...twoLosses.reverse()];
}

function getFirstRoundSeedPairs(size: number): number[][] {
  const tournament = new Tournament(size, { short: true });
  tournament.start();
  return tournament.brackets.rounds()[0]?.map((match) => match.p) || [];
}

function seedGroupPlayoffCompetitors<T extends TournamentCompetitor>(
  competitors: T[],
  groupCount: number,
): T[] {
  if (competitors.length !== groupCount * 2) {
    return competitors;
  }

  const winners = competitors.slice(0, groupCount);
  const runnersUp = competitors.slice(groupCount);
  const seeded = new Array<T>(competitors.length);

  winners.forEach((winner, index) => {
    seeded[index] = winner;
  });

  getFirstRoundSeedPairs(competitors.length).forEach(([homeSeed, awaySeed]) => {
    const winnerSeed = homeSeed <= groupCount ? homeSeed : awaySeed;
    const runnerSeed = winnerSeed === homeSeed ? awaySeed : homeSeed;
    const winnerIndex = winnerSeed - 1;
    const runnerIndex = winnerIndex % 2 === 0 ? winnerIndex + 1 : winnerIndex - 1;
    seeded[runnerSeed - 1] = runnersUp[runnerIndex] || runnersUp[winnerIndex];
  });

  return seeded.filter(Boolean);
}

function seedTournamentCompetitors<T extends TournamentCompetitor>(
  competitors: T[],
  competition: Prisma.CompetitionGetPayload<{ include: { tier: { include: { league: true } } } }>,
): T[] {
  const tierSlug = competition.tier.slug as Constants.TierSlug;

  if (
    tierSlug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS ||
    tierSlug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS
  ) {
    return seedIemPlayoffCompetitors(competitors);
  }

  if (
    tierSlug === Constants.TierSlug.CCT_SERIES_PLAYOFFS ||
    tierSlug === Constants.TierSlug.MAJOR_CHAMPIONS_STAGE
  ) {
    return seedSwissPlayoffCompetitors(competitors);
  }

  if (
    tierSlug === Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS ||
    tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS
  ) {
    return seedGroupPlayoffCompetitors(competitors, 2);
  }

  if (tierSlug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS) {
    return seedGroupPlayoffCompetitors(competitors, 8);
  }

  if (
    tierSlug === Constants.TierSlug.ESL_CHALLENGER ||
    tierSlug === Constants.TierSlug.CCT_OCE_SERIES ||
    tierSlug === Constants.TierSlug.LEAGUE_PRO ||
    ESEA_REGULAR_SEASON_TIERS.has(tierSlug)
  ) {
    return seedGroupsByWorldRanking(
      competitors,
      competition.tier.groupSize || competitors.length,
      GROUP_SWISS_TIERS.has(tierSlug),
    );
  }

  if (
    tierSlug === Constants.TierSlug.BLAST_FINALS ||
    tierSlug === Constants.TierSlug.CCT_GLOBAL_FINALS ||
    tierSlug === Constants.TierSlug.MAJOR_ASIA_RMR ||
    Constants.TierSwissConfig[tierSlug]
  ) {
    return sortCompetitorsByWorldRanking(competitors);
  }

  return competitors;
}

async function separateAcademyPairsAcrossGroups<T extends TournamentCompetitor>(
  competitors: T[],
  tournamentOptions: Clux.GroupStageOptions | Record<string, unknown>,
) {
  if (!('groupSize' in tournamentOptions) || competitors.length < 2) return competitors;
  const teams = await DatabaseClient.prisma.team.findMany({
    where: { id: { in: competitors.map((competitor) => competitor.teamId) } },
    select: { id: true, parentTeamId: true },
  });
  const parentByAcademy = new Map(
    teams
      .filter((team) => team.parentTeamId != null)
      .map((team) => [team.id, team.parentTeamId!] as const),
  );
  if (!parentByAcademy.size) return competitors;

  const ordered = [...competitors];
  for (let pass = 0; pass < ordered.length; pass += 1) {
    const preview = new Tournament(ordered.length, tournamentOptions as Clux.GroupStageOptions);
    preview.addCompetitors(ordered.map((competitor) => competitor.id));
    preview.start();
    const groupByTeam = new Map(
      ordered.map((competitor) => [
        competitor.teamId,
        preview.getGroupByCompetitorId(competitor.id),
      ]),
    );
    const collision = [...parentByAcademy.entries()].find(
      ([academyId, parentId]) =>
        groupByTeam.has(academyId) && groupByTeam.get(academyId) === groupByTeam.get(parentId),
    );
    if (!collision) return ordered;
    const [academyId, parentId] = collision;
    const academyIndex = ordered.findIndex((competitor) => competitor.teamId === academyId);
    const academyGroup = groupByTeam.get(academyId);
    const swapIndex = ordered.findIndex((competitor, index) => {
      if (index === academyIndex || competitor.teamId === parentId) return false;
      const candidateGroup = preview.getGroupByCompetitorId(competitor.id);
      if (candidateGroup === academyGroup) return false;
      const candidateParent = parentByAcademy.get(competitor.teamId);
      return candidateParent == null || groupByTeam.get(candidateParent) !== academyGroup;
    });
    if (academyIndex < 0 || swapIndex < 0) return ordered;
    [ordered[academyIndex], ordered[swapIndex]] = [ordered[swapIndex], ordered[academyIndex]];
  }
  return ordered;
}

function getPrestigeIndexForTierSlug(tierSlug?: string | null) {
  const normalizedTierSlug =
    LEAGUE_PLAYOFF_TIER_TO_DIVISION[tierSlug as Constants.TierSlug] ?? tierSlug;

  return Constants.Prestige.findIndex((prestige) => prestige === normalizedTierSlug);
}

async function resolveUserMatchdayConflict(matchday: Date, targetTier: Constants.TierSlug) {
  const existingMatchday = await DatabaseClient.prisma.calendar.findFirst({
    where: {
      type: Constants.CalendarEntry.MATCHDAY_USER,
      date: matchday.toISOString(),
      completed: false,
    },
  });

  if (!existingMatchday) {
    return matchday;
  }

  const existingMatch = await DatabaseClient.prisma.match.findFirst({
    where: {
      id: Number(existingMatchday.payload),
    },
    include: {
      competition: {
        include: {
          tier: {
            include: {
              league: true,
            },
          },
        },
      },
    },
  });

  const existingTier = existingMatch?.competition?.tier?.slug as Constants.TierSlug | undefined;

  if (!existingTier) {
    return addDays(matchday, 1);
  }

  const rescheduleTarget =
    MAJOR_RMR_TIERS.has(existingTier) && ESEA_DIVISION_TIERS.has(targetTier)
      ? targetTier
      : MAJOR_RMR_TIERS.has(targetTier) && ESEA_DIVISION_TIERS.has(existingTier)
        ? existingTier
        : targetTier;

  // Always avoid two user matchdays on the same day.
  // Prefer moving ESEA division matches over RMR matches when they collide.
  if (rescheduleTarget === targetTier) {
    return addDays(matchday, 1);
  }

  await DatabaseClient.prisma.calendar.update({
    where: { id: existingMatchday.id },
    data: {
      date: addDays(matchday, 1).toISOString(),
    },
  });

  await DatabaseClient.prisma.match.update({
    where: { id: Number(existingMatchday.payload) },
    data: {
      date: addDays(matchday, 1).toISOString(),
    },
  });

  return matchday;
}

/**
 * Creates matchdays.
 *
 * @param matches     The array of matches to create matchdays for.
 * @param tournament  The tournament object the matches belong to.
 * @param competition The competition the matches belong to.
 * @param mapName     The round's map name.
 * @param vetoMapName Placeholder map for user matches that should always use veto.
 * @function
 */
function getActiveUserTeamId(
  profile:
    | {
        teamId?: number | null;
        trialTeamId?: number | null;
        player?: { starter?: boolean | null } | null;
      }
    | null
    | undefined,
) {
  if (profile?.trialTeamId != null) return profile.trialTeamId;
  return profile?.teamId != null && profile.player?.starter === true ? profile.teamId : null;
}

async function createMatchdays(
  matches: Clux.Match[],
  tournament: Tournament,
  competition: Prisma.CompetitionGetPayload<{
    include: { tier: { include: { league: true } }; competitors: true };
  }>,
  mapName?: string,
  vetoMapName?: string,
) {
  // grab current profile
  const profile = await DatabaseClient.prisma.profile.findFirst({
    include: { player: true },
  });
  const configuredGame = profile ? Util.loadSettings(profile.settings).general.game : undefined;
  const activeMapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: configuredGame
        ? {
            slug: configuredGame,
          }
        : undefined,
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: {
      gameMap: true,
    },
  });
  const activeMapNames = activeMapPool.map((poolEntry) => poolEntry.gameMap.name);

  let resolvedMapName = mapName;
  let resolvedVetoMapName = vetoMapName;

  if (!resolvedMapName || !resolvedVetoMapName) {
    const fallbackMapName = sample(activeMapNames) || activeMapPool[0]?.gameMap.name || 'de_dust2';

    resolvedMapName = resolvedMapName || fallbackMapName;
    resolvedVetoMapName = resolvedVetoMapName || activeMapPool[0]?.gameMap.name || fallbackMapName;
  }

  const today = profile?.date || new Date();

  // grab user seed (teamless players will not match any competitor)
  const activeUserTeamId = getActiveUserTeamId(profile);
  const userCompetitorId =
    activeUserTeamId != null
      ? competition.competitors.find((competitor) => competitor.teamId === activeUserTeamId)
      : undefined;
  const userSeed = tournament.getSeedByCompetitorId(userCompetitorId?.id);
  // create the matchdays
  const totalRounds = tournament.$base.rounds().length;
  const newNpcMatches: ScheduledMatch[] = [];

  // Resolve the round in bulk. The former per-match Eagers.match lookup
  // hydrated the entire competition, player rosters, maps and event counts.
  // Scheduling only needs existing IDs, dates and participant IDs.
  const existingMatches = (
    await Promise.all(
      chunk(matches, 400).map((batch) =>
        DatabaseClient.prisma.match.findMany({
          where: {
            competitionId: competition.id,
            payload: { in: batch.map((match) => JSON.stringify(match.id)) },
          },
          select: {
            id: true,
            payload: true,
            date: true,
            status: true,
            competitors: { select: { teamId: true } },
            games: { select: { id: true } },
          },
          orderBy: { id: 'asc' },
        }),
      ),
    )
  ).flat();
  const existingByPayload = new Map<string, (typeof existingMatches)[number]>();
  for (const match of existingMatches) {
    if (!existingByPayload.has(match.payload)) existingByPayload.set(match.payload, match);
  }
  const existingEntries = (
    await Promise.all(
      chunk(existingMatches, 400).map((batch) =>
        DatabaseClient.prisma.calendar.findMany({
          where: {
            payload: { in: batch.map((match) => String(match.id)) },
            type: {
              in: [Constants.CalendarEntry.MATCHDAY_NPC, Constants.CalendarEntry.MATCHDAY_USER],
            },
          },
          orderBy: { id: 'asc' },
        }),
      ),
    )
  ).flat();
  const entriesByPayload = new Map<string, (typeof existingEntries)[number]>();
  for (const entry of existingEntries) {
    if (!entriesByPayload.has(entry.payload)) entriesByPayload.set(entry.payload, entry);
  }

  const results = await Promise.all(
    matches.map(async (match) => {
      // build competitors list
      const competitors = compact(
        match.p.map(
          (seed) =>
            seed > 0 && {
              seed,
              teamId: competition.competitors.find(
                (competitor) => tournament.getCompetitorBySeed(seed) === competitor.id,
              ).teamId,
            },
        ),
      );

      // are both teams ready?
      let status: Constants.MatchStatus;

      switch (competitors.length) {
        case 0:
          status = Constants.MatchStatus.LOCKED;
          break;
        case 1:
          status = Constants.MatchStatus.WAITING;
          break;
        default:
          status = Constants.MatchStatus.READY;
          break;
      }

      // if one of the seeds is `-1` then this is
      // a BYE and the match will not be played
      if (match.p.includes(-1)) {
        status = Constants.MatchStatus.COMPLETED;
      }

      // if there's an existing matchday record then we only need
      // update its status and add competitors if necessary
      const existingMatch = existingByPayload.get(JSON.stringify(match.id));

      if (existingMatch) {
        const nextCalendarType =
          userSeed != null && match.p.includes(userSeed)
            ? Constants.CalendarEntry.MATCHDAY_USER
            : Constants.CalendarEntry.MATCHDAY_NPC;
        const existingEntry = entriesByPayload.get(String(existingMatch.id));
        const missingCompetitors = differenceBy(competitors, existingMatch.competitors, 'teamId');

        if (userSeed != null && match.p.includes(userSeed)) {
          Engine.Runtime.Instance.log.debug(
            'User has new match(id=%d) on %s',
            existingEntry?.id ?? existingMatch.id,
            format(
              existingEntry?.date ?? existingMatch.date,
              Constants.Settings.calendar.calendarDateFormat,
            ),
          );
        }

        const tx: Prisma.PrismaPromise<unknown>[] = [];
        if (missingCompetitors.length || existingMatch.status !== status) {
          tx.push(
            DatabaseClient.prisma.match.update({
              where: { id: existingMatch.id },
              data: {
                status,
                competitors: {
                  create: missingCompetitors,
                },
                games: {
                  update: existingMatch.games.map((game) => ({
                    where: { id: game.id },
                    data: {
                      teams: {
                        create: missingCompetitors,
                      },
                    },
                  })),
                },
              },
            }),
          );
        }

        if (existingEntry && existingEntry.type !== nextCalendarType) {
          tx.unshift(
            DatabaseClient.prisma.calendar.update({
              where: { id: existingEntry.id },
              data: {
                type: nextCalendarType,
              },
            }),
          );
        } else if (!existingEntry) {
          tx.unshift(
            DatabaseClient.prisma.calendar.create({
              data: {
                type: nextCalendarType,
                date: existingMatch.date.toISOString(),
                payload: String(existingMatch.id),
              },
            }),
          );
        }

        return tx.length ? DatabaseClient.prisma.$transaction(tx) : undefined;
      }

      const roundOffset =
        tournament.brackets &&
        tournament.options &&
        'last' in tournament.options &&
        tournament.options.last === Constants.BracketIdentifier.LOWER &&
        match.id.s === Constants.BracketIdentifier.LOWER
          ? match.id.r + 1
          : match.id.r;
      const isMajorQualifier = competition.tier.league.slug === Constants.LeagueSlug.ESPORTS_MAJOR;
      const hasSuccessivePlayoffSchedule = SUCCESSIVE_ROUND_TIERS.has(
        competition.tier.slug as Constants.TierSlug,
      );
      const hasThreeMatchWeeks =
        competition.tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE &&
        THREE_MATCHES_PER_WEEK_TIERS.has(competition.tier.slug as Constants.TierSlug);
      let matchday: Date;

      if (tournament.iemGroup) {
        matchday = addDays(today, 1);
      } else if (tournament.swiss || tournament.groupSwiss) {
        matchday = addDays(today, 1);
      } else if (hasThreeMatchWeeks) {
        const zeroBasedRoundOffset = Math.max(0, roundOffset - 1);
        matchday = addDays(
          today,
          1 + Math.floor(zeroBasedRoundOffset / 3) * 7 + (zeroBasedRoundOffset % 3) * 2,
        );
      } else if (isMajorQualifier || hasSuccessivePlayoffSchedule) {
        matchday = addDays(today, roundOffset);
      } else {
        matchday = setDay(
          addWeeks(today, roundOffset),
          Number(Chance.roll(Constants.MatchDayWeights[competition.tier.league.slug])),
          { weekStartsOn: 1 },
        );
      }

      if (userSeed != null && match.p.includes(userSeed)) {
        matchday = await resolveUserMatchdayConflict(
          matchday,
          competition.tier.slug as Constants.TierSlug,
        );
      }

      const isUserMatch = !!userSeed && match.p.includes(userSeed);
      const roundMapName = isUserMatch ? resolvedVetoMapName || resolvedMapName : resolvedMapName;

      // how many games in this series?
      let num = tournament.swiss ? getSwissMatchSeriesLength(match, tournament) : 1;

      if (!tournament.swiss && Constants.TierMatchConfig[competition.tier.slug]) {
        const seriesByRound = Constants.TierMatchConfig[competition.tier.slug];

        // bracket configs are ordered from grand-final backwards,
        // while non-bracket tiers use a fixed series length
        if (tournament.brackets) {
          const reverseRoundIdx = totalRounds - match.id.r;
          num = seriesByRound[reverseRoundIdx] ?? seriesByRound[seriesByRound.length - 1] ?? num;
        } else {
          num = seriesByRound[0] ?? num;
        }
      }

      // The Asia RMR uses Bo1 opening matches; every subsequent series in its
      // double-elimination bracket is Bo3.
      if (
        competition.tier.slug === Constants.TierSlug.MAJOR_ASIA_RMR &&
        match.id.s === Constants.BracketIdentifier.UPPER &&
        match.id.r === 1
      ) {
        num = 1;
      }

      const seriesMapNames =
        !isUserMatch && num > 1
          ? shuffle(activeMapNames.length ? activeMapNames : [roundMapName]).slice(0, num)
          : Array.from({ length: num }).map(() => roundMapName);

      // assign map to match
      if (!match.data) {
        match.data = { map: seriesMapNames[0] || roundMapName };
      } else {
        match.data['map'] = seriesMapNames[0] || roundMapName;
      }

      // User matches retain immediate scheduling so conflict resolution can
      // observe their calendar entries. NPC/BYE/locked fixtures are batched.
      if (!isUserMatch) {
        newNpcMatches.push({
          status,
          totalRounds,
          round: match.id.r,
          date: matchday,
          payload: JSON.stringify(match.id),
          competitionId: competition.id,
          competitors,
          maps: Array.from({ length: num }, (_, idx) => seriesMapNames[idx] || roundMapName),
          calendarType:
            status === Constants.MatchStatus.COMPLETED
              ? null
              : Constants.CalendarEntry.MATCHDAY_NPC,
        });
        return;
      }
      // create match record
      const newMatch = await DatabaseClient.prisma.match.create({
        data: {
          status,
          totalRounds,
          round: match.id.r,
          date: matchday.toISOString(),
          payload: JSON.stringify(match.id),
          competition: {
            connect: {
              id: competition.id,
            },
          },
          competitors: {
            create: competitors,
          },
          games: {
            create: Array.from({ length: num }).map((_, idx) => ({
              status,
              map: seriesMapNames[idx] || roundMapName,
              num: idx,
              teams: {
                create: competitors,
              },
            })),
          },
        },
      });

      // don't schedule the match if it's already
      // been completed (e.g.: BYE week)
      if (status === Constants.MatchStatus.COMPLETED) {
        return Promise.resolve();
      }

      // register matchday in the calendar
      return DatabaseClient.prisma.calendar.create({
        data: {
          type:
            userSeed != null && match.p.includes(userSeed)
              ? Constants.CalendarEntry.MATCHDAY_USER
              : Constants.CalendarEntry.MATCHDAY_NPC,
          date: matchday.toISOString(),
          payload: String(newMatch.id),
        },
      });
    }),
  );
  if (newNpcMatches.length) {
    await DatabaseClient.prisma.$transaction((tx) => insertScheduledMatches(tx, newNpcMatches));
  }
  return results;
}

async function syncCompetitionEndDate(
  competitionId: number,
  keepPending = false,
  maxBracketRound?: number,
) {
  const lastMatchDay = maxBracketRound
    ? (
        await DatabaseClient.prisma.match.findMany({
          where: { competitionId },
          orderBy: { date: 'desc' },
          select: { date: true, payload: true },
        })
      ).find((match) => {
        const matchId = JSON.parse(match.payload) as { r?: number };
        return Number(matchId.r) <= maxBracketRound;
      })
    : await DatabaseClient.prisma.match.findFirst({
        where: { competitionId },
        orderBy: { date: 'desc' },
        select: { date: true },
      });

  if (!lastMatchDay) {
    return;
  }

  const existingEntries = await DatabaseClient.prisma.calendar.findMany({
    where: {
      type: Constants.CalendarEntry.COMPETITION_END,
      payload: String(competitionId),
    },
  });
  const existingEntry =
    existingEntries.find((entry) => entry.date.getTime() === lastMatchDay.date.getTime()) ||
    existingEntries[0];

  if (existingEntry) {
    const duplicateEntries = existingEntries.filter((entry) => entry.id !== existingEntry.id);

    if (duplicateEntries.length > 0) {
      await DatabaseClient.prisma.calendar.deleteMany({
        where: {
          id: {
            in: duplicateEntries.map((entry) => entry.id),
          },
        },
      });
    }

    return DatabaseClient.prisma.calendar.update({
      where: {
        id: existingEntry.id,
      },
      data: {
        date: lastMatchDay.date.toISOString(),
        ...(keepPending ? { completed: false } : {}),
      },
    });
  }

  return DatabaseClient.prisma.calendar.create({
    data: {
      date: lastMatchDay.date.toISOString(),
      type: Constants.CalendarEntry.COMPETITION_END,
      payload: String(competitionId),
    },
  });
}

/**
 * Sends a welcome e-mail to the user upon creating a new career.
 *
 * A new career is determined by comparing the current
 * year with the profile's current year.
 *
 * @function
 */
export async function createWelcomeEmail() {
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

  // Teamless player: skip team-based welcome email.
  if (!profile || profile.teamId == null || !profile.team) {
    return Promise.resolve();
  }

  const locale = getLocale(profile);

  if (new Date().getFullYear() === profile.date.getFullYear()) {
    const [persona] = profile.team.personas;
    await sendEmail(
      locale.templates.WelcomeEmail.SUBJECT,
      Sqrl.render(locale.templates.WelcomeEmail.CONTENT, {
        profile,
        persona,
      }),
      persona,
      profile.date,
      false,
    );
  }

  return Promise.resolve();
}

/**
 * Distributes prize pool on competition end.
 *
 * @param competition         The competition database record.
 * @param preloadedTournament Tournament instance, if already loaded.
 * @function
 */
export async function distributePrizePool(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: { include: { league: true } } };
  }>,
  preloadedTournament?: Tournament,
) {
  // bail if competition is not done yet
  const tournament = preloadedTournament || Tournament.restore(JSON.parse(competition.tournament));

  if (!tournament.$base.isDone()) {
    return Promise.resolve();
  }

  // bail if no prize pool
  const prizePool = Constants.PrizePool[competition.tier.slug];

  if (!prizePool || !prizePool.total || !prizePool.distribution.length) {
    return Promise.resolve();
  }

  // loop through positions and assign their award
  const winners: Array<[number, number, number]> = [];
  const results = tournament.$base.results();
  const standings = new Map(results.map((result) => [result.seed, result]));
  const placementCounts = results.reduce((counts, result) => {
    counts.set(result.pos, (counts.get(result.pos) || 0) + 1);
    return counts;
  }, new Map<number, number>());

  for (const competitorId of tournament.competitors) {
    const competitor = standings.get(tournament.getSeedByCompetitorId(competitorId));
    const placement = competitor.pos;
    const tiedCompetitors = placementCounts.get(placement) || 1;
    // A tied placement occupies a range (for example, two semi-final losers
    // share third/fourth). Pool that range before splitting it between teams.
    const distribution = prizePool.distribution.slice(
      placement - 1,
      placement - 1 + tiedCompetitors,
    );
    const prizePercentage =
      distribution.reduce((total, percentage) => total + percentage, 0) /
      Math.max(1, tiedCompetitors);
    const prizeMoney = prizePool.total * (prizePercentage / 100);
    winners.push([competitorId, prizeMoney, placement]);
  }

  if (!winners.length) {
    return Promise.resolve();
  }

  // assign prize winnings to team earnings
  const seededCompetitors = await DatabaseClient.prisma.competitionToTeam.findMany({
    where: {
      id: { in: winners.map(([id]) => id) },
    },
    include: {
      team: true,
    },
  });

  const seededById = new Map(seededCompetitors.map((item) => [item.id, item]));

  // Fast path: two multi-row statements instead of one nested update (several
  // engine round-trips) per competitor. It writes the same values: earnings
  // are incremented in SQL exactly like Prisma's `increment`, Elo is set to
  // the same computed value. Anything unusual (missing team, a team listed
  // twice, a non-integer prize) keeps the original per-competitor path so its
  // behaviour, including its errors, is unchanged.
  const teamIds = winners.map(([id]) => seededById.get(id)?.team?.id);
  const canBatch =
    teamIds.every((teamId) => teamId != null) &&
    new Set(teamIds).size === teamIds.length &&
    winners.every(([, prizeMoney]) => Number.isInteger(prizeMoney));
  if (canBatch) {
    const rows = winners.map(([id, prizeMoney, placement]) => {
      const seeded = seededById.get(id)!;
      const currentElo = seeded.team!.elo ?? 1000;
      const tournamentDelta = Util.getTournamentPlacementRankingDelta({
        currentElo,
        placement,
        totalTeams: tournament.competitors.length,
        tierSlug: competition.tier.slug,
        leagueSlug: competition.tier.league?.slug,
        competitionFederationId: competition.federationId,
      });
      return {
        teamId: seeded.team!.id,
        prizeMoney,
        elo: Util.clampElo(currentElo + tournamentDelta),
      };
    });
    return DatabaseClient.prisma.$transaction([
      ...numericUpdateBatches(
        'Team',
        rows.map((row) => ({ id: row.teamId, data: { earnings: row.prizeMoney } })),
        true,
      ).map((statement) => DatabaseClient.prisma.$executeRaw(statement)),
      ...numericUpdateBatches(
        'Team',
        rows.map((row) => ({ id: row.teamId, data: { elo: row.elo } })),
      ).map((statement) => DatabaseClient.prisma.$executeRaw(statement)),
    ]);
  }

  const transaction = winners.map(([id, prizeMoney, placement]) => {
    const seeded = seededById.get(id);
    const currentElo = seeded?.team?.elo ?? 1000;
    const tournamentDelta = Util.getTournamentPlacementRankingDelta({
      currentElo,
      placement,
      totalTeams: tournament.competitors.length,
      tierSlug: competition.tier.slug,
      leagueSlug: competition.tier.league?.slug,
      competitionFederationId: competition.federationId,
    });

    return DatabaseClient.prisma.competitionToTeam.update({
      where: {
        id,
      },
      data: {
        team: {
          update: {
            earnings: {
              increment: prizeMoney,
            },
            elo: Util.clampElo(currentElo + tournamentDelta),
          },
        },
      },
    });
  });

  return DatabaseClient.prisma.$transaction(transaction);
}

async function closeOpenCareerStints(
  prisma: typeof DatabaseClient.prisma,
  playerId: number,
  endedAt: Date,
) {
  const seasonStart = new Date(Constants.NewSaveSeasonStartDate);
  const openStints = await prisma.careerStint.findMany({
    where: { playerId, endedAt: null },
  });

  await prisma.$transaction(
    openStints.map((stint) =>
      prisma.careerStint.update({
        where: { id: stint.id },
        data: {
          endedAt,
          ...(stint.teamId == null && stint.startedAt > endedAt ? { startedAt: seasonStart } : {}),
        },
      }),
    ),
  );
}

async function startCareerStint(
  prisma: typeof DatabaseClient.prisma,
  params: {
    playerId: number;
    teamId: number | null;
    tier: number | null;
    starter: boolean;
    startedAt: Date;
  },
) {
  const { playerId, teamId, tier, starter, startedAt } = params;

  await prisma.careerStint.create({
    data: {
      playerId,
      teamId,
      tier,
      starter,
      startedAt,
    },
  });
}

export async function progressActiveFaceitTrial(teamIds: number[]) {
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile?.trialTeamId || !profile.playerId || !teamIds.includes(profile.trialTeamId)) return;

  const played = profile.trialSeriesPlayed + 1;
  const target = profile.trialSeriesTarget ?? 3;
  await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: { trialSeriesPlayed: played },
  });
  if (played < target) return;

  const teamId = profile.trialTeamId;
  await backfillMissingMatchPlayerGameStats();
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ kills: bigint; assists: bigint; deaths: bigint }>
  >`
    SELECT
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."assists" AS "assists",
      "MatchPlayerGameStat"."deaths" AS "deaths"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    WHERE "MatchPlayerGameStat"."playerId" = ${profile.playerId}
      AND "Match"."date" >= ${profile.trialStartedAt ?? profile.date}
      AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."competitionId" IS NOT NULL
      AND "Match"."matchType" <> 'FACEIT_PUG'
      AND EXISTS (
        SELECT 1
        FROM "MatchToTeam"
        WHERE "MatchToTeam"."matchId" = "Match"."id"
          AND "MatchToTeam"."teamId" = ${teamId}
      )
  `;
  const ratings = rows
    .map((row) => Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists)))
    .filter(Number.isFinite);
  const rating = ratings.length
    ? ratings.reduce((sum, mapRating) => sum + mapRating, 0) / ratings.length
    : 0;
  const wins = await DatabaseClient.prisma.matchToTeam.count({
    where: {
      teamId,
      result: Constants.MatchResult.WIN,
      match: {
        date: { gte: profile.trialStartedAt ?? profile.date },
        status: Constants.MatchStatus.COMPLETED,
        matchType: { not: 'FACEIT_PUG' },
      },
    },
  });
  const winRate = (wins / target) * 100;
  const goalMet =
    profile.trialGoalType === 'WIN_RATE'
      ? winRate >= (profile.trialGoalValue ?? 100)
      : rating >= (profile.trialGoalValue ?? Number.POSITIVE_INFINITY);
  const actualPerformance = profile.trialGoalType === 'WIN_RATE' ? winRate : rating;
  const trialGoal = profile.trialGoalValue ?? 0;
  const goalCompletionPct = trialGoal > 0 ? (actualPerformance / trialGoal) * 100 : 0;

  const trialStint = await DatabaseClient.prisma.careerStint.findFirst({
    where: { playerId: profile.playerId, teamId, endedAt: null },
    orderBy: { startedAt: 'desc' },
  });
  if (trialStint) {
    await DatabaseClient.prisma.careerStint.update({
      where: { id: trialStint.id },
      data: { endedAt: profile.date },
    });
  } else {
    await DatabaseClient.prisma.careerStint.create({
      data: {
        playerId: profile.playerId,
        teamId,
        tier: profile.trialTeam?.tier ?? null,
        starter: true,
        startedAt: profile.trialStartedAt ?? profile.date,
        endedAt: profile.date,
      },
    });
  }

  if (profile.trialReplacedPlayerId) {
    await DatabaseClient.prisma.player.update({
      where: { id: profile.trialReplacedPlayerId },
      data: { starter: true },
    });
  }
  // Trials only change the profile's active team. The player retains their
  // parent contract and bench state, unless that contract ends during the trial.
  const parentTeamId = profile.player?.teamId;
  await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: {
      team:
        parentTeamId != null && parentTeamId !== teamId
          ? { connect: { id: parentTeamId } }
          : { disconnect: true },
      trialTeam: { disconnect: true },
      trialSeriesTarget: null,
      trialSeriesPlayed: 0,
      trialGoalType: null,
      trialGoalValue: null,
      trialReplacedPlayerId: null,
      trialStartedAt: null,
      ...(!goalMet
        ? {
            faceitRecruitmentOutcome:
              goalCompletionPct < 50
                ? 'TRIAL_FAILED_BADLY'
                : goalCompletionPct < 75
                  ? 'TRIAL_FAILED'
                  : 'TRIAL_FAILED_NARROWLY',
            faceitRecruitmentMatches: 0,
            faceitRecruitmentMinimumMatches:
              goalCompletionPct < 50 ? 5 : goalCompletionPct < 75 ? 4 : 3,
            faceitRecruitmentOutcomeBoost: goalCompletionPct >= 75 ? 5 : 0,
          }
        : {}),
    },
  });

  if (goalMet) {
    const team = await DatabaseClient.prisma.team.findUnique({
      where: { id: teamId },
      include: { personas: true },
    });
    if (team) {
      const persona =
        team.personas.find(
          (item) =>
            item.role === Constants.PersonaRole.MANAGER ||
            item.role === Constants.PersonaRole.ASSISTANT,
        ) ?? team.personas[0];
      if (persona) {
        await sendEmail(
          `Trial outcome from ${team.name}`,
          getTrialSuccessResponse(profile.player?.role, goalCompletionPct, rating),
          persona,
          profile.date,
          true,
        );
      }
      await DatabaseClient.prisma.calendar.create({
        data: {
          type: Constants.CalendarEntry.TRIAL_CONTRACT_OFFER,
          date: addDays(profile.date, 1).toISOString(),
          payload: JSON.stringify({
            teamId,
            playerId: profile.playerId,
            response: getTrialSuccessResponseTier(profile.player?.role, goalCompletionPct, rating),
          }),
        },
      });
    }
  } else {
    const team = await DatabaseClient.prisma.team.findUnique({
      where: { id: teamId },
      include: { personas: true },
    });
    const persona =
      team?.personas.find(
        (item) =>
          item.role === Constants.PersonaRole.MANAGER ||
          item.role === Constants.PersonaRole.ASSISTANT,
      ) ?? team?.personas[0];
    if (team && persona) {
      await sendEmail(
        `Trial outcome from ${team.name}`,
        getTrialFailureResponse(profile.player?.role, goalCompletionPct),
        persona,
        profile.date,
        true,
      );
    }
  }

  const refreshed = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
    Constants.IPCRoute.PROFILES_CURRENT,
    refreshed,
  );
  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
}

export async function onTrialContractOffer(entry: Calendar) {
  const {
    teamId,
    playerId,
    response: payloadResponse = 1,
  } = JSON.parse(entry.payload ?? '{}') as {
    teamId?: number;
    playerId?: number;
    response?: TrialSuccessResponse;
  };
  if (!teamId || !playerId) return;
  const response: TrialSuccessResponse = [1, 2, 3].includes(payloadResponse) ? payloadResponse : 1;

  const [profile, team, player] = await Promise.all([
    DatabaseClient.prisma.profile.findFirst(),
    DatabaseClient.prisma.team.findUnique({
      where: { id: teamId },
      include: { personas: true },
    }),
    DatabaseClient.prisma.player.findUnique({ where: { id: playerId } }),
  ]);
  if (!profile || !team || !player || profile.playerId !== playerId) return;

  const expiresAt = addDays(profile.date, 7);
  const terms = rollTrialContractTerms(getTeamTierSlug(team.tier), response, player.role);
  const transfer = await DatabaseClient.prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.PLAYER_PENDING,
      from: { connect: { id: team.id } },
      target: { connect: { id: player.id } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.PLAYER_PENDING,
            wages: player.wages ?? 0,
            cost: player.cost ?? 0,
            contractYears: null,
            contractMonths: terms.contractMonths,
            expiresAt,
            offerType: 'TRIAL_CONTRACT',
            trialResponseTier: response,
            postBenchTerminationClause: terms.postBenchTerminationClause,
            postBenchTerminationMonths: terms.postBenchTerminationMonths,
            rosterStabilityClause: terms.rosterStabilityClause,
            rosterStabilityRequiredDepartures: terms.rosterStabilityRequiredDepartures,
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });
  const managementBoard = await DatabaseClient.prisma.persona.upsert({
    where: { name: `${team.name} Management Board` },
    update: { role: 'Management Board', team: { connect: { id: team.id } } },
    create: {
      name: `${team.name} Management Board`,
      role: 'Management Board',
      team: { connect: { id: team.id } },
    },
  });
  const coach =
    team.personas.find((item) => item.role === Constants.PersonaRole.MANAGER) ??
    team.personas.find((item) => item.role === Constants.PersonaRole.ASSISTANT) ??
    team.personas[0];
  await sendEmail(
    `Permanent contract offer from ${team.name}`,
    `${getTrialContractChatMessage(response, player.name, coach?.name ?? 'Head Coach', team.name)}\n\n<button className="contract-information-button" data-contract-information="true" data-transfer-id="${transfer.id}" data-team-id="${team.id}" data-team-name="${team.name}" data-team-blazon="${team.blazon ?? ''}" data-coach-name="${coach?.name ?? 'Head Coach'}" data-coach-signature-font="${coach?.signatureFont ?? ''}" data-contract-months="${terms.contractMonths}" data-player-role="${player.role ?? 'RIFLER'}" data-trial-response-tier="${response}" data-post-bench-clause="${terms.postBenchTerminationClause}" data-post-bench-months="${terms.postBenchTerminationMonths ?? ''}" data-roster-stability-clause="${terms.rosterStabilityClause}" data-roster-stability-required-departures="${terms.rosterStabilityRequiredDepartures ?? ''}" data-expires-at="${expiresAt.toISOString()}">Contract Offer</button>`,
    managementBoard,
    profile.date,
    true,
  );
  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
      date: expiresAt.toISOString(),
      payload: String(transfer.id),
    },
  });
  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
}

function directOfferResponse(performance: number | string): TrialSuccessResponse {
  if (typeof performance === 'string') {
    if (performance === 'absurd' || performance === 'excellent') return 3;
    if (performance === 'good') return 2;
    return 1;
  }
  if (performance >= 0.75) return 3;
  if (performance >= 0.5) return 2;
  return 1;
}

async function sendDirectContractOffer(params: {
  transfer: Prisma.TransferGetPayload<typeof Eagers.transfer>;
  team: {
    id: number;
    name: string;
    blazon?: string | null;
    parentTeamId?: number | null;
    parentTeam?: { id: number; name: string } | null;
    personas: Array<{ name: string; role: string; signatureFont?: string | null }>;
  };
  player: { name: string; role?: string | null };
  profileDate: Date;
  expiresAt: Date;
  contractMonths: number;
  response: TrialSuccessResponse;
  source: 'FACEIT' | 'LEAGUE';
  previousTierName?: string | null;
  copyVariant: number;
  clauses: ReturnType<typeof rollContractClauses>;
}) {
  const { transfer, team, player, expiresAt, clauses } = params;
  const managementBoard = await DatabaseClient.prisma.persona.upsert({
    where: { name: `${team.name} Management Board` },
    update: { role: 'Management Board', team: { connect: { id: team.id } } },
    create: {
      name: `${team.name} Management Board`,
      role: 'Management Board',
      team: { connect: { id: team.id } },
    },
  });
  const coach =
    team.personas.find((item) => item.role === Constants.PersonaRole.MANAGER) ??
    team.personas.find((item) => item.role === Constants.PersonaRole.ASSISTANT) ??
    team.personas[0];
  const offer = transfer.offers[0];
  const academyOpening = team.parentTeamId
    ? `Hello, **${player.name}**.\n\nWe have been impressed by your recent performances and would like to develop you further within our academy system.\n\nThe details are outlined in the attached contract.`
    : getDirectContractChatMessage(player.name, coach?.name ?? 'Head Coach', team.name);

  await sendEmail(
    `${team.parentTeamId ? 'Academy' : 'Permanent'} contract offer from ${team.name}`,
    `${academyOpening}\n\n<button className="contract-information-button" data-contract-information="true" data-transfer-id="${transfer.id}" data-team-id="${team.id}" data-team-name="${team.name}" data-team-blazon="${team.blazon ?? ''}" data-coach-name="${coach?.name ?? 'Head Coach'}" data-coach-signature-font="${coach?.signatureFont ?? ''}" data-contract-months="${params.contractMonths}" data-player-role="${player.role ?? 'RIFLER'}" data-trial-response-tier="${params.response}" data-offer-source="${params.source}" data-previous-tier-name="${params.previousTierName ?? ''}" data-copy-variant="${params.copyVariant}" data-post-bench-clause="${clauses.postBenchTerminationClause}" data-post-bench-months="${clauses.postBenchTerminationMonths ?? ''}" data-roster-stability-clause="${clauses.rosterStabilityClause}" data-roster-stability-required-departures="${clauses.rosterStabilityRequiredDepartures ?? ''}" data-academy-promotion-clause="${offer?.academyPromotionClause ?? ''}" data-academy-promotion-target="${offer?.academyPromotionTarget ?? ''}" data-academy-parent-name="${team.parentTeam?.name ?? ''}" data-expires-at="${expiresAt.toISOString()}">Contract Offer</button>`,
    managementBoard,
    params.profileDate,
    true,
  );
}

async function recordPlayerTeamMove(
  prisma: typeof DatabaseClient.prisma,
  params: {
    playerId: number;
    previousTeamId: number | null;
    previousTier: number | null;
    nextTeamId: number | null;
    nextTier: number | null;
    starter: boolean;
    date: Date;
  },
) {
  const { playerId, previousTeamId, previousTier, nextTeamId, nextTier, starter, date } = params;
  const openStints = await prisma.careerStint.findMany({
    where: { playerId, endedAt: null },
  });

  if (!openStints.length && previousTeamId != null && previousTeamId !== nextTeamId) {
    await prisma.careerStint.create({
      data: {
        playerId,
        teamId: previousTeamId,
        tier: previousTier,
        starter: true,
        startedAt: new Date(Constants.NewSaveSeasonStartDate),
        endedAt: date,
      },
    });
  } else {
    await closeOpenCareerStints(prisma, playerId, date);
  }

  await startCareerStint(prisma, {
    playerId,
    teamId: nextTeamId,
    tier: nextTier,
    starter,
    startedAt: date,
  });
}

function getTeamTierSlug(teamTierIdx: number | null | undefined): TierSlug | null {
  if (typeof teamTierIdx !== 'number') return null;
  if (teamTierIdx < 0 || teamTierIdx >= Constants.Prestige.length) return null;
  return Constants.Prestige[teamTierIdx] as TierSlug;
}

function getTeamTierName(teamTierIdx: number | null | undefined): string {
  const slug = getTeamTierSlug(teamTierIdx);
  if (!slug) return 'Unknown';
  return (Constants as any).IdiomaticTier?.[slug] ?? slug;
}
function normalizeRole(r: unknown): string {
  const role = String(r ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');

  // Older saves and a few import paths use AWPER/AWP/SNIPER interchangeably.
  // Keep one canonical internal role so every signing and promotion path uses
  // the same starter-slot rules.
  if (role === 'AWPER' || role === 'AWP' || role === 'SNIPER' || role === 'SNIPERPLAYER') {
    return 'SNIPER';
  }
  if (role === 'RIFLE' || role === 'RIFLER' || role === 'RIFLEPLAYER') return 'RIFLER';
  if (role === 'IGL' || role === 'IN GAME LEADER' || role === 'INGAMELEADER') return 'IGL';
  return role;
}

function isSniperRole(r: unknown): boolean {
  return normalizeRole(r) === 'SNIPER';
}

function resolveUserRole(profile: any, player: any): UserRole {
  const role = player?.role ?? profile?.player?.role ?? profile?.role;

  if (role === UserRole.IGL) return UserRole.IGL;
  if (role === UserRole.AWPER) return UserRole.AWPER;
  return UserRole.RIFLER;
}

function daysLeftOrHuge(contractEnd: Date | null | undefined, now: Date): number {
  if (!contractEnd) return 999999;
  return Math.max(0, differenceInDays(contractEnd, now));
}

/**
 * - AWPER => bench starter SNIPER
 * - IGL/RIFLER => bench starter RIFLER, preferring low XP; tie-break with shorter contract
 */
async function benchVictim(params: {
  prisma: typeof DatabaseClient.prisma;
  teamId: number;
  userRole: unknown;
  now: Date;
  incomingPlayerId: number;
}) {
  const { prisma, teamId, userRole, now, incomingPlayerId } = params;

  const destTeam = await prisma.team.findFirst({
    where: { id: teamId },
    select: {
      tier: true,
      players: {
        select: {
          id: true,
          role: true,
          starter: true,
          xp: true,
          contractEnd: true,
          transferListed: true,
          userControlled: true,
        },
      },
    },
  });

  if (!destTeam) return;

  const uRole = normalizeRole(userRole);
  const wantsSniperSlot = isSniperRole(uRole);

  const desiredVictimRole = wantsSniperSlot ? 'SNIPER' : 'RIFLER';

  // Candidates: starters with the desired role (excluding the incoming player defensively)
  let candidates = destTeam.players.filter(
    (p) => p.starter && p.id !== incomingPlayerId && normalizeRole(p.role) === desiredVictimRole,
  );

  // Fallback: if no role-matching starter exists, pick any starter (excluding incoming)
  if (!candidates.length) {
    candidates = destTeam.players.filter((p) => p.starter && p.id !== incomingPlayerId);
  }

  if (!candidates.length) return;

  // Selection rule:
  // Find min XP among candidates
  // Allow a small XP tolerance; within tolerance pick the shortest contract remaining
  const XP_TOLERANCE = 5;
  const minXp = Math.min(...candidates.map((c) => c.xp ?? 0));
  const nearMin = candidates.filter((c) => (c.xp ?? 0) <= minXp + XP_TOLERANCE);

  nearMin.sort((a, b) => {
    const aDays = daysLeftOrHuge(a.contractEnd as any, now);
    const bDays = daysLeftOrHuge(b.contractEnd as any, now);

    // Primary: shorter contract first
    if (aDays !== bDays) return aDays - bDays;

    // Secondary: lower XP
    return (a.xp ?? 0) - (b.xp ?? 0);
  });

  const victim = nearMin[0];
  if (!victim) return;

  await prisma.player.update({
    where: { id: victim.id },
    data: {
      starter: false,
      transferListed: true,
    },
  });
  await closeOpenCareerStints(prisma, victim.id, now);
  await startCareerStint(prisma, {
    playerId: victim.id,
    teamId,
    tier: destTeam.tier ?? null,
    starter: false,
    startedAt: now,
  });
  if (!victim.userControlled) {
    await scheduleNpcRetirementCheck(victim.id, now);
  }

  Engine.Runtime.Instance.log.info(
    'Bench victim: teamId=%d victimId=%d victimRole=%s (xp=%d) transferListed=true',
    teamId,
    victim.id,
    normalizeRole(victim.role),
    victim.xp ?? 0,
  );
}

/**
 * Promotes a benched/transfer-listed player to starter to fill the vacancy.
 *
 * - If outgoing user is AWPER => promote highest XP SNIPER
 * - Otherwise => promote highest XP RIFLER
 *
 * Prefer transferListed players first
 * fallback to any non-starter of the desired role.
 */
async function promoteReplacement(params: {
  prisma: typeof DatabaseClient.prisma;
  teamId: number;
  outgoingUserRole: unknown;
  now: Date;
  outgoingPlayerId: number;
  outgoingWasStarter: boolean;
}) {
  const { prisma, teamId, outgoingUserRole, now, outgoingPlayerId, outgoingWasStarter } = params;

  // No vacancy if the outgoing player wasn't a starter
  if (!outgoingWasStarter) return;

  const team = await prisma.team.findFirst({
    where: { id: teamId },
    select: {
      tier: true,
      players: {
        select: {
          id: true,
          role: true,
          starter: true,
          xp: true,
          contractEnd: true,
          transferListed: true,
        },
      },
    },
  });

  if (!team) return;

  const uRole = normalizeRole(outgoingUserRole);
  const outgoingWasAwper = isSniperRole(uRole);

  const desiredRole = outgoingWasAwper ? 'SNIPER' : 'RIFLER';

  let candidates = team.players.filter(
    (p) =>
      p.id !== outgoingPlayerId &&
      !p.starter &&
      p.transferListed &&
      normalizeRole(p.role) === desiredRole,
  );

  if (!candidates.length) {
    candidates = team.players.filter(
      (p) => p.id !== outgoingPlayerId && !p.starter && normalizeRole(p.role) === desiredRole,
    );
  }
  if (!candidates.length) {
    candidates = team.players.filter(
      (p) => p.id !== outgoingPlayerId && !p.starter && p.transferListed,
    );
  }

  if (!candidates.length) return;

  // Selection rule:
  // Highest XP first; tie-break with longer contract remaining
  candidates.sort((a, b) => {
    const aXp = a.xp ?? 0;
    const bXp = b.xp ?? 0;
    if (aXp !== bXp) return bXp - aXp;

    const aDays = daysLeftOrHuge(a.contractEnd as any, now);
    const bDays = daysLeftOrHuge(b.contractEnd as any, now);
    return bDays - aDays;
  });

  const promoted = candidates[0];
  if (!promoted) return;

  await prisma.player.update({
    where: { id: promoted.id },
    data: {
      starter: true,
      transferListed: false,
      lastOfferAt: null,
      contractBenchStartedAt: null,
    },
  });
  await closeOpenCareerStints(prisma, promoted.id, now);
  await startCareerStint(prisma, {
    playerId: promoted.id,
    teamId,
    tier: team.tier ?? null,
    starter: true,
    startedAt: now,
  });

  Engine.Runtime.Instance.log.info(
    'Promoted replacement: teamId=%d promotedId=%d promotedRole=%s (xp=%d) starter=true transferListed=false',
    teamId,
    promoted.id,
    normalizeRole(promoted.role),
    promoted.xp ?? 0,
  );
}

/**
 * Accepts a transfer offer that targets the user player.
 *
 * @param transferId             The transfer offer to parse.
 * @param notifyAcceptanceEmail  Notify the renderer immediately about the resulting message.
 * @function
 */
export async function acceptTransferOffer(transferId: number, notifyAcceptanceEmail = true) {
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();
  const oldTeamId = profile.teamId;

  const transfer = await DatabaseClient.prisma.transfer.findFirst({
    where: { id: transferId },
    include: {
      ...Eagers.transfer.include,
      offers: { orderBy: { id: 'desc' } },
    },
  });

  if (!transfer) return Promise.resolve();

  const latestPending = transfer.offers.find(
    (o) => o.status === Constants.TransferStatus.PLAYER_PENDING,
  );

  if (transfer.status !== Constants.TransferStatus.PLAYER_PENDING || !latestPending) {
    return Promise.resolve();
  }

  if (latestPending?.expiresAt && latestPending.expiresAt <= profile.date) {
    await onTransferOfferExpiryCheck({
      ...({} as any),
      payload: String(transfer.id),
    } as any);
    return Promise.resolve();
  }

  const fromTeamId = transfer.from?.id;
  if (!fromTeamId) {
    Engine.Runtime.Instance.log.warn(
      'acceptUserPlayerTransfer: transfer %d has no from team loaded. Skipping.',
      transferId,
    );
    return Promise.resolve();
  }

  // Only handle invites that target our user player.
  if (transfer.playerId !== profile.playerId) {
    Engine.Runtime.Instance.log.warn(
      'acceptUserPlayerTransfer: transfer %d does not target user player. Skipping.',
      transferId,
    );
    return Promise.resolve();
  }

  const [offer] = transfer.offers;

  // Extension detection:
  // If the offer comes from the user's CURRENT team, we treat it as a contract extension.
  const isExtension = profile.teamId != null && fromTeamId === profile.teamId;

  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;

  // Update transfer & this offer to accepted.
  await DatabaseClient.prisma.transfer.update({
    where: { id: transfer.id },
    data: {
      status: Constants.TransferStatus.PLAYER_ACCEPTED,
      offers: {
        update: {
          where: { id: offer.id },
          data: {
            status: Constants.TransferStatus.PLAYER_ACCEPTED,
          },
        },
      },
    },
  });

  await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: {
      faceitRecruitmentOutcome: null,
      faceitRecruitmentMatches: 0,
      faceitRecruitmentMinimumMatches: 0,
      faceitRecruitmentOutcomeBoost: 0,
    },
  });

  if (offer.offerType === 'TRIAL') {
    const trialSeries = offer.trialSeries ?? 3;
    if (offer.trialReplacedPlayerId) {
      await DatabaseClient.prisma.player.update({
        where: { id: offer.trialReplacedPlayerId },
        data: { starter: false },
      });
    }
    await DatabaseClient.prisma.profile.update({
      where: { id: profile.id },
      data: {
        team: { connect: { id: fromTeamId } },
        trialTeam: { connect: { id: fromTeamId } },
        trialSeriesTarget: trialSeries,
        trialSeriesPlayed: 0,
        trialGoalType: offer.trialGoalType,
        trialGoalValue: offer.trialGoalValue,
        trialReplacedPlayerId: offer.trialReplacedPlayerId,
        trialStartedAt: profile.date,
      },
    });
    const existingTrialStint = await DatabaseClient.prisma.careerStint.findFirst({
      where: { playerId: profile.playerId, teamId: fromTeamId, endedAt: null },
    });
    if (!existingTrialStint) {
      await DatabaseClient.prisma.careerStint.create({
        data: {
          playerId: profile.playerId,
          teamId: fromTeamId,
          tier: transfer.from.tier,
          starter: true,
          isTrial: true,
          trialSeriesTarget: trialSeries,
          startedAt: profile.date,
        },
      });
    } else {
      await DatabaseClient.prisma.careerStint.update({
        where: { id: existingTrialStint.id },
        data: { isTrial: true, trialSeriesTarget: trialSeries },
      });
    }

    const futureMatches = await DatabaseClient.prisma.match.findMany({
      where: {
        date: { gte: profile.date },
        status: Constants.MatchStatus.READY,
        matchType: { not: 'FACEIT_PUG' },
        competitors: { some: { teamId: fromTeamId } },
      },
      orderBy: { date: 'asc' },
      take: trialSeries,
      select: { id: true },
    });
    await DatabaseClient.prisma.calendar.updateMany({
      where: {
        payload: { in: futureMatches.map((match) => String(match.id)) },
        type: Constants.CalendarEntry.MATCHDAY_NPC,
        completed: false,
      },
      data: { type: Constants.CalendarEntry.MATCHDAY_USER },
    });

    const refreshedProfile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
    mainWindow?.send(Constants.IPCRoute.PROFILES_CURRENT, refreshedProfile);
    WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
    Engine.Runtime.Instance.log.info(
      '%s accepted a %d-series trial at %s.',
      profile.name,
      trialSeries,
      transfer.from.name,
    );
    return Promise.resolve();
  }

  // NOTE: For extensions we extend from max(now, current contract end).
  // For new signings we use "now".
  const years = offer.contractYears ?? 1;
  const contractEndFrom = (base: Date) =>
    offer.contractMonths != null ? addMonths(base, offer.contractMonths) : addYears(base, years);

  if (isExtension) {
    // Extension path: do NOT bench anyone, do NOT move teams, do NOT write a new stint.
    // We only extend the contract and reschedule contract-related calendar entries.

    // Load current player to base the extension on the current contract end (if still active).
    const currentPlayer = await DatabaseClient.prisma.player.findFirst({
      where: { id: transfer.playerId },
      select: {
        id: true,
        teamId: true,
        contractEnd: true,
        wages: true,
        cost: true,
      },
    });

    if (!currentPlayer) return Promise.resolve();

    if (currentPlayer.teamId !== profile.teamId) {
      Engine.Runtime.Instance.log.warn(
        'acceptTransferOffer: extension offer mismatch (player.teamId=%s profile.teamId=%s). Skipping.',
        String(currentPlayer.teamId),
        String(profile.teamId),
      );
      return Promise.resolve();
    }

    const baseDate =
      currentPlayer.contractEnd && currentPlayer.contractEnd > profile.date
        ? currentPlayer.contractEnd
        : profile.date;

    const contractEnd = contractEndFrom(baseDate);

    await DatabaseClient.prisma.player.update({
      where: { id: transfer.playerId },
      data: {
        contractEnd,
        postBenchTerminationClause: offer.postBenchTerminationClause,
        postBenchTerminationMonths: offer.postBenchTerminationMonths,
        rosterStabilityClause: offer.rosterStabilityClause,
        rosterStabilityRequiredDepartures:
          offer.rosterStabilityRequiredDepartures ?? (offer.rosterStabilityClause ? 3 : null),
        rosterStabilityTriggeredAt: null,
        academyPromotionClause: offer.academyPromotionClause,
        academyPromotionTarget: offer.academyPromotionTarget,
        academyPromotionPlayerId: offer.academyPromotionPlayerId,
        // keep current starter/transferListed/teamId as-is for an extension
      },
    });

    const extensionRoster = await DatabaseClient.prisma.player.findMany({
      where: { teamId: fromTeamId, starter: true, transferListed: false },
      select: { id: true },
    });
    await DatabaseClient.prisma.player.update({
      where: { id: transfer.playerId },
      data: {
        contractRosterBaseline: offer.rosterStabilityClause
          ? JSON.stringify(
              extensionRoster
                .filter((item) => item.id !== transfer.playerId)
                .map((item) => item.id),
            )
          : null,
      },
    });

    // Schedule contract expiry event in the calendar.
    await DatabaseClient.prisma.calendar.deleteMany({
      where: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
        completed: false,
        payload: String(transfer.playerId),
        date: { gte: profile.date.toISOString() },
      },
    });
    await DatabaseClient.prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
        date: contractEnd.toISOString(),
        payload: String(transfer.playerId),
      },
    });

    const EXT_DAYS = Constants.PlayerContractSettings.EXTENSION_EVAL_DAYS_BEFORE_END;
    const extensionEvalDate = addDays(contractEnd, -EXT_DAYS);
    if (extensionEvalDate > profile.date) {
      await DatabaseClient.prisma.calendar.deleteMany({
        where: {
          type: Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
          completed: false,
          payload: String(transfer.playerId),
          date: { gte: profile.date.toISOString() },
        },
      });
      await DatabaseClient.prisma.calendar.create({
        data: {
          type: Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
          date: extensionEvalDate.toISOString(),
          payload: String(transfer.playerId),
        },
      });
    }

    // Schedule weekly contract review (bench/kick evaluation)
    const firstReviewDate = addDays(profile.date, 7);
    await DatabaseClient.prisma.calendar.deleteMany({
      where: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
        completed: false,
        payload: String(transfer.playerId),
        date: { gte: profile.date.toISOString() },
      },
    });
    await DatabaseClient.prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
        date: firstReviewDate.toISOString(),
        payload: String(transfer.playerId),
      },
    });

    // Reject any other pending offers for this player.
    const otherTransfers = await DatabaseClient.prisma.transfer.findMany({
      where: {
        id: { not: transfer.id },
        playerId: transfer.playerId,
        status: {
          in: [Constants.TransferStatus.TEAM_PENDING, Constants.TransferStatus.PLAYER_PENDING],
        },
      },
    });

    if (otherTransfers.length) {
      await Promise.all([
        DatabaseClient.prisma.transfer.updateMany({
          where: { id: { in: otherTransfers.map((t) => t.id) } },
          data: { status: Constants.TransferStatus.PLAYER_REJECTED },
        }),
        DatabaseClient.prisma.offer.updateMany({
          where: { transferId: { in: otherTransfers.map((t) => t.id) } },
          data: { status: Constants.TransferStatus.PLAYER_REJECTED },
        }),
      ]);
    }

    const refreshedProfile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
    mainWindow?.send(Constants.IPCRoute.PROFILES_CURRENT, refreshedProfile);

    WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);

    const coach =
      transfer.from.personas.find(
        (persona) =>
          persona.role === Constants.PersonaRole.MANAGER ||
          persona.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.from.personas[0];
    if (coach) {
      setTimeout(() => {
        void sendEmail(
          `Glad to have you staying with ${transfer.from.name}`,
          `Glad to have you staying with us! I've really enjoyed working with you so far, and I'm happy we'll get to continue this journey together. You've made great progress, and I still see a lot of potential in you. I'm excited to see how much further you can go, and I'll do everything I can to help you take that next step. Let's keep building on what we've achieved and aim even higher!`,
          coach,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error(
            'Could not send coach contract-extension acceptance message.',
            error,
          ),
        );
      }, 5_000);
    }

    Engine.Runtime.Instance.log.info(
      '%s accepted a contract extension at %s (years=%d).',
      profile.name,
      transfer.from.name,
      years,
    );

    return Promise.resolve();
  }

  // Normal signing path
  const contractEnd = contractEndFrom(profile.date);

  if (offer.offerType === 'ACADEMY_PROMOTION_USER' && offer.academyPromotionPlayerId) {
    const benched = await DatabaseClient.prisma.player.updateMany({
      where: {
        id: offer.academyPromotionPlayerId,
        teamId: fromTeamId,
        starter: true,
        userControlled: false,
      },
      data: { starter: false, transferListed: true, lastOfferAt: profile.date },
    });
    if (benched.count === 0) {
      await benchVictim({
        prisma: DatabaseClient.prisma,
        teamId: fromTeamId,
        userRole: (profile as any)?.player?.role,
        now: profile.date,
        incomingPlayerId: transfer.playerId,
      });
    }
  } else {
    await benchVictim({
      prisma: DatabaseClient.prisma,
      teamId: fromTeamId,
      userRole: (profile as any)?.player?.role,
      now: profile.date,
      incomingPlayerId: transfer.playerId,
    });
  }

  const now = profile.date;
  const destTeam = await DatabaseClient.prisma.team.findFirst({
    where: { id: fromTeamId },
    select: { tier: true },
  });
  const destTierIdx = typeof destTeam?.tier === 'number' ? destTeam.tier : null;

  await recordPlayerTeamMove(DatabaseClient.prisma, {
    playerId: transfer.playerId,
    previousTeamId: oldTeamId,
    previousTier: profile.team?.tier ?? null,
    nextTeamId: fromTeamId,
    nextTier: destTierIdx,
    starter: true,
    date: now,
  });

  //Connect the player to the new team.
  await DatabaseClient.prisma.player.update({
    where: { id: transfer.playerId },
    data: {
      transferListed: false,
      starter: true,
      team: { connect: { id: fromTeamId } },
      contractEnd,
      postBenchTerminationClause: offer.postBenchTerminationClause,
      postBenchTerminationMonths: offer.postBenchTerminationMonths,
      rosterStabilityClause: offer.rosterStabilityClause,
      rosterStabilityRequiredDepartures:
        offer.rosterStabilityRequiredDepartures ?? (offer.rosterStabilityClause ? 3 : null),
      rosterStabilityTriggeredAt: null,
      academyPromotionClause:
        offer.offerType === 'ACADEMY_PROMOTION_USER' ? null : offer.academyPromotionClause,
      academyPromotionTarget:
        offer.offerType === 'ACADEMY_PROMOTION_USER' ? null : offer.academyPromotionTarget,
      academyPromotionPlayerId:
        offer.offerType === 'ACADEMY_PROMOTION_USER' ? null : offer.academyPromotionPlayerId,
      contractBenchStartedAt: null,
      performanceReviewPoorStreak: 0,
      performanceReviewLastScore: null,
      performanceReviewLastAt: null,
    },
  });

  const contractRoster = await DatabaseClient.prisma.player.findMany({
    where: { teamId: fromTeamId, starter: true, transferListed: false },
    select: { id: true },
  });
  await DatabaseClient.prisma.player.update({
    where: { id: transfer.playerId },
    data: {
      contractRosterBaseline: offer.rosterStabilityClause
        ? JSON.stringify(
            contractRoster.filter((item) => item.id !== transfer.playerId).map((item) => item.id),
          )
        : null,
    },
  });

  // Update profile.teamId so the game knows you're now on a team.
  const updatedProfile = await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: {
      team: {
        connect: { id: fromTeamId },
      },
    },
    include: { player: true, team: true },
  });

  // Notify renderer so UI updates immediately.
  if (mainWindow) {
    mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, updatedProfile);
  }

  await recalculateTeamCountryIdentity(fromTeamId);

  // Schedule contract expiry event in the calendar.
  await DatabaseClient.prisma.calendar.deleteMany({
    where: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
      completed: false,
      payload: String(transfer.playerId),
      date: { gte: profile.date.toISOString() },
    },
  });
  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
      date: contractEnd.toISOString(),
      payload: String(transfer.playerId),
    },
  });

  const EXT_DAYS = Constants.PlayerContractSettings.EXTENSION_EVAL_DAYS_BEFORE_END;
  const extensionEvalDate = addDays(contractEnd, -EXT_DAYS);
  if (extensionEvalDate > profile.date) {
    await DatabaseClient.prisma.calendar.deleteMany({
      where: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
        completed: false,
        payload: String(transfer.playerId),
        date: { gte: profile.date.toISOString() },
      },
    });
    await DatabaseClient.prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
        date: extensionEvalDate.toISOString(),
        payload: String(transfer.playerId),
      },
    });
  }

  // Schedule weekly contract review (bench/kick evaluation)
  const firstReviewDate = addDays(profile.date, 7);
  await DatabaseClient.prisma.calendar.deleteMany({
    where: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
      completed: false,
      payload: String(transfer.playerId),
      date: { gte: profile.date.toISOString() },
    },
  });
  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
      date: firstReviewDate.toISOString(),
      payload: String(transfer.playerId),
    },
  });

  const scoutingDate = addDays(profile.date, 7);
  // Remove any existing future scouting checks for this player
  await DatabaseClient.prisma.calendar.deleteMany({
    where: {
      type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
      completed: false,
      payload: String(profile.playerId),
      date: { gte: profile.date.toISOString() },
    },
  });
  // Create the first scouting check
  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
      date: scoutingDate.toISOString(),
      payload: String(profile.playerId),
    },
  });

  // Mark future matches for this team as user matchdays.
  const today = profile.date;
  const futureMatches = await DatabaseClient.prisma.match.findMany({
    where: {
      date: { gte: today.toISOString() },
      competitors: {
        some: { teamId: fromTeamId },
      },
    },
  });

  // If we switched teams, revert the old teams remaining USER matchdays back to NPC
  if (oldTeamId != null && oldTeamId !== fromTeamId) {
    const oldFutureMatches = await DatabaseClient.prisma.match.findMany({
      where: {
        date: { gte: today.toISOString() },
        competitors: { some: { teamId: oldTeamId } },
      },
      select: { id: true },
    });

    const oldMatchIds = oldFutureMatches.map((m) => String(m.id));

    if (oldMatchIds.length) {
      await DatabaseClient.prisma.calendar.updateMany({
        where: {
          payload: { in: oldMatchIds },
          date: { gte: today.toISOString() },
          type: Constants.CalendarEntry.MATCHDAY_USER,
        },
        data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
      });
    }
  }

  if (futureMatches.length) {
    const matchIds = futureMatches.map((m) => String(m.id));

    await DatabaseClient.prisma.calendar.updateMany({
      where: {
        payload: { in: matchIds },
        date: { gte: today.toISOString() },
        type: {
          in: [Constants.CalendarEntry.MATCHDAY_NPC, Constants.CalendarEntry.MATCHDAY_USER],
        },
      },
      data: { type: Constants.CalendarEntry.MATCHDAY_USER },
    });
  }

  // Reject any other pending offers for this player.
  const otherTransfers = await DatabaseClient.prisma.transfer.findMany({
    where: {
      id: { not: transfer.id },
      playerId: transfer.playerId,
      status: {
        in: [Constants.TransferStatus.TEAM_PENDING, Constants.TransferStatus.PLAYER_PENDING],
      },
    },
  });

  if (otherTransfers.length) {
    await Promise.all([
      DatabaseClient.prisma.transfer.updateMany({
        where: { id: { in: otherTransfers.map((t) => t.id) } },
        data: { status: Constants.TransferStatus.PLAYER_REJECTED },
      }),
      DatabaseClient.prisma.offer.updateMany({
        where: { transferId: { in: otherTransfers.map((t) => t.id) } },
        data: { status: Constants.TransferStatus.PLAYER_REJECTED },
      }),
    ]);
  }

  const persona =
    transfer.from?.personas?.find(
      (p) => p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
    ) ?? transfer.from?.personas?.[0];
  if (!persona) return Promise.resolve();

  const isTrialContract = offer.offerType === 'TRIAL_CONTRACT';
  const isAcademyContract = transfer.from.parentTeamId != null;
  const isAcademyPromotion = offer.offerType === 'ACADEMY_PROMOTION_USER';
  let acceptanceEmail;
  if (isAcademyPromotion) {
    const academyCoach =
      transfer.to?.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.to?.personas[0];
    const seniorCoach =
      transfer.from.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.from.personas[0];

    if (seniorCoach) {
      setTimeout(() => {
        void sendEmail(
          `Welcome to ${transfer.from.name}`,
          `Welcome to the main team! I've been following your progress in the academy for a while now, and I'm really impressed with how far you've come. You've worked hard to earn this opportunity, and I'm excited to finally have you on the roster. It's a big step up, and the expectations will be higher, but I believe you've got what it takes to compete against the best in the world. I'm looking forward to working with you and helping you reach that next level. Let's get to work!`,
          seniorCoach,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error('Could not send senior coach welcome message.', error),
        );
      }, 10_000);
    }

    if (academyCoach) {
      setTimeout(() => {
        void sendEmail(
          `Congratulations on your promotion to ${transfer.from.name}`,
          `Congratulations on your promotion to the main team! You've worked hard throughout your time in the academy, and you've proven that you're ready to take the next step. It's been a pleasure watching you develop and grow as a player. You've earned this opportunity, and I'm confident you'll make the most of it. Good luck!`,
          academyCoach,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error(
            'Could not send academy coach promotion message.',
            error,
          ),
        );
      }, 15_000);
    }
  } else if (isAcademyContract) {
    const academyCoach =
      transfer.from.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.from.personas[0];
    if (academyCoach) {
      setTimeout(() => {
        void sendEmail(
          `Welcome to ${transfer.from.name}`,
          `Hey **${profile.player?.name ?? profile.name}**,\n\nWelcome to **${transfer.from.name}**! We're excited to have you on board. My goal is to help you develop as a player, reach your full potential, and prepare you for the highest level of competition. I want to get you ready for the biggest tournaments and ultimately give you the opportunity to earn your spot on the main team. I'm looking forward to working with you and seeing how far you can go!`,
          academyCoach,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error('Could not send academy coach welcome message.', error),
        );
      }, 5_000);
    }
  } else if (isTrialContract) {
    acceptanceEmail = await sendEmail(
      `Welcome to ${transfer.from.name}`,
      getTrialContractDecisionMessage(
        (offer.trialResponseTier as TrialSuccessResponse) ?? 1,
        profile.player?.role,
        true,
      ),
      persona,
      profile.date,
      notifyAcceptanceEmail,
    );
  }

  Engine.Runtime.Instance.log.info(
    '%s joined %s via player-career invite.',
    profile.name,
    transfer.from.name,
  );

  return acceptanceEmail;
}

/**
 * Reject a transfer offer that targets the user player.
 */
export async function rejectTransferOffer(transferId: number, notifyResponseEmail = true) {
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  const transfer = await DatabaseClient.prisma.transfer.findFirst({
    where: { id: transferId },
    include: {
      ...Eagers.transfer.include,
      offers: { orderBy: { id: 'desc' } },
    },
  });

  if (!transfer) return Promise.resolve();

  const latestPending = transfer.offers.find(
    (o) => o.status === Constants.TransferStatus.PLAYER_PENDING,
  );

  if (latestPending?.expiresAt && latestPending.expiresAt <= profile.date) {
    await onTransferOfferExpiryCheck({
      ...({} as any),
      payload: String(transfer.id),
    } as any);
    return Promise.resolve();
  }

  if (transfer.playerId !== profile.playerId) {
    Engine.Runtime.Instance.log.warn(
      'rejectUserPlayerTransfer: transfer %d does not target user player. Skipping.',
      transferId,
    );
    return Promise.resolve();
  }

  // Extension detection:
  // If the offer comes from the user's CURRENT team, we treat it as a contract extension.
  const fromTeamId = transfer.from?.id;
  const isExtension = profile.teamId != null && fromTeamId != null && fromTeamId === profile.teamId;

  const [offer] = transfer.offers;

  await DatabaseClient.prisma.transfer.update({
    where: { id: transfer.id },
    data: {
      status: Constants.TransferStatus.PLAYER_REJECTED,
      offers: {
        update: {
          where: { id: offer.id },
          data: {
            status: Constants.TransferStatus.PLAYER_REJECTED,
          },
        },
      },
    },
  });

  if (!isExtension) {
    const recovery =
      offer.offerType === 'TRIAL'
        ? { outcome: 'TRIAL_DECLINED', boost: 0 }
        : offer.offerType === 'TRIAL_CONTRACT'
          ? { outcome: 'TRIAL_CONTRACT_DECLINED', boost: 10 }
          : { outcome: 'PERMANENT_DECLINED', boost: 5 };
    await DatabaseClient.prisma.profile.update({
      where: { id: profile.id },
      data: {
        faceitRecruitmentOutcome: recovery.outcome,
        faceitRecruitmentMatches: 0,
        faceitRecruitmentMinimumMatches: 3,
        faceitRecruitmentOutcomeBoost: recovery.boost,
      },
    });
  }

  const persona =
    transfer.from.personas.find(
      (p) => p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
    ) ?? transfer.from.personas[0];

  if (isExtension) {
    if (persona) {
      setTimeout(() => {
        void sendEmail(
          `Your contract decision at ${transfer.from.name}`,
          `I'm sad to hear you've decided not to extend your contract, but I respect your decision. It's been a pleasure working with you, and I've really enjoyed seeing you grow as a player. You've put in a lot of hard work during your time here, and I hope you'll carry that experience with you wherever you go next. I would've loved to continue working together, but I understand that you want to take your career in a different direction. Thanks for everything, and I wish you nothing but the best in your next chapter!`,
          persona,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error(
            'Could not send coach contract-extension decline message.',
            error,
          ),
        );
      }, 5_000);
    }

    Engine.Runtime.Instance.log.info(
      'User rejected contract extension from %s (transfer %d).',
      transfer.from.name,
      transfer.id,
    );

    return Promise.resolve();
  }
  if (offer.offerType === 'TRIAL') {
    return Promise.resolve();
  }
  if (offer.offerType === 'TRIAL_CONTRACT') {
    const responseEmail = await sendEmail(
      `Contract offer decision from ${transfer.from.name}`,
      getTrialContractDecisionMessage(
        (offer.trialResponseTier as TrialSuccessResponse) ?? 1,
        profile.player?.role,
        false,
      ),
      persona,
      profile.date,
      notifyResponseEmail,
    );
    return responseEmail;
  }
  if (offer.offerType === 'ACADEMY_PROMOTION_USER') {
    const academyCoach =
      transfer.to?.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.to?.personas[0];
    if (academyCoach) {
      setTimeout(() => {
        void sendEmail(
          `Your promotion decision`,
          `I respect your decision to decline the promotion to the main team, although I am disappointed that our journey together ends here. You've shown great dedication and growth throughout your time in the academy, and I am proud of the progress you've made. While I had hoped to see you take the next step with us, I understand that every player has their own path. Good luck!`,
          academyCoach,
          profile.date,
        ).catch((error) =>
          Engine.Runtime.Instance.log.error(
            'Could not send academy coach promotion-decline message.',
            error,
          ),
        );
      }, 5_000);
    }
    return Promise.resolve();
  }
  Engine.Runtime.Instance.log.info(
    'User rejected invite from %s (transfer %d).',
    transfer.from.name,
    transfer.id,
  );
  return Promise.resolve();
}

function getPerformanceCoachMessageValues(params: {
  profile: any;
  team: any;
  coach: any;
  evaluation: UserPerformanceEvaluation;
  poorReviewCount: number;
  replacement?: { name?: string | null; role?: string | null } | null;
}): PlayerPerformanceMessageValues {
  const { profile, team, coach, evaluation, poorReviewCount, replacement = null } = params;
  const role = normalizeRole(profile.player?.role);
  const displayRole = role === 'SNIPER' ? 'AWPer' : role === 'IGL' ? 'IGL' : 'Rifler';
  const replacementRole = normalizeRole(replacement?.role);
  const displayReplacementRole =
    replacementRole === 'SNIPER' ? 'AWPer' : replacementRole === 'IGL' ? 'IGL' : 'Rifler';
  const percentage = (value: number | null) =>
    value == null ? 'N/A' : `${Math.round(value * 100)}%`;
  const signedRating = (value: number | null) => {
    if (value == null || Math.abs(value) < 0.005) return 'stable';
    return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
  };
  const resultsDelta =
    evaluation.resultsDelta == null
      ? 'N/A'
      : `${evaluation.resultsDelta >= 0 ? '+' : ''}${Math.round(
          evaluation.resultsDelta * 100,
        )} percentage points`;

  return {
    playerName: profile.player?.name ?? profile.name ?? 'Player',
    teamName: team.name,
    coachName: coach.name,
    role: displayRole,
    tierName: getTeamTierName(team.tier),
    rating: evaluation.rating?.toFixed(2) ?? 'N/A',
    maps: String(evaluation.maps),
    matches: String(evaluation.matches),
    recentFiveRating: evaluation.recentFiveRating?.toFixed(2) ?? 'N/A',
    previousTenRating: evaluation.previousRating?.toFixed(2) ?? 'N/A',
    ratingTrend: signedRating(evaluation.ratingTrend),
    actualWinRate: percentage(evaluation.actualWinRate),
    expectedWinRate: percentage(evaluation.expectedWinRate),
    resultsDelta,
    performanceScore: `${Math.round(evaluation.performanceScore * 100)}/100`,
    poorReviewCount: String(poorReviewCount),
    requiredReviewCount: String(evaluation.poorReviewsRequired),
    replacementName: replacement?.name ?? 'the incoming player',
    replacementRole: displayReplacementRole,
  };
}

function getPerformanceCoachMessage(params: {
  context: PlayerPerformanceMessageContext;
  profile: any;
  team: any;
  coach: any;
  evaluation: UserPerformanceEvaluation;
  poorReviewCount: number;
  now: Date;
  replacement?: { name?: string | null; role?: string | null } | null;
}) {
  const seed =
    Number(params.profile.player?.id ?? params.profile.playerId ?? 0) * 31 +
    Math.floor(params.now.getTime() / 86_400_000) +
    params.poorReviewCount * 7;
  let variation = Math.abs(seed) % 3;
  if (
    params.context === 'initial-warning' &&
    normalizeRole(params.profile.player?.role) !== 'IGL' &&
    params.evaluation.maps < 15 &&
    variation === 1
  ) {
    variation = 0;
  }
  return getPlayerPerformanceCoachMessage({
    context: params.context,
    role: params.profile.player?.role,
    variation,
    values: getPerformanceCoachMessageValues(params),
  });
}

/**
 * Benches the user player
 * - starter=false, transferListed=true
 * - convert future MATCHDAY_USER -> MATCHDAY_NPC for this team
 * - send PlayerBenched email with the role-aware performance evidence
 */
export async function benchUserPlayer(params: {
  teamId: number;
  playerId: number;
  now: Date;
  reason?: string;
  suppressEmail?: boolean;
  performance?: UserPerformanceEvaluation | null;
}) {
  const { teamId, playerId, now, reason, suppressEmail = false, performance = null } = params;
  const prisma = DatabaseClient.prisma;

  const profile = await prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  // Safety: only act on the user player + current team context
  if (profile.playerId !== playerId) return Promise.resolve();
  if (profile.teamId !== teamId) return Promise.resolve();

  // Load team for tier/personas
  const team = await prisma.team.findFirst({
    where: { id: teamId },
    include: { personas: true },
  });
  if (!team) return Promise.resolve();

  const outgoing = await prisma.player.findFirst({
    where: { id: playerId },
    select: { starter: true, role: true },
  });

  // Update player status
  await prisma.player.update({
    where: { id: playerId },
    data: {
      starter: false,
      transferListed: true,
      contractBenchStartedAt: now,
      performanceReviewLastAt: now,
      ...(performance ? { performanceReviewLastScore: performance.performanceScore } : {}),
    },
  });
  await closeOpenCareerStints(prisma, playerId, now);
  await startCareerStint(prisma, {
    playerId,
    teamId,
    tier: team.tier ?? null,
    starter: false,
    startedAt: now,
  });

  await promoteReplacement({
    prisma,
    teamId,
    outgoingUserRole: outgoing?.role ?? (profile as any)?.player?.role,
    now,
    outgoingPlayerId: playerId,
    outgoingWasStarter: !!outgoing?.starter,
  });

  // Convert future matchdays for this team from USER -> NPC
  const futureMatches = await prisma.match.findMany({
    where: {
      date: { gte: now.toISOString() },
      competitors: { some: { teamId } },
    },
    select: { id: true },
  });

  const matchIds = futureMatches.map((m) => String(m.id));
  if (matchIds.length) {
    await prisma.calendar.updateMany({
      where: {
        payload: { in: matchIds },
        date: { gte: now.toISOString() },
        type: Constants.CalendarEntry.MATCHDAY_USER,
      },
      data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
    });
  }

  const tierName = getTeamTierName(team.tier);

  const standingScore = await computeTeamStandingScore({ ...profile, teamId });
  const formScore = await computeTeamFormScore({ ...profile, teamId }, 5);

  // Email
  const locale = getLocale(profile);
  const persona =
    team.personas.find(
      (p) => p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
    ) ?? team.personas[0];

  if (!suppressEmail && persona && (performance || (locale.templates as any).PlayerBenched)) {
    const coachMessage = performance
      ? getPerformanceCoachMessage({
          context: 'performance-benching',
          profile,
          team,
          coach: persona,
          evaluation: performance,
          poorReviewCount: profile.player?.performanceReviewPoorStreak ?? 0,
          now,
        })
      : null;
    const email = await sendEmail(
      coachMessage?.subject ??
        Sqrl.render((locale.templates as any).PlayerBenched.SUBJECT, { profile, team }),
      coachMessage?.content ??
        Sqrl.render((locale.templates as any).PlayerBenched.CONTENT, {
          profile,
          team,
          tierName,
          rating: 'N/A',
          maps: 0,
          matches: 0,
          actualWinRate: 'N/A',
          expectedWinRate: 'N/A',
          performanceScore: 'N/A',
        }),
      persona,
      now,
      false,
    );
    setTimeout(() => {
      WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
        Constants.IPCRoute.EMAILS_NEW,
        email,
      );
    }, 7_500);
  }

  const refreshedProfile = await prisma.profile.findFirst(Eagers.profile);
  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;
  if (mainWindow && refreshedProfile) {
    mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, refreshedProfile);
    mainWindow.send(Constants.IPCRoute.WINDOW_SEND, {
      target: '/benched-reveal',
      payload: { teamName: team.name, teamBlazon: team.blazon },
    });
  }

  Engine.Runtime.Instance.log.info(
    'benchUserPlayer: playerId=%d teamId=%d tier=%s rating=%s score=%s standing=%s form=%s reason=%s',
    playerId,
    teamId,
    tierName,
    performance?.rating?.toFixed(2) ?? 'N/A',
    performance?.performanceScore.toFixed(3) ?? 'N/A',
    Number(standingScore).toFixed(2),
    Number(formScore).toFixed(2),
    reason ?? '',
  );

  return Promise.resolve();
}

async function notifyUserBenchedByRosterMove(params: {
  teamId: number;
  playerId: number;
  replacementPlayerId: number;
  now: Date;
}) {
  const { teamId, playerId, replacementPlayerId, now } = params;
  const prisma = DatabaseClient.prisma;
  const [profile, team, starterStint, player, replacement] = await Promise.all([
    prisma.profile.findFirst(Eagers.profile),
    prisma.team.findUnique({ where: { id: teamId }, include: { personas: true } }),
    prisma.careerStint.findFirst({
      where: { playerId, teamId, starter: true, endedAt: { not: null } },
      orderBy: { endedAt: 'desc' },
      select: { startedAt: true },
    }),
    prisma.player.findUnique({
      where: { id: playerId },
      select: { role: true, performanceReviewPoorStreak: true },
    }),
    prisma.player.findUnique({
      where: { id: replacementPlayerId },
      select: { name: true, role: true },
    }),
  ]);
  if (!profile || profile.playerId !== playerId || profile.teamId !== teamId || !team || !player) {
    return;
  }

  const performance = await evaluateUserPerformance({
    playerId,
    teamId,
    role: player.role,
    since: starterStint?.startedAt,
  });
  await prisma.player.update({
    where: { id: playerId },
    data: {
      contractBenchStartedAt: now,
      performanceReviewLastAt: now,
      performanceReviewLastScore: performance.performanceScore,
    },
  });

  const futureMatches = await prisma.match.findMany({
    where: { date: { gte: now.toISOString() }, competitors: { some: { teamId } } },
    select: { id: true },
  });
  const matchIds = futureMatches.map((match) => String(match.id));
  if (matchIds.length) {
    await prisma.calendar.updateMany({
      where: {
        payload: { in: matchIds },
        date: { gte: now.toISOString() },
        type: Constants.CalendarEntry.MATCHDAY_USER,
      },
      data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
    });
  }

  const persona =
    team.personas.find(
      (item) =>
        item.role === Constants.PersonaRole.MANAGER ||
        item.role === Constants.PersonaRole.ASSISTANT,
    ) ?? team.personas[0];
  if (persona) {
    const coachMessage = getPerformanceCoachMessage({
      context: 'replacement-benching',
      profile,
      team,
      coach: persona,
      evaluation: performance,
      poorReviewCount: player.performanceReviewPoorStreak ?? 0,
      replacement,
      now,
    });
    const email = await sendEmail(
      coachMessage.subject,
      coachMessage.content,
      persona,
      now,
      false,
    );
    setTimeout(() => {
      WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
        Constants.IPCRoute.EMAILS_NEW,
        email,
      );
    }, 7_500);
  }

  const refreshedProfile = await prisma.profile.findFirst(Eagers.profile);
  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;
  if (mainWindow && refreshedProfile) {
    mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, refreshedProfile);
    mainWindow.send(Constants.IPCRoute.WINDOW_SEND, {
      target: '/benched-reveal',
      payload: { teamName: team.name, teamBlazon: team.blazon },
    });
  }
}

/**
 * Kicks the user player
 * - profile.teamId=null
 * - close open career stints
 * - revert future matchdays for old team to NPC
 * - delete future contract calendar entries
 */
export async function kickUserPlayer(params: {
  teamId: number;
  playerId: number;
  now: Date;
  currentEntryId?: number;
  reason?: string;
}) {
  const { teamId, playerId, now, reason } = params;
  const prisma = DatabaseClient.prisma;

  const profile = await prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  // Safety: only act on the user player + current team context
  if (profile.playerId !== playerId) return Promise.resolve();
  if (profile.teamId !== teamId) return Promise.resolve();

  // Load team context for email/persona before we detach
  const team = await prisma.team.findFirst({
    where: { id: teamId },
    include: { personas: true },
  });

  const tierName = team ? getTeamTierName(team.tier) : 'Unknown';

  const outgoing = await prisma.player.findFirst({
    where: { id: playerId },
    select: { starter: true, role: true },
  });

  // Detach player from team and wipe contract
  await prisma.player.update({
    where: { id: playerId },
    data: {
      teamId: null,
      contractEnd: null,
      transferListed: true,
      starter: false,
    },
  });

  await promoteReplacement({
    prisma,
    teamId,
    outgoingUserRole: outgoing?.role ?? (profile as any)?.player?.role,
    now,
    outgoingPlayerId: playerId,
    outgoingWasStarter: !!outgoing?.starter,
  });

  // Update profile teamId
  const updatedProfile = await prisma.profile.update({
    where: { id: profile.id },
    data: {
      teamId: null,
      faceitRecruitmentOutcome: 'TEAM_EXIT',
      faceitRecruitmentMatches: 0,
      faceitRecruitmentMinimumMatches: 3,
      faceitRecruitmentOutcomeBoost: 5,
    },
    include: { player: true, team: true },
  });

  // Close open career stints
  await closeOpenCareerStints(prisma, playerId, now);

  // Revert future matchdays for old team back to NPC
  const oldFutureMatches = await prisma.match.findMany({
    where: {
      date: { gte: now.toISOString() },
      competitors: { some: { teamId } },
    },
    select: { id: true },
  });

  const oldMatchIds = oldFutureMatches.map((m) => String(m.id));
  if (oldMatchIds.length) {
    await prisma.calendar.updateMany({
      where: {
        payload: { in: oldMatchIds },
        date: { gte: now.toISOString() },
        type: Constants.CalendarEntry.MATCHDAY_USER,
      },
      data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
    });
  }

  // Delete any future contract-related calendar entries for this player
  const nowIso = now.toISOString();
  await prisma.calendar.updateMany({
    where: {
      completed: false,
      payload: String(playerId),
      type: {
        in: [
          Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
          Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
          Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
        ],
      },
      date: { gt: nowIso },
    },
    data: { completed: true },
  });

  // Push profile update to renderer
  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;
  if (mainWindow) {
    mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, updatedProfile);
  }

  // Email
  let kd = 1;
  let matchesPlayed = 0;
  let standingScore = 0.5;
  let formScore = 0.5;

  try {
    const leagueRecent = await LeagueStats.computeLeagueLifetimeStats(teamId, playerId, 30);
    kd = leagueRecent.kdRatio ?? 1;
    matchesPlayed = leagueRecent.matchesPlayed ?? 0;
  } catch (_) {}

  try {
    standingScore = await computeTeamStandingScore({ ...profile, teamId });
    formScore = await computeTeamFormScore({ ...profile, teamId }, 5);
  } catch (_) {}

  if (team?.personas?.length) {
    const persona =
      team.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? team.personas[0];

    const locale = getLocale(profile);

    const tpl =
      (locale.templates as any).PlayerKicked ?? (locale.templates as any).ContractTerminatedEarly;

    if (persona && tpl) {
      await sendEmail(
        Sqrl.render(tpl.SUBJECT, { profile, team, tierName }),
        Sqrl.render(tpl.CONTENT, {
          profile,
          team,
          tierName,
        }),
        persona,
        now,
        true,
      );
    }
  }

  Engine.Runtime.Instance.log.info(
    'kickUserPlayer: playerId=%d oldTeamId=%d tier=%s kd=%s standing=%s form=%s reason=%s',
    playerId,
    teamId,
    tierName,
    Number(kd).toFixed(2),
    Number(standingScore).toFixed(2),
    Number(formScore).toFixed(2),
  );

  return Promise.resolve();
}

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}

async function computeTeamStandingScore(profile: any) {
  const prisma = DatabaseClient.prisma;

  // Find the active league competition that includes the user's team
  const competition = await prisma.competition.findFirst({
    where: {
      season: profile.season,
      status: {
        in: [Constants.CompetitionStatus.STARTED, Constants.CompetitionStatus.COMPLETED],
      },
      tier: {
        league: { slug: Constants.LeagueSlug.ESPORTS_LEAGUE },
      },
      competitors: {
        some: { teamId: profile.teamId },
      },
    },
    include: {
      competitors: true,
      tier: true,
    },
    orderBy: { id: 'desc' },
  });

  if (!competition || !competition.competitors?.length) {
    return 0.5;
  }

  const me = competition.competitors.find((c) => c.teamId === profile.teamId);
  if (!me || !me.position) {
    return 0.5;
  }

  const teamCount = competition.competitors.length;
  if (teamCount <= 1) return 0.5;

  const pos = me.position;
  const standing = 1 - (pos - 1) / (teamCount - 1);
  return clamp01(standing);
}

async function computeTeamFormScore(profile: any, take = 5) {
  const prisma = DatabaseClient.prisma;

  const matches = await prisma.match.findMany({
    where: {
      status: Constants.MatchStatus.COMPLETED,
      competitionId: { not: null },
      competitors: { some: { teamId: profile.teamId } },
    },
    include: { competitors: true },
    orderBy: { date: 'desc' },
    take,
  });

  if (!matches.length) return 0.5;

  let sum = 0;
  for (const m of matches) {
    const me = m.competitors.find((c) => c.teamId === profile.teamId);
    if (!me) continue;

    if (me.result === Constants.MatchResult.WIN) sum += 1;
    else if (me.result === Constants.MatchResult.DRAW) sum += 0.5;
    else sum += 0;
  }

  return clamp01(sum / matches.length);
}

type OfficialScoutingMapRow = {
  matchId: number;
  date: Date | string;
  kills: number;
  deaths: number;
  assists: number;
  tierSlug: string;
  lan: boolean | number | null;
  tournament: string | null;
};

function getOfficialEventPrestige(row: OfficialScoutingMapRow) {
  const tierMultiplier = getOfficialScoutingTierMultiplier(row.tierSlug);
  const eventMultiplier = getOfficialScoutingCompetitionPrestige(
    row.tierSlug,
    row.tournament ?? '',
  );
  const lanMultiplier = row.lan ? 1.2 : 1;
  return {
    tierPrestige: tierMultiplier,
    competitionPrestige: eventMultiplier,
    eventPrestige: tierMultiplier * eventMultiplier * lanMultiplier,
  };
}

async function getOfficialScoutingMapEvidence(playerId: number): Promise<OfficialScoutingMapEvidence[]> {
  await backfillMissingMatchPlayerGameStats();
  const rows = await DatabaseClient.prisma.$queryRaw<OfficialScoutingMapRow[]>(Prisma.sql`
    SELECT
      "MatchPlayerGameStat"."matchId" AS "matchId",
      "Match"."date" AS "date",
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."deaths" AS "deaths",
      "MatchPlayerGameStat"."assists" AS "assists",
      "Tier"."slug" AS "tierSlug",
      "Tier"."lan" AS "lan",
      "Competition"."tournament" AS "tournament"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    INNER JOIN "Competition" ON "Competition"."id" = "Match"."competitionId"
    INNER JOIN "Tier" ON "Tier"."id" = "Competition"."tierId"
    WHERE "MatchPlayerGameStat"."playerId" = ${playerId}
      AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."competitionId" IS NOT NULL
      AND ("Match"."matchType" IS NULL OR "Match"."matchType" <> 'FACEIT_PUG')
    ORDER BY "Match"."date" DESC, "MatchPlayerGameStat"."matchId" DESC,
      "MatchPlayerGameStat"."gameKey" DESC
    LIMIT 40
  `);

  return rows.map((row) => ({
    matchId: row.matchId,
    date: row.date,
    rating: Util.getPlayerRating(row.kills, row.deaths, row.assists),
    ...getOfficialEventPrestige(row),
    lan: row.lan,
  }));
}

export async function computeOfficialScoutingEvidence(
  playerId: number,
  now: Date,
): Promise<OfficialScoutingEvidence> {
  return summarizeOfficialScoutingMaps(await getOfficialScoutingMapEvidence(playerId), now);
}

const userScoutingProfileInclude = {
  team: true,
  player: {
    include: {
      country: {
        include: {
          continent: {
            include: { federation: true },
          },
        },
      },
    },
  },
} as const;

/**
 * Career context and scouting market for the user player. Shared by the weekly
 * scouting check and the dashboard so both always work from the same numbers.
 */
async function getUserOfficialScoutingContext(
  prisma: typeof DatabaseClient.prisma,
  profile: Prisma.ProfileGetPayload<{ include: typeof userScoutingProfileInclude }>,
) {
  const { hasWonMajorAnyTeam } = await getUserMajorWinFlags({
    prisma,
    playerId: profile.playerId,
    currentTeamId: profile.teamId,
  });

  // If teamless, try to use most recent stint team for league stats & context.
  const cutoff = addDays(profile.date, -180);
  const lastStintWithTeam = await prisma.careerStint.findFirst({
    where: {
      playerId: profile.playerId,
      teamId: { not: null },
      tier: { not: null },
      OR: [{ endedAt: null }, { endedAt: { gte: cutoff } }],
    },
    orderBy: [{ endedAt: 'desc' }, { startedAt: 'desc' }],
    select: { teamId: true, tier: true },
  });

  const idxOpen = Constants.Prestige.findIndex((t) => t === TierSlug.LEAGUE_OPEN);

  // Current tier from team; if teamless fall back to last stint tier; otherwise Open.
  const profileTeamTier = (profile as any)?.team?.tier;
  const currentTierIdx =
    typeof profileTeamTier === 'number' && profileTeamTier >= 0
      ? profileTeamTier
      : typeof lastStintWithTeam?.tier === 'number' && lastStintWithTeam.tier >= 0
        ? lastStintWithTeam.tier
        : idxOpen;

  // Career reputation is persistent. Being teamless for six months no longer
  // erases the level at which the player has already proved themselves.
  const careerStints = await prisma.careerStint.findMany({
    where: {
      playerId: profile.playerId,
      teamId: { not: null },
      isTrial: false,
      tier: { not: null },
    },
    select: { tier: true, teamId: true, startedAt: true, endedAt: true },
    orderBy: { startedAt: 'asc' },
  });

  let careerPeakTierIdx = profile.teamId == null ? -1 : currentTierIdx;
  let promotionCount = 0;
  let highestSeenTier = -1;
  for (const s of careerStints) {
    if (typeof s.tier === 'number') {
      if (highestSeenTier >= 0 && s.tier > highestSeenTier) promotionCount += 1;
      highestSeenTier = Math.max(highestSeenTier, s.tier);
      careerPeakTierIdx = Math.max(careerPeakTierIdx, s.tier);
    }
  }

  const careerTeamIds = [
    ...new Set(
      careerStints
        .map((stint) => stint.teamId)
        .concat(profile.teamId ?? [])
        .filter((teamId): teamId is number => typeof teamId === 'number'),
    ),
  ];
  const leagueHistory = careerTeamIds.length
    ? await prisma.competition.findMany({
        where: {
          status: Constants.CompetitionStatus.COMPLETED,
          tier: { slug: { in: Constants.Prestige } },
          competitors: { some: { teamId: { in: careerTeamIds } } },
          matches: { some: { players: { some: { id: profile.playerId } } } },
        },
        include: { tier: true },
        orderBy: [{ season: 'asc' }, { id: 'asc' }],
      })
    : [];
  let competitionPeakTier = -1;
  let competitionPromotions = 0;
  for (const competition of leagueHistory) {
    const tierIndex = Constants.Prestige.indexOf(competition.tier.slug as TierSlug);
    if (competitionPeakTier >= 0 && tierIndex > competitionPeakTier) competitionPromotions += 1;
    competitionPeakTier = Math.max(competitionPeakTier, tierIndex);
    careerPeakTierIdx = Math.max(careerPeakTierIdx, tierIndex);
  }
  promotionCount = Math.max(promotionCount, competitionPromotions);
  if (profile.teamId && currentTierIdx > competitionPeakTier && competitionPeakTier >= 0) {
    promotionCount += 1;
  }

  const careerLevel = getPassiveCareerLevel({
    permanentStints: Math.max(
      careerStints.length,
      leagueHistory.length ? 1 : 0,
      profile.teamId ? 1 : 0,
    ),
    peakTier: careerPeakTierIdx >= 0 ? careerPeakTierIdx : null,
    majorWinner: hasWonMajorAnyTeam,
    prestige: Constants.Prestige as TierSlug[],
  });

  const recentTitles = careerTeamIds.length
    ? await prisma.competition.findMany({
        where: {
          status: Constants.CompetitionStatus.COMPLETED,
          season: { gte: Math.max(1, Number(profile.season ?? 1) - 2) },
          competitors: { some: { teamId: { in: careerTeamIds }, position: 1 } },
          matches: { some: { players: { some: { id: profile.playerId } } } },
        },
        include: { tier: true },
      })
    : [];
  const titleReputation = recentTitles.reduce(
    (sum, competition) =>
      sum +
      getOfficialScoutingCompetitionPrestige(
        competition.tier.slug,
        competition.tournament ?? '',
      ),
    0,
  );

  // User federation (prefer the profile include; fallback to country lookup).
  const userFedId: number | null =
    (profile as any)?.team?.competitionFederationId ??
    (profile as any)?.player?.country?.continent?.federationId ??
    null;
  const userFederation = await prisma.federation.findFirst({
    where: { id: userFedId },
    select: { slug: true },
  });
  const userFedSlug = userFederation?.slug as Constants.FederationSlug | undefined;
  const disabledTiers = userFedSlug
    ? (Constants.LeagueTierDisabledByFederation[userFedSlug] ?? [])
    : [];

  const market = resolveOfficialScoutingMarket({
    rows: await getOfficialScoutingMapEvidence(profile.playerId),
    level: careerLevel,
    disabledTiers,
    now: profile.date,
    promotionCount,
    titleReputation,
    majorWinner: hasWonMajorAnyTeam,
  });

  return {
    market,
    careerLevel,
    careerPeakTierIdx,
    careerStints,
    hasWonMajorAnyTeam,
    promotionCount,
    recentTitleCount: recentTitles.length,
    titleReputation,
    userFedId,
  };
}

/** The passive-offer chance the next weekly scouting check would roll. */
export async function computeUserOfficialScoutingOutlook() {
  const prisma = DatabaseClient.prisma;
  const profile = await prisma.profile.findFirst({ include: userScoutingProfileInclude });
  if (!profile?.playerId || !profile.player) return null;

  const { market } = await getUserOfficialScoutingContext(prisma, profile);
  const plan = getOfficialScoutingPlan({
    evidence: market.evidence,
    quality: market.quality,
    transferListed: profile.player.transferListed,
  });
  const seasonOfferCount =
    profile.player.passiveOfferSeason === Number(profile.season ?? 0)
      ? profile.player.passiveOffersThisSeason
      : 0;
  const pendingCount = await prisma.transfer.count({
    where: {
      playerId: profile.playerId,
      status: Constants.TransferStatus.PLAYER_PENDING,
    },
  });
  const canReceiveOffer =
    profile.trialTeamId == null &&
    Object.keys(market.tierWeights).length > 0 &&
    hasOfficialScoutingCapacity(plan, seasonOfferCount) &&
    pendingCount < UserOfferSettings.TEAMLESS_MAX_PENDING_OFFERS;
  return { band: plan.band, chance: canReceiveOffer ? plan.weeklyChance : 0 };
}

/**
 * Attempts to scout the user player periodically.
 */
export async function onPlayerScoutingCheck(entry: Calendar) {
  const playerId = Number(entry.payload);

  const prisma = DatabaseClient.prisma;
  const [profile] = await prisma.profile.findMany({
    take: 1,
    include: userScoutingProfileInclude,
  });
  if (!profile) return Promise.resolve();
  if (profile.playerId !== playerId) return Promise.resolve();

  // Load user player snapshot.
  const player = await prisma.player.findFirst({
    where: { id: profile.playerId },
    select: {
      id: true,
      teamId: true,
      starter: true,
      transferListed: true,
      wages: true,
      cost: true,
      role: true,
      contractEnd: true,
      countryId: true,
      lastOfferAt: true,
      passiveOfferSeason: true,
      passiveOffersThisSeason: true,
      xp: true,
    },
  });
  if (!player) return Promise.resolve();
  if (profile.trialTeamId != null) {
    Engine.Runtime.Instance.log.debug(
      'PlayerScoutingCheck: active trial at teamId=%d; passive scouting paused.',
      profile.trialTeamId,
    );
    await schedulePlayerScoutingCheck(prisma, addDays(profile.date, 7), playerId);
    return Promise.resolve();
  }
  const {
    market,
    careerLevel,
    careerPeakTierIdx,
    careerStints,
    hasWonMajorAnyTeam,
    promotionCount,
    recentTitleCount,
    titleReputation,
    userFedId: contextFedId,
  } = await getUserOfficialScoutingContext(prisma, profile);
  let userFedId = contextFedId;
  const {
    tierWeights,
    evidenceByTier: officialEvidenceByTier,
    evidenceTierIdx: scoutingEvidenceTierIdx,
    evidence: officialEvidence,
    quality: scoutingQuality,
  } = market;
  const isTeamless = profile.teamId == null;
  const idxAdv = Constants.Prestige.findIndex((t) => t === TierSlug.LEAGUE_ADVANCED);
  const idxPro = Constants.Prestige.findIndex((t) => t === TierSlug.LEAGUE_PRO);
  const eligibleTierIdxs = Object.keys(tierWeights)
    .map(Number)
    .sort((a, b) => a - b);
  const eligibleTierSlugs = eligibleTierIdxs.map((index) => Constants.Prestige[index]);
  const proLowRankOnly = careerPeakTierIdx < idxPro && !hasWonMajorAnyTeam;

  Engine.Runtime.Instance.log.debug(
    'PlayerScoutingCheck: level=%s evidenceTier=%s officialMatches=%d maps=%d rating=%s recencyDays=%s lanShare=%s eventPrestige=%s quality=%s promotions=%d titles=%d majorWinner=%s eligible=%s',
    careerLevel,
    scoutingEvidenceTierIdx >= 0
      ? Constants.Prestige[scoutingEvidenceTierIdx]
      : 'none',
    officialEvidence.matches,
    officialEvidence.maps,
    officialEvidence.rating?.toFixed(2) ?? 'n/a',
    officialEvidence.daysSinceLastMatch ?? 'n/a',
    officialEvidence.lanMapShare.toFixed(2),
    officialEvidence.eventPrestige.toFixed(2),
    scoutingQuality.toFixed(2),
    promotionCount,
    recentTitleCount,
    hasWonMajorAnyTeam ? 'true' : 'false',
    eligibleTierSlugs.join(','),
  );

  try {
    const role = resolveUserRole(profile, player);
    const currentSeason = Number(profile.season ?? 0);
    const seasonOfferCount =
      player.passiveOfferSeason === currentSeason ? player.passiveOffersThisSeason : 0;
    if (player.passiveOfferSeason !== currentSeason) {
      await prisma.player.update({
        where: { id: player.id },
        data: { passiveOfferSeason: currentSeason, passiveOffersThisSeason: 0 },
      });
    }
    if (!eligibleTierIdxs.length) {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: no eligible offer tier has enough comparable official match evidence.',
      );
      return Promise.resolve();
    }
    const scoutingPlan = getOfficialScoutingPlan({
      evidence: officialEvidence,
      quality: scoutingQuality,
      transferListed: player.transferListed,
    });

    Engine.Runtime.Instance.log.debug(
      'PlayerScoutingCheck: band=%s weeklyChance=%s target=%d-%d seasonOffers=%d seasonCap=%d',
      scoutingPlan.band,
      scoutingPlan.weeklyChance.toFixed(1),
      scoutingPlan.seasonMin,
      scoutingPlan.seasonMax,
      seasonOfferCount,
      scoutingPlan.seasonMax,
    );
    if (scoutingPlan.band === 'inactive') {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: no completed official matches; passive scouting inactive.',
      );
      return Promise.resolve();
    }
    if (!hasOfficialScoutingCapacity(scoutingPlan, seasonOfferCount)) {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: seasonal passive-offer cap reached (%d/%d).',
        seasonOfferCount,
        scoutingPlan.seasonMax,
      );
      return Promise.resolve();
    }

    // Eligibility checks: pending cap
    const pendingCount = await prisma.transfer.count({
      where: {
        playerId: profile.playerId,
        status: Constants.TransferStatus.PLAYER_PENDING,
      },
    });

    if (pendingCount >= UserOfferSettings.TEAMLESS_MAX_PENDING_OFFERS) {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: pending offer cap hit (%d).',
        pendingCount,
      );
      return Promise.resolve();
    }

    if (!Chance.rollD2(scoutingPlan.weeklyChance)) {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: official scouting roll failed (band=%s chance=%s).',
        scoutingPlan.band,
        scoutingPlan.weeklyChance.toFixed(1),
      );
      return Promise.resolve();
    }

    let pickedTierIdx = Number(Chance.roll(tierWeights));
    let pickedTierSlug = Constants.Prestige[pickedTierIdx] as TierSlug;
    const pickedTierEvidence = officialEvidenceByTier[pickedTierIdx];
    const offerScoutingQuality = getOfficialScoutingQuality({
      evidence: pickedTierEvidence,
      promotionCount,
      titleReputation,
      majorWinner: hasWonMajorAnyTeam,
    });

    const playerCountryContext = player.countryId
      ? await prisma.country.findFirst({
          where: { id: player.countryId },
          include: { continent: true },
        })
      : null;

    if (!userFedId && player.countryId) {
      userFedId = playerCountryContext?.continent?.federationId ?? null;
    }

    // If we cannot determine federation, safest is to skip (prevents invalid cross-region offers)
    if (!userFedId) {
      Engine.Runtime.Instance.log.debug('PlayerScoutingCheck: userFedId missing; skipping offer.');
      return Promise.resolve();
    }

    // Cross-federation chance depends on user's level (baseline tier)
    // - Open/Intermediate/Main: never
    // - Advanced: 15%
    // - Pro: 25%
    const crossFedPbx = pickedTierIdx >= idxPro ? 25 : pickedTierIdx >= idxAdv ? 15 : 0;

    const wantCrossFederation = crossFedPbx > 0 && Chance.rollD2(crossFedPbx);

    const teamWhere: any = {
      tier: pickedTierIdx,
      profile: null,
    };

    // Don't offer from the current team when user is contracted
    if (profile.teamId) {
      teamWhere.id = { not: profile.teamId };
    }

    // Federation restriction:
    // - default: same federation
    // - rare: other federations ONLY
    const federationFilter = wantCrossFederation ? { not: userFedId } : userFedId;
    teamWhere.competitionFederationId = federationFilter;

    const offerTeamInclude = {
      personas: true,
      country: {
        include: {
          continent: true,
        },
      },
      players: {
        include: {
          country: {
            include: {
              continent: true,
            },
          },
        },
      },
    } as const;
    const teams = await prisma.team.findMany({
      where: teamWhere,
      include: offerTeamInclude,
    });
    if (!teams.length) {
      Engine.Runtime.Instance.log.debug(
        'PlayerScoutingCheck: no teams found for tier=%s (crossFed=%s)',
        pickedTierSlug,
        wantCrossFederation ? 'true' : 'false',
      );
      return Promise.resolve();
    }

    const lastOfferTeamId = await getLastOfferTeamId(player.id);
    let pool = selectCountryAwareOfferPool(
      teams,
      player.countryId,
      playerCountryContext?.code ?? null,
      playerCountryContext?.continent?.code ?? null,
      userFedId,
      lastOfferTeamId,
    );

    if (proLowRankOnly && pickedTierIdx === idxPro) {
      const sortedAsc = [...pool].sort((a, b) => (a.elo ?? 0) - (b.elo ?? 0));
      const bottomCount = Math.max(3, Math.floor(sortedAsc.length * 0.3));
      pool = sortedAsc.slice(0, bottomCount);
    } else if (hasWonMajorAnyTeam && (pickedTierIdx === idxAdv || pickedTierIdx === idxPro)) {
      const sortedDesc = [...pool].sort((a, b) => (b.elo ?? 0) - (a.elo ?? 0));
      const topCount = Math.max(3, Math.floor(sortedDesc.length * 0.2));
      pool = sortedDesc.slice(0, topCount);
    } else if (offerScoutingQuality >= 0.75) {
      // Strong performance or reputation: bias toward top teams in that tier.
      const sortedDesc = [...pool].sort((a, b) => (b.elo ?? 0) - (a.elo ?? 0));
      const topCount = Math.max(3, Math.floor(sortedDesc.length * 0.25));
      pool = sortedDesc.slice(0, topCount);
    }

    const from = sample(pool);
    if (!from) return Promise.resolve();
    pickedTierIdx = from.tier;
    pickedTierSlug = Constants.Prestige[pickedTierIdx] as TierSlug;

    // Create transfer + offer
    const offerExpiresAt = addDays(profile.date, 7);

    const baseWages = player.wages ?? 0;
    const baseCost = player.cost ?? 0;

    let wageMult = 0.9 + offerScoutingQuality * 0.25; // 0.90..1.15
    if (!player.starter) wageMult *= 0.9;
    if (player.transferListed) wageMult *= 0.85;

    const wages = Math.max(0, Math.round(baseWages * wageMult));
    const cost = isTeamless
      ? 0
      : Math.max(0, Math.round(baseCost * (0.95 + offerScoutingQuality * 0.15)));
    const permanentTeamStints = careerStints.length;
    const permanentChance = getPassivePermanentOfferChance({
      level: careerLevel,
      attention: offerScoutingQuality,
      permanentStints: permanentTeamStints,
    });
    const wantsTrial = isTeamless && !Chance.rollD2(permanentChance);
    const replacementCandidates = from.players
      .filter((candidate) => candidate.starter && candidate.id !== player.id)
      .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0));
    const replacedPlayer =
      replacementCandidates.find((candidate) =>
        role === UserRole.AWPER ? isSniperRole(candidate.role) : !isSniperRole(candidate.role),
      ) ?? replacementCandidates[0];
    const isTrial = wantsTrial && !!replacedPlayer;
    const response = directOfferResponse(offerScoutingQuality);
    const contractMonths = rollDirectContractMonths(pickedTierSlug, response);
    const clauses = rollContractClauses(response, player.role);
    const copyVariant = random(0, 1);
    const previousTierName = permanentTeamStints
      ? getTeamTierName(profile.team?.tier ?? careerPeakTierIdx)
      : null;
    const trialSeries = isTrial ? rollFaceitTrialSeries() : null;
    const trialGoal = isTrial ? rollFaceitTrialGoal(role) : null;
    const trialBand =
      offerScoutingQuality >= 0.85
        ? 'absurd'
        : offerScoutingQuality >= 0.7
          ? 'excellent'
          : offerScoutingQuality >= 0.55
            ? 'good'
            : offerScoutingQuality >= 0.4
              ? 'adequate'
              : 'poor';

    const transfer = await prisma.transfer.create({
      data: {
        status: Constants.TransferStatus.PLAYER_PENDING,
        from: { connect: { id: from.id } },
        target: { connect: { id: player.id } },
        offers: {
          create: [
            {
              status: Constants.TransferStatus.PLAYER_PENDING,
              wages,
              cost,
              contractYears: isTrial ? rollContractYears(pickedTierSlug) : null,
              contractMonths: isTrial ? null : contractMonths,
              expiresAt: offerExpiresAt,
              offerType: isTrial ? 'TRIAL' : 'PERMANENT',
              trialSeries,
              trialGoalType: trialGoal?.type,
              trialGoalValue: trialGoal?.value,
              trialReplacedPlayerId: isTrial ? replacedPlayer?.id : null,
              trialBand: isTrial ? trialBand : null,
              trialResponseTier: isTrial ? null : response,
              postBenchTerminationClause: !isTrial && clauses.postBenchTerminationClause,
              postBenchTerminationMonths: isTrial ? null : clauses.postBenchTerminationMonths,
              rosterStabilityClause: !isTrial && clauses.rosterStabilityClause,
              rosterStabilityRequiredDepartures: !isTrial
                ? clauses.rosterStabilityRequiredDepartures
                : null,
            },
          ],
        },
      },
      include: Eagers.transfer.include,
    });

    await prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
        date: offerExpiresAt.toISOString(),
        payload: String(transfer.id),
      },
    });

    await prisma.player.update({
      where: { id: player.id },
      data: {
        lastOfferAt: profile.date,
        passiveOfferSeason: currentSeason,
        passiveOffersThisSeason: seasonOfferCount + 1,
      },
    });

    if (isTrial && trialGoal && replacedPlayer) {
      const locale = getLocale(profile);
      const persona =
        from.personas.find(
          (candidate) =>
            candidate.role === Constants.PersonaRole.MANAGER ||
            candidate.role === Constants.PersonaRole.ASSISTANT,
        ) ?? from.personas[0];
      await sendEmail(
        Sqrl.render(locale.templates.TrialIncoming.SUBJECT, { transfer, profile }),
        `Hello, **${profile.player?.name ?? profile.name}**.\n\nOur recruitment staff have been following your recent performances and career progress. We would like to invite you to a trial with **${from.name}**.\n\nFor the trial period, you will be replacing **${replacedPlayer.name}**.\n\nI have attached the trial terms to this message.\n\n<button className="trial-information-button" data-trial-information="true" data-transfer-id="${transfer.id}" data-team-name="${from.name}" data-team-blazon="${from.blazon ?? ''}" data-series="${trialSeries}" data-goal-type="${trialGoal.type}" data-goal-value="${trialGoal.value}" data-replaced-player="${replacedPlayer.name}">Trial Information</button>`,
        persona,
        profile.date,
        true,
      );
    } else {
      await sendDirectContractOffer({
        transfer,
        team: from,
        player: { ...player, name: profile.player?.name ?? profile.name },
        profileDate: profile.date,
        expiresAt: offerExpiresAt,
        contractMonths,
        response,
        source: 'LEAGUE',
        previousTierName,
        copyVariant,
        clauses,
      });
    }

    WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);

    await scheduleOfferPauseAndExpiry(transfer.id, offerExpiresAt);
    Engine.Runtime.Instance.stop();

    Engine.Runtime.Instance.log.info(
      'Official scouting offer: %s -> %s (band=%s seasonOffers=%d/%d tier=%s type=%s months=%d wages=%d cost=%d chance=%s rating=%s maps=%d matches=%d permanentChance=%d)',
      from.name,
      (profile as any)?.player?.name ?? 'USER',
      scoutingPlan.band,
      seasonOfferCount + 1,
      scoutingPlan.seasonMax,
      pickedTierSlug,
      isTrial ? 'trial' : 'permanent',
      contractMonths,
      wages,
      cost,
      scoutingPlan.weeklyChance.toFixed(1),
      pickedTierEvidence.rating?.toFixed(2) ?? 'n/a',
      pickedTierEvidence.maps,
      pickedTierEvidence.matches,
      permanentChance,
    );

    return Promise.resolve(transfer);
  } finally {
    // Schedule next weekly check (recurring)
    const nextDate = addDays(profile.date, 7);
    await schedulePlayerScoutingCheck(prisma, nextDate, playerId);
  }
}

async function schedulePlayerScoutingCheck(
  prisma: typeof DatabaseClient.prisma,
  date: Date,
  playerId: number,
) {
  const payload = String(playerId);
  return prisma.calendar.upsert({
    where: {
      date_type_payload: {
        date,
        type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
        payload,
      },
    },
    update: {},
    create: {
      type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
      date,
      payload,
    },
  });
}

/**
 * Weekly role-aware performance review for the user player.
 *
 * Payload: playerId (stringified)
 */
async function schedulePlayerContractReview(
  prisma: typeof DatabaseClient.prisma,
  date: Date,
  playerId: number,
) {
  const payload = String(playerId);
  return prisma.calendar.upsert({
    where: {
      date_type_payload: {
        date,
        type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
        payload,
      },
    },
    update: {},
    create: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
      date,
      payload,
    },
  });
}

async function sendUserPerformanceWarning(params: {
  profile: any;
  evaluation: UserPerformanceEvaluation;
  review: UserPerformanceReview;
  now: Date;
}) {
  const { profile, evaluation, review, now } = params;
  const team = profile.team;
  const persona =
    team?.personas?.find(
      (item: any) =>
        item.role === Constants.PersonaRole.MANAGER ||
        item.role === Constants.PersonaRole.ASSISTANT,
    ) ?? team?.personas?.[0];
  if (!team || !persona || review.warningLevel === 0) return;

  const coachMessage = getPerformanceCoachMessage({
    context: review.warningLevel === 1 ? 'initial-warning' : 'final-warning',
    profile,
    team,
    coach: persona,
    evaluation,
    poorReviewCount: review.poorStreak,
    now,
  });
  await sendEmail(coachMessage.subject, coachMessage.content, persona, now, true);
}

export async function onPlayerContractReview(entry: Calendar) {
  const prisma = DatabaseClient.prisma;
  const playerId = Number(entry.payload);

  // Load profile with team+player context (must exist and match payload)
  const profile = await prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();
  if (profile.playerId !== playerId) return Promise.resolve();

  // Must currently be on a team
  if (!profile.teamId || !profile.team) {
    return Promise.resolve();
  }

  const now = profile.date;
  const teamId = profile.teamId;

  // Load the user player state to prevent repeated benching + repeated emails.
  const userPlayer = await prisma.player.findFirst({
    where: { id: playerId },
    select: {
      id: true,
      teamId: true,
      starter: true,
      transferListed: true,
      role: true,
      performanceReviewPoorStreak: true,
      performanceReviewLastAt: true,
    },
  });

  if (!userPlayer) return Promise.resolve();

  // Safety: ensure we're still evaluating the same team context
  if (userPlayer.teamId !== teamId) return Promise.resolve();

  // If already benched/transfer-listed, do not review or send repeated messages.
  const isBenched = !userPlayer.starter || userPlayer.transferListed === true;
  if (isBenched) return Promise.resolve();

  // Load active stint (contract start proxy)
  const activeStint = await prisma.careerStint.findFirst({
    where: { playerId, endedAt: null },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true },
  });

  // The stint start is both the evidence boundary and the new-signing grace-period boundary.
  const contractStart = activeStint?.startedAt ?? now;
  const daysInContract = differenceInDays(now, contractStart);
  const newOfficialMatches = userPlayer.performanceReviewLastAt
    ? await prisma.match.count({
        where: {
          status: Constants.MatchStatus.COMPLETED,
          competitionId: { not: null },
          matchType: { not: 'FACEIT_PUG' },
          date: { gt: userPlayer.performanceReviewLastAt.toISOString() },
          players: { some: { id: playerId } },
          competitors: { some: { teamId } },
        },
      })
    : 1;

  if (daysInContract >= USER_PERFORMANCE_SETTINGS.graceDays && newOfficialMatches > 0) {
    const evaluation = await evaluateUserPerformance({
      playerId,
      teamId,
      role: userPlayer.role,
      since: contractStart,
    });
    const review = reviewUserPerformance(
      evaluation,
      userPlayer.performanceReviewPoorStreak ?? 0,
    );

    if (evaluation.hasEnoughEvidence) {
      await prisma.player.update({
        where: { id: playerId },
        data: {
          performanceReviewPoorStreak: review.poorStreak,
          performanceReviewLastScore: evaluation.performanceScore,
          performanceReviewLastAt: now,
        },
      });
    }

    Engine.Runtime.Instance.log.debug(
      'User performance review: teamId=%d playerId=%d role=%s rating=%s maps=%d matches=%d actual=%s expected=%s score=%s streak=%d benchChance=%d',
      teamId,
      playerId,
      evaluation.role,
      evaluation.rating?.toFixed(2) ?? 'N/A',
      evaluation.maps,
      evaluation.matches,
      evaluation.actualWinRate?.toFixed(3) ?? 'N/A',
      evaluation.expectedWinRate?.toFixed(3) ?? 'N/A',
      evaluation.performanceScore.toFixed(3),
      review.poorStreak,
      review.benchChance,
    );

    if (
      evaluation.hasEnoughEvidence &&
      !review.benchEligible &&
      review.poorStreak > review.previousPoorStreak &&
      review.poorStreak <= 2
    ) {
      await sendUserPerformanceWarning({ profile, evaluation, review, now });
    }

    if (review.benchEligible && Chance.rollD2(review.benchChance)) {
      await benchUserPlayer({
        teamId,
        playerId,
        now,
        performance: evaluation,
        reason: `Role-aware performance score ${evaluation.performanceScore.toFixed(3)} after ${evaluation.maps} maps and ${evaluation.matches} matches; poor review streak ${review.poorStreak}.`,
      });
    }
  } else if (daysInContract < USER_PERFORMANCE_SETTINGS.graceDays) {
    Engine.Runtime.Instance.log.debug(
      'User performance review skipped during %d-day new-contract grace period (day %d).',
      USER_PERFORMANCE_SETTINGS.graceDays,
      daysInContract,
    );
  } else {
    Engine.Runtime.Instance.log.debug(
      'User performance review skipped because no new official match was played since the previous review.',
    );
  }

  // Reschedule weekly review if still on a team
  const freshProfile = await prisma.profile.findFirst(Eagers.profile);
  if (
    freshProfile?.playerId === playerId &&
    freshProfile.teamId &&
    freshProfile.player?.starter &&
    !freshProfile.player.transferListed
  ) {
    const nextDate = addDays(now, 7);
    await schedulePlayerContractReview(prisma, nextDate, playerId);
  }

  return Promise.resolve();
}

async function getUserMajorWinFlags(params: {
  prisma: typeof DatabaseClient.prisma;
  playerId: number;
  currentTeamId?: number | null;
}) {
  const { prisma, playerId, currentTeamId = null } = params;

  const majorWinWithPlayer = await prisma.competitionToTeam.findFirst({
    where: {
      position: 1,
      teamId: { not: null },
      competition: {
        tier: { slug: TierSlug.MAJOR_CHAMPIONS_STAGE },
        matches: {
          some: {
            players: {
              some: { id: playerId },
            },
          },
        },
      },
    },
    select: { teamId: true },
  });

  const hasWonMajorAnyTeam = Boolean(majorWinWithPlayer?.teamId);

  const hasWonMajorWithCurrentTeam =
    currentTeamId != null
      ? (await prisma.competitionToTeam.count({
          where: {
            position: 1,
            teamId: currentTeamId,
            competition: {
              tier: { slug: TierSlug.MAJOR_CHAMPIONS_STAGE },
              matches: {
                some: {
                  players: {
                    some: { id: playerId },
                  },
                },
              },
            },
          },
        })) > 0
      : false;

  return {
    hasWonMajorAnyTeam,
    hasWonMajorWithCurrentTeam,
  };
}

type ExtensionEvaluation = {
  probability: number;
  importance: number;
  recentRating: number | null;
  recentMaps: number;
  winRate: number | null;
  recentMatches: number;
  achievementScore: number;
  worldRanking: number;
};

async function computeRecentPlayerRating(playerId: number, teamId: number, mapLimit: number) {
  await backfillMissingMatchPlayerGameStats();
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ kills: number; deaths: number; assists: number }>
  >`
    SELECT
      "MatchPlayerGameStat"."kills" AS "kills",
      "MatchPlayerGameStat"."deaths" AS "deaths",
      "MatchPlayerGameStat"."assists" AS "assists"
    FROM "MatchPlayerGameStat"
    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
    WHERE "MatchPlayerGameStat"."playerId" = ${playerId}
      AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
      AND "Match"."competitionId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "MatchToTeam"
        WHERE "MatchToTeam"."matchId" = "Match"."id"
          AND "MatchToTeam"."teamId" = ${teamId}
      )
    ORDER BY "Match"."date" DESC, "MatchPlayerGameStat"."gameKey" DESC
    LIMIT ${mapLimit}
  `;
  if (!rows.length) return { rating: null, maps: 0 };

  // Newer maps receive up to twice the weight of the oldest map in the window.
  let weightedRating = 0;
  let totalWeight = 0;
  rows.forEach((row, index) => {
    const weight = 2 - index / Math.max(1, rows.length - 1);
    weightedRating += Util.getPlayerRating(row.kills, row.deaths, row.assists) * weight;
    totalWeight += weight;
  });
  return { rating: weightedRating / totalWeight, maps: rows.length };
}

async function computeRecentPlayerTeamWinRate(
  playerId: number,
  teamId: number,
  matchLimit: number,
) {
  const matches = await DatabaseClient.prisma.match.findMany({
    where: {
      status: Constants.MatchStatus.COMPLETED,
      competitionId: { not: null },
      players: { some: { id: playerId } },
      competitors: { some: { teamId } },
    },
    include: { competitors: true },
    orderBy: { date: 'desc' },
    take: matchLimit,
  });
  let points = 0;
  for (const match of matches) {
    const result = match.competitors.find((entry) => entry.teamId === teamId)?.result;
    if (result === Constants.MatchResult.WIN) points += 1;
    else if (result === Constants.MatchResult.DRAW) points += 0.5;
  }
  return {
    matches: matches.length,
    winRate: matches.length ? (points / matches.length) * 100 : null,
  };
}

async function computeCompetitionAchievementScore(profile: any, teamId: number) {
  const minimumSeason = Math.max(
    1,
    Number(profile.season ?? 1) -
      (Constants.PlayerContractSettings.EXTENSION_COMPETITION_SEASONS ?? 2) +
      1,
  );
  const competitions = await DatabaseClient.prisma.competition.findMany({
    where: {
      status: Constants.CompetitionStatus.COMPLETED,
      season: { gte: minimumSeason },
      competitors: { some: { teamId } },
      matches: { some: { players: { some: { id: profile.playerId } } } },
    },
    include: {
      tier: { include: { league: true } },
      competitors: { include: { team: { select: { id: true, elo: true } } } },
    },
  });

  let points = 0;
  for (const competition of competitions) {
    const field = competition.competitors.filter((entry) => entry.teamId && entry.team);
    const result = field.find((entry) => entry.teamId === teamId);
    if (!result?.position || field.length < 2) continue;

    const teamElo = result.team?.elo ?? 1000;
    const expectedPosition =
      1 + field.filter((entry) => (entry.team?.elo ?? 1000) > teamElo).length;
    const actualStrength = 1 - (result.position - 1) / (field.length - 1);
    const expectedStrength = 1 - (expectedPosition - 1) / (field.length - 1);
    const prestige = getOfficialScoutingCompetitionPrestige(
      competition.tier.slug,
      competition.tournament ?? competition.tier.name,
    );

    // Beating the placement implied by the team's world-Elo standing is the
    // primary signal. A title remains meaningful, but is worth more in a
    // prestigious field and especially meaningful for an underdog.
    points += (actualStrength - expectedStrength) * 25 * prestige;
    if (result.position === 1) points += 8 * prestige + Math.max(0, expectedPosition - 1) * 0.75;
    else if (result.position <= Math.max(2, Math.ceil(field.length * 0.25))) points += 3 * prestige;

    const label = `${competition.tier.slug} ${competition.tournament ?? ''}`.toLowerCase();
    if (label.includes('qualifier')) {
      if (result.position <= Math.max(1, Math.ceil(field.length * 0.25))) points += 6 * prestige;
    } else if (competition.tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE) {
      if (result.position <= Math.min(6, Math.ceil(field.length * 0.3))) points += 6;
      if (result.position > Math.floor(field.length * 0.85)) points -= 10;
    }
  }
  return Math.max(-25, Math.min(25, points));
}

async function evaluateContractExtension(profile: any, playerId: number, teamId: number) {
  const settings = Constants.PlayerContractSettings;
  const mapLimit = settings.EXTENSION_RECENT_MAPS ?? 15;
  const matchLimit = settings.EXTENSION_RECENT_MATCHES ?? 15;
  const [recent, teamStats, achievementScore, strongerTeams] = await Promise.all([
    computeRecentPlayerRating(playerId, teamId, mapLimit),
    computeRecentPlayerTeamWinRate(playerId, teamId, matchLimit),
    computeCompetitionAchievementScore(profile, teamId),
    DatabaseClient.prisma.team.count({
      where: { elo: { gt: profile.team.elo ?? 1000 } },
    }),
  ]);

  const ratingFloor = settings.EXTENSION_RATING_FLOOR ?? 0.85;
  const ratingCeiling = settings.EXTENSION_RATING_CEILING ?? 1.3;
  const ratingScore =
    recent.rating == null
      ? 0.5
      : clamp01((recent.rating - ratingFloor) / (ratingCeiling - ratingFloor));
  const winRateScore = teamStats.winRate == null ? 0.5 : clamp01(teamStats.winRate / 100);
  const achievements = clamp01(0.5 + achievementScore / 50);
  const isIgl = String(profile.player.role ?? '').toUpperCase() === UserRole.IGL;
  const weights = isIgl ? settings.EXTENSION_IGL_WEIGHTS : settings.EXTENSION_RIFLER_AWPER_WEIGHTS;
  const evidence = Math.min(1, recent.maps / (settings.EXTENSION_MIN_RECENT_MAPS ?? 5));
  // Only the rating component loses confidence when map data is sparse. Team
  // results and achievements remain valid, which is especially important for IGLs.
  const evidenceAdjustedRating = ratingScore * evidence + 0.5 * (1 - evidence);
  const importance = clamp01(
    evidenceAdjustedRating * weights.rating +
      winRateScore * weights.winRate +
      achievements * weights.achievements,
  );
  const probability = Math.max(
    settings.EXTENSION_MIN_OFFER_CHANCE ?? 5,
    Math.min(settings.EXTENSION_MAX_OFFER_CHANCE ?? 95, Math.round(importance * 100)),
  );

  return {
    probability,
    importance,
    recentRating: recent.rating,
    recentMaps: recent.maps,
    winRate: teamStats.winRate,
    recentMatches: teamStats.matches,
    achievementScore,
    worldRanking: strongerTeams + 1,
  } satisfies ExtensionEvaluation;
}

function rollExtensionClauses(importance: number) {
  const settings = Constants.PlayerContractSettings;
  const risk = 1 - clamp01(importance);
  const postBenchChance =
    (settings.EXTENSION_POST_BENCH_CHANCE_MIN ?? 20) +
    risk *
      ((settings.EXTENSION_POST_BENCH_CHANCE_MAX ?? 85) -
        (settings.EXTENSION_POST_BENCH_CHANCE_MIN ?? 20));
  const stabilityChance =
    (settings.EXTENSION_ROSTER_STABILITY_CHANCE_MIN ?? 15) +
    importance *
      ((settings.EXTENSION_ROSTER_STABILITY_CHANCE_MAX ?? 70) -
        (settings.EXTENSION_ROSTER_STABILITY_CHANCE_MIN ?? 15));
  const postBenchTerminationClause = Chance.rollD2(Math.round(postBenchChance));
  const postBenchTerminationMonths = postBenchTerminationClause
    ? risk >= 0.67
      ? 0.5
      : risk >= 0.34
        ? 1
        : 2
    : null;
  const rosterStabilityClause = Chance.rollD2(Math.round(stabilityChance));
  return {
    postBenchTerminationClause,
    postBenchTerminationMonths,
    rosterStabilityClause,
    rosterStabilityRequiredDepartures: rosterStabilityClause ? (Chance.rollD2(50) ? 2 : 3) : null,
  };
}

/**
 * One-shot contract extension evaluation.
 *
 * Payload: playerId (stringified)
 */
export async function onPlayerContractExtensionEval(entry: Calendar) {
  const prisma = DatabaseClient.prisma;
  const playerId = Number(entry.payload);
  const logExit = (reason: string) => {
    Engine.Runtime.Instance.log.info(
      'onPlayerContractExtensionEval exit: playerId=%d entryId=%d reason=%s',
      playerId,
      entry.id,
      reason,
    );
    return Promise.resolve();
  };
  if (!Number.isFinite(playerId) || playerId <= 0) {
    return logExit(`invalid-payload=${String(entry.payload)}`);
  }

  const profile = await prisma.profile.findFirst(Eagers.profile);
  if (!profile) return logExit('profile-missing');
  if (profile.playerId !== playerId) return logExit('not-user-player');

  // Must be on a team
  if (!profile.teamId || !profile.team) return logExit('profile-team-missing');

  const now = profile.date;
  const teamId = profile.teamId;
  // Load the current player to check contract end
  const player = await prisma.player.findFirst({
    where: { id: playerId },
    select: {
      id: true,
      teamId: true,
      contractEnd: true,
      starter: true,
      transferListed: true,
      wages: true,
      cost: true,
      role: true,
      academyPromotionClause: true,
      academyPromotionTarget: true,
      academyPromotionPlayerId: true,
    },
  });
  if (!player) return logExit('player-missing');
  if (player.teamId !== teamId) return logExit('player-team-mismatch');
  if (!player.contractEnd) return logExit('contract-end-missing');

  // Window check: 0 < daysLeft <= 30
  const daysLeft = differenceInDays(player.contractEnd, now);
  if (
    !(
      daysLeft > 0 &&
      daysLeft <= (Constants.PlayerContractSettings.EXTENSION_EVAL_DAYS_BEFORE_END ?? 30)
    )
  ) {
    return logExit(`outside-window-days-left=${daysLeft}`);
  }

  // A player outside the active five never receives an extension. Keep this
  // as a real inbox conversation instead of silently dropping the event.
  if (!player.starter) {
    const coach =
      profile.team.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? profile.team.personas[0];
    if (coach) {
      await sendEmail(
        `Your contract situation at ${profile.team.name}`,
        `Hey **${profile.player.name}**,\n\nI wanted to speak to you before your contract runs out. We've reviewed the squad and, right now, we feel the active five are the better fit for where we want to take the team.\n\nBecause of that, we won't be offering you a new deal. I know this isn't the news you wanted, but I wanted you to hear it directly from me rather than leave you waiting.\n\nThank you for everything you've given the team.`,
        coach,
        now,
        true,
      );
    }
    return logExit('benched-player-notified');
  }
  if (player.transferListed) {
    Engine.Runtime.Instance.log.debug(
      'onPlayerContractExtensionEval: playerId=%d is transferListed; skipping extension offer.',
      playerId,
    );
    return logExit('transfer-listed');
  }

  // Determine tier slug
  const tierSlug = getTeamTierSlug(profile.team.tier);
  if (!tierSlug) return logExit('tier-slug-missing');

  // Prevent duplicate extension offers (pending)
  const existingPendingExtension = await prisma.transfer.findFirst({
    where: {
      playerId,
      status: Constants.TransferStatus.PLAYER_PENDING,
      teamIdFrom: teamId,
      offers: {
        some: {
          status: Constants.TransferStatus.PLAYER_PENDING,
        },
      },
    },
    select: { id: true },
  });

  if (existingPendingExtension) {
    Engine.Runtime.Instance.log.debug(
      'onPlayerContractExtensionEval: pending extension offer already exists (transferId=%d).',
      existingPendingExtension.id,
    );
    return logExit(`pending-extension-transfer-id=${existingPendingExtension.id}`);
  }

  let evaluation: ExtensionEvaluation;
  try {
    evaluation = await evaluateContractExtension(profile, playerId, teamId);
  } catch (error) {
    Engine.Runtime.Instance.log.error('Contract extension evaluation failed.', error);
    return logExit('performance-evaluation-failed');
  }

  const pbx = evaluation.probability;
  if (!Chance.rollD2(pbx)) {
    const coach =
      profile.team.personas.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? profile.team.personas[0];
    if (coach) {
      await sendEmail(
        `Your contract situation at ${profile.team.name}`,
        `Hey **${profile.player.name}**,\n\nWe've reviewed your contract and our plans for the squad. After considering everything, we've decided we won't be offering you a new deal when your current contract ends.\n\nI wanted you to hear this directly from me so you have time to plan your next move. Thank you for everything you've given **${profile.team.name}**.`,
        coach,
        now,
        true,
      );
    }
    Engine.Runtime.Instance.log.debug(
      'onPlayerContractExtensionEval: offer roll failed (pbx=%d).',
      pbx,
    );
    return logExit(`offer-roll-failed-pbx=${pbx}`);
  }

  const isAcademyExtension = profile.team.parentTeamId != null;
  const contractYears = isAcademyExtension ? null : rollContractYears(tierSlug);
  const contractMonths = isAcademyExtension ? random(3, 9) : Number(contractYears) * 12;
  const clauses = rollExtensionClauses(evaluation.importance);
  let academyClause: ReturnType<typeof getAcademyUserClause> | null = null;
  let academyPromotionPlayerId: number | null = null;
  if (isAcademyExtension && (player.academyPromotionClause || Chance.rollD2(70))) {
    const parent = await prisma.team.findUnique({
      where: { id: profile.team.parentTeamId! },
      include: { players: true },
    });
    const role = resolveUserRole(profile, profile.player);
    const rolePlayers = getFaceitRecruitmentRoleCandidates(parent ?? { players: [] }, role);
    const parentRatings = await getRecentOfficialRecruitmentRatings(
      rolePlayers.map((item) => item.id),
      parent?.id,
    );
    const incumbent = [...rolePlayers].sort(
      (a, b) => (parentRatings.get(a.id)?.rating ?? 9) - (parentRatings.get(b.id)?.rating ?? 9),
    )[0];
    academyPromotionPlayerId = incumbent?.id ?? player.academyPromotionPlayerId;
    academyClause = player.academyPromotionClause
      ? {
          clause: player.academyPromotionClause as any,
          target: player.academyPromotionTarget,
        }
      : getAcademyUserClause({
          role,
          incumbentRating: incumbent ? (parentRatings.get(incumbent.id)?.rating ?? null) : null,
          clubConfidence: evaluation.importance >= 0.7 ? 'guarantee' : 'priority',
        });
  }
  const rawExpiry = addDays(now, 30);
  const offerExpiresAt = player.contractEnd
    ? player.contractEnd < rawExpiry
      ? player.contractEnd
      : rawExpiry
    : rawExpiry;

  // Create transfer-like "extension offer"
  const transfer = await prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.PLAYER_PENDING,
      from: { connect: { id: teamId } },
      target: { connect: { id: playerId } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.PLAYER_PENDING,
            wages: player.wages ?? 0,
            cost: player.cost ?? 0,
            contractYears,
            contractMonths: isAcademyExtension ? contractMonths : null,
            expiresAt: offerExpiresAt,
            postBenchTerminationClause: clauses.postBenchTerminationClause,
            postBenchTerminationMonths: clauses.postBenchTerminationMonths,
            rosterStabilityClause: clauses.rosterStabilityClause,
            rosterStabilityRequiredDepartures: clauses.rosterStabilityRequiredDepartures,
            academyPromotionClause: academyClause?.clause,
            academyPromotionTarget: academyClause?.target,
            academyPromotionPlayerId,
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });

  await prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
      date: offerExpiresAt.toISOString(),
      payload: String(transfer.id),
    },
  });

  // Conversational inbox offer from the board, with the normal contract
  // attachment opening the existing contract modal.
  const managementBoard = await prisma.persona.upsert({
    where: { name: `${profile.team.name} Management Board` },
    update: { role: 'Management Board', team: { connect: { id: teamId } } },
    create: {
      name: `${profile.team.name} Management Board`,
      role: 'Management Board',
      team: { connect: { id: teamId } },
    },
  });
  const coach =
    profile.team.personas.find((p) => p.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((p) => p.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  const academyExtensionText = isAcademyExtension
    ? academyClause?.clause === AcademyPromotionClause.GUARANTEE
      ? ` This extension keeps your promotion guarantee at ${normalizeRole(profile.player.role) === 'IGL' ? `${Math.round(Number(academyClause.target ?? 0.85) * 100)}% wins` : `${Number(academyClause.target ?? 1.3).toFixed(2)} rating`} across the full academy stint.`
      : academyClause?.clause === AcademyPromotionClause.PRIORITY
        ? ' This extension includes promotion priority if a matching senior starter leaves.'
        : ' This extension does not include a guaranteed senior-team promotion clause.'
    : '';
  await sendEmail(
    `Contract extension offer from ${profile.team.name}`,
    `Hello, **${profile.player.name}**.\n\nWe've reviewed your recent performances and the contribution you've made to the team. We're happy with what we've seen, and we'd like you to remain part of **${profile.team.name}**.${academyExtensionText}\n\nWe've attached a proposed extension to your current contract. Take a look at the terms and let us know what you decide.\n\n<button className="contract-information-button" data-contract-information="true" data-contract-extension="true" data-transfer-id="${transfer.id}" data-team-id="${teamId}" data-team-name="${profile.team.name}" data-team-blazon="${profile.team.blazon ?? ''}" data-coach-name="${coach?.name ?? 'Head Coach'}" data-coach-signature-font="${coach?.signatureFont ?? ''}" data-contract-months="${contractMonths}" data-player-role="${profile.player.role ?? 'RIFLER'}" data-trial-response-tier="2" data-post-bench-clause="${clauses.postBenchTerminationClause}" data-post-bench-months="${clauses.postBenchTerminationMonths ?? ''}" data-roster-stability-clause="${clauses.rosterStabilityClause}" data-roster-stability-required-departures="${clauses.rosterStabilityRequiredDepartures ?? ''}" data-academy-promotion-clause="${academyClause?.clause ?? ''}" data-academy-promotion-target="${academyClause?.target ?? ''}" data-academy-parent-name="${profile.team.parentTeam?.name ?? ''}" data-expires-at="${offerExpiresAt.toISOString()}">Review Contract Extension</button>`,
    managementBoard,
    now,
    true,
  );

  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);

  await scheduleOfferPauseAndExpiry(transfer.id, offerExpiresAt);
  Engine.Runtime.Instance.stop();

  Engine.Runtime.Instance.log.info(
    'Contract extension offer created: teamId=%d playerId=%d tier=%s years=%d role=%s pbx=%d rating=%s maps=%d winRate=%s matches=%d achievements=%.2f worldRank=%d daysLeft=%d',
    teamId,
    playerId,
    tierSlug,
    contractYears ?? 0,
    profile.player.role ?? 'RIFLER',
    pbx,
    evaluation.recentRating?.toFixed(2) ?? 'n/a',
    evaluation.recentMaps,
    evaluation.winRate?.toFixed(1) ?? 'n/a',
    evaluation.recentMatches,
    evaluation.achievementScore,
    evaluation.worldRanking,
    daysLeft,
  );
  Engine.Runtime.Instance.log.info(
    'onPlayerContractExtensionEval exit: playerId=%d entryId=%d reason=offer-created transferId=%d',
    playerId,
    entry.id,
    transfer.id,
  );

  return Promise.resolve();
}

function isExtensionOffer(params: {
  profile: Prisma.ProfileGetPayload<typeof Eagers.profile>;
  transfer: Prisma.TransferGetPayload<typeof Eagers.transfer>;
}) {
  const { profile, transfer } = params;

  const fromTeamId = transfer.from?.id ?? null;
  if (!fromTeamId) return false;

  // Must currently be on a team and the offer must come from that same team.
  if (!profile.teamId) return false;
  if (fromTeamId !== profile.teamId) return false;

  const playerTeamId = (profile as any)?.player?.teamId ?? null;
  if (playerTeamId != null && playerTeamId !== profile.teamId) return false;

  return true;
}

/**
 * Records the match results for the day by updating
 * their respective tournament object entries.
 *
 * Also checks whether any competitions are set to start
 * after the completion of a dependent competition and
 * creates their calendar entry database record.
 *
 * @function
 */
function phaseClock(report?: (phase: string, elapsedMs: number) => void) {
  let started = performance.now();
  return (phase: string) => {
    const now = performance.now();
    report?.(phase, now - started);
    started = now;
  };
}

async function scheduleEseaOceaniaRelegationMatch(params: {
  competition: Prisma.CompetitionGetPayload<{
    include: {
      competitors: true;
      federation: true;
      tier: { include: { league: true } };
    };
  }>;
  date: Date;
  profile: Prisma.ProfileGetPayload<unknown>;
  tournament: Tournament;
}) {
  const { competition, date, profile, tournament } = params;
  const existing = await DatabaseClient.prisma.match.findFirst({
    where: {
      competitionId: competition.id,
      payload: ESEA_OCEANIA_RELEGATION_PAYLOAD,
    },
  });
  if (existing) return existing;

  const bottomSeeds = tournament.standings
    .filter(Array.isArray)
    .map((group) => group[group.length - 1]?.seed)
    .filter((seed): seed is number => seed != null);
  const competitorIds = bottomSeeds.map((seed) => tournament.getCompetitorBySeed(seed));
  const competitors = competitorIds.flatMap((id, index) => {
    const competitor = competition.competitors.find((entry) => entry.id === id);
    return competitor?.teamId != null
      ? [{ seed: bottomSeeds[index], teamId: competitor.teamId }]
      : [];
  });

  if (competitors.length !== 2) {
    Engine.Runtime.Instance.log.warn(
      'Could not create Oceania Advanced relegation match for competition %d.',
      competition.id,
    );
    return undefined;
  }

  const mapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: Util.loadSettings(profile.settings).general.game,
      },
      position: { not: null },
    },
    orderBy: { position: 'asc' },
    include: Eagers.mapPool.include,
  });
  const mapNames = shuffle(mapPool.map((entry) => entry.gameMap.name));
  const fallbackMap = mapNames[0] || 'de_dust2';
  const maps = Array.from({ length: 3 }, (_, index) => mapNames[index] || fallbackMap);
  const matchday = addDays(date, 1);
  const userPlayer = profile.playerId
    ? await DatabaseClient.prisma.player.findUnique({
        where: { id: profile.playerId },
        select: { starter: true },
      })
    : null;
  const userTeamId = getActiveUserTeamId({ ...profile, player: userPlayer });

  await DatabaseClient.prisma.$transaction((tx) =>
    insertScheduledMatches(tx, [
      {
        calendarType: competitors.some((competitor) => competitor.teamId === userTeamId)
          ? Constants.CalendarEntry.MATCHDAY_USER
          : Constants.CalendarEntry.MATCHDAY_NPC,
        competitionId: competition.id,
        competitors,
        date: matchday,
        maps,
        payload: ESEA_OCEANIA_RELEGATION_PAYLOAD,
        round: (tournament.groups?.rounds().length || 0) + 1,
        status: Constants.MatchStatus.READY,
        totalRounds: 1,
      },
    ]),
  );

  return DatabaseClient.prisma.match.findFirst({
    where: {
      competitionId: competition.id,
      payload: ESEA_OCEANIA_RELEGATION_PAYLOAD,
    },
  });
}

export async function recordMatchResults(report?: (phase: string, elapsedMs: number) => void) {
  const readPhase = phaseClock(report);
  // get today's match results
  const profile = await DatabaseClient.prisma.profile.findFirst();
  const today = profile?.date || new Date();
  const from = startOfDay(today);
  const to = endOfDay(today);
  const allMatches = await DatabaseClient.prisma.match.findMany({
    where: {
      date: {
        gte: from.toISOString(),
        lte: to.toISOString(),
      },
      matchType: { not: 'FACEIT_PUG' },
      status: Constants.MatchStatus.COMPLETED,
    },
    include: {
      competitors: true,
    },
  });

  // group them together by competition id
  const groupedMatches = groupBy(allMatches, 'competitionId');
  const competitionIds = Object.keys(groupedMatches);
  if (!competitionIds.length) {
    readPhase('results-read');
    return [];
  }
  // Fetch each tournament blob once, not as a nested object repeated on
  // every match. The persisted format and dependent-round ordering stay intact.
  const competitions = await DatabaseClient.prisma.competition.findMany({
    where: { id: { in: competitionIds.map(Number) } },
    include: {
      competitors: true,
      tier: { include: { league: true } },
      federation: true,
    },
  });
  const competitionsById = new Map(
    competitions.map((competition) => [competition.id, competition]),
  );
  readPhase('results-read');

  // record results for all competitions
  return Promise.all(
    competitionIds.map(async (competitionId) => {
      const phase = phaseClock(report);
      const numericCompetitionId = Number(competitionId);
      // restore tournament object
      const matches = groupedMatches[competitionId];
      const competition = competitionsById.get(numericCompetitionId);
      if (!competition)
        throw new Error(`Missing competition ${competitionId} while recording results`);
      const cachedTournament = recordedTournamentCache.get(numericCompetitionId);
      const isCacheHit = cachedTournament?.serialized === competition.tournament;
      if (isCacheHit) {
        recordedTournamentCacheHits += 1;
      } else {
        recordedTournamentCacheMisses += 1;
      }
      const tournament = isCacheHit
        ? cachedTournament.tournament
        : Tournament.restore(JSON.parse(competition.tournament) as ReturnType<Tournament['save']>);
      // The cached object is mutated below. Remove it until the database
      // update succeeds so a failed result write can never leave stale state
      // available to a later retry.
      recordedTournamentCache.delete(numericCompetitionId);

      const standardMatches = matches.filter(
        (match) => !isEseaOceaniaRelegationPayload(match.payload),
      );

      // Record regular tournament results. The relegation decider is an
      // additional series and must not be scored into the round-robin object.
      standardMatches.forEach((match) => {
        const cluxMatch = tournament.$base.findMatch(JSON.parse(match.payload));

        // skip if this match is a BYE
        if (cluxMatch.p.includes(-1)) {
          return;
        }

        // get home and away scores based off of their seeds since
        // the competitors array is not in the correct order
        const [home, away] = cluxMatch.p;
        const homeScore = match.competitors.find((competitor) => home === competitor.seed);
        const awayScore = match.competitors.find((competitor) => away === competitor.seed);

        // record the score
        tournament.$base.score(cluxMatch.id, [homeScore.score, awayScore.score]);
      });
      phase('results-score');

      const qualifierDecidingRound = getMajorOpenQualifierDecidingRound(
        competition.tier.slug as Constants.TierSlug,
        competition.federation.slug as Constants.FederationSlug,
        tournament.size,
      );
      const qualificationRoundComplete = hasCompletedQualificationRound(
        tournament,
        qualifierDecidingRound,
      );
      if (qualificationRoundComplete && qualifierDecidingRound) {
        await cancelMatchesAfterQualificationRound(numericCompetitionId, qualifierDecidingRound);
      }

      // check if a new cup round must be generated
      //
      // this is done by checking if all
      // matches have not been scored
      const upperMatches = tournament.$base.currentRound(Constants.BracketIdentifier.UPPER);
      const lowerMatches = tournament.$base.currentRound(Constants.BracketIdentifier.LOWER);
      const upperRoundReady =
        Array.isArray(upperMatches) && upperMatches.every((match) => !match.m);
      const lowerRoundReady =
        Array.isArray(lowerMatches) && lowerMatches.every((match) => !match.m);

      let generatedNewMatches = false;

      if (
        tournament.brackets &&
        !tournament.iemGroup &&
        upperRoundReady &&
        !qualificationRoundComplete
      ) {
        Engine.Runtime.Instance.log.info('Generating next round of upper bracket matches...');
        await createMatchdays(upperMatches, tournament, competition);
        generatedNewMatches = true;
      }

      if (tournament.brackets && !tournament.iemGroup && lowerRoundReady) {
        Engine.Runtime.Instance.log.info('Generating next round of lower bracket matches...');
        await createMatchdays(lowerMatches, tournament, competition);
        generatedNewMatches = true;
      }

      if (tournament.iemGroup) {
        const groupMatches = tournament.iemGroup.generateNextRound();

        if (groupMatches.length > 0) {
          Engine.Runtime.Instance.log.info('Generating next IEM group bracket matches...');
          await createMatchdays(groupMatches, tournament, competition);
          generatedNewMatches = true;
        }
      }

      if (tournament.groupSwiss && upperRoundReady) {
        const groupSwissMatches = tournament.groupSwiss.generateNextRound();

        if (groupSwissMatches.length > 0) {
          Engine.Runtime.Instance.log.info('Generating next group swiss round matches...');
          await createMatchdays(groupSwissMatches, tournament, competition);
          generatedNewMatches = true;
        }
      }

      if (tournament.swiss && upperRoundReady) {
        const swissMatches = tournament.swiss.generateNextRound();

        if (swissMatches.length > 0) {
          Engine.Runtime.Instance.log.info('Generating next swiss round matches...');
          await createMatchdays(swissMatches, tournament, competition);
          generatedNewMatches = true;
        }
      }

      const baseTournamentDone = qualificationRoundComplete || tournament.$base.isDone();
      const needsRelegationMatch = isEseaOceaniaAdvancedCompetition(competition);
      let relegationMatch = needsRelegationMatch
        ? await DatabaseClient.prisma.match.findFirst({
            where: {
              competitionId: numericCompetitionId,
              payload: ESEA_OCEANIA_RELEGATION_PAYLOAD,
            },
          })
        : undefined;

      if (baseTournamentDone && needsRelegationMatch && !relegationMatch && profile) {
        relegationMatch = await scheduleEseaOceaniaRelegationMatch({
          competition,
          date: today,
          profile,
          tournament,
        });
        generatedNewMatches = Boolean(relegationMatch) || generatedNewMatches;
      }

      const isCompetitionDone =
        baseTournamentDone &&
        (!needsRelegationMatch || relegationMatch?.status === Constants.MatchStatus.COMPLETED);
      // A stopped day is processed again on the next advance, including its
      // already recorded results. Awards and prizes must only be handed out by
      // the pass that finishes the competition: replaying the award e-mail
      // would stop the engine again and keep the calendar on this date forever.
      const isNewlyCompleted =
        isCompetitionDone && competition.status !== Constants.CompetitionStatus.COMPLETED;

      if (generatedNewMatches || isCompetitionDone) {
        await syncCompetitionEndDate(
          Number(competitionId),
          !isCompetitionDone,
          qualificationRoundComplete ? qualifierDecidingRound : undefined,
        );
      }

      // check if competition is done and a start date must
      // be scheduled for a dependent competition
      if (isCompetitionDone && competition.tier.triggerTierSlug) {
        const majorStageTiers = [
          Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
          Constants.TierSlug.MAJOR_LEGENDS_STAGE,
          Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
        ];
        const triggeredCompetition = await DatabaseClient.prisma.competition.findFirst({
          where: {
            season: competition.season,
            tier: {
              slug: competition.tier.triggerTierSlug,
            },
            ...(majorStageTiers.includes(competition.tier.triggerTierSlug as Constants.TierSlug)
              ? {}
              : {
                  federation: {
                    OR: [
                      { slug: competition.federation.slug },
                      { slug: Constants.FederationSlug.ESPORTS_WORLD },
                      ...(competition.tier.triggerTierSlug === Constants.TierSlug.MAJOR_ASIA_RMR
                        ? [{ slug: Constants.FederationSlug.ESPORTS_ASIA }]
                        : []),
                    ],
                  },
                }),
          },
          include: {
            federation: true,
            tier: true,
          },
        });

        if (triggeredCompetition) {
          const date = addDays(today, triggeredCompetition.tier.triggerOffsetDays);
          const scheduleCompetitionStart = async (
            targetCompetition: typeof triggeredCompetition,
            scheduledDate: Date,
          ) => {
            const existingEntry = await DatabaseClient.prisma.calendar.findFirst({
              where: {
                date: {
                  gte: today.toISOString(),
                  lte: scheduledDate.toISOString(),
                },
                type: Constants.CalendarEntry.COMPETITION_START,
                payload: targetCompetition.id.toString(),
              },
            });

            if (existingEntry) {
              return;
            }

            Engine.Runtime.Instance.log.debug(
              'Scheduling start date for %s on %s...',
              targetCompetition.tier.name,
              format(scheduledDate, Constants.Settings.calendar.calendarDateFormat),
            );

            try {
              await DatabaseClient.prisma.calendar.create({
                data: {
                  date: scheduledDate.toISOString(),
                  type: Constants.CalendarEntry.COMPETITION_START,
                  payload: targetCompetition.id.toString(),
                },
              });
            } catch (_) {
              Engine.Runtime.Instance.log.warn(
                'Existing start date for %s found. Skipping...',
                targetCompetition.tier.name,
              );
            }
          };

          await scheduleCompetitionStart(triggeredCompetition, date);

          if (competition.tier.triggerTierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_A) {
            const europeRmrBCompetition = await DatabaseClient.prisma.competition.findFirst({
              where: {
                season: competition.season,
                tier: {
                  slug: Constants.TierSlug.MAJOR_EUROPE_RMR_B,
                },
                federation: {
                  slug: Constants.FederationSlug.ESPORTS_EUROPA,
                },
              },
              include: {
                federation: true,
                tier: true,
              },
            });

            if (europeRmrBCompetition) {
              await scheduleCompetitionStart(europeRmrBCompetition, date);
            }
          }
        }
      }

      phase('results-progression');
      const serializedTournament = JSON.stringify(tournament.save());
      const competitorsById = new Map(
        competition.competitors.map((competitor) => [competitor.id, competitor]),
      );
      // resultsFor() rebuilds and sorts the complete standings on every call.
      // Build the standings once per competition instead; this is especially
      // important for large league tournaments where this runs once per team.
      const standingsBySeed = new Map(
        tournament.$base.results().map((result) => [result.seed, result]),
      );
      const standingUpdates = tournament.competitors.flatMap((id) => {
        const result = standingsBySeed.get(tournament.getSeedByCompetitorId(id));
        if (!result) {
          throw new Error(`Missing tournament standing for competitor ${id}`);
        }
        const nextStanding = {
          position: result.gpos || result.pos,
          win: result.wins,
          loss: result.losses,
          draw: result.draws,
        };
        const currentStanding = competitorsById.get(id);

        // A result only changes the standings of the teams that played. Avoid
        // rewriting every other competitor in a league on each matchday.
        if (
          currentStanding &&
          currentStanding.position === nextStanding.position &&
          currentStanding.win === nextStanding.win &&
          currentStanding.loss === nextStanding.loss &&
          currentStanding.draw === nextStanding.draw
        ) {
          return [];
        }

        return [
          {
            where: { id },
            data: nextStanding,
          },
        ];
      });

      phase('results-serialize-standings');
      // update the competition database record
      const updatedCompetition = await DatabaseClient.prisma.$transaction(async (tx) => {
        // Keep the same missing/wrong-competition guard as a nested update.
        if (standingUpdates.some((update) => !competitorsById.has(update.where.id))) {
          throw new Error(`Invalid competitor in competition ${numericCompetitionId}`);
        }
        let changed = 0;
        for (const statement of numericUpdateBatches(
          'CompetitionToTeam',
          standingUpdates.map((update) => ({
            id: update.where.id,
            data: update.data,
          })),
        )) {
          changed += await tx.$executeRaw(statement);
        }
        if (changed !== standingUpdates.length)
          throw new Error('Competition standing disappeared during update');
        return tx.competition.update({
          where: { id: numericCompetitionId },
          data: {
            status: isCompetitionDone
              ? Constants.CompetitionStatus.COMPLETED
              : Constants.CompetitionStatus.STARTED,
            tournament: serializedTournament,
          },
        });
      });

      phase('results-persist');
      // awards and prize pool distribution
      await Promise.all([
        sendMajorOpenQualifierCoachOutcome(competition, tournament, matches),
        sendMajorRmrCoachOutcome(competition, tournament, matches),
        sendMajorChallengersCoachOutcome(competition, tournament, matches),
        sendMajorLegendsCoachOutcome(competition, tournament, matches),
        sendMajorPlayoffsCoachOutcome(competition, matches),
        sendEseaCashCupCoachOutcome(competition, tournament, matches),
        sendEseaOceaniaCoachOutcome(competition, tournament, matches),
        sendEseaAsiaOpenCoachOutcome(competition, tournament, matches),
        sendEseaAsiaAdvancedCoachOutcome(competition, tournament, matches),
        sendEseaEuAmericasOpenCoachOutcome(competition, tournament, matches),
        sendEseaEuAmericasIntermediateCoachOutcome(competition, tournament, matches),
        sendEseaEuAmericasAdvancedCoachOutcome(competition, tournament, matches),
        sendEseaEuAmericasMainCoachOutcome(competition, tournament, matches),
        sendIemCologneQualifierCoachOutcome(competition, tournament, matches),
        sendIemKrakowQualifierCoachOutcome(competition, tournament, matches),
        sendIemCologneCoachOutcome(competition, matches),
        sendBlastFinalsCoachOutcome(competition, matches),
        sendEslChallengerCoachOutcome(competition, tournament, matches),
        sendEslProLeagueCoachOutcome(competition, tournament, matches),
        sendCctGlobalFinalsCoachOutcome(competition, matches),
        sendIemKrakowCoachOutcome(competition, matches),
        sendCctSeriesCoachOutcome(competition, tournament, matches),
        isNewlyCompleted ? sendUserAward(competition, tournament) : Promise.resolve(),
        isNewlyCompleted ? distributePrizePool(competition, tournament) : Promise.resolve(),
        isCompetitionDone
          ? DatabaseClient.prisma.profile
              .findFirst({ select: { simulateNpcMatchStats: true } })
              .then((profile) =>
                profile?.simulateNpcMatchStats ? upsertCompetitionMvp(Number(competitionId)) : null,
              )
          : Promise.resolve(),
      ]);

      phase('results-awards');
      if (isCompetitionDone) {
        recordedTournamentCache.delete(numericCompetitionId);
      } else {
        recordedTournamentCache.set(numericCompetitionId, {
          serialized: serializedTournament,
          tournament,
        });
      }

      return updatedCompetition;
    }),
  );
}

/**
 * Tournament state is persisted after every match result, so this cache is
 * only an in-memory acceleration for a single calendar run. Clear it after a
 * loop to release memory and ensure a later run always starts from SQLite.
 */
export function clearRecordMatchResultsCache() {
  const stats = {
    hits: recordedTournamentCacheHits,
    misses: recordedTournamentCacheMisses,
  };
  recordedTournamentCache.clear();
  recordedTournamentCacheHits = 0;
  recordedTournamentCacheMisses = 0;
  return stats;
}

/**
 * Creates a calendar entry to start
 * the next season a year from today.
 *
 * @function
 */
export async function scheduleNextSeasonStart() {
  const profile = await DatabaseClient.prisma.profile.findFirst();
  const date = addYears(profile.date, 1);
  const existingEntry = await DatabaseClient.prisma.calendar.findFirst({
    where: {
      date: date.toISOString(),
      type: Constants.CalendarEntry.SEASON_START,
    },
  });

  if (existingEntry) {
    return existingEntry;
  }

  return DatabaseClient.prisma.calendar.create({
    data: {
      date: date.toISOString(),
      type: Constants.CalendarEntry.SEASON_START,
    },
  });
}

/**
 * Sends an e-mail to the user and notifies the main
 * window process to render a toast notification.
 *
 * @param subject   The subject.
 * @param content   The content.
 * @param persona   The persona.
 * @param sentAt    The sent at date.
 * @param notify    Notify the main window.
 * @function
 */
export async function sendEmail(
  subject: string,
  content: string,
  persona: Prisma.PersonaGetPayload<unknown>,
  sentAt: Date,
  notify = true,
) {
  // A player can change teams while the same tournament season is still in
  // progress. Tournament threads traditionally share a season-based subject,
  // but an Email has only one canonical sender. Appending a new coach's
  // dialogue to the old coach's Email makes the inbox mistake it for a player
  // reply, so give the new sender a separate conversation instead.
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { fromId: true },
  });
  const conversationSubject =
    existingConversation && existingConversation.fromId !== persona.id
      ? `${subject} — ${persona.name}`
      : subject;
  const dialogues: Prisma.EmailUpsertArgs['create']['dialogues'] = {
    create: {
      sentAt,
      content,
      from: {
        connect: { id: persona.id },
      },
    },
  };
  const email = await DatabaseClient.prisma.email.upsert({
    where: { subject: conversationSubject },
    update: {
      dialogues,
      read: false,
      sentAt,
    },
    create: {
      subject: conversationSubject,
      dialogues,
      sentAt,
      from: {
        connect: {
          id: persona.id,
        },
      },
    },
    include: Eagers.email.include,
  });

  // let the renderer know a new e-mail came in
  if (notify) {
    const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main).webContents;
    mainWindow.send(Constants.IPCRoute.EMAILS_NEW, email);
  }

  // Every message is a user-facing event. Pause multi-day calendar advancement
  // after delivering it so the player cannot skip past new information.
  if (Engine.Runtime.Instance.running) {
    Engine.Runtime.Instance.stop();
  }

  return Promise.resolve(email);
}

async function sendMajorOpenQualifierCoachMessage(params: {
  competitionId: number;
  qualifierTierSlug: string;
  outcome: MajorOpenQualifierCoachOutcome;
}) {
  const qualifier = getMajorOpenQualifierConfig(params.qualifierTierSlug);
  if (!qualifier) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      season: true,
      teamId: true,
      player: { select: { starter: true } },
      team: {
        select: {
          tier: true,
          personas: true,
        },
      },
    },
  });

  // These are messages to an active member of the qualifying lineup, not to a
  // contracted spectator. The competition membership check also prevents a
  // message after a mid-qualifier transfer to another club.
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const teamTierSlug = getCoachTierFromTeamTier(profile.team.tier);
  const content = getMajorOpenQualifierCoachMessage({
    qualifierTierSlug: params.qualifierTierSlug,
    teamTierSlug,
    outcome: params.outcome,
  });
  const subject = getMajorOpenQualifierCoachSubject({
    qualifierTierSlug: params.qualifierTierSlug,
    season: profile.season,
  });
  if (!content || !subject) return null;

  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  // Once a qualifier outcome was sent, a later semi-final/final loss must not
  // overwrite the fact that the team had already secured one of the RMR slots.
  if (
    params.outcome !== 'start' &&
    existingConversation?.dialogues.some((dialogue) => {
      const qualified = getMajorOpenQualifierCoachMessage({
        qualifierTierSlug: params.qualifierTierSlug,
        teamTierSlug,
        outcome: 'qualified',
      });
      const loss = getMajorOpenQualifierCoachMessage({
        qualifierTierSlug: params.qualifierTierSlug,
        teamTierSlug,
        outcome: 'loss',
      });
      return dialogue.content === qualified || dialogue.content === loss;
    })
  ) {
    return null;
  }

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;

  return sendEmail(subject, content, coach, profile.date);
}

async function sendMajorOpenQualifierCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  const qualifier = getMajorOpenQualifierConfig(competition.tier.slug);
  if (!qualifier) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const lostThisBatch = completedMatches.some((match) =>
    match.competitors.some(
      (competitor) =>
        competitor.teamId === profile.teamId && competitor.result === Constants.MatchResult.LOSS,
    ),
  );

  const standings = tournament.$base.results();
  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = standings.find((standing) => standing.seed === userSeed);
  const qualified = hasSecuredMajorOpenQualifierPlace(userStanding, qualifier.qualificationPlaces);

  if (!qualified && !lostThisBatch) return null;
  return sendMajorOpenQualifierCoachMessage({
    competitionId: competition.id,
    qualifierTierSlug: competition.tier.slug,
    outcome: qualified ? 'qualified' : 'loss',
  });
}

async function sendMajorRmrCoachMessageEvent(params: {
  competitionId: number;
  rmrTierSlug: string;
  season: number;
  rmrLocation?: string | null;
  outcome: MajorRmrCoachOutcome;
  wins?: number | null;
}) {
  const config = getMajorRmrConfig(params.rmrTierSlug);
  if (!config) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  let city = Util.getCompetitionHostingLocationCity(params.rmrLocation) || 'the RMR host city';
  if (params.outcome === 'qualified') {
    const major = await DatabaseClient.prisma.competition.findFirst({
      where: {
        season: params.season,
        tier: { slug: Constants.TierSlug.MAJOR_CHALLENGERS_STAGE },
      },
      select: { location: true },
    });
    city = Util.getCompetitionHostingLocationCity(major?.location) || 'the Major host city';
  }

  const teamTierSlug = getCoachTierFromTeamTier(profile.team.tier);
  const content = getMajorRmrCoachMessage({
    rmrTierSlug: params.rmrTierSlug,
    teamTierSlug,
    outcome: params.outcome,
    wins: params.wins,
    city,
  });
  const subject = getMajorRmrCoachSubject({
    rmrTierSlug: params.rmrTierSlug,
    season: params.season,
  });
  if (!content || !subject) return null;

  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  if (params.outcome !== 'start' && existingConversation) {
    const possibleStartMessages = Constants.Prestige.flatMap((tierSlug) => {
      const message = getMajorRmrCoachMessage({
        rmrTierSlug: params.rmrTierSlug,
        teamTierSlug: tierSlug,
        outcome: 'start',
        city: Util.getCompetitionHostingLocationCity(params.rmrLocation) || 'the RMR host city',
      });
      return message ? [message] : [];
    });
    if (
      existingConversation.dialogues.some(
        (dialogue) => !possibleStartMessages.includes(dialogue.content),
      )
    ) {
      return null;
    }
  }

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;

  return sendEmail(subject, content, coach, profile.date);
}

async function sendMajorChallengersCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: MajorChallengersCoachOutcome;
  wins?: number | null;
}) {
  if (params.tierSlug !== Constants.TierSlug.MAJOR_CHALLENGERS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: {
            select: { continent: { select: { federation: { select: { slug: true } } } } },
          },
        },
      },
      team: {
        select: {
          tier: true,
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const federationSlug =
    profile.team.competitionFederation?.slug ?? profile.player.country?.continent?.federation?.slug;
  const region = getMajorChallengersRegion(federationSlug);
  if (!region) return null;

  const teamTierSlug = getCoachTierFromTeamTier(profile.team.tier);
  const content =
    params.outcome === 'start'
      ? getMajorChallengersCoachMessage({
          region,
          teamTierSlug,
          city: Util.getCompetitionHostingLocationCity(params.location) || 'the Major host city',
        })
      : getMajorChallengersCoachOutcomeMessage({
          region,
          teamTierSlug,
          outcome: params.outcome,
          wins: params.wins,
        });
  if (!content) return null;

  const subject = getMajorChallengersCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;

  return sendEmail(subject, content, coach, profile.date);
}

async function sendMajorChallengersCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.MAJOR_CHALLENGERS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;

  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const outcome = getMajorChallengersCoachOutcome({
    standing: userStanding,
    lostThisBatch: userResults.some(
      (competitor) => competitor.result === Constants.MatchResult.LOSS,
    ),
  });
  if (!outcome) return null;

  return sendMajorChallengersCoachMessageEvent({
    competitionId: competition.id,
    tierSlug: competition.tier.slug,
    season: competition.season ?? 0,
    location: competition.location,
    outcome,
    wins: userStanding?.wins,
  });
}

async function sendMajorLegendsCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: MajorLegendsCoachOutcome;
  entryPath?: MajorLegendsEntryPath;
  wins?: number | null;
}) {
  if (params.tierSlug !== Constants.TierSlug.MAJOR_LEGENDS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: {
            select: { continent: { select: { federation: { select: { slug: true } } } } },
          },
        },
      },
      team: {
        select: {
          tier: true,
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const region = getMajorChallengersRegion(
    profile.team.competitionFederation?.slug ?? profile.player.country?.continent?.federation?.slug,
  );
  if (!region) return null;

  const teamTierSlug = getCoachTierFromTeamTier(profile.team.tier);
  const content =
    params.outcome === 'start'
      ? getMajorLegendsStartMessage({
          region,
          teamTierSlug,
          entryPath: params.entryPath ?? 'promoted',
          city: Util.getCompetitionHostingLocationCity(params.location) || 'the Major host city',
        })
      : getMajorLegendsOutcomeMessage({
          region,
          teamTierSlug,
          outcome: params.outcome,
          wins: params.wins,
        });
  if (!content) return null;

  const subject = getMajorLegendsCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendMajorLegendsCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.MAJOR_LEGENDS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;

  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const outcome = getMajorLegendsCoachOutcome({
    standing: userStanding,
    lostThisBatch: userResults.some(
      (competitor) => competitor.result === Constants.MatchResult.LOSS,
    ),
  });
  if (!outcome) return null;

  return sendMajorLegendsCoachMessageEvent({
    competitionId: competition.id,
    tierSlug: competition.tier.slug,
    season: competition.season ?? 0,
    location: competition.location,
    outcome,
    wins: userStanding?.wins,
  });
}

async function sendMajorPlayoffsCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: MajorPlayoffsCoachOutcome;
  losingScore?: number | null;
}) {
  if (params.tierSlug !== Constants.TierSlug.MAJOR_CHAMPIONS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: {
            select: { continent: { select: { federation: { select: { slug: true } } } } },
          },
        },
      },
      team: {
        select: {
          tier: true,
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const region = getMajorChallengersRegion(
    profile.team.competitionFederation?.slug ?? profile.player.country?.continent?.federation?.slug,
  );
  if (!region) return null;

  const content = getMajorPlayoffsCoachMessage({
    region,
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
    losingScore: params.losingScore,
    city: Util.getCompetitionHostingLocationCity(params.location) || 'the Major host city',
  });
  if (!content) return null;

  const subject = getMajorPlayoffsCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendMajorPlayoffsCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{
      teamId: number | null;
      result: number | null;
      score: number | null;
    }>;
  }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.MAJOR_CHAMPIONS_STAGE) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const events = completedMatches.flatMap((match) => {
    const userResult = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    if (!userResult) return [];

    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = userResult.result === Constants.MatchResult.WIN;
    const outcome: MajorPlayoffsCoachOutcome | null =
      round === 1 && !won
        ? 'quarterfinal_loss'
        : round === 2
          ? won
            ? 'semifinal_win'
            : 'semifinal_loss'
          : round === 3 && !won
            ? 'final_loss'
            : null;
    return outcome ? [{ outcome, losingScore: userResult.score }] : [];
  });

  return Promise.all(
    events.map((event) =>
      sendMajorPlayoffsCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        location: competition.location,
        outcome: event.outcome,
        losingScore: event.losingScore,
      }),
    ),
  );
}

async function sendEseaCashCupCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaCashCupCoachOutcome;
}) {
  if (params.tierSlug !== Constants.TierSlug.ESEA_CASH_CUP) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getEseaCashCupCoachMessage({
    federationSlug: params.federationSlug,
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
  });
  const subject = getEseaCashCupCoachSubject({
    federationSlug: params.federationSlug,
    season: params.season,
  });
  if (!content || !subject) return null;

  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaCashCupCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.ESEA_CASH_CUP) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;

  const eliminated = userResults.some(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );
  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const winner = tournament.$base.isDone() && (userStanding?.gpos || userStanding?.pos) === 1;
  if (!eliminated && !winner) return null;

  return sendEseaCashCupCoachMessageEvent({
    competitionId: competition.id,
    tierSlug: competition.tier.slug,
    federationSlug: competition.federation.slug,
    season: competition.season ?? 0,
    outcome: winner ? 'winner' : 'eliminated',
  });
}

async function sendIemCologneQualifierCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: IemCologneQualifierCoachOutcome;
}) {
  if (params.tierSlug !== Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getIemCologneQualifierCoachMessage({
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
  });
  const subject = getIemCologneQualifierCoachSubject({
    federationSlug: params.federationSlug,
    season: params.season,
  });
  if (!content || !subject) return null;

  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendIemCologneQualifierCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;

  const eliminated = userResults.some(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );
  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const winner = tournament.$base.isDone() && (userStanding?.gpos || userStanding?.pos) === 1;
  if (!eliminated && !winner) return null;

  return sendIemCologneQualifierCoachMessageEvent({
    competitionId: competition.id,
    tierSlug: competition.tier.slug,
    federationSlug: competition.federation.slug,
    season: competition.season ?? 0,
    outcome: winner ? 'winner' : 'eliminated',
  });
}

async function sendIemKrakowQualifierCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: IemKrakowQualifierCoachOutcome;
}) {
  if (params.tierSlug !== Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getIemKrakowQualifierCoachMessage({
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
  });
  const subject = getIemKrakowQualifierCoachSubject({
    federationSlug: params.federationSlug,
    season: params.season,
  });
  if (!content || !subject) return null;

  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendIemKrakowQualifierCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;

  const eliminated = userResults.some(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );
  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const winner = tournament.$base.isDone() && (userStanding?.gpos || userStanding?.pos) === 1;
  if (!eliminated && !winner) return null;

  return sendIemKrakowQualifierCoachMessageEvent({
    competitionId: competition.id,
    tierSlug: competition.tier.slug,
    federationSlug: competition.federation.slug,
    season: competition.season ?? 0,
    outcome: winner ? 'winner' : 'eliminated',
  });
}

async function sendIemCologneCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  outcome: IemCologneCoachOutcome;
  eliminationStage?: IemCologneGroupEliminationStage | null;
}) {
  const groupTiers = [
    Constants.TierSlug.IEM_COLOGNE_GROUP_A,
    Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  ] as string[];
  const relevantTier =
    groupTiers.includes(params.tierSlug) ||
    params.tierSlug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS;
  if (!relevantTier || (params.outcome === 'start' && !groupTiers.includes(params.tierSlug))) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getIemCologneCoachMessage({
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
    eliminationStage: params.eliminationStage,
  });
  if (!content) return null;

  const subject = getIemCologneCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendIemCologneCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  const groupTier = [
    Constants.TierSlug.IEM_COLOGNE_GROUP_A,
    Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  ].includes(competition.tier.slug as Constants.TierSlug);
  const playoffTier = competition.tier.slug === Constants.TierSlug.IEM_COLOGNE_PLAYOFFS;
  if (!groupTier && !playoffTier) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const events = completedMatches.flatMap((match) => {
    // Automatic advances are persisted as completed matches with only one real
    // participant. Their placeholder result must not produce a playoff outcome.
    if (match.competitors.filter((competitor) => competitor.teamId != null).length < 2) return [];

    const userResult = match.competitors.find(
      (competitor) => competitor.teamId === profile.teamId,
    );
    if (!userResult) return [];

    const id = JSON.parse(match.payload) as { s?: number; r?: number };
    const won = userResult.result === Constants.MatchResult.WIN;
    let outcome: IemCologneCoachOutcome | null = null;
    let eliminationStage: IemCologneGroupEliminationStage | null = null;

    if (groupTier) {
      const lower = id.s === Constants.BracketIdentifier.LOWER;
      const upper = id.s === Constants.BracketIdentifier.UPPER;
      if (lower && !won) {
        eliminationStage =
          id.r === 1
            ? 'lower_round_1'
            : id.r === 2
              ? 'lower_semifinal'
              : id.r === 3
                ? 'lower_final'
                : null;
        outcome = eliminationStage ? 'group_eliminated' : null;
      } else if (upper && id.r === 3) {
        outcome = won ? 'upper_final_win' : 'quarterfinal_qualified';
      } else if (lower && id.r === 3 && won) {
        outcome = 'quarterfinal_qualified';
      }
    } else if (playoffTier && !won && id.r === 1) {
      outcome = 'quarterfinal_loss';
    } else if (playoffTier && !won && id.r === 2) {
      outcome = 'semifinal_loss';
    } else if (playoffTier && id.r === 3) {
      outcome = won ? 'champion' : 'final_loss';
    }

    return outcome ? [{ outcome, eliminationStage }] : [];
  });

  return Promise.all(
    events.map((event) =>
      sendIemCologneCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        outcome: event.outcome,
        eliminationStage: event.eliminationStage,
      }),
    ),
  );
}

async function sendBlastFinalsCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: BlastFinalsCoachOutcome;
  eliminationStage?: BlastFinalsEliminationStage | null;
}) {
  if (params.tierSlug !== Constants.TierSlug.BLAST_FINALS) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const subject = getBlastFinalsCoachSubject(params.season);
  const city = Util.getCompetitionHostingLocationCity(params.location) || 'the BLAST Finals host city';
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  const openingWorldRank =
    params.outcome === 'start'
      ? await DatabaseClient.prisma.team.getWorldRanking(profile.teamId)
      : getBlastFinalsOpeningRankFromConversation({
          dialogueContents:
            existingConversation?.dialogues.map((dialogue) => dialogue.content) ?? [],
          city,
        });
  const content = getBlastFinalsCoachMessage({
    openingWorldRank,
    outcome: params.outcome,
    eliminationStage: params.eliminationStage,
    city,
  });
  if (!content) return null;
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendBlastFinalsCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.BLAST_FINALS) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const events: Array<{
    outcome: Extract<BlastFinalsCoachOutcome, 'eliminated' | 'champion'>;
    eliminationStage: BlastFinalsEliminationStage | null;
  }> = [];
  for (const match of completedMatches) {
    const userResult = match.competitors.find(
      (competitor) => competitor.teamId === profile.teamId,
    );
    if (!userResult) continue;

    const id = JSON.parse(match.payload) as { s?: number; r?: number };
    if (id.s !== Constants.BracketIdentifier.LOWER) continue;
    const won = userResult.result === Constants.MatchResult.WIN;
    if (id.r === 5 && won) {
      events.push({ outcome: 'champion', eliminationStage: null });
      continue;
    }
    if (won) continue;

    const eliminationStage: BlastFinalsEliminationStage | null =
      id.r === 1
        ? 'lower_round_1'
        : id.r === 2
          ? 'lower_round_2'
          : id.r === 3
            ? 'lower_semifinal'
            : id.r === 4
              ? 'lower_final'
              : id.r === 5
                ? 'grand_final'
                : null;
    if (eliminationStage) events.push({ outcome: 'eliminated', eliminationStage });
  }

  return Promise.all(
    events.map((event) =>
      sendBlastFinalsCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        location: competition.location,
        outcome: event.outcome,
        eliminationStage: event.eliminationStage,
      }),
    ),
  );
}

async function sendEslChallengerCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: EslChallengerCoachOutcome;
}) {
  const relevantTier = [
    Constants.TierSlug.ESL_CHALLENGER,
    Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (
    !relevantTier ||
    (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.ESL_CHALLENGER)
  ) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
        },
      },
      team: {
        select: {
          tier: true,
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const region = getEslChallengerRegion(
    profile.team.competitionFederation?.slug ??
      profile.player.country?.continent?.federation?.slug,
  );
  if (!region) return null;

  const content = getEslChallengerCoachMessage({
    region,
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
    city: Util.getCompetitionHostingLocationCity(params.location) || 'the ESL Challenger host city',
  });
  if (!content) return null;

  const subject = getEslChallengerCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEslChallengerCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  const groupStage = competition.tier.slug === Constants.TierSlug.ESL_CHALLENGER;
  const playoffs = competition.tier.slug === Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS;
  if (!groupStage && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;

  if (groupStage) {
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const outcome = getEslChallengerGroupOutcome({
      wins: standing?.wins,
      losses: standing?.losses,
      lostThisBatch: userMatches.some(
        ({ result }) => result.result === Constants.MatchResult.LOSS,
      ),
    });
    if (!outcome) return null;
    return sendEslChallengerCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome,
    });
  }

  const events: EslChallengerCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('semifinal_loss');
    if (round === 2) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEslChallengerCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        location: competition.location,
        outcome,
      }),
    ),
  );
}

async function sendEslProLeagueCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  outcome: EslProLeagueCoachOutcome;
  regionalPosition?: number | null;
}) {
  const relevantTier = [
    Constants.TierSlug.LEAGUE_PRO,
    Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!relevantTier || (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_PRO)) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
        },
      },
      team: {
        select: {
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const region = getEslProLeagueRegion(
    profile.team.competitionFederation?.slug ??
      profile.player.country?.continent?.federation?.slug,
  );
  if (!region) return null;

  const subject = getEslProLeagueCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  let openingWorldRank =
    params.outcome === 'start'
      ? await DatabaseClient.prisma.team.getWorldRanking(profile.teamId)
      : getEslProLeagueOpeningRankFromConversation({
          dialogueContents:
            existingConversation?.dialogues.map((dialogue) => dialogue.content) ?? [],
          region,
        });
  if (!openingWorldRank) {
    const groupStage = await DatabaseClient.prisma.competition.findFirst({
      where: { season: params.season, tier: { slug: Constants.TierSlug.LEAGUE_PRO } },
      select: { id: true },
    });
    if (groupStage) {
      const openingRanks = await DatabaseClient.prisma.team.getCompetitionWorldRankings(groupStage.id);
      openingWorldRank = openingRanks[profile.teamId] ?? null;
    }
  }
  const content = getEslProLeagueCoachMessage({
    openingWorldRank,
    region,
    outcome: params.outcome,
    regionalPosition:
      params.regionalPosition == null
        ? null
        : Util.toOrdinalSuffix(params.regionalPosition),
  });
  if (!content) return null;
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function getEslProLeagueUserRegionalRetentionRank(params: {
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true } }>;
  tournament: Tournament;
  userTeamId: number;
}) {
  const teamIds = params.competition.competitors.map((competitor) => competitor.teamId);
  const teams = await DatabaseClient.prisma.team.findMany({
    where: { id: { in: teamIds } },
    select: {
      id: true,
      competitionFederation: { select: { slug: true } },
      country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
    },
  });
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const standingsBySeed = new Map(
    params.tournament.$base.results().map((standing) => [standing.seed, standing]),
  );
  const entries = params.competition.competitors.flatMap((competitor) => {
    const team = teamsById.get(competitor.teamId);
    const standing = standingsBySeed.get(params.tournament.getSeedByCompetitorId(competitor.id));
    const region = getEslProLeagueRegion(
      team?.competitionFederation?.slug ?? team?.country?.continent?.federation?.slug,
    );
    if (!team || !standing || !region) return [];
    return [{
      teamId: team.id,
      groupPosition: standing.gpos ?? standing.pos,
      overallPosition: standing.pos,
      region,
    }];
  });
  const target = entries.find((entry) => entry.teamId === params.userTeamId);
  if (!target) return null;
  return getEslProLeagueRegionalRetentionRank({ entries, region: target.region, target });
}

async function getEslProLeagueUserPlayoffRegionalFinish(params: {
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true } }>;
  tournament: Tournament;
  userTeamId: number;
}) {
  const teamIds = params.competition.competitors.map((competitor) => competitor.teamId);
  const teams = await DatabaseClient.prisma.team.findMany({
    where: { id: { in: teamIds } },
    select: {
      id: true,
      competitionFederation: { select: { slug: true } },
      country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
    },
  });
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const standingsBySeed = new Map(
    params.tournament.$base.results().map((standing) => [standing.seed, standing]),
  );
  const entries = params.competition.competitors.flatMap((competitor) => {
    const team = teamsById.get(competitor.teamId);
    const standing = standingsBySeed.get(params.tournament.getSeedByCompetitorId(competitor.id));
    const region = getEslProLeagueRegion(
      team?.competitionFederation?.slug ?? team?.country?.continent?.federation?.slug,
    );
    if (!team || !standing || !region) return [];
    return [{ teamId: team.id, position: standing.gpos ?? standing.pos, region }];
  });
  const target = entries.find((entry) => entry.teamId === params.userTeamId);
  if (!target) return null;
  const regionalEntries = entries
    .filter((entry) => entry.region === target.region)
    .sort((a, b) => a.position - b.position);
  const index = regionalEntries.indexOf(target);
  return index < 0 ? null : index + 1;
}

async function sendEslProLeagueCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  const groupStage = competition.tier.slug === Constants.TierSlug.LEAGUE_PRO;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_PRO_PLAYOFFS;
  if (!groupStage && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      teamId: true,
      player: { select: { starter: true } },
      team: {
        select: {
          competitionFederation: { select: { slug: true } },
          country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (groupStage) {
    if (!tournament.$base.isDone()) return null;
    const region = getEslProLeagueRegion(
      profile.team.competitionFederation?.slug ??
        profile.team.country?.continent?.federation?.slug,
    );
    if (!region) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const regionalRetentionRank = await getEslProLeagueUserRegionalRetentionRank({
      competition,
      tournament,
      userTeamId: profile.teamId,
    });
    return sendEslProLeagueCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      outcome: getEslProLeagueGroupOutcome({
        groupPosition: standing?.gpos,
        regionalRetentionRank,
        region,
      }),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  const events: Array<{ outcome: EslProLeagueCoachOutcome; regionalPosition?: number }> = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push({ outcome: 'round_of_16_loss' });
    if (round === 2 && !won) events.push({ outcome: 'quarterfinal_loss' });
    if (round === 3 && !won) events.push({ outcome: 'semifinal_loss' });
    if (round === 4) events.push({ outcome: won ? 'champion' : 'final_loss' });
  }
  if (tournament.$base.isDone()) {
    const region = getEslProLeagueRegion(
      profile.team.competitionFederation?.slug ??
        profile.team.country?.continent?.federation?.slug,
    );
    const regionalPosition = await getEslProLeagueUserPlayoffRegionalFinish({
      competition,
      tournament,
      userTeamId: profile.teamId,
    });
    if (
      region &&
      regionalPosition != null &&
      regionalPosition > EPL_RETENTION_SLOTS[region]
    ) {
      events.push({ outcome: 'playoff_relegated', regionalPosition });
    }
  }
  return Promise.all(
    events.map((event) =>
      sendEslProLeagueCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        outcome: event.outcome,
        regionalPosition: event.regionalPosition,
      }),
    ),
  );
}

async function sendCctGlobalFinalsCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  location?: string | null;
  outcome: CctGlobalFinalsCoachOutcome;
}) {
  if (params.tierSlug !== Constants.TierSlug.CCT_GLOBAL_FINALS) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: {
        select: {
          starter: true,
          country: { select: { continent: { select: { federation: { select: { slug: true } } } } } },
        },
      },
      team: {
        select: {
          personas: true,
          competitionFederation: { select: { slug: true } },
        },
      },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;

  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const region = getCctGlobalFinalsRegion(
    profile.team.competitionFederation?.slug ??
      profile.player.country?.continent?.federation?.slug,
  );
  if (!region) return null;

  const content = getCctGlobalFinalsCoachMessage({
    region,
    outcome: params.outcome,
    city: Util.getCompetitionHostingLocationCity(params.location) || 'the CCT Global Finals host city',
  });
  const subject = getCctGlobalFinalsCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendCctGlobalFinalsCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (competition.tier.slug !== Constants.TierSlug.CCT_GLOBAL_FINALS) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const events: CctGlobalFinalsCoachOutcome[] = [];
  for (const match of completedMatches) {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    if (!result) continue;
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('quarterfinal_loss');
    if (round === 2 && !won) events.push('semifinal_loss');
    if (round === 3 && won) events.push('champion');
  }

  return Promise.all(
    events.map((outcome) =>
      sendCctGlobalFinalsCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        location: competition.location,
        outcome,
      }),
    ),
  );
}

async function sendIemKrakowCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  season: number;
  outcome: IemKrakowCoachOutcome;
  eliminationStage?: IemKrakowGroupEliminationStage | null;
}) {
  const groupTiers = [
    Constants.TierSlug.IEM_KRAKOW_GROUP_A,
    Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  ] as string[];
  const relevantTier =
    groupTiers.includes(params.tierSlug) ||
    params.tierSlug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS;
  if (!relevantTier || (params.outcome === 'start' && !groupTiers.includes(params.tierSlug))) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getIemKrakowCoachMessage({
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
    eliminationStage: params.eliminationStage,
  });
  if (!content) return null;
  const subject = getIemKrakowCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendIemKrakowCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  const groupTier = [
    Constants.TierSlug.IEM_KRAKOW_GROUP_A,
    Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  ].includes(competition.tier.slug as Constants.TierSlug);
  const playoffTier = competition.tier.slug === Constants.TierSlug.IEM_KRAKOW_PLAYOFFS;
  if (!groupTier && !playoffTier) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const events: Array<{
    outcome: IemKrakowCoachOutcome;
    eliminationStage: IemKrakowGroupEliminationStage | null;
  }> = [];
  for (const match of completedMatches) {
    // Automatic advances are persisted as completed matches with only one real
    // participant. Their placeholder result must not produce a playoff outcome.
    if (match.competitors.filter((competitor) => competitor.teamId != null).length < 2) continue;

    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    if (!result) continue;
    const id = JSON.parse(match.payload) as { s?: number; r?: number };
    const won = result.result === Constants.MatchResult.WIN;
    let outcome: IemKrakowCoachOutcome | null = null;
    let eliminationStage: IemKrakowGroupEliminationStage | null = null;

    if (groupTier) {
      const lower = id.s === Constants.BracketIdentifier.LOWER;
      const upper = id.s === Constants.BracketIdentifier.UPPER;
      if (lower && !won) {
        eliminationStage =
          id.r === 1
            ? 'lower_round_1'
            : id.r === 2
              ? 'lower_semifinal'
              : id.r === 3
                ? 'lower_final'
                : null;
        outcome = eliminationStage ? 'group_eliminated' : null;
      } else if (upper && id.r === 3) {
        outcome = won ? 'upper_final_win' : 'quarterfinal_qualified';
      } else if (lower && id.r === 3 && won) {
        outcome = 'quarterfinal_qualified';
      }
    } else if (!won && id.r === 1) {
      outcome = 'quarterfinal_loss';
    } else if (!won && id.r === 2) {
      outcome = 'semifinal_loss';
    } else if (id.r === 3) {
      outcome = won ? 'champion' : 'final_loss';
    }
    if (outcome) events.push({ outcome, eliminationStage });
  }

  return Promise.all(
    events.map((event) =>
      sendIemKrakowCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        outcome: event.outcome,
        eliminationStage: event.eliminationStage,
      }),
    ),
  );
}

async function sendCctSeriesCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: CctSeriesCoachOutcome;
  wins?: number | null;
}) {
  const relevantTier = [
    Constants.TierSlug.CCT_SERIES,
    Constants.TierSlug.CCT_SERIES_PLAYOFFS,
    Constants.TierSlug.CCT_OCE_SERIES,
    Constants.TierSlug.CCT_OCE_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (
    !relevantTier ||
    (params.outcome === 'start' &&
      ![Constants.TierSlug.CCT_SERIES, Constants.TierSlug.CCT_OCE_SERIES].includes(
        params.tierSlug as Constants.TierSlug,
      ))
  ) {
    return null;
  }
  const region = getCctSeriesRegion(params.federationSlug);
  if (!region) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { tier: true, personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const globalFinal = await DatabaseClient.prisma.competition.findFirst({
    where: { season: params.season, tier: { slug: Constants.TierSlug.CCT_GLOBAL_FINALS } },
    select: { location: true },
  });
  const content = getCctSeriesCoachMessage({
    region,
    teamTierSlug: getCoachTierFromTeamTier(profile.team.tier),
    outcome: params.outcome,
    wins: params.wins,
    city:
      Util.getCompetitionHostingLocationCity(globalFinal?.location) ||
      'the CCT Global Finals host city',
  });
  if (!content) return null;

  const subject = getCctSeriesCoachSubject({ region, season: params.season });
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendCctSeriesCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  const swiss = competition.tier.slug === Constants.TierSlug.CCT_SERIES;
  const playoffs = competition.tier.slug === Constants.TierSlug.CCT_SERIES_PLAYOFFS;
  const oceaniaGroup = competition.tier.slug === Constants.TierSlug.CCT_OCE_SERIES;
  const oceaniaPlayoffs = competition.tier.slug === Constants.TierSlug.CCT_OCE_PLAYOFFS;
  if (!swiss && !playoffs && !oceaniaGroup && !oceaniaPlayoffs) return null;
  if (!getCctSeriesRegion(competition.federation.slug)) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;

  if (swiss || oceaniaGroup) {
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const groupResult = {
      wins: standing?.wins,
      losses: standing?.losses,
      lostThisBatch: userMatches.some(
        ({ result }) => result.result === Constants.MatchResult.LOSS,
      ),
    };
    const outcome = oceaniaGroup
      ? getCctOceaniaGroupOutcome(groupResult)
      : getCctSeriesSwissOutcome(groupResult);
    if (!outcome) return null;
    return sendCctSeriesCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome,
      wins: standing?.wins,
    });
  }

  const events: CctSeriesCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (oceaniaPlayoffs) {
      if (round === 1 && !won) events.push('semifinal_loss');
      if (round === 2) events.push(won ? 'champion' : 'final_loss');
    } else {
      if (round === 1 && !won) events.push('quarterfinal_loss');
      if (round === 2 && !won) events.push('semifinal_loss');
      if (round === 3) events.push(won ? 'champion' : 'final_loss');
    }
  }
  return Promise.all(
    events.map((outcome) =>
      sendCctSeriesCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaOceaniaCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaOceaniaCoachOutcome;
}) {
  const relevantTier = [
    Constants.TierSlug.LEAGUE_OPEN,
    Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
    Constants.TierSlug.LEAGUE_ADVANCED,
    Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!relevantTier || params.federationSlug !== Constants.FederationSlug.ESPORTS_OCE) return null;
  if (
    params.outcome === 'start' &&
    ![Constants.TierSlug.LEAGUE_OPEN, Constants.TierSlug.LEAGUE_ADVANCED].includes(
      params.tierSlug as Constants.TierSlug,
    )
  ) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const eslChallenger =
    params.outcome === 'champion' && params.tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS
      ? await DatabaseClient.prisma.competition.findFirst({
          where: {
            season: params.season,
            tier: { slug: Constants.TierSlug.ESL_CHALLENGER },
          },
          select: { location: true },
        })
      : null;
  const content = getEseaOceaniaCoachMessage({
    tierSlug: params.tierSlug,
    outcome: params.outcome,
    city:
      Util.getCompetitionHostingLocationCity(eslChallenger?.location) ||
      'the ESL Challenger host city',
  });
  if (!content) return null;

  const subject = getEseaOceaniaCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaOceaniaCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (competition.federation.slug !== Constants.FederationSlug.ESPORTS_OCE) return null;
  const regularOpen = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN;
  const playoffOpen = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS;
  const regularAdvanced = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED;
  const playoffAdvanced = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS;
  if (!regularOpen && !playoffOpen && !regularAdvanced && !playoffAdvanced) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;
  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });

  let outcome: EseaOceaniaCoachOutcome | null = null;
  if (regularOpen || regularAdvanced) {
    if (!tournament.$base.isDone()) return null;
    const playoffQualified = getEseaPlayoffQualifierTeamIds(competition, tournament).has(
      profile.teamId,
    );
    if (playoffQualified) {
      outcome = 'playoff_qualified';
    } else if (regularOpen) {
      outcome = 'regular_eliminated';
    } else {
      const relegationMatch = await DatabaseClient.prisma.match.findFirst({
        where: {
          competitionId: competition.id,
          payload: ESEA_OCEANIA_RELEGATION_PAYLOAD,
        },
        include: { competitors: true },
      });
      const relegationCompetitor = relegationMatch?.competitors.find(
        (competitor) => competitor.teamId === profile.teamId,
      );
      const completedRelegation = userMatches.find(({ match }) =>
        isEseaOceaniaRelegationPayload(match.payload),
      );
      outcome = completedRelegation
        ? completedRelegation.result.result === Constants.MatchResult.WIN
          ? 'relegation_won'
          : 'relegated'
        : relegationCompetitor
          ? 'relegation_required'
          : 'regular_eliminated';
    }
  } else {
    if (!userMatches.length) return null;
    const events: EseaOceaniaCoachOutcome[] = [];
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const position = standing?.gpos || standing?.pos || Number.MAX_SAFE_INTEGER;
    for (const { match, result } of userMatches) {
      const round = (JSON.parse(match.payload) as { r?: number }).r;
      const won = result.result === Constants.MatchResult.WIN;
      if (round === 1 && !won) {
        events.push(playoffAdvanced && position <= 6 ? 'quarterfinal_loss_cct' : 'quarterfinal_loss');
      }
      if (round === 2 && !won) events.push('semifinal_loss');
      if (round === 3) events.push(won ? 'champion' : 'final_loss');
    }
    return Promise.all(
      events.map((event) =>
        sendEseaOceaniaCoachMessageEvent({
          competitionId: competition.id,
          tierSlug: competition.tier.slug,
          federationSlug: competition.federation.slug,
          season: competition.season ?? 0,
          outcome: event,
        }),
      ),
    );
  }

  return outcome
    ? sendEseaOceaniaCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      })
    : null;
}

async function sendEseaAsiaOpenCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaAsiaOpenCoachOutcome;
}) {
  const relevantTier = [
    Constants.TierSlug.LEAGUE_OPEN,
    Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!relevantTier || params.federationSlug !== Constants.FederationSlug.ESPORTS_ASIA) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_OPEN) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getEseaAsiaOpenCoachMessage(params.outcome);
  const subject = getEseaAsiaOpenCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaAsiaOpenCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (competition.federation.slug !== Constants.FederationSlug.ESPORTS_ASIA) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const playoffQualified = getEseaPlayoffQualifierTeamIds(competition, tournament).has(
      profile.teamId,
    );
    return sendEseaAsiaOpenCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: getEseaAsiaOpenRegularSeasonOutcome({
        groupPosition: standing?.gpos,
        playoffQualified,
      }),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaAsiaOpenCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('quarterfinal_loss');
    if (round === 2 && !won) events.push('semifinal_loss');
    if (round === 3) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaAsiaOpenCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaAsiaAdvancedCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaAsiaAdvancedCoachOutcome;
}) {
  const relevantTier = [
    Constants.TierSlug.LEAGUE_ADVANCED,
    Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!relevantTier || params.federationSlug !== Constants.FederationSlug.ESPORTS_ASIA) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_ADVANCED) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const eslChallenger =
    params.outcome === 'champion'
      ? await DatabaseClient.prisma.competition.findFirst({
          where: {
            season: params.season,
            tier: { slug: Constants.TierSlug.ESL_CHALLENGER },
          },
          select: { location: true },
        })
      : null;
  const content = getEseaAsiaAdvancedCoachMessage({
    outcome: params.outcome,
    city:
      Util.getCompetitionHostingLocationCity(eslChallenger?.location) ||
      'the ESL Challenger host city',
  });
  const subject = getEseaAsiaAdvancedCoachSubject(params.season);
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaAsiaAdvancedCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (competition.federation.slug !== Constants.FederationSlug.ESPORTS_ASIA) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    return sendEseaAsiaAdvancedCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: getEseaAsiaAdvancedRegularSeasonOutcome({
        groupPosition: standing?.gpos,
        playoffQualified: getEseaPlayoffQualifierTeamIds(competition, tournament).has(
          profile.teamId,
        ),
      }),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaAsiaAdvancedCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    if (result.result !== Constants.MatchResult.LOSS && result.result !== Constants.MatchResult.WIN) {
      continue;
    }
    const id = JSON.parse(match.payload) as { s?: number; r?: number };
    if (id.s !== Constants.BracketIdentifier.LOWER) continue;
    const won = result.result === Constants.MatchResult.WIN;
    if (!won && id.r === 1) events.push('lower_round_1_loss');
    if (!won && id.r === 2) events.push('lower_round_2_loss');
    if (!won && id.r === 3) events.push('lower_semifinal_loss');
    if (!won && id.r === 4) events.push('lower_final_loss');
    if (id.r === 5) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaAsiaAdvancedCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaEuAmericasOpenCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaEuAmericasOpenCoachOutcome;
}) {
  const region = getEseaEuAmericasOpenRegion(params.federationSlug);
  const relevantTier = [
    Constants.TierSlug.LEAGUE_OPEN,
    Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!region || !relevantTier) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_OPEN) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getEseaEuAmericasOpenCoachMessage(params.outcome);
  const subject = getEseaEuAmericasOpenCoachSubject({ region, season: params.season });
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaEuAmericasOpenCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (!getEseaEuAmericasOpenRegion(competition.federation.slug)) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const playoffQualified = getEseaPlayoffQualifierTeamIds(competition, tournament).has(
      profile.teamId,
    );
    return sendEseaEuAmericasOpenCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: playoffQualified ? 'playoff_qualified' : 'missed_playoffs',
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaEuAmericasOpenCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('round_of_16_loss');
    if (round === 2 && !won) events.push('quarterfinal_loss');
    if (round === 3 && !won) events.push('semifinal_loss');
    if (round === 4) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaEuAmericasOpenCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaEuAmericasIntermediateCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaEuAmericasIntermediateCoachOutcome;
}) {
  const region = getEseaEuAmericasIntermediateRegion(params.federationSlug);
  const relevantTier = [
    Constants.TierSlug.LEAGUE_INTERMEDIATE,
    Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!region || !relevantTier) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_INTERMEDIATE) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const content = getEseaEuAmericasIntermediateCoachMessage(params.outcome);
  const subject = getEseaEuAmericasIntermediateCoachSubject({ region, season: params.season });
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaEuAmericasIntermediateCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (!getEseaEuAmericasIntermediateRegion(competition.federation.slug)) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_INTERMEDIATE;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const playoffQualified = getEseaPlayoffQualifierTeamIds(competition, tournament).has(
      profile.teamId,
    );
    return sendEseaEuAmericasIntermediateCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: getEseaEuAmericasIntermediateRegularSeasonOutcome({
        groupPosition: standing?.gpos,
        playoffQualified,
      }),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaEuAmericasIntermediateCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('quarterfinal_loss');
    if (round === 2 && !won) events.push('semifinal_loss');
    if (round === 3) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaEuAmericasIntermediateCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaEuAmericasAdvancedCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaEuAmericasAdvancedCoachOutcome;
}) {
  const region = getEseaEuAmericasAdvancedRegion(params.federationSlug);
  const relevantTier = [
    Constants.TierSlug.LEAGUE_ADVANCED,
    Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!region || !relevantTier) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_ADVANCED) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const needsChallengerCity =
    region === 'Americas' && (params.outcome === 'final_loss' || params.outcome === 'champion');
  const eslChallenger = needsChallengerCity
    ? await DatabaseClient.prisma.competition.findFirst({
        where: {
          season: params.season,
          tier: { slug: Constants.TierSlug.ESL_CHALLENGER },
        },
        select: { location: true },
      })
    : null;
  const content = getEseaEuAmericasAdvancedCoachMessage({
    region,
    outcome: params.outcome,
    city:
      Util.getCompetitionHostingLocationCity(eslChallenger?.location) ||
      'the ESL Challenger host city',
  });
  const subject = getEseaEuAmericasAdvancedCoachSubject({ region, season: params.season });
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaEuAmericasAdvancedCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (!getEseaEuAmericasAdvancedRegion(competition.federation.slug)) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    return sendEseaEuAmericasAdvancedCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: getEseaEuAmericasAdvancedRegularSeasonOutcome(
        getEseaPlayoffQualifierTeamIds(competition, tournament).has(profile.teamId),
      ),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaEuAmericasAdvancedCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('round_of_16_loss');
    if (round === 2 && !won) events.push('quarterfinal_loss');
    if (round === 3 && !won) events.push('semifinal_loss');
    if (round === 4) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaEuAmericasAdvancedCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendEseaEuAmericasMainCoachMessageEvent(params: {
  competitionId: number;
  tierSlug: string;
  federationSlug: string;
  season: number;
  outcome: EseaEuAmericasMainCoachOutcome;
}) {
  const region = getEseaEuAmericasMainRegion(params.federationSlug);
  const relevantTier = [
    Constants.TierSlug.LEAGUE_MAIN,
    Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  ].includes(params.tierSlug as Constants.TierSlug);
  if (!region || !relevantTier) return null;
  if (params.outcome === 'start' && params.tierSlug !== Constants.TierSlug.LEAGUE_MAIN) {
    return null;
  }

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: {
      date: true,
      teamId: true,
      player: { select: { starter: true } },
      team: { select: { personas: true } },
    },
  });
  if (!profile?.teamId || profile.player?.starter !== true || !profile.team) return null;
  const participant = await DatabaseClient.prisma.competitionToTeam.findFirst({
    where: { competitionId: params.competitionId, teamId: profile.teamId },
    select: { id: true },
  });
  if (!participant) return null;

  const eslChallenger =
    region === 'Europe' && ['semifinal_loss', 'final_loss', 'champion'].includes(params.outcome)
      ? await DatabaseClient.prisma.competition.findFirst({
          where: {
            season: params.season,
            tier: { slug: Constants.TierSlug.ESL_CHALLENGER },
          },
          select: { location: true },
        })
      : null;
  const content = getEseaEuAmericasMainCoachMessage({
    region,
    outcome: params.outcome,
    city:
      Util.getCompetitionHostingLocationCity(eslChallenger?.location) ||
      'the ESL Challenger host city',
  });
  const subject = getEseaEuAmericasMainCoachSubject({ region, season: params.season });
  const existingConversation = await DatabaseClient.prisma.email.findUnique({
    where: { subject },
    select: { dialogues: { select: { content: true } } },
  });
  if (existingConversation?.dialogues.some((dialogue) => dialogue.content === content)) return null;

  const coach =
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.MANAGER) ??
    profile.team.personas.find((persona) => persona.role === Constants.PersonaRole.ASSISTANT) ??
    profile.team.personas[0];
  if (!coach) return null;
  return sendEmail(subject, content, coach, profile.date);
}

async function sendEseaEuAmericasMainCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{
    include: { competitors: true; tier: true; federation: true };
  }>,
  tournament: Tournament,
  completedMatches: Array<{
    payload: string;
    competitors: Array<{ teamId: number | null; result: number | null }>;
  }>,
) {
  if (!getEseaEuAmericasMainRegion(competition.federation.slug)) return null;
  const regularSeason = competition.tier.slug === Constants.TierSlug.LEAGUE_MAIN;
  const playoffs = competition.tier.slug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS;
  if (!regularSeason && !playoffs) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;
  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  if (regularSeason) {
    if (!tournament.$base.isDone()) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    return sendEseaEuAmericasMainCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: getEseaEuAmericasMainRegularSeasonOutcome({
        groupPosition: standing?.gpos,
        playoffQualified: getEseaPlayoffQualifierTeamIds(competition, tournament).has(
          profile.teamId,
        ),
      }),
    });
  }

  const userMatches = completedMatches.flatMap((match) => {
    const result = match.competitors.find((competitor) => competitor.teamId === profile.teamId);
    return result ? [{ match, result }] : [];
  });
  if (!userMatches.length) return null;
  const events: EseaEuAmericasMainCoachOutcome[] = [];
  for (const { match, result } of userMatches) {
    const round = (JSON.parse(match.payload) as { r?: number }).r;
    const won = result.result === Constants.MatchResult.WIN;
    if (round === 1 && !won) events.push('quarterfinal_loss');
    if (round === 2 && !won) events.push('semifinal_loss');
    if (round === 3) events.push(won ? 'champion' : 'final_loss');
  }
  return Promise.all(
    events.map((outcome) =>
      sendEseaEuAmericasMainCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        federationSlug: competition.federation.slug,
        season: competition.season ?? 0,
        outcome,
      }),
    ),
  );
}

async function sendMajorRmrCoachOutcome(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  tournament: Tournament,
  completedMatches: Array<{ competitors: Array<{ teamId: number | null; result: number | null }> }>,
) {
  if (!getMajorRmrConfig(competition.tier.slug)) return null;

  const profile = await DatabaseClient.prisma.profile.findFirst({
    select: { teamId: true, player: { select: { starter: true } } },
  });
  if (!profile?.teamId || profile.player?.starter !== true) return null;

  const userCompetitor = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  if (!userCompetitor) return null;

  const userResults = completedMatches.flatMap((match) =>
    match.competitors.filter((competitor) => competitor.teamId === profile.teamId),
  );
  if (!userResults.length) return null;
  const lostThisBatch = userResults.some(
    (competitor) => competitor.result === Constants.MatchResult.LOSS,
  );

  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const userStanding = tournament.$base.results().find((standing) => standing.seed === userSeed);
  const outcome = getMajorRmrCoachOutcome({
    rmrTierSlug: competition.tier.slug,
    standing: userStanding,
    lostThisBatch,
  });
  if (!outcome) return null;

  return sendMajorRmrCoachMessageEvent({
    competitionId: competition.id,
    rmrTierSlug: competition.tier.slug,
    season: competition.season ?? 0,
    rmrLocation: competition.location,
    outcome,
    wins: userStanding?.wins,
  });
}

/**
 * Determine whether to send the user an award.
 *
 * @param competition         The competition database record.
 * @param preloadedTournament Tournament instance, if already loaded.
 * @function
 */
export async function sendUserAward(
  competition: Prisma.CompetitionGetPayload<{ include: { competitors: true; tier: true } }>,
  preloadedTournament?: Tournament,
) {
  // Restore/check completion before loading the large profile eager graph.
  // Most competitions are unfinished on a given matchday and cannot produce
  // an award, so this avoids a costly database query for those competitions.
  const tournament = preloadedTournament || Tournament.restore(JSON.parse(competition.tournament));

  if (!tournament.$base.isDone()) {
    return Promise.resolve();
  }

  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

  // Teamless player: no user awards.
  if (!profile || profile.teamId == null || !profile.team) {
    return Promise.resolve();
  }

  // check if user is participating in competition
  const userCompetitorId = competition.competitors.find(
    (competitor) => competitor.teamId === profile.teamId,
  );
  const userSeed = tournament.getSeedByCompetitorId(userCompetitorId?.id);

  if (!userSeed) {
    return Promise.resolve();
  }

  // check if competition has any awards
  const awards = Constants.Awards.filter(
    (award) =>
      award.target === competition.tier.slug &&
      award.on === Constants.CalendarEntry.COMPETITION_END,
  );

  if (!awards.length) {
    return Promise.resolve();
  }

  // now check if user placed
  const result = tournament.$base.resultsFor(userSeed);
  const position = result.gpos || result.pos;
  const [award] = awards.filter((award) =>
    !award.end ? position === award.start : position > award.start && position <= award.end,
  );

  if (!award || !award.action) {
    return Promise.resolve();
  }

  const locale = getLocale(profile);
  // run the actions (email, confetti, etc)
  return Promise.all(
    award.action.map((action) => {
      switch (action) {
        case Constants.AwardAction.EMAIL: {
          const email =
            award.type === Constants.AwardType.PROMOTION
              ? locale.templates.AwardTypePromotion
              : locale.templates.AwardTypeQualify;
          return sendEmail(
            Sqrl.render(email.SUBJECT, { profile }),
            Sqrl.render(email.CONTENT, {
              profile,
              competition: Constants.IdiomaticTier[competition.tier.slug],
            }),
            profile.team.personas[0],
            profile.date,
          );
        }
        case Constants.AwardAction.CONFETTI:
          // Tournament fireworks are started by the postmatch modal after the
          // tournament reveal has closed. Award processing can happen earlier
          // (and also runs during calendar simulation), so it must not trigger
          // the effect directly.
          return Promise.resolve();
        default:
          return Promise.resolve();
      }
    }),
  );
}

async function getLastOfferTeamId(playerId: number) {
  const latestTransfer = await DatabaseClient.prisma.transfer.findFirst({
    where: { playerId },
    orderBy: { id: 'desc' },
    select: { teamIdFrom: true },
  });

  return latestTransfer?.teamIdFrom ?? null;
}

function filterRepeatedOfferTeam<T extends { id: number }>(
  teams: T[],
  lastOfferTeamId: number | null,
) {
  if (!lastOfferTeamId || teams.length <= 1) return teams;

  const filteredTeams = teams.filter((team) => team.id !== lastOfferTeamId);
  return filteredTeams.length ? filteredTeams : teams;
}

const MIXED_REGION_COUNTRY_CODES = new Set(['EU', 'NA', 'XSA', 'AS']);
const MIXED_REGION_STORAGE_CODES: Record<string, string> = {
  eu: 'EU',
  na: 'NA',
  xsa: 'SA',
  sa: 'SA',
  as: 'AS',
};
const OTHER_TEAM_COUNTRY_CODE = 'other';

function getTeamRegionCode(team: {
  countryId: number;
  country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
}) {
  const teamCountryCode = team.country?.code ?? null;
  const storedRegionCode = teamCountryCode ? MIXED_REGION_STORAGE_CODES[teamCountryCode] : null;

  if (storedRegionCode) {
    return storedRegionCode;
  }

  return team.country?.continent?.code?.toUpperCase() ?? null;
}

function matchesTeamCountryPreference(
  team: {
    countryId: number;
    competitionFederationId?: number | null;
    country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
  },
  candidate: {
    countryId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null } | null;
    } | null;
  },
) {
  const teamRegionCode = getTeamRegionCode(team);

  if (teamRegionCode && MIXED_REGION_COUNTRY_CODES.has(teamRegionCode)) {
    return getNpcTransferRegionIdentity(candidate) === getNpcTransferRegionIdentity(team);
  }

  return candidate.countryId === team.countryId;
}

function isInternationalTeamCountry(team: {
  countryId: number;
  country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
}) {
  // A real national country also has a continent code (for example Sweden is
  // in EU). Only the synthetic mixed-region country rows represent an
  // international team.
  const countryCode = team.country?.code?.toLowerCase() ?? null;
  return Boolean(countryCode && MIXED_REGION_STORAGE_CODES[countryCode]);
}

function getTeamNationalityCohesion(team: {
  countryId: number;
  players?: Array<{
    starter?: boolean | null;
    countryId?: number | null;
    country?: { continent?: { code?: string | null } | null } | null;
  }> | null;
  country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
}) {
  const players = (team.players || []).filter((player) => player.starter !== false);
  if (!players.length) return 0;

  const identity = getNpcTransferTeamIdentity(team);
  const preferredCount = players.filter((player) => {
    if (identity.type === 'national-lock' || identity.type === 'national-core') {
      return player.countryId === identity.countryId;
    }
    if (identity.type === 'cis-core' || identity.type === 'affinity-core') {
      return isNpcTransferAffinityCountry(
        player,
        identity.type === 'cis-core' ? 'cis' : identity.affinityGroup,
      );
    }

    return matchesTeamCountryPreference(team, player);
  }).length;
  return preferredCount / players.length;
}

function getAgeReplacementBonus(
  incoming: { age?: number | null },
  victim: { age?: number | null },
) {
  const incomingAge = incoming.age ?? 24;
  const victimAge = victim.age ?? 24;

  if (incomingAge <= 23 && victimAge >= 30) return 10;
  if (incomingAge <= 25 && victimAge >= 32) return 8;
  if (incomingAge <= 27 && victimAge >= 35) return 6;
  return 0;
}

function getVeteranOfferPenalty(player: { age?: number | null; xp?: number | null }) {
  const age = player.age ?? 24;
  if (age < 35) return 0;

  const xp = player.xp ?? 0;
  const eliteMitigation = Math.max(0, xp - 80);
  return Math.max(10, 35 - eliteMitigation);
}

function getNationalReplacementXpTolerance(team: {
  countryId: number;
  players?: Array<{
    starter?: boolean | null;
    countryId?: number | null;
    country?: { continent?: { code?: string | null } | null } | null;
  }> | null;
  country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
}) {
  if (isInternationalTeamCountry(team)) return 0;

  const cohesion = getTeamNationalityCohesion(team);
  if (cohesion >= 0.95) return 22;
  if (cohesion >= 0.8) return 18;
  if (cohesion >= 0.6) return 14;
  return 10;
}

function getNPCFreeAgentSignChance(team: {
  tier?: number | null;
  players?: Array<{ starter?: boolean | null; countryId?: number | null }> | null;
}) {
  const baseChance = Constants.TransferSettings.PBX_NPC_FREE_AGENT_SIGN;
  const advancedTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);
  const proTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_PRO);
  const teamTier = team.tier ?? 0;
  const identity = getNpcTransferTeamIdentity(team);
  const nationalActivityBoost =
    identity.type === 'national-core' ? 6 : identity.type === 'national-lock' ? 3 : 0;

  if (teamTier >= proTierIdx) return Math.max(3, baseChance - 5 + nationalActivityBoost);
  if (teamTier >= advancedTierIdx) return Math.max(4, baseChance - 3 + nationalActivityBoost);
  return baseChance + nationalActivityBoost;
}

function getMissingIntermediateLeagueTierCount(params: {
  federationSlug?: string | null;
  sourceTier?: number | null;
  destinationTier?: number | null;
}) {
  const { federationSlug, sourceTier, destinationTier } = params;
  if (
    !federationSlug ||
    typeof sourceTier !== 'number' ||
    typeof destinationTier !== 'number' ||
    sourceTier >= destinationTier
  ) {
    return 0;
  }

  const disabledTiers =
    Constants.LeagueTierDisabledByFederation[federationSlug as Constants.FederationSlug] ?? [];

  let missingCount = 0;
  for (let tier = sourceTier + 1; tier < destinationTier; tier += 1) {
    const tierSlug = Constants.Prestige[tier] as TierSlug | undefined;
    if (tierSlug && disabledTiers.includes(tierSlug)) {
      missingCount += 1;
    }
  }

  return missingCount;
}

function getLowerLeagueTransferBoost(params: {
  from: {
    tier?: number | null;
    competitionFederation?: { slug?: string | null } | null;
    competitionFederationId?: number | null;
    countryId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
    players?: Array<{
      starter?: boolean | null;
      countryId?: number | null;
      country?: {
        continent?: { code?: string | null; federationId?: number | null } | null;
      } | null;
    }> | null;
  };
  player: {
    xp?: number | null;
    countryId?: number | null;
    country?: { continent?: { code?: string | null; federationId?: number | null } | null } | null;
  };
  sourceTier?: number | null;
}) {
  const advancedTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);
  const proTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_PRO);
  return getLowerLeaguePromotionCandidateScore(params.from, params.player, {
    destinationTier: params.from.tier,
    sourceTier: params.sourceTier,
    advancedTier: advancedTierIdx,
    proTier: proTierIdx,
    missingIntermediateTiers: getMissingIntermediateLeagueTierCount({
      federationSlug: params.from.competitionFederation?.slug ?? null,
      sourceTier: params.sourceTier,
      destinationTier: params.from.tier,
    }),
  });
}

function getNPCBuyerActivityWeight(team: {
  tier?: number | null;
  competitionFederation?: { slug?: string | null } | null;
  players?: Array<{ starter?: boolean | null; countryId?: number | null }> | null;
}) {
  const advancedTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);
  const proTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_PRO);
  const tier = team.tier ?? 0;
  const identity = getNpcTransferTeamIdentity(team);

  let weight = 100;
  if (tier >= advancedTierIdx) weight += 35;
  if (tier >= proTierIdx) weight += 35;
  if (identity.type === 'national-core') weight += 75;
  if (identity.type === 'national-lock') weight += 65;

  const disabledTiers =
    Constants.LeagueTierDisabledByFederation[
      team.competitionFederation?.slug as Constants.FederationSlug
    ] ?? [];
  const missingMainPath = disabledTiers.filter(
    (tierSlug) => tierSlug === TierSlug.LEAGUE_INTERMEDIATE || tierSlug === TierSlug.LEAGUE_MAIN,
  ).length;
  if (tier >= advancedTierIdx) weight += missingMainPath * 25;

  return Math.max(1, Math.round(weight));
}

function sampleNPCBuyer<T extends { id: number } & Parameters<typeof getNPCBuyerActivityWeight>[0]>(
  buyers: T[],
) {
  if (!buyers.length) return undefined;

  const byId = new Map(buyers.map((team) => [String(team.id), team]));
  const pickedId = String(
    Chance.roll(
      Object.fromEntries(
        buyers.map((team) => [String(team.id), getNPCBuyerActivityWeight(team)]),
      ) as Record<string, number>,
    ),
  );

  return byId.get(pickedId) ?? sample(buyers);
}

function canReplaceStarterWithPlayer(params: {
  team: {
    countryId: number;
    players?: Array<{
      starter?: boolean | null;
      countryId?: number | null;
      country?: { continent?: { code?: string | null } | null } | null;
    }> | null;
    country?: { code?: string | null; continent?: { code?: string | null } | null } | null;
  };
  incoming: {
    xp?: number | null;
    age?: number | null;
    userControlled?: boolean;
    countryId?: number | null;
    country?: { continent?: { code?: string | null } | null } | null;
  };
  victim: {
    xp?: number | null;
    age?: number | null;
    userControlled?: boolean;
    countryId?: number | null;
    country?: { continent?: { code?: string | null } | null } | null;
  };
}) {
  const { team, incoming, victim } = params;
  const incomingXp = incoming.xp ?? 0;
  const victimXp = victim.xp ?? 0;

  if (!isNpcTransferCompatible(team, incoming)) {
    return false;
  }

  if (incomingXp > victimXp) return true;

  const incomingFit = getNpcTransferCompatibilityScore(team, incoming);
  const victimFit = getNpcTransferCompatibilityScore(team, victim);
  if (incomingFit > victimFit && incomingXp >= victimXp - getNationalReplacementXpTolerance(team)) {
    return true;
  }

  return incomingXp + getAgeReplacementBonus(incoming, victim) > victimXp;
}

function selectNPCFreeAgentCandidatesByCountryPreference<
  T extends {
    id: number;
    countryId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
  },
>(
  team: {
    countryId: number;
    competitionFederationId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
  },
  candidates: T[],
) {
  if (!candidates.length) return candidates;

  const compatibleCandidates = filterNpcTransferCompatibleCandidates(team, candidates);
  if (!compatibleCandidates.length) return [];

  const identity = getNpcTransferTeamIdentity(team);
  const sameCountryCandidates = compatibleCandidates.filter((candidate) => {
    if (identity.type === 'cis-core' || identity.type === 'affinity-core') {
      return candidate.countryId === identity.dominantCountryId;
    }
    if (identity.type === 'national-lock') return candidate.countryId === identity.countryId;
    if (identity.type === 'national-core') return candidate.countryId === identity.countryId;
    return matchesTeamCountryPreference(team, candidate);
  });
  const crossAffinityCandidates =
    identity.type === 'cis-core' || identity.type === 'affinity-core'
      ? compatibleCandidates.filter(
          (candidate) =>
            candidate.countryId !== identity.dominantCountryId &&
            isNpcTransferAffinityCountry(
              candidate,
              identity.type === 'cis-core' ? 'cis' : identity.affinityGroup,
            ),
        )
      : identity.type === 'national-lock'
        ? compatibleCandidates.filter((candidate) =>
            isNpcTransferNationalAffinityCandidate(team, candidate),
          )
        : [];
  const cohesion = getTeamNationalityCohesion(team as any);
  const sameCountryChance = Math.min(
    100,
    Math.round(Constants.TransferSettings.PBX_NPC_FREE_AGENT_SAME_COUNTRY + cohesion * 18),
  );
  if (sameCountryCandidates.length && Chance.rollD2(sameCountryChance)) {
    return sameCountryCandidates;
  }

  const crossAffinityChance = identity.type === 'national-lock' ? 8 : 35;
  if (crossAffinityCandidates.length && Chance.rollD2(crossAffinityChance)) {
    return crossAffinityCandidates;
  }

  const sameFederationCandidates = compatibleCandidates.filter((candidate) => {
    if (
      sameCountryCandidates.some((sameCountryCandidate) => sameCountryCandidate.id === candidate.id)
    ) {
      return false;
    }

    return isNpcTransferFederationMatch(team, candidate);
  });

  if (
    sameFederationCandidates.length &&
    Chance.rollD2(Constants.TransferSettings.PBX_NPC_FREE_AGENT_SAME_FED)
  ) {
    return sameFederationCandidates;
  }

  return sameCountryCandidates.length
    ? sameCountryCandidates
    : crossAffinityCandidates.length
      ? crossAffinityCandidates
      : sameFederationCandidates.length
        ? sameFederationCandidates
        : compatibleCandidates;
}

function selectNPCTargetCandidatesByCountryPreference<
  T extends {
    id: number;
    countryId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
  },
>(
  team: {
    countryId: number;
    competitionFederationId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
  },
  candidates: T[],
) {
  if (!candidates.length) return candidates;

  const compatibleCandidates = filterNpcTransferCompatibleCandidates(team, candidates);
  if (!compatibleCandidates.length) return [];

  const isInternationalTeam = isInternationalTeamCountry(team);
  const identity = getNpcTransferTeamIdentity(team);

  const sameCountryCandidates = compatibleCandidates.filter((candidate) => {
    if (identity.type === 'cis-core' || identity.type === 'affinity-core') {
      return candidate.countryId === identity.dominantCountryId;
    }
    if (identity.type === 'national-core') return candidate.countryId === identity.countryId;
    return candidate.countryId === team.countryId;
  });
  const federationInternationalCandidates = isInternationalTeam
    ? compatibleCandidates.filter((candidate) => {
        if (
          sameCountryCandidates.some(
            (sameCountryCandidate) => sameCountryCandidate.id === candidate.id,
          )
        ) {
          return false;
        }

        return isNpcTransferFederationMatch(team, candidate);
      })
    : [];
  const otherCountryCandidates = compatibleCandidates.filter(
    (candidate) =>
      !sameCountryCandidates.some(
        (sameCountryCandidate) => sameCountryCandidate.id === candidate.id,
      ) &&
      !federationInternationalCandidates.some(
        (internationalCandidate) => internationalCandidate.id === candidate.id,
      ),
  );

  const weightedBuckets = {
    sameCountry: sameCountryCandidates,
    federationInternational: federationInternationalCandidates,
    otherCountry: otherCountryCandidates,
  } as const;

  const cohesion = getTeamNationalityCohesion(team as any);
  const sameCountryCutoff = isInternationalTeam ? 30 : Math.min(96, Math.round(70 + cohesion * 25));
  const internationalCutoff = isInternationalTeam
    ? 98
    : Math.min(99, sameCountryCutoff + Math.max(2, Math.round(20 - cohesion * 16)));
  const roll = random(1, 100);
  const pickedBucket =
    roll <= sameCountryCutoff
      ? 'sameCountry'
      : roll <= internationalCutoff
        ? 'federationInternational'
        : 'otherCountry';

  if (weightedBuckets[pickedBucket].length) {
    return weightedBuckets[pickedBucket];
  }

  if (pickedBucket === 'sameCountry') {
    return weightedBuckets.federationInternational;
  }

  if (pickedBucket === 'federationInternational') {
    return weightedBuckets.sameCountry;
  }

  if (weightedBuckets.sameCountry.length) {
    return weightedBuckets.sameCountry;
  }

  return weightedBuckets.federationInternational;
}

async function recalculateTeamCountryIdentity(teamId: number) {
  const team = await DatabaseClient.prisma.team.findFirst({
    where: { id: teamId },
    include: {
      country: {
        include: {
          continent: true,
        },
      },
      players: {
        where: { starter: true },
        include: {
          country: {
            include: {
              continent: true,
            },
          },
        },
      },
    },
  });

  if (!team || team.players.length < 3) {
    return Promise.resolve();
  }

  const currentPolicy = getNpcTransferRecruitmentPolicy(team as any);
  const inferredPolicy = inferNpcTransferRecruitmentPolicy(team as any);
  if (
    inferredPolicy.type === 'national-lock' &&
    (!currentPolicy ||
      currentPolicy.type !== 'national-lock' ||
      currentPolicy.countryId !== inferredPolicy.countryId)
  ) {
    await DatabaseClient.prisma.team.update({
      where: { id: team.id },
      data: { npcRecruitmentPolicy: serializeNpcTransferRecruitmentPolicy(inferredPolicy) },
    });
    team.npcRecruitmentPolicy = serializeNpcTransferRecruitmentPolicy(inferredPolicy);
  }

  const countryCounts = new Map<number, number>();
  const continentCounts = new Map<string, number>();

  for (const player of team.players) {
    countryCounts.set(player.countryId, (countryCounts.get(player.countryId) ?? 0) + 1);

    const continentCode = player.country?.continent?.code?.toUpperCase();
    if (continentCode) {
      continentCounts.set(continentCode, (continentCounts.get(continentCode) ?? 0) + 1);
    }
  }

  const dominantCountry = [...countryCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0] - b[0],
  )[0];

  let nextCountryId = dominantCountry?.[1] >= 3 ? dominantCountry[0] : null;

  if (!nextCountryId) {
    const dominantContinent = [...continentCounts.entries()]
      .filter(([code]) => MIXED_REGION_COUNTRY_CODES.has(code))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

    if (dominantContinent?.[1] >= 3) {
      const regionCountry = await DatabaseClient.prisma.country.findUnique({
        where: { code: dominantContinent[0].toLowerCase() },
        select: { id: true },
      });
      nextCountryId = regionCountry?.id ?? null;
    }
  }

  if (!nextCountryId) {
    const otherCountry = await DatabaseClient.prisma.country.findUnique({
      where: { code: OTHER_TEAM_COUNTRY_CODE },
      select: { id: true },
    });
    nextCountryId = otherCountry?.id ?? null;
  }

  if (!nextCountryId || nextCountryId === team.countryId) {
    return Promise.resolve();
  }

  await DatabaseClient.prisma.team.update({
    where: { id: team.id },
    data: { countryId: nextCountryId },
  });

  const nextCountry = await DatabaseClient.prisma.country.findUnique({
    where: { id: nextCountryId },
    select: { name: true, code: true },
  });

  Engine.Runtime.Instance.log.info(
    'Updated team country identity: %s -> %s (%s)',
    team.name,
    nextCountry?.name ?? nextCountryId,
    nextCountry?.code ?? 'unknown',
  );

  return Promise.resolve();
}

export async function recalculateAllTeamCountryIdentities() {
  // This is an integrity sweep for roster changes which were not handled by a
  // direct recalculation hook. Read every roster in one relation query and
  // update only identities that are actually stale; the former implementation
  // performed the same nested query once per team on every calendar day.
  const [teams, identityCountries, starters, countries] = await Promise.all([
    DatabaseClient.prisma.team.findMany({
      select: {
        id: true,
        name: true,
        countryId: true,
      },
    }),
    DatabaseClient.prisma.country.findMany({
      where: {
        code: {
          in: [...MIXED_REGION_COUNTRY_CODES, OTHER_TEAM_COUNTRY_CODE].map((code) =>
            code.toLowerCase(),
          ),
        },
      },
      select: { id: true, code: true, name: true },
    }),
    DatabaseClient.prisma.player.findMany({
      where: { starter: true, teamId: { not: null } },
      select: { teamId: true, countryId: true },
    }),
    DatabaseClient.prisma.country.findMany({
      select: { id: true, continent: { select: { code: true } } },
    }),
  ]);
  const continentByCountry = new Map(
    countries.map((country) => [country.id, country.continent.code]),
  );
  const startersByTeam = new Map<number, typeof starters>();
  for (const player of starters) {
    const roster = startersByTeam.get(player.teamId!) ?? [];
    roster.push(player);
    startersByTeam.set(player.teamId!, roster);
  }
  const identityCountryByCode = new Map(
    identityCountries.map((country) => [country.code.toUpperCase(), country]),
  );
  const updates: Array<{ id: number; name: string; nextCountryId: number }> = [];

  for (const team of teams) {
    const players = startersByTeam.get(team.id) ?? [];
    if (players.length < 3) continue;

    const countryCounts = new Map<number, number>();
    const continentCounts = new Map<string, number>();
    for (const player of players) {
      countryCounts.set(player.countryId, (countryCounts.get(player.countryId) ?? 0) + 1);
      const continentCode = continentByCountry.get(player.countryId)?.toUpperCase();
      if (continentCode) {
        continentCounts.set(continentCode, (continentCounts.get(continentCode) ?? 0) + 1);
      }
    }

    const dominantCountry = [...countryCounts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0] - b[0],
    )[0];
    let nextCountryId = dominantCountry?.[1] >= 3 ? dominantCountry[0] : null;

    if (!nextCountryId) {
      const dominantContinent = [...continentCounts.entries()]
        .filter(([code]) => MIXED_REGION_COUNTRY_CODES.has(code))
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      nextCountryId = dominantContinent
        ? (identityCountryByCode.get(dominantContinent[0])?.id ?? null)
        : null;
    }

    if (!nextCountryId) {
      nextCountryId = identityCountryByCode.get(OTHER_TEAM_COUNTRY_CODE.toUpperCase())?.id ?? null;
    }

    if (nextCountryId && nextCountryId !== team.countryId) {
      updates.push({ id: team.id, name: team.name, nextCountryId });
    }
  }

  if (!updates.length) return Promise.resolve();

  await DatabaseClient.prisma.$transaction(
    updates.map((team) =>
      DatabaseClient.prisma.team.update({
        where: { id: team.id },
        data: { countryId: team.nextCountryId },
      }),
    ),
  );

  updates.forEach((team) => {
    const country = identityCountries.find((item) => item.id === team.nextCountryId);
    Engine.Runtime.Instance.log.info(
      'Updated team country identity: %s -> %s (%s)',
      team.name,
      country?.name ?? team.nextCountryId,
      country?.code ?? 'unknown',
    );
  });

  return Promise.resolve();
}

function expandWeightedUserOfferPool<T>(entries: Array<{ team: T; score: number }>) {
  if (!entries.length) return [];

  const minScore = Math.min(...entries.map((entry) => entry.score));
  return entries.flatMap((entry) => {
    const normalizedScore = Math.max(1, Math.round(entry.score - minScore + 1));
    const copies = Math.max(1, Math.min(20, Math.ceil(normalizedScore / 12)));
    return Array.from({ length: copies }, () => entry.team);
  });
}

function selectCountryAwareOfferPool<
  T extends {
    id: number;
    countryId: number;
    competitionFederationId?: number | null;
    country?: {
      code?: string | null;
      continent?: { code?: string | null; federationId?: number | null } | null;
    } | null;
    players?: Array<{
      starter?: boolean | null;
      countryId?: number | null;
      country?: {
        continent?: { code?: string | null; federationId?: number | null } | null;
      } | null;
    }> | null;
  },
>(
  teams: T[],
  playerCountryId: number | null | undefined,
  playerCountryCode: string | null | undefined,
  playerCountryContinentCode: string | null | undefined,
  playerFederationId: number | null | undefined,
  lastOfferTeamId: number | null,
) {
  const repeatSafeTeams = filterRepeatedOfferTeam(teams, lastOfferTeamId);

  if (!playerCountryId) return repeatSafeTeams;

  const playerCandidate = {
    countryId: playerCountryId,
    country: {
      code: playerCountryCode ?? null,
      continent: {
        code: playerCountryContinentCode ?? null,
        federationId: playerFederationId ?? null,
      },
    },
  };
  const compatibleTeams = repeatSafeTeams.filter((team) =>
    isNpcTransferCompatible(team, playerCandidate),
  );
  if (!compatibleTeams.length) return [];

  const scoredTeams = compatibleTeams
    .map((team) => ({
      team,
      bucket: getUserOfferFitBucket(team, playerCandidate),
      score: getUserOfferFitScore(team, playerCandidate),
    }))
    .filter((entry) => Number.isFinite(entry.score));

  const weightedBuckets: Record<UserOfferFitBucket, { teams: typeof scoredTeams; weight: number }> =
    {
      national: {
        teams: scoredTeams.filter((entry) => entry.bucket === 'national'),
        weight: USER_OFFER_FIT_BUCKET_WEIGHTS.national,
      },
      regional: {
        teams: scoredTeams.filter((entry) => entry.bucket === 'regional'),
        weight: USER_OFFER_FIT_BUCKET_WEIGHTS.regional,
      },
      other: {
        teams: scoredTeams.filter((entry) => entry.bucket === 'other'),
        weight: USER_OFFER_FIT_BUCKET_WEIGHTS.other,
      },
    };

  const availableBuckets = Object.entries(weightedBuckets).filter(
    ([, bucket]) => bucket.teams.length,
  );

  if (!availableBuckets.length) {
    return compatibleTeams.sort(
      (a, b) =>
        getNpcTransferCompatibilityScore(b, playerCandidate) -
        getNpcTransferCompatibilityScore(a, playerCandidate),
    );
  }

  const pickedBucket = String(
    Chance.roll(
      Object.fromEntries(
        availableBuckets.map(([bucketName, bucket]) => [bucketName, bucket.weight]),
      ) as Record<string, number>,
    ),
  ) as UserOfferFitBucket;

  if (weightedBuckets[pickedBucket]?.teams.length) {
    return expandWeightedUserOfferPool(weightedBuckets[pickedBucket].teams);
  }

  return expandWeightedUserOfferPool(availableBuckets[0]?.[1].teams ?? scoredTeams);
}

/**
 * Creates a team invite (transfer) targeting the user player when they are teamless.
 *
 * This is used by Player Career after FACEIT PUGs.
 */
export async function sendPlayerInviteForUser() {
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

  // Only if we have a profile and the user is teamless.
  if (!profile || profile.teamId != null || !profile.player) {
    return Promise.resolve();
  }

  const prisma = DatabaseClient.prisma;

  const teams = await prisma.team.findMany({
    where: { parentTeamId: null },
    include: {
      personas: true,
      country: {
        include: {
          continent: true,
        },
      },
      players: {
        include: {
          country: {
            include: {
              continent: true,
            },
          },
        },
      },
    },
  });

  if (!teams.length) return Promise.resolve();

  const playerCountryContext = profile.player.countryId
    ? await prisma.country.findFirst({
        where: { id: profile.player.countryId },
        include: { continent: true },
      })
    : null;

  const lastOfferTeamId = await getLastOfferTeamId(profile.playerId!);
  const offerPool = selectCountryAwareOfferPool(
    teams,
    profile.player.countryId,
    playerCountryContext?.code ?? null,
    playerCountryContext?.continent?.code ?? null,
    playerCountryContext?.continent?.federationId ?? null,
    lastOfferTeamId,
  );

  const from = sample(offerPool);
  const target = profile.player;

  // Basic wages/cost – for now we just reuse whatever the player currently has.
  const wages = target.wages ?? 0;
  const cost = target.cost ?? 0;

  const transfer = await prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.PLAYER_PENDING,
      from: { connect: { id: from.id } },
      target: { connect: { id: target.id } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.PLAYER_PENDING,
            wages,
            cost,
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });

  const locale = getLocale(profile);

  const persona =
    from.personas.find(
      (p) => p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
    ) ?? from.personas[0];

  await sendEmail(
    // SUBJECT with template
    Sqrl.render(locale.templates.OfferIncoming.SUBJECT, { transfer, profile }),
    // CONTENT with buttons, also template
    Sqrl.render(locale.templates.OfferIncoming.CONTENT, { transfer, profile }),
    persona,
    profile.date,
    true,
  );

  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);

  Engine.Runtime.Instance.log.info('%s sent a player-career invite to %s', from.name, target.name);

  return Promise.resolve(transfer);
}

// Blend helper (80% recent, 20% lifetime)
function blendFaceitMetric(recent: number, lifetime: number) {
  return recent * 0.8 + lifetime * 0.2;
}

type ContractYearWeight = { years: number; weight: number };
const ContractYearsWeights = UserOfferSettings.CONTRACT_YEARS_WEIGHTS as Partial<
  Record<TierSlug, ContractYearWeight[]>
>;

function rollContractYears(tier: TierSlug): number {
  const options: ContractYearWeight[] = ContractYearsWeights[tier] ?? [{ years: 1, weight: 100 }];

  const pbx: Record<string, number> = {};
  options.forEach((o: ContractYearWeight, idx: number) => {
    pbx[String(idx)] = o.weight;
  });
  const pickedIdx = Number(Chance.roll(pbx));
  return options[pickedIdx]?.years ?? 1;
}

type FaceitRegionalFederationSlug =
  | Constants.FederationSlug.ESPORTS_EUROPA
  | Constants.FederationSlug.ESPORTS_AMERICAS
  | Constants.FederationSlug.ESPORTS_ASIA
  | Constants.FederationSlug.ESPORTS_OCE;

function isFaceitRegionalFederationSlug(
  slug: Constants.FederationSlug,
): slug is FaceitRegionalFederationSlug {
  return (
    slug === Constants.FederationSlug.ESPORTS_EUROPA ||
    slug === Constants.FederationSlug.ESPORTS_AMERICAS ||
    slug === Constants.FederationSlug.ESPORTS_ASIA ||
    slug === Constants.FederationSlug.ESPORTS_OCE
  );
}

type FaceitRecruitmentRosterPlayer = {
  id: number;
  starter?: boolean | null;
  role?: string | null;
  xp?: number | null;
};

type OfficialRecruitmentRating = { maps: number; rating: number };

function getFaceitRecruitmentRoleCandidates(
  team: { players?: FaceitRecruitmentRosterPlayer[] | null },
  userRole: UserRole,
) {
  const starters = (team.players ?? []).filter((player) => player.starter !== false);
  const normalizedUserRole = normalizeRole(userRole);
  const roleCandidates = starters.filter((player) => {
    const role = normalizeRole(player.role);
    if (normalizedUserRole === 'SNIPER') return role === 'SNIPER';
    if (normalizedUserRole === 'IGL') return role === 'IGL' || role === 'RIFLER';
    return role === 'RIFLER' || role === 'IGL';
  });
  return roleCandidates.length ? roleCandidates : starters;
}

async function getRecentOfficialRecruitmentRatings(playerIds: number[], teamId?: number) {
  if (!playerIds.length) return new Map<number, OfficialRecruitmentRating>();

  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ playerId: number; kills: number; deaths: number; assists: number }>
  >(Prisma.sql`
    SELECT "RecentStats"."playerId", "RecentStats"."kills", "RecentStats"."deaths", "RecentStats"."assists"
    FROM (
      SELECT
        "MatchPlayerGameStat"."playerId",
        "MatchPlayerGameStat"."kills",
        "MatchPlayerGameStat"."deaths",
        "MatchPlayerGameStat"."assists",
        ROW_NUMBER() OVER (
          PARTITION BY "MatchPlayerGameStat"."playerId"
          ORDER BY "Match"."date" DESC, "MatchPlayerGameStat"."matchId" DESC, "MatchPlayerGameStat"."gameKey" DESC
        ) AS "rowNumber"
      FROM "MatchPlayerGameStat"
      INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
      WHERE "MatchPlayerGameStat"."playerId" IN (${Prisma.join(playerIds)})
        AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
        AND "Match"."competitionId" IS NOT NULL
        AND ("Match"."matchType" IS NULL OR "Match"."matchType" <> 'FACEIT_PUG')
        ${
          teamId == null
            ? Prisma.empty
            : Prisma.sql`AND EXISTS (
                SELECT 1 FROM "MatchToTeam" mt
                WHERE mt."matchId" = "Match"."id" AND mt."teamId" = ${teamId}
              )`
        }
    ) AS "RecentStats"
    WHERE "RecentStats"."rowNumber" <= 20
  `);

  const totals = new Map<number, { maps: number; ratingSum: number }>();
  for (const row of rows) {
    const playerId = Number(row.playerId);
    const rating = Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists));
    if (!Number.isFinite(rating)) continue;
    const current = totals.get(playerId) ?? { maps: 0, ratingSum: 0 };
    current.maps += 1;
    current.ratingSum += rating;
    totals.set(playerId, current);
  }

  return new Map(
    Array.from(totals.entries()).map(([playerId, total]) => [
      playerId,
      { maps: total.maps, rating: total.ratingSum / total.maps },
    ]),
  );
}

function isFaceitRecruitmentRosterFit(
  team: { players?: FaceitRecruitmentRosterPlayer[] | null },
  userRole: UserRole,
  plan: FaceitRecruitmentPlan,
  officialRatings: Map<number, OfficialRecruitmentRating>,
) {
  const candidates = getFaceitRecruitmentRoleCandidates(team, userRole);
  return isFaceitRecruitmentSpotFit(
    plan,
    candidates.map((player) => {
      const official = officialRatings.get(player.id);
      return {
        xp: Number(player.xp ?? 0),
        officialMaps: official?.maps ?? 0,
        officialRating: official?.rating ?? null,
      };
    }),
  );
}

function getFaceitRecruitmentTeamNeed(
  team: { players?: FaceitRecruitmentRosterPlayer[] | null },
  userRole: UserRole,
  officialRatings: Map<number, OfficialRecruitmentRating>,
) {
  const candidates = getFaceitRecruitmentRoleCandidates(team, userRole);
  const sampledRatings = candidates
    .map((player) => officialRatings.get(player.id))
    .filter((sample): sample is OfficialRecruitmentRating => sample != null && sample.maps >= 5)
    .map((sample) => sample.rating);
  if (sampledRatings.length) return Math.min(...sampledRatings);

  const xpValues = candidates.map((player) => Number(player.xp ?? 0));
  return 2 + Math.min(...(xpValues.length ? xpValues : [999])) / 100;
}

async function isUserEligibleForAcademy(playerId: number) {
  const prisma = DatabaseClient.prisma;
  const mainTierIndex = Constants.Prestige.findIndex((tier) => tier === TierSlug.LEAGUE_MAIN);
  const [careerPeak, wonRows] = await Promise.all([
    prisma.careerStint.aggregate({
      where: { playerId, teamId: { not: null }, isTrial: false },
      _max: { tier: true },
    }),
    prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`
      SELECT c."id"
      FROM "Competition" c
      INNER JOIN "CompetitionToTeam" winner
        ON winner."competitionId" = c."id" AND winner."position" = 1
      WHERE c."status" = ${Constants.CompetitionStatus.COMPLETED}
        AND winner."teamId" IN (
          SELECT DISTINCT cs."teamId"
          FROM "CareerStint" cs
          WHERE cs."playerId" = ${playerId} AND cs."teamId" IS NOT NULL
        )
        AND EXISTS (
          SELECT 1
          FROM "Match" m
          INNER JOIN "_MatchToPlayer" mp ON mp."A" = m."id"
          WHERE m."competitionId" = c."id" AND mp."B" = ${playerId}
        )
      LIMIT 1
    `),
  ]);

  return isAcademyCareerEligible({
    wonOfficialCompetition: wonRows.length > 0,
    highestPermanentTier: careerPeak._max.tier,
    mainTierIndex,
  });
}

export async function sendUserFaceitOffer(options?: { inactivityWeeks?: number }) {
  const prisma = DatabaseClient.prisma;

  const [profile] = await prisma.profile.findMany({
    take: 1,
    include: {
      player: {
        include: {
          country: {
            include: {
              continent: {
                include: { federation: true },
              },
            },
          },
        },
      },
    },
  });

  if (!profile || !profile.player) return Promise.resolve();
  if (profile.teamId != null && profile.player.transferListed !== true) return Promise.resolve();

  const role = resolveUserRole(profile, profile.player);
  // Pending offers cap
  const pendingCount = await prisma.transfer.count({
    where: {
      playerId: profile.playerId,
      status: Constants.TransferStatus.PLAYER_PENDING,
    },
  });

  if (pendingCount >= UserOfferSettings.TEAMLESS_MAX_PENDING_OFFERS) {
    return Promise.resolve();
  }
  // FACEIT scouting presents one decision at a time. The next recovery cycle
  // begins only after the current opportunity is declined or expires.
  if (pendingCount > 0) return Promise.resolve();

  const isFollowUpOpportunity = profile.faceitRecruitmentOutcome != null;
  if (isFollowUpOpportunity) {
    // A resolved opportunity must be followed by fresh FACEIT evidence. While a
    // replacement offer is pending, do not stack additional recovery offers.
    if (profile.faceitRecruitmentMatches < profile.faceitRecruitmentMinimumMatches) {
      return Promise.resolve();
    }
  }

  const lifetime = await computeLifetimeStats(profile.id, profile.playerId);
  const recent20 = await computeLifetimeStats(profile.id, profile.playerId, 20);

  const lifetimeMatches = lifetime.matchesPlayed ?? 0;
  const recentMatches = recent20.matchesPlayed ?? 0;
  const matchCount = Math.max(lifetimeMatches, recentMatches);

  const userFederationSlug = profile.player.country?.continent?.federation?.slug as
    | Constants.FederationSlug
    | undefined;

  if (!userFederationSlug || !isFaceitRegionalFederationSlug(userFederationSlug)) {
    return Promise.resolve();
  }

  const lifetimeKd = lifetime.kdRatio ?? 1;
  const recentKd = recent20.kdRatio ?? 1;
  const kd = blendFaceitMetric(recentKd, lifetimeKd);

  const lifetimeWinratePct = lifetime.winRate ?? 50;
  const recentWinratePct = recent20.winRate ?? 50;
  const winratePct = blendFaceitMetric(recentWinratePct, lifetimeWinratePct);

  const elo = profile.faceitElo ?? 0;
  const latestFaceitMatch = await prisma.match.findFirst({
    where: {
      profileId: profile.id,
      matchType: 'FACEIT_PUG',
      status: Constants.MatchStatus.COMPLETED,
    },
    orderBy: { date: 'desc' },
    select: { date: true },
  });
  const officialEvidence = await computeOfficialScoutingEvidence(profile.playerId, profile.date);
  const recruitmentPlan = getFaceitRecruitmentPlan({
    federation: userFederationSlug,
    matchCount,
    elo,
    xp: profile.player.xp ?? 0,
    kd,
    winRatePct: winratePct,
    officialRating: officialEvidence.rating,
    officialMaps: officialEvidence.maps,
    lastPlayedAt: latestFaceitMatch?.date,
    now: profile.date,
    inactivityWeeks: options?.inactivityWeeks,
  });
  if (!recruitmentPlan?.eligible) return Promise.resolve();

  // Role scarcity is handled by actual roster fit below instead of applying a
  // blanket penalty to all IGL/AWPer prospects.
  const pbx = recruitmentPlan.offerChance;
  if (!recruitmentPlan.guaranteed && !Chance.rollD2(pbx)) return Promise.resolve();

  // Federation restriction (own federation)
  const userFedId = profile.player.country?.continent?.federationId ?? null;
  const careerPeak = await prisma.careerStint.aggregate({
    where: { playerId: profile.playerId, teamId: { not: null }, isTrial: false },
    _max: { tier: true },
  });
  const careerAdjustedTierWeights = applyCareerPeakTierFloor(
    recruitmentPlan.tierWeights,
    careerPeak._max.tier,
    recruitmentPlan.band,
  );
  const eligibleTierEntries = Object.entries(careerAdjustedTierWeights)
    .map(([tier, weight]) => ({
      tier: tier as TierSlug,
      weight: Number(weight ?? 0),
      index: Constants.Prestige.findIndex((item) => item === tier),
    }))
    .filter((entry) => entry.weight > 0 && entry.index >= 0);
  const eligibleTierIndexes = eligibleTierEntries.map((entry) => entry.index);
  if (!eligibleTierIndexes.length) return Promise.resolve();
  const academyEligible = await isUserEligibleForAcademy(profile.player.id);

  const teams = await prisma.team.findMany({
    where: {
      tier: { in: eligibleTierIndexes },
      profile: null,
      ...(!academyEligible ? { parentTeamId: null } : {}),
      ...(userFedId
        ? {
            competitionFederationId: userFedId,
          }
        : {}),
    },
    include: {
      parentTeam: true,
      personas: true,
      country: {
        include: {
          continent: true,
        },
      },
      players: {
        include: {
          country: {
            include: {
              continent: true,
            },
          },
        },
      },
    },
  });

  if (!teams.length) return Promise.resolve();

  const officialRatings = await getRecentOfficialRecruitmentRatings(
    teams.flatMap((team) => team.players.map((player) => player.id)),
  );
  const rosterFitTeams = teams.filter((team) =>
    isFaceitRecruitmentRosterFit(team, role, recruitmentPlan, officialRatings),
  );
  // At the regional ceiling, a credible prospect gets a final route into the
  // weakest suitable part of the market even if they narrowly miss every
  // ordinary starter comparison. Nationality/roster-identity rules still apply.
  const recruitmentTeams = rosterFitTeams.length
    ? rosterFitTeams
    : recruitmentPlan.guaranteed
      ? [...teams]
          .sort((a, b) => {
            return (
              getFaceitRecruitmentTeamNeed(a, role, officialRatings) -
              getFaceitRecruitmentTeamNeed(b, role, officialRatings)
            );
          })
          .slice(0, Math.max(3, Math.ceil(teams.length * 0.2)))
      : [];
  if (!recruitmentTeams.length) return Promise.resolve();

  const lastOfferTeamId = await getLastOfferTeamId(profile.playerId!);
  const poolsByTier = new Map<TierSlug, typeof recruitmentTeams>();
  for (const entry of eligibleTierEntries) {
    const tierTeams = recruitmentTeams.filter((team) => team.tier === entry.index);
    const tierPool = selectCountryAwareOfferPool(
      tierTeams,
      profile.player.countryId,
      profile.player.country?.code ?? null,
      profile.player.country?.continent?.code ?? null,
      userFedId,
      lastOfferTeamId,
    );
    if (tierPool.length) poolsByTier.set(entry.tier, tierPool);
  }

  const availableTierEntries = eligibleTierEntries.filter((entry) => poolsByTier.has(entry.tier));
  if (!availableTierEntries.length) return Promise.resolve();

  const targetTier = String(
    Chance.roll(
      Object.fromEntries(availableTierEntries.map((entry) => [entry.tier, entry.weight])) as Record<
        string,
        number
      >,
    ),
  ) as TierSlug;
  let pool = poolsByTier.get(targetTier) ?? [];

  if (recruitmentPlan.band === 'absurd') {
    const sorted = [...pool].sort((a, b) => (b.elo ?? 0) - (a.elo ?? 0));
    const topCount = Math.max(3, Math.floor(sorted.length * 0.2)); // top 20%, min 3
    pool = sorted.slice(0, topCount);
  }

  const from = sample(pool);
  if (!from) return Promise.resolve();

  // Create transfer + offer
  const target = profile.player;
  const wages = target.wages ?? 0;
  const cost = target.cost ?? 0;
  const offerExpiresAt = addDays(profile.date, 7);
  const permanentTeamStints = await prisma.careerStint.count({
    where: { playerId: target.id, teamId: { not: null }, isTrial: false },
  });
  const previousPermanentStint =
    permanentTeamStints > 0
      ? await prisma.careerStint.findFirst({
          where: { playerId: target.id, teamId: { not: null }, isTrial: false },
          orderBy: [{ endedAt: 'desc' }, { startedAt: 'desc' }],
          select: { tier: true },
        })
      : null;
  const followUpPermanentChance = isFollowUpOpportunity
    ? getFollowUpPermanentOfferChance({
        band: recruitmentPlan.band,
        teamTier: targetTier,
        permanentStints: permanentTeamStints,
        outcomeBoost: profile.faceitRecruitmentOutcomeBoost,
      })
    : null;
  let permanentImmediately = isFollowUpOpportunity
    ? shouldOfferFollowUpPermanentDeal({
        band: recruitmentPlan.band,
        teamTier: targetTier,
        permanentStints: permanentTeamStints,
        outcomeBoost: profile.faceitRecruitmentOutcomeBoost,
      })
    : shouldOfferPermanentDeal(recruitmentPlan.band);
  if (from.parentTeamId) permanentImmediately = true;
  const isTrial = !permanentImmediately;
  const directResponse = directOfferResponse(recruitmentPlan.band);
  let directContractMonths = isTrial ? null : rollDirectContractMonths(targetTier, directResponse);
  if (from.parentTeamId) directContractMonths = random(3, 9);
  const directClauses = isTrial
    ? {
        postBenchTerminationClause: false,
        postBenchTerminationMonths: null,
        rosterStabilityClause: false,
        rosterStabilityRequiredDepartures: null,
      }
    : rollContractClauses(directResponse, target.role);
  const directCopyVariant = random(0, 1);
  const trialSeries = isTrial ? rollFaceitTrialSeries() : null;
  const trialGoal = isTrial ? rollFaceitTrialGoal(role) : null;
  const replacementCandidates = from.players
    .filter((player) => player.starter && player.id !== target.id)
    .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0));
  const replacedPlayer =
    replacementCandidates.find((player) =>
      role === UserRole.AWPER ? isSniperRole(player.role) : !isSniperRole(player.role),
    ) ?? replacementCandidates[0];

  let academyClause: ReturnType<typeof getAcademyUserClause> | null = null;
  let academyPromotionPlayerId: number | null = null;
  if (from.parentTeamId && Chance.rollD2(70)) {
    const parent = await prisma.team.findUnique({
      where: { id: from.parentTeamId },
      include: { players: true },
    });
    const rolePlayers = getFaceitRecruitmentRoleCandidates(parent ?? { players: [] }, role);
    const parentRatings = await getRecentOfficialRecruitmentRatings(
      rolePlayers.map((player) => player.id),
      parent?.id,
    );
    const incumbent = [...rolePlayers].sort((a, b) => {
      const aRating = parentRatings.get(a.id)?.rating ?? 2 + Number(a.xp ?? 0) / 100;
      const bRating = parentRatings.get(b.id)?.rating ?? 2 + Number(b.xp ?? 0) / 100;
      return aRating - bRating;
    })[0];
    academyPromotionPlayerId = incumbent?.id ?? null;
    academyClause = getAcademyUserClause({
      role,
      incumbentRating: incumbent ? (parentRatings.get(incumbent.id)?.rating ?? null) : null,
      clubConfidence:
        recruitmentPlan.band === 'absurd' || recruitmentPlan.band === 'excellent'
          ? 'guarantee'
          : 'priority',
    });
  }

  const transfer = await prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.PLAYER_PENDING,
      from: { connect: { id: from.id } },
      target: { connect: { id: target.id } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.PLAYER_PENDING,
            wages,
            cost,
            contractYears: isTrial ? rollContractYears(targetTier) : null,
            contractMonths: isTrial ? null : directContractMonths,
            expiresAt: offerExpiresAt,
            offerType: isTrial ? 'TRIAL' : 'PERMANENT',
            trialSeries,
            trialGoalType: trialGoal?.type,
            trialGoalValue: trialGoal?.value,
            trialReplacedPlayerId: isTrial ? replacedPlayer?.id : null,
            trialBand: isTrial ? recruitmentPlan.band : null,
            trialResponseTier: isTrial ? null : directResponse,
            postBenchTerminationClause: !isTrial && directClauses.postBenchTerminationClause,
            postBenchTerminationMonths: isTrial ? null : directClauses.postBenchTerminationMonths,
            rosterStabilityClause: !isTrial && directClauses.rosterStabilityClause,
            rosterStabilityRequiredDepartures: !isTrial
              ? directClauses.rosterStabilityRequiredDepartures
              : null,
            academyPromotionClause: academyClause?.clause,
            academyPromotionTarget: academyClause?.target,
            academyPromotionPlayerId,
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });

  await prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
      date: offerExpiresAt.toISOString(),
      payload: String(transfer.id),
    },
  });

  await prisma.player.update({
    where: { id: profile.playerId! },
    data: { lastOfferAt: profile.date },
  });

  const locale = getLocale(profile);

  const persona =
    from.personas.find(
      (p) => p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
    ) ?? from.personas[0];
  const fromTierName = getTeamTierName(transfer.from?.tier);

  if (isTrial) {
    await sendEmail(
      Sqrl.render(locale.templates.TrialIncoming.SUBJECT, { transfer, profile }),
      Sqrl.render(getTrialIncomingContent(recruitmentPlan.band), {
        transfer,
        profile,
        fromTierName,
        trialSeries,
        trialGoal,
        replacedPlayer,
      }),
      persona,
      profile.date,
      true,
    );
  } else {
    await sendDirectContractOffer({
      transfer,
      team: from,
      player: target,
      profileDate: profile.date,
      expiresAt: offerExpiresAt,
      contractMonths: directContractMonths ?? 12,
      response: directResponse,
      source: permanentTeamStints === 0 ? 'FACEIT' : 'LEAGUE',
      previousTierName:
        permanentTeamStints === 0 ? null : getTeamTierName(previousPermanentStint?.tier),
      copyVariant: directCopyVariant,
      clauses: directClauses,
    });
  }

  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);

  await scheduleOfferPauseAndExpiry(transfer.id, offerExpiresAt);
  Engine.Runtime.Instance.stop();

  Engine.Runtime.Instance.log.info(
    '%s sent FACEIT-based offer to %s (tier=%s, months=%d, pbx=%d, band=%s, projectedXp=%d, guaranteed=%s, followUp=%s, permanentChance=%s)',
    from.name,
    target.name,
    targetTier,
    isTrial ? (transfer.offers[0]?.contractYears ?? 1) * 12 : (directContractMonths ?? 12),
    pbx,
    recruitmentPlan.band,
    recruitmentPlan.projectedXp,
    recruitmentPlan.guaranteed ? 'true' : 'false',
    isFollowUpOpportunity ? 'true' : 'false',
    followUpPermanentChance == null ? 'initial' : `${followUpPermanentChance}%`,
  );

  return Promise.resolve(transfer);
}

function getTierContractYears(tierIdx: number | null | undefined) {
  const tierSlug = getTeamTierSlug(tierIdx);
  if (!tierSlug) return 1;
  return rollContractYears(tierSlug);
}

function countStarterSnipers(players: Array<{ starter?: boolean; role?: string | null }>) {
  return players.filter((p) => p.starter && isSniperRole(p.role)).length;
}
function ensureTeamFloorAndSniper(params: {
  players: Array<{ role?: string | null; starter?: boolean | null }>;
  minPlayers?: number;
}) {
  const { players, minPlayers = Constants.Application.SQUAD_MIN_LENGTH } = params;
  const starters = players.filter((player) => player.starter === true);
  return starters.length >= minPlayers && countStarterSnipers(starters as any) === 1;
}

type NpcRosterRepairOptions = {
  preferredRole?: string | null;
  blockedPlayerIds?: Set<number>;
  excludedPlayerId?: number | null;
  maxMoves?: number;
  market?: NpcRosterMarket;
};

/**
 * A single repair pass shares this market snapshot between teams. Ownership
 * is still reserved conditionally in moveNpcPlayerInTransaction, so stale
 * entries are harmless and a failed claim simply advances to the next one.
 * Donor starters are loaded lazily only if free agents and benches cannot
 * satisfy a vacancy.
 */
type NpcRosterMarket = {
  freeAgents: any[];
  benched: any[];
  donorTeams?: any[];
};

type NpcRosterCandidate = {
  player: any;
  fromTeamId: number | null;
  academyPromotion?: boolean;
  academyTeamId?: number;
  decisionRating?: number;
  decisionMaps?: number;
  acquisitionBonus?: number;
};

function sortNpcRosterCandidates<
  T extends {
    id: number;
    xp?: number | null;
    role?: string | null;
    age?: number | null;
    isRegen?: boolean | null;
  },
>(team: NpcTransferTeam, candidates: T[], desiredRole?: string | null) {
  const normalizedDesiredRole = desiredRole ? normalizeRole(desiredRole) : '';
  return [...candidates]
    .filter((candidate) =>
      normalizedDesiredRole ? normalizeRole(candidate.role) === normalizedDesiredRole : true,
    )
    .filter((candidate) => isNpcTransferCompatible(team, candidate as any))
    .filter(
      (candidate) =>
        !team.parentTeamId || isAcademyAgeMoveAllowed(candidate.age, (team.players || []) as any),
    )
    .map((player) => ({
      player,
      score:
        (player.xp ?? 0) +
        getNpcTransferCompatibilityScore(team, player as any) +
        (team.parentTeamId
          ? getAcademyRecruitmentAgeScore({
              age: player.age,
              isRegen: player.isRegen,
              currentRoster: (team.players || []) as any,
            })
          : 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score || (b.player.xp ?? 0) - (a.player.xp ?? 0) || a.player.id - b.player.id,
    )
    .map(({ player }) => player);
}

async function loadNpcRosterTeam(teamId: number) {
  return DatabaseClient.prisma.team.findFirst({
    where: { id: teamId },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });
}

async function loadNpcRosterMarket(): Promise<NpcRosterMarket> {
  const [freeAgents, benched] = await Promise.all([
    DatabaseClient.prisma.player.findMany({
      where: {
        teamId: null,
        userControlled: false,
        retiredAt: null,
        ...NPC_TEAMLESS_CANDIDATE_ELIGIBILITY,
      },
      include: { country: { include: { continent: true } } },
      orderBy: { id: 'asc' },
    }),
    DatabaseClient.prisma.player.findMany({
      where: {
        teamId: { not: null },
        starter: false,
        userControlled: false,
        retiredAt: null,
        team: { profile: null },
      },
      include: { country: { include: { continent: true } } },
      orderBy: { id: 'asc' },
    }),
  ]);
  return { freeAgents, benched };
}

async function loadNpcRosterDonorTeams() {
  return DatabaseClient.prisma.team.findMany({
    where: {
      profile: null,
      players: { some: { starter: true, userControlled: false } },
    },
    select: {
      id: true,
      tier: true,
      players: {
        where: { starter: true, userControlled: false, retiredAt: null },
        include: { country: { include: { continent: true } } },
      },
    },
    orderBy: { id: 'asc' },
  });
}

/**
 * Move one NPC in a single database transaction. The conditional update is a
 * lightweight ownership reservation, so stale candidate snapshots cannot move
 * a player twice or move a player after another path has claimed them.
 */
async function moveNpcPlayerInTransaction(
  tx: any,
  params: {
    playerId: number;
    expectedTeamId: number | null;
    targetTeam: NpcTransferTeam;
    date: Date;
    victimId?: number | null;
    createTransfer?: boolean;
    contractEnd?: Date;
    wages?: number | null;
    expectedRole?: string | null;
    allowPlannedDonorShortage?: boolean;
    offerType?: string;
  },
) {
  const {
    playerId,
    expectedTeamId,
    targetTeam,
    date,
    victimId = null,
    createTransfer = true,
    contractEnd: requestedContractEnd,
    wages: requestedWages,
    expectedRole,
    allowPlannedDonorShortage = false,
    offerType,
  } = params;
  const candidate = await tx.player.findFirst({
    where: {
      id: playerId,
      teamId: expectedTeamId,
      userControlled: false,
      retiredAt: null,
    },
    select: {
      id: true,
      teamId: true,
      starter: true,
      role: true,
      wages: true,
      cost: true,
      countryId: true,
      country: { include: { continent: true } },
    },
  });
  if (!candidate) return false;

  const liveTargetTeam = await tx.team.findFirst({
    where: { id: targetTeam.id },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });
  if (!liveTargetTeam) return false;

  const normalizedExpectedRole = expectedRole ? normalizeRole(expectedRole) : null;
  if (normalizedExpectedRole && normalizeRole(candidate.role) !== normalizedExpectedRole) {
    throw new Error('NPC candidate role changed before move');
  }
  if (!isNpcTransferCompatible(liveTargetTeam, candidate as any)) {
    throw new Error('NPC candidate is no longer compatible with target policy');
  }

  const isOwnPromotion = expectedTeamId === liveTargetTeam.id;
  const targetStarters = (liveTargetTeam.players || []).filter((player: any) => player.starter);
  const targetSnipers = countStarterSnipers(targetStarters as any);
  const isIncomingSniper = isSniperRole(candidate.role);

  // A starter donor may be used only when the live donor remains healthy. The
  // pre-pass market snapshot is advisory; this check closes the race window
  // before ownership changes are committed.
  if (
    expectedTeamId != null &&
    !isOwnPromotion &&
    candidate.starter &&
    !allowPlannedDonorShortage
  ) {
    const donor = await tx.team.findFirst({
      where: { id: expectedTeamId },
      select: {
        id: true,
        players: {
          where: { starter: true, retiredAt: null },
          select: { id: true, role: true, starter: true, userControlled: true },
        },
      },
    });
    if (!donor) return false;
    const donorAfterSale = donor.players.filter((player: any) => player.id !== candidate.id);
    if (
      donorAfterSale.length < Constants.Application.SQUAD_MIN_LENGTH ||
      countStarterSnipers(donorAfterSale as any) !== 1
    ) {
      throw new Error('NPC donor would become unhealthy after move');
    }
  }

  if (
    targetStarters.length + 1 - (victimId != null ? 1 : 0) >
    Constants.Application.SQUAD_MIN_LENGTH
  ) {
    throw new Error('NPC target would exceed the starting roster limit');
  }
  if (victimId == null && targetSnipers + (isIncomingSniper ? 1 : 0) > 1) {
    throw new Error('NPC target already has too many starting AWPers');
  }

  const years = getTierContractYears(liveTargetTeam.tier);
  const contractEnd = requestedContractEnd ?? addYears(date, years);
  // Transfer.from is the buyer and Transfer.to is the seller in this codebase.
  const fromTeamId = targetTeam.id;
  const toTeamId = expectedTeamId ?? liveTargetTeam.id;

  if (victimId != null) {
    const victim = await tx.player.findFirst({
      where: {
        id: victimId,
        teamId: liveTargetTeam.id,
        starter: true,
      },
      select: { id: true, role: true, userControlled: true },
    });
    if (!victim) throw new Error('NPC bench victim changed before move');
    const victimIsSniper = isSniperRole(victim.role);
    if (
      isIncomingSniper
        ? targetSnipers > 0
          ? !victimIsSniper
          : victimIsSniper
        : normalizeRole(victim.role) !== normalizeRole(candidate.role)
    ) {
      throw new Error('NPC bench victim role changed before move');
    }
    // A sniper replaces an existing sniper during a normal upgrade, but
    // replaces a rifler when repairing a team whose AWP slot is vacant.
    const resultingStarters = targetStarters.length;
    const resultingSnipers = targetSnipers - (victimIsSniper ? 1 : 0) + (isIncomingSniper ? 1 : 0);
    if (
      resultingSnipers > 1 ||
      (resultingStarters >= Constants.Application.SQUAD_MIN_LENGTH && resultingSnipers !== 1)
    ) {
      throw new Error('NPC target would violate its starting AWP invariant');
    }
    await tx.player.update({
      where: { id: victim.id },
      data: {
        starter: false,
        transferListed: true,
        lastOfferAt: date,
        ...(victim.userControlled ? { contractBenchStartedAt: date } : {}),
      },
    });
    const victimStints = await tx.careerStint.findMany({
      where: { playerId: victim.id, endedAt: null },
      select: { id: true },
    });
    for (const stint of victimStints) {
      await tx.careerStint.update({ where: { id: stint.id }, data: { endedAt: date } });
    }
    await tx.careerStint.create({
      data: {
        playerId: victim.id,
        teamId: liveTargetTeam.id,
        tier: liveTargetTeam.tier ?? null,
        starter: false,
        startedAt: date,
      },
    });
  }

  const claimed = await tx.player.updateMany({
    where: {
      id: playerId,
      teamId: expectedTeamId,
      userControlled: false,
      retiredAt: null,
    },
    data: {
      // `toTeamId` is the seller used for Transfer.to. Ownership always
      // moves to the destination team represented by targetTeam.
      teamId: liveTargetTeam.id,
      starter: true,
      transferListed: false,
      ...(isOwnPromotion ? {} : { contractEnd }),
      lastOfferAt: null,
      ...(requestedWages !== undefined ? { wages: requestedWages } : {}),
      role: normalizeRole(candidate.role) || candidate.role,
    },
  });
  if (claimed.count !== 1) throw new Error('NPC player ownership changed before move');

  const openStints = await tx.careerStint.findMany({
    where: { playerId, endedAt: null },
    select: { id: true },
  });
  for (const stint of openStints) {
    await tx.careerStint.update({ where: { id: stint.id }, data: { endedAt: date } });
  }
  await tx.careerStint.create({
    data: {
      playerId,
      teamId: liveTargetTeam.id,
      tier: liveTargetTeam.tier ?? null,
      starter: true,
      startedAt: date,
    },
  });

  if (!isOwnPromotion && createTransfer) {
    await tx.transfer.create({
      data: {
        status: Constants.TransferStatus.TEAM_ACCEPTED,
        from: { connect: { id: fromTeamId } },
        to: { connect: { id: toTeamId } },
        target: { connect: { id: playerId } },
        offers: {
          create: [
            {
              status: Constants.TransferStatus.TEAM_ACCEPTED,
              cost: expectedTeamId == null ? 0 : candidate.cost || 0,
              wages: candidate.wages || 0,
              contractYears: years,
              offerType: offerType ?? 'PERMANENT',
            },
          ],
        },
      },
    });
  }

  return true;
}

async function moveNpcPlayerAtomic(params: {
  playerId: number;
  expectedTeamId: number | null;
  targetTeam: NpcTransferTeam;
  date: Date;
  victimId?: number | null;
  createTransfer?: boolean;
  contractEnd?: Date;
  wages?: number | null;
  expectedRole?: string | null;
  allowPlannedDonorShortage?: boolean;
  offerType?: string;
}) {
  const prisma = DatabaseClient.prisma;
  try {
    const moved = await prisma.$transaction((tx) => moveNpcPlayerInTransaction(tx, params));
    if (moved && params.victimId != null) {
      const victim = await prisma.player.findUnique({
        where: { id: params.victimId },
        select: { userControlled: true },
      });
      if (victim?.userControlled) {
        await notifyUserBenchedByRosterMove({
          teamId: params.targetTeam.id,
          playerId: params.victimId,
          replacementPlayerId: params.playerId,
          now: params.date,
        });
      }
    }
    return moved;
  } catch (error) {
    Engine.Runtime.Instance.log.debug(
      'NPC roster move skipped for player %d: %s',
      params.playerId,
      (error as Error).message,
    );
    return false;
  }
}

async function findAcademyVacancyCandidate(params: {
  team: NpcTransferTeam;
  date: Date;
  desiredRole?: string | null;
  blockedPlayerIds: Set<number>;
  excludedPlayerIds: Set<number>;
}): Promise<NpcRosterCandidate | undefined> {
  const { team, date, desiredRole, blockedPlayerIds, excludedPlayerIds } = params;
  if (!team.academyTeams?.length) return undefined;

  const academies = await DatabaseClient.prisma.team.findMany({
    where: { id: { in: team.academyTeams.map((academy) => academy.id) } },
    select: {
      id: true,
      tier: true,
      players: {
        where: { starter: true, userControlled: false, retiredAt: null },
        include: { country: { include: { continent: true } } },
      },
    },
    orderBy: { id: 'asc' },
  });
  const minimumStintDate = subDays(date, ACADEMY_PROMOTION_MIN_STINT_DAYS);
  const eligible: Array<{
    player: any;
    academy: (typeof academies)[number];
    rating: OfficialRecruitmentRating;
    adjustedRating: number;
  }> = [];

  for (const academy of academies) {
    const roleCandidates = (academy.players || []).filter(
      (player) =>
        player.starter &&
        !player.userControlled &&
        player.retiredAt == null &&
        Number(player.age ?? 99) <= 25 &&
        !blockedPlayerIds.has(player.id) &&
        !excludedPlayerIds.has(player.id) &&
        (!desiredRole || academyRolesMatch(player.role, desiredRole)) &&
        isNpcTransferCompatible(team, player),
    );
    if (!roleCandidates.length) continue;

    const [ratings, establishedStints] = await Promise.all([
      getRecentOfficialRecruitmentRatings(
        roleCandidates.map((player) => player.id),
        academy.id,
      ),
      DatabaseClient.prisma.careerStint.findMany({
        where: {
          playerId: { in: roleCandidates.map((player) => player.id) },
          teamId: academy.id,
          endedAt: null,
          isTrial: false,
          startedAt: { lte: minimumStintDate },
        },
        select: { playerId: true },
      }),
    ]);
    const establishedIds = new Set(establishedStints.map((stint) => stint.playerId));
    for (const player of roleCandidates) {
      const rating = ratings.get(player.id);
      if (
        !establishedIds.has(player.id) ||
        !rating ||
        rating.maps < ACADEMY_PROMOTION_MIN_MAPS ||
        rating.rating < ACADEMY_VACANCY_MIN_RATING
      ) {
        continue;
      }
      eligible.push({
        player,
        academy,
        rating,
        adjustedRating: getOppositionAdjustedAcademyRating(rating.rating, academy.tier, team.tier),
      });
    }
  }

  const choice = eligible.sort(
    (a, b) =>
      b.adjustedRating - a.adjustedRating ||
      b.rating.maps - a.rating.maps ||
      (b.player.xp ?? 0) - (a.player.xp ?? 0) ||
      a.player.id - b.player.id,
  )[0];
  return choice
    ? {
        player: choice.player,
        fromTeamId: choice.academy.id,
        academyPromotion: true,
        academyTeamId: choice.academy.id,
        decisionRating: choice.adjustedRating,
        decisionMaps: choice.rating.maps,
      }
    : undefined;
}

async function chooseNpcVacancyCandidate(team: NpcTransferTeam, candidates: NpcRosterCandidate[]) {
  if (candidates.length <= 1) return candidates[0];

  const outsideCandidates = candidates.filter((candidate) => !candidate.academyPromotion);
  const outsideRatings = await getRecentOfficialRecruitmentRatings(
    outsideCandidates.map((candidate) => candidate.player.id),
  );
  return candidates
    .map((candidate) => {
      const recent = candidate.academyPromotion
        ? {
            rating: candidate.decisionRating ?? 1,
            maps: candidate.decisionMaps ?? 0,
          }
        : outsideRatings.get(candidate.player.id);
      return {
        candidate,
        score: getAcademyVacancyDecisionScore({
          xp: candidate.player.xp,
          rating: recent?.rating,
          maps: recent?.maps,
          compatibilityScore: getNpcTransferCompatibilityScore(team, candidate.player),
          academyPlayer: Boolean(candidate.academyPromotion),
          acquisitionBonus: candidate.acquisitionBonus,
        }),
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.candidate.player.xp ?? 0) - (a.candidate.player.xp ?? 0) ||
        a.candidate.player.id - b.candidate.player.id,
    )[0]?.candidate;
}

async function findNpcRosterCandidate(params: {
  team: NpcTransferTeam;
  date: Date;
  desiredRole?: string | null;
  blockedPlayerIds: Set<number>;
  excludedPlayerIds?: Set<number>;
  market?: NpcRosterMarket;
}): Promise<NpcRosterCandidate | undefined> {
  const {
    team,
    date,
    desiredRole,
    blockedPlayerIds,
    excludedPlayerIds = new Set<number>(),
    market,
  } = params;
  const matchesRole = (player: { role?: string | null }) =>
    !desiredRole || normalizeRole(player.role) === normalizeRole(desiredRole);
  const compatible = (player: { id: number; role?: string | null }) =>
    !blockedPlayerIds.has(player.id) &&
    !excludedPlayerIds.has(player.id) &&
    matchesRole(player) &&
    isNpcTransferCompatible(team, player as any);

  // A senior club with a genuine vacancy includes a qualified academy player
  // in the same decision as its normal replacement options. Academy form and
  // continuity help, but do not override a clearly stronger market player.
  const academyCandidate = await findAcademyVacancyCandidate({
    team,
    date,
    desiredRole,
    blockedPlayerIds,
    excludedPlayerIds,
  });

  const ownBench = sortNpcRosterCandidates(
    team,
    (team.players || []).filter(
      (player) => !player.starter && !player.userControlled && compatible(player),
    ),
    desiredRole,
  )[0];
  const ownBenchCandidate: NpcRosterCandidate | undefined = ownBench
    ? { player: ownBench, fromTeamId: team.id, acquisitionBonus: 6 }
    : undefined;
  if (!academyCandidate && ownBenchCandidate) return ownBenchCandidate;

  // Do not apply a SQL LIMIT before nationality/role filtering. On mature
  // saves the valid player can be well beyond the first few hundred rows.
  const loadedMarket = market ?? (await loadNpcRosterMarket());
  const freeAgents = loadedMarket.freeAgents;
  const freeAgent = sortNpcRosterCandidates(
    team,
    freeAgents.filter((player) => compatible(player)),
    desiredRole,
  )[0];
  const freeAgentCandidate: NpcRosterCandidate | undefined = freeAgent
    ? { player: freeAgent, fromTeamId: null, acquisitionBonus: 2 }
    : undefined;
  if (!academyCandidate && freeAgentCandidate) return freeAgentCandidate;

  const benched = loadedMarket.benched.filter((player) => player.teamId !== team.id);
  const benchedCandidate = sortNpcRosterCandidates(
    team,
    benched.filter((player) => compatible(player)),
    desiredRole,
  )[0];
  const marketBenchCandidate: NpcRosterCandidate | undefined = benchedCandidate
    ? { player: benchedCandidate, fromTeamId: benchedCandidate.teamId }
    : undefined;
  if (!academyCandidate && marketBenchCandidate) return marketBenchCandidate;

  // A starter may move only when the donor remains healthy after the move.
  // This bounded one-hop fallback avoids cascading shortages between teams;
  // subsequent ticks can repair the donor independently if needed.
  let donorTeams = market?.donorTeams;
  if (!donorTeams) {
    donorTeams = await loadNpcRosterDonorTeams();
    if (market) market.donorTeams = donorTeams;
  }
  const safeStarterCandidates = donorTeams
    .filter((donor: any) => donor.id !== team.id)
    .flatMap((donor: any) => {
      const donorPlayers = donor.players || [];
      return donorPlayers
        .filter((player: any) => compatible(player))
        .filter((player: any) => {
          const afterSale = donorPlayers.filter((item: any) => item.id !== player.id);
          return (
            afterSale.length >= Constants.Application.SQUAD_MIN_LENGTH &&
            countStarterSnipers(afterSale as any) >= 1
          );
        })
        .map((player: any) => ({ player, fromTeamId: donor.id }));
    });
  const safeStarterCandidate: NpcRosterCandidate | undefined = sortNpcRosterCandidates(
    team,
    safeStarterCandidates.map((entry) => entry.player),
    desiredRole,
  ).map((player) => ({
    player,
    fromTeamId:
      safeStarterCandidates.find((entry) => entry.player.id === player.id)?.fromTeamId ?? null,
    acquisitionBonus: -4,
  }))[0];
  if (!academyCandidate) return safeStarterCandidate;

  return chooseNpcVacancyCandidate(
    team,
    [
      academyCandidate,
      ownBenchCandidate,
      freeAgentCandidate,
      marketBenchCandidate,
      safeStarterCandidate,
    ].filter((candidate): candidate is NpcRosterCandidate => Boolean(candidate)),
  );
}

async function repairNpcTeamRoster(
  teamId: number,
  date: Date,
  options: NpcRosterRepairOptions = {},
) {
  const blockedPlayerIds = options.blockedPlayerIds ?? new Set<number>();
  if (options.excludedPlayerId != null) blockedPlayerIds.add(options.excludedPlayerId);
  const maxMoves = Math.max(1, options.maxMoves ?? Constants.Application.SQUAD_MIN_LENGTH + 1);
  let market = options.market;
  let moves = 0;

  while (moves < maxMoves) {
    const team = await loadNpcRosterTeam(teamId);
    if (!team) return false;

    // First remove excess starters and duplicate AWPers when they exist. A
    // short roster does not need this extra read: the already-loaded snapshot
    // is exactly the state repair needs. The enforcement path still reloads
    // after its writes so its candidate selection sees the committed roster.
    const initialStarters = (team.players || []).filter((player) => player.starter);
    const needsStarterLimitEnforcement =
      initialStarters.length > Constants.Application.SQUAD_MIN_LENGTH ||
      countStarterSnipers(initialStarters as any) > 1;
    let refreshed = team;
    if (needsStarterLimitEnforcement) {
      await enforceStarterLimit({ teamId, date });
      const reloaded = await loadNpcRosterTeam(teamId);
      if (!reloaded) return false;
      refreshed = reloaded;
    }
    const starters = (refreshed.players || []).filter((player) => player.starter);
    const sniperCount = countStarterSnipers(starters as any);
    if (starters.length >= Constants.Application.SQUAD_MIN_LENGTH && sniperCount === 1) {
      return true;
    }

    const needsSniper = sniperCount === 0;
    const preferredRole = normalizeRole(options.preferredRole || '');
    let desiredRole: string | null = needsSniper ? 'SNIPER' : 'RIFLER';
    if (!needsSniper && preferredRole && !isSniperRole(preferredRole)) desiredRole = preferredRole;
    if (!market) market = await loadNpcRosterMarket();

    let candidate = await findNpcRosterCandidate({
      team: refreshed,
      date,
      desiredRole,
      blockedPlayerIds,
      market,
    });
    // Missing AWPers must not block available rifler vacancies. If no sniper
    // exists in the compatible market, fill a starter slot and retry the AWP.
    if (!candidate && needsSniper && starters.length < Constants.Application.SQUAD_MIN_LENGTH) {
      candidate = await findNpcRosterCandidate({
        team: refreshed,
        date,
        desiredRole: 'RIFLER',
        blockedPlayerIds,
        market,
      });
    }
    // When the only missing role is the AWP and no compatible sniper exists,
    // keep the current five starters intact. Adding a rifler here would make
    // a six-player starting roster and still leave the actual vacancy open;
    // the urgent regen retry will supply the sniper instead.
    if (
      !candidate &&
      desiredRole !== 'RIFLER' &&
      (!needsSniper || starters.length < Constants.Application.SQUAD_MIN_LENGTH)
    ) {
      candidate = await findNpcRosterCandidate({
        team: refreshed,
        date,
        desiredRole: 'RIFLER',
        blockedPlayerIds,
        market,
      });
    }
    if (!candidate) return false;

    const incomingIsSniper = isSniperRole(candidate.player.role);
    let victimId: number | null = null;
    if (incomingIsSniper && starters.length >= Constants.Application.SQUAD_MIN_LENGTH) {
      const victim = starters
        .filter((player) => !isSniperRole(player.role) && !player.userControlled)
        .sort((a, b) => (a.xp || 0) - (b.xp || 0) || a.id - b.id)[0];
      if (!victim) return false;
      victimId = victim.id;
    }

    const moved = await moveNpcPlayerAtomic({
      playerId: candidate.player.id,
      expectedTeamId: candidate.fromTeamId,
      targetTeam: refreshed,
      date,
      victimId,
      // The fallback path may intentionally choose a rifler while the team is
      // still waiting for a missing AWP. Validate the candidate actually
      // selected, rather than the role that was requested first.
      expectedRole: candidate.player.role,
      allowPlannedDonorShortage: Boolean(candidate.academyPromotion),
      offerType: candidate.academyPromotion ? 'ACADEMY_PROMOTION' : undefined,
    });
    if (!moved) {
      blockedPlayerIds.add(candidate.player.id);
      continue;
    }
    moves += 1;

    if (candidate.academyPromotion && candidate.academyTeamId != null) {
      await repairNpcTeamRoster(candidate.academyTeamId, date, {
        preferredRole: candidate.player.role,
        blockedPlayerIds: new Set([candidate.player.id]),
        maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
      });
      await recalculateTeamCountryIdentity(candidate.academyTeamId);
    }

    // Shared snapshots otherwise keep offering already-signed players to
    // every later team, each time paying for a transaction that must fail.
    // Remove only the successfully claimed player; live transaction checks
    // still validate every future move.
    market.freeAgents = market.freeAgents.filter((player) => player.id !== candidate.player.id);
    market.benched = market.benched.filter((player) => player.id !== candidate.player.id);
    if (market.donorTeams) {
      for (const donor of market.donorTeams) {
        donor.players = donor.players.filter((player: any) => player.id !== candidate.player.id);
      }
    }

    if (victimId != null) await scheduleNpcRetirementCheck(victimId, date);
    blockedPlayerIds.add(candidate.player.id);
  }

  const finalTeam = await loadNpcRosterTeam(teamId);
  return Boolean(finalTeam && ensureTeamFloorAndSniper({ players: finalTeam.players as any }));
}

async function isUserBenchWorthyForReplacement(params: {
  profile: any;
  teamId: number;
  now: Date;
}) {
  const { profile, teamId, now } = params;
  const playerId = profile?.playerId;
  if (!playerId || !teamId || profile?.teamId !== teamId) return false;

  const activeStint = await DatabaseClient.prisma.careerStint.findFirst({
    where: { playerId, endedAt: null, teamId },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true },
  });
  if (
    !activeStint ||
    differenceInDays(now, activeStint.startedAt) < USER_PERFORMANCE_SETTINGS.graceDays
  ) {
    return false;
  }

  const player = await DatabaseClient.prisma.player.findUnique({
    where: { id: playerId },
    select: { role: true, performanceReviewPoorStreak: true },
  });
  if (!player) return false;

  try {
    const evaluation = await evaluateUserPerformance({
      teamId,
      playerId,
      role: player.role,
      since: activeStint.startedAt,
    });
    return getUserPerformanceBenchEligibility(
      evaluation,
      player.performanceReviewPoorStreak ?? 0,
    ).benchEligible;
  } catch (_) {
    return false;
  }
}

async function selectBenchVictim(params: {
  teamPlayers: Array<{
    id: number;
    role?: string | null;
    starter?: boolean;
    xp?: number | null;
    age?: number | null;
    userControlled?: boolean;
    countryId?: number | null;
    country?: { continent?: { code?: string | null } | null } | null;
  }>;
  teamId: number;
  profile?: any;
  now?: Date;
  incomingPlayerId: number;
  incomingRole: string;
  incomingXp: number;
  incomingAge?: number | null;
  incomingCountryId?: number | null;
  incomingCountry?: { continent?: { code?: string | null } | null } | null;
}) {
  const {
    teamPlayers,
    teamId,
    profile,
    now,
    incomingPlayerId,
    incomingRole,
    incomingXp,
    incomingAge,
    incomingCountryId,
    incomingCountry,
  } = params;

  const userId = profile?.playerId;
  const userTeamId = profile?.teamId;
  const userPlayer =
    userId && userTeamId === teamId ? teamPlayers.find((p) => p.id === userId) : null;
  const isUserStarter = !!userPlayer?.starter;
  const userRole = normalizeRole(userPlayer?.role);

  // Hard rule for snipers: bench a starter sniper so teams don't field two starter snipers.
  if (isSniperRole(incomingRole)) {
    if (isUserStarter && isSniperRole(userRole)) {
      const benchWorthy = await isUserBenchWorthyForReplacement({
        profile,
        teamId,
        now: now ?? new Date(),
      });
      if (benchWorthy) return userPlayer;
    }

    const starterSnipers = teamPlayers
      .filter(
        (p) => p.starter && !p.userControlled && p.id !== incomingPlayerId && isSniperRole(p.role),
      )
      .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0));

    return starterSnipers[0] ?? null;
  }

  let candidates = teamPlayers.filter(
    (p) => p.starter && p.id !== incomingPlayerId && normalizeRole(p.role) === incomingRole,
  );

  if (isUserStarter && userRole === incomingRole) {
    const benchWorthy = await isUserBenchWorthyForReplacement({
      profile,
      teamId,
      now: now ?? new Date(),
    });
    if (benchWorthy) {
      return userPlayer;
    }

    const npcStarters = candidates
      .filter((p) => p.id !== userPlayer.id)
      .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0));

    if (npcStarters.length) {
      return npcStarters[0];
    }

    // A transfer is not allowed to bypass the user's performance-review
    // protection merely because no NPC of the same role is available.
    return null;
  }

  // Hard rule for riflers: rifler must replace rifler.
  if (!candidates.length && incomingRole === 'RIFLER') {
    return null;
  }

  if (!candidates.length) {
    candidates = teamPlayers.filter((p) => p.starter && p.id !== incomingPlayerId);
  }

  const team = await DatabaseClient.prisma.team.findFirst({
    where: { id: teamId },
    include: { country: { include: { continent: true } } },
  });
  if (!team) return null;
  const teamContext = {
    ...team,
    players: teamPlayers,
  };

  const incoming = {
    xp: incomingXp,
    age: incomingAge,
    countryId: incomingCountryId,
    country: incomingCountry,
  };

  const lowerXp = candidates
    .filter((victim) =>
      canReplaceStarterWithPlayer({
        team: teamContext,
        incoming,
        victim,
      }),
    )
    .sort((a, b) => {
      const aNationalUpgrade =
        getNpcTransferCompatibilityScore(teamContext, incoming) >
        getNpcTransferCompatibilityScore(teamContext, a)
          ? 1
          : 0;
      const bNationalUpgrade =
        getNpcTransferCompatibilityScore(teamContext, incoming) >
        getNpcTransferCompatibilityScore(teamContext, b)
          ? 1
          : 0;
      if (aNationalUpgrade !== bNationalUpgrade) return bNationalUpgrade - aNationalUpgrade;

      const aAgeBonus = getAgeReplacementBonus(incoming, a);
      const bAgeBonus = getAgeReplacementBonus(incoming, b);
      if (aAgeBonus !== bAgeBonus) return bAgeBonus - aAgeBonus;

      return (a.xp ?? 0) - (b.xp ?? 0);
    });

  return lowerXp[0] ?? null;
}

async function enforceStarterLimit(params: { teamId: number; date: Date; maxStarters?: number }) {
  const { teamId, date, maxStarters = Constants.Application.SQUAD_MIN_LENGTH } = params;

  const team = await DatabaseClient.prisma.team.findFirst({
    where: { id: teamId },
    select: {
      tier: true,
      players: {
        where: { teamId, starter: true },
        select: {
          id: true,
          xp: true,
          role: true,
          userControlled: true,
          contractEnd: true,
        },
      },
    },
  });
  if (!team) return;

  const starters = [...(team.players || [])];
  const starterSnipers = starters.filter((p) => isSniperRole(p.role)).length;
  const benchCount = Math.max(0, starters.length - maxStarters);
  const duplicateSniperCount = Math.max(0, starterSnipers - 1);
  const totalToBench = Math.max(benchCount, duplicateSniperCount);
  if (totalToBench === 0) return;

  let removableSnipers = duplicateSniperCount;
  const benched: Array<(typeof starters)[number]> = [];

  for (let i = 0; i < totalToBench; i += 1) {
    const candidates = starters.filter((player) => !benched.some((b) => b.id === player.id));
    if (!candidates.length) break;

    // Remove duplicate snipers first. Otherwise a low-XP rifler can be
    // benched while two AWPers remain in the starting five.
    const duplicateSniperPool =
      removableSnipers > 0 ? candidates.filter((player) => isSniperRole(player.role)) : [];
    const keepOneStarterSniper = candidates.filter((player) => !isSniperRole(player.role));

    const victimPool = duplicateSniperPool.length
      ? duplicateSniperPool
      : keepOneStarterSniper.length
        ? keepOneStarterSniper
        : candidates;
    const victim = victimPool.sort((a, b) => {
      if (!!a.userControlled !== !!b.userControlled) {
        return a.userControlled ? 1 : -1;
      }

      const xpDiff = (a.xp || 0) - (b.xp || 0);
      if (xpDiff !== 0) return xpDiff;

      const aEnd = a.contractEnd ? new Date(a.contractEnd).getTime() : Number.MAX_SAFE_INTEGER;
      const bEnd = b.contractEnd ? new Date(b.contractEnd).getTime() : Number.MAX_SAFE_INTEGER;
      return aEnd - bEnd;
    })[0];

    if (!victim) break;

    if (isSniperRole(victim.role) && removableSnipers > 0) {
      removableSnipers -= 1;
    }

    benched.push(victim);
  }

  if (!benched.length) return;

  for (const victim of benched) {
    await DatabaseClient.prisma.player.update({
      where: { id: victim.id },
      data: {
        starter: false,
        transferListed: true,
        lastOfferAt: date,
      },
    });
    await closeOpenCareerStints(DatabaseClient.prisma, victim.id, date);
    await startCareerStint(DatabaseClient.prisma, {
      playerId: victim.id,
      teamId,
      tier: team.tier ?? null,
      starter: false,
      startedAt: date,
    });
    if (!victim.userControlled) {
      await scheduleNpcRetirementCheck(victim.id, date);
    }
  }
}

async function getCareerPeakTier(playerId: number) {
  const peak = await DatabaseClient.prisma.careerStint.findFirst({
    where: { playerId, tier: { not: null } },
    orderBy: { tier: 'desc' },
    select: { tier: true },
  });

  return typeof peak?.tier === 'number' ? peak.tier : null;
}

function getExpiryBoost(contractEnd: Date | null | undefined, now: Date) {
  if (!contractEnd) return 0;

  const daysLeft = Math.max(0, differenceInDays(contractEnd, now));
  const minDays = Constants.TransferSettings.PBX_NPC_EXPIRY_WINDOW_MIN_DAYS;
  const maxDays = Constants.TransferSettings.PBX_NPC_EXPIRY_WINDOW_MAX_DAYS;

  if (daysLeft < minDays || daysLeft > maxDays) return 0;
  return 20;
}

function getListedDays(player: { transferListed?: boolean; lastOfferAt?: Date | null }, now: Date) {
  if (!player.transferListed || !player.lastOfferAt) return 0;
  return Math.max(0, differenceInDays(now, player.lastOfferAt));
}

const NPC_BENCH_MARKET_OFFER_TYPE = 'BENCH_MARKET';
const NPC_BENCH_MUTUAL_TERMINATION_OFFER_TYPE = 'MUTUAL_TERMINATION';

type NpcTransferOfferOptions = {
  targetPlayerId?: number;
  offerType?: string;
  costMultiplier?: number;
};

type NpcBenchMarketOptions = {
  force?: boolean;
  maxActions?: number;
  candidatePlayerIds?: Set<number>;
  buyerTeamIds?: Set<number>;
};

function getNpcBenchMarketTierFloor(sellerTier: number, listedDays: number) {
  const settings = Constants.TransferSettings;
  if (listedDays >= settings.NPC_BENCH_MARKET_SECOND_TIER_DROP_DAYS) {
    return Math.max(0, sellerTier - 2);
  }
  if (listedDays >= settings.NPC_BENCH_MARKET_FIRST_TIER_DROP_DAYS) {
    return Math.max(0, sellerTier - 1);
  }
  return sellerTier;
}

function getNpcBenchMarketFeeMultiplier(listedDays: number) {
  const settings = Constants.TransferSettings;
  if (listedDays >= settings.NPC_BENCH_MARKET_SECOND_TIER_DROP_DAYS) return 0.25;
  if (listedDays >= settings.NPC_BENCH_MARKET_FIRST_TIER_DROP_DAYS) return 0.55;
  return 0.8;
}

function getNpcBenchMarketListedDays(
  player: { transferListed?: boolean; lastOfferAt?: Date | null },
  now: Date,
  benchStartedAt?: Date | null,
) {
  if (benchStartedAt) return Math.max(0, differenceInDays(now, benchStartedAt));
  return getListedDays(player, now);
}

function getNpcBenchMarketPriorityScore(params: {
  listedDays: number;
  xp?: number | null;
  attempts: number;
}) {
  const settings = Constants.TransferSettings;
  const marketableXp = Math.max(
    0,
    Math.min(settings.NPC_BENCH_MARKET_XP_PRIORITY_CAP, params.xp ?? 0),
  );
  return (
    params.listedDays +
    marketableXp * settings.NPC_BENCH_MARKET_XP_PRIORITY_WEIGHT_DAYS -
    params.attempts * settings.NPC_BENCH_MARKET_ATTEMPT_PRIORITY_PENALTY_DAYS
  );
}

function getNpcBenchMutualTerminationChance(params: {
  listedDays: number;
  failedOffers: number;
  xp?: number | null;
  hasStructuralMatch: boolean;
  contractDaysLeft: number;
}) {
  const { listedDays, failedOffers, xp = 0, hasStructuralMatch, contractDaysLeft } = params;
  const settings = Constants.TransferSettings;
  if (
    listedDays < settings.NPC_BENCH_MARKET_RELEASE_DAYS ||
    contractDaysLeft <= settings.NPC_BENCH_MARKET_RELEASE_CONTRACT_BUFFER_DAYS
  ) {
    return 0;
  }
  if (
    hasStructuralMatch &&
    failedOffers < settings.NPC_BENCH_MARKET_TERMINATION_MIN_FAILED_OFFERS
  ) {
    return 0;
  }

  let chance = hasStructuralMatch
    ? settings.NPC_BENCH_MARKET_TERMINATION_FAILED_OFFERS_BASE_CHANCE
    : settings.NPC_BENCH_MARKET_TERMINATION_NO_MATCH_BASE_CHANCE;
  chance += Math.min(4, Math.max(0, failedOffers - 1));
  if (listedDays >= 540) chance += 1;
  if (listedDays >= 730) chance += 1;

  // A weak player has more reason to preserve guaranteed wages and ride out
  // the deal. A marketable player is slightly likelier to agree to leave.
  if ((xp ?? 0) < 20) chance -= 2;
  else if ((xp ?? 0) >= 50) chance += 2;
  else if ((xp ?? 0) >= 30) chance += 1;

  return Math.max(1, Math.min(settings.NPC_BENCH_MARKET_TERMINATION_MAX_CHANCE, chance));
}

function findNpcBenchMarketVictim(team: NpcTransferTeam, incoming: any) {
  if (!ensureTeamFloorAndSniper({ players: team.players as any })) return null;

  const role = normalizeRole(incoming.role);
  return (
    (team.players || [])
      .filter(
        (player) =>
          player.starter &&
          !player.userControlled &&
          normalizeRole(player.role) === role &&
          canReplaceStarterWithPlayer({ team, incoming, victim: player }),
      )
      .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0) || a.id - b.id)[0] ?? null
  );
}

function prepareNpcBenchMarketBuyer(team: NpcTransferTeam) {
  // The market already uses one immutable buyer snapshot for the whole pass.
  // Index and sort its eligible starters once, preserving the old XP/id order.
  // The buyer's recruitment identity is a pure function of that snapshot, so
  // resolve it once instead of for every candidate comparison.
  const healthy = ensureTeamFloorAndSniper({ players: team.players as any });
  const identity = getNpcTransferTeamIdentity(team);
  const byRole = new Map<string, typeof team.players>();
  const victimFit = new Map<number, number>();
  if (healthy) {
    for (const player of team.players) {
      if (!player.starter || player.userControlled) continue;
      const role = normalizeRole(player.role);
      const players = byRole.get(role) ?? [];
      players.push(player);
      byRole.set(role, players);
      victimFit.set(player.id, getNpcTransferCompatibilityScoreForIdentity(team, player, identity));
    }
    for (const players of byRole.values()) {
      players.sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0) || a.id - b.id);
    }
  }
  const tolerance = getNationalReplacementXpTolerance(team);
  return {
    team,
    identity,
    findVictim(incoming: NpcTransferTeam['players'][number]) {
      const players = byRole.get(normalizeRole(incoming.role));
      if (!players?.length || !isNpcTransferCompatibleForIdentity(team, incoming, identity)) {
        return null;
      }
      const incomingXp = incoming.xp ?? 0;
      const incomingFit = getNpcTransferCompatibilityScoreForIdentity(team, incoming, identity);
      return (
        players.find((victim) => {
          const xp = victim.xp ?? 0;
          return (
            incomingXp > xp ||
            (incomingFit > victimFit.get(victim.id)! && incomingXp >= xp - tolerance) ||
            incomingXp + getAgeReplacementBonus(incoming, victim) > xp
          );
        }) ?? null
      );
    },
  };
}

async function releaseLongBenchedNpc(params: { playerId: number; teamId: number; date: Date }) {
  const { playerId, teamId, date } = params;
  const prisma = DatabaseClient.prisma;
  try {
    const released = await prisma.$transaction(async (tx) => {
      const player = await tx.player.findFirst({
        where: {
          id: playerId,
          teamId,
          starter: false,
          transferListed: true,
          userControlled: false,
          retiredAt: null,
        },
        select: { id: true, name: true, wages: true },
      });
      if (!player) return null;

      await tx.careerStint.updateMany({
        where: { playerId, teamId, endedAt: null },
        data: { endedAt: date },
      });
      await tx.player.update({
        where: { id: playerId },
        data: {
          teamId: null,
          starter: false,
          transferListed: true,
          contractEnd: null,
          lastOfferAt: date,
          contractBenchStartedAt: null,
        },
      });
      await tx.transfer.create({
        data: {
          status: Constants.TransferStatus.EXPIRED,
          from: { connect: { id: teamId } },
          target: { connect: { id: playerId } },
          offers: {
            create: [
              {
                status: Constants.TransferStatus.EXPIRED,
                cost: 0,
                wages: player.wages ?? 0,
                contractYears: 0,
                offerType: NPC_BENCH_MUTUAL_TERMINATION_OFFER_TYPE,
              },
            ],
          },
        },
      });
      return player;
    });

    if (!released) return false;
    await scheduleNpcRetirementCheck(playerId, date);
    await recalculateTeamCountryIdentity(teamId);
    Engine.Runtime.Instance.log.info(
      'NPC stale-bench release: %s left teamId=%d by mutual termination',
      released.name,
      teamId,
    );
    return true;
  } catch (error) {
    Engine.Runtime.Instance.log.debug(
      'NPC stale-bench release skipped for player %d: %s',
      playerId,
      (error as Error).message,
    );
    return false;
  }
}

/**
 * A bounded weekly lane for genuinely stale NPC bench players. Normal daily
 * recruitment remains unchanged; this lane merely prevents free-agent-first
 * market ticks from starving listed players indefinitely.
 */
async function processLongBenchedNpcMarket(now: Date, options: NpcBenchMarketOptions = {}) {
  const settings = Constants.TransferSettings;
  const seasonStart = startOfDay(new Date(Constants.NewSaveSeasonStartDate));
  const seasonDay = differenceInDays(startOfDay(now), seasonStart);
  if (!options.force && ((seasonDay % 7) + 7) % 7 !== 0) return 0;

  const maxActions = Math.max(
    0,
    options.maxActions ?? settings.NPC_BENCH_MARKET_MAX_WEEKLY_ACTIONS,
  );
  if (maxActions === 0) return 0;

  const prisma = DatabaseClient.prisma;
  const minimumBenchDate = subDays(now, settings.NPC_BENCH_MARKET_MIN_DAYS);
  const candidateIdFilter = options.candidatePlayerIds?.size
    ? { id: { in: [...options.candidatePlayerIds] } }
    : {};
  const staleStints = await prisma.careerStint.findMany({
    where: {
      starter: false,
      endedAt: null,
      startedAt: { lte: minimumBenchDate },
      player: {
        ...candidateIdFilter,
        teamId: { not: null },
        starter: false,
        transferListed: true,
        userControlled: false,
        retiredAt: null,
        team: { profile: null, parentTeamId: null },
        transfers: { none: { status: Constants.TransferStatus.TEAM_PENDING } },
      },
    },
    select: { playerId: true, startedAt: true },
    orderBy: [{ startedAt: 'asc' }, { playerId: 'asc' }],
    take: settings.NPC_BENCH_MARKET_CANDIDATE_LIMIT,
  });
  if (!staleStints.length) return 0;

  const benchStartedByPlayer = new Map(
    staleStints.map((stint) => [stint.playerId, stint.startedAt]),
  );
  const candidates = await prisma.player.findMany({
    where: { id: { in: staleStints.map((stint) => stint.playerId) } },
    include: {
      country: { include: { continent: true } },
      team: { include: NPC_TRANSFER_TEAM_INCLUDE },
    },
    orderBy: { id: 'asc' },
  });
  // Transfer has no game-date column. Its scheduled parse entry is the stable
  // in-world timestamp used to prevent rejected offers being retried weekly.
  const previousMarketTransfers = await prisma.transfer.findMany({
    where: {
      playerId: { in: candidates.map((player) => player.id) },
      offers: { some: { offerType: NPC_BENCH_MARKET_OFFER_TYPE } },
    },
    select: { id: true, playerId: true, status: true },
  });
  const transferByPayload = new Map(
    previousMarketTransfers.map((transfer) => [String(transfer.id), transfer]),
  );
  const marketAttemptEntries: Array<{ payload: string | null; date: Date }> = [];
  const previousTransferPayloads = [...transferByPayload.keys()];
  for (let offset = 0; offset < previousTransferPayloads.length; offset += 500) {
    marketAttemptEntries.push(
      ...(await prisma.calendar.findMany({
        where: {
          type: Constants.CalendarEntry.TRANSFER_PARSE,
          payload: { in: previousTransferPayloads.slice(offset, offset + 500) },
        },
        select: { payload: true, date: true },
      })),
    );
  }

  const attemptCountByPlayer = new Map<number, number>();
  const failedOfferCountByPlayer = new Map<number, number>();
  const playersOnCooldown = new Set<number>();
  const retryCutoff = subDays(now, settings.NPC_BENCH_MARKET_PLAYER_RETRY_DAYS);
  for (const entry of marketAttemptEntries) {
    if (!entry.payload) continue;
    const transfer = transferByPayload.get(entry.payload);
    const benchStartedAt = transfer && benchStartedByPlayer.get(transfer.playerId);
    // A successful move from an earlier bench spell must not penalize a player
    // who was later benched again by an unrelated roster change.
    if (!transfer || !benchStartedAt || entry.date < benchStartedAt) continue;

    attemptCountByPlayer.set(
      transfer.playerId,
      (attemptCountByPlayer.get(transfer.playerId) ?? 0) + 1,
    );
    if (
      transfer.status === Constants.TransferStatus.TEAM_REJECTED ||
      transfer.status === Constants.TransferStatus.PLAYER_REJECTED
    ) {
      failedOfferCountByPlayer.set(
        transfer.playerId,
        (failedOfferCountByPlayer.get(transfer.playerId) ?? 0) + 1,
      );
    }
    if (entry.date >= retryCutoff) playersOnCooldown.add(transfer.playerId);
  }

  // Age keeps persistent cases moving, XP represents outside demand, and a
  // rejected offer costs roughly four months of priority rather than putting
  // the player behind every untouched low-level reserve indefinitely.
  candidates.sort((a, b) => {
    const aStarted = benchStartedByPlayer.get(a.id) ?? now;
    const bStarted = benchStartedByPlayer.get(b.id) ?? now;
    const aListedDays = Math.max(0, differenceInDays(now, aStarted));
    const bListedDays = Math.max(0, differenceInDays(now, bStarted));
    const scoreDiff =
      getNpcBenchMarketPriorityScore({
        listedDays: bListedDays,
        xp: b.xp,
        attempts: attemptCountByPlayer.get(b.id) ?? 0,
      }) -
      getNpcBenchMarketPriorityScore({
        listedDays: aListedDays,
        xp: a.xp,
        attempts: attemptCountByPlayer.get(a.id) ?? 0,
      });
    return scoreDiff || aStarted.getTime() - bStarted.getTime() || b.xp - a.xp || a.id - b.id;
  });

  const buyerIdFilter = options.buyerTeamIds?.size ? { id: { in: [...options.buyerTeamIds] } } : {};
  const buyers = await prisma.team.findMany({
    where: { ...buyerIdFilter, profile: null, parentTeamId: null },
    include: NPC_TRANSFER_TEAM_INCLUDE,
    orderBy: { id: 'asc' },
  });
  if (!buyers.length) return 0;
  const preparedBuyers = buyers.map(prepareNpcBenchMarketBuyer);

  const recentBuyerStints = await prisma.careerStint.findMany({
    where: {
      teamId: { in: buyers.map((team) => team.id) },
      starter: true,
      isTrial: false,
      startedAt: { gte: subDays(now, settings.NPC_BENCH_MARKET_BUYER_COOLDOWN_DAYS) },
    },
    select: { teamId: true },
  });
  const buyersOnCooldown = new Set(recentBuyerStints.map((stint) => stint.teamId));
  const sellerIds = [...new Set(candidates.map((player) => player.teamId!))];
  const recentSellerExits = await prisma.careerStint.findMany({
    where: {
      teamId: { in: sellerIds },
      starter: false,
      endedAt: { gte: subDays(now, settings.NPC_BENCH_MARKET_SELLER_COOLDOWN_DAYS) },
    },
    select: { teamId: true },
  });
  const sellersOnCooldown = new Set(recentSellerExits.map((stint) => stint.teamId));

  let actions = 0;
  let offerAttempts = 0;
  let terminationRolls = 0;
  const usedBuyerIds = new Set<number>();
  const usedSellerIds = new Set<number>();

  for (const player of candidates) {
    if (actions >= maxActions) break;
    const seller = player.team;
    const benchStartedAt = benchStartedByPlayer.get(player.id);
    if (!seller || !benchStartedAt || player.teamId == null) continue;
    if (playersOnCooldown.has(player.id) || sellersOnCooldown.has(seller.id)) continue;
    if (usedSellerIds.has(seller.id)) continue;

    const listedDays = Math.max(0, differenceInDays(now, benchStartedAt));
    const tierFloor = getNpcBenchMarketTierFloor(seller.tier ?? 0, listedDays);
    const structuralMatches = preparedBuyers
      .filter(({ team }) => team.id !== seller.id)
      .filter(({ team }) => (team.tier ?? 0) >= tierFloor)
      .map((prepared) => ({
        buyer: prepared.team,
        identity: prepared.identity,
        victim: prepared.findVictim(player),
      }))
      .filter((match) => Boolean(match.victim))
      .map((match) => {
        const victim = match.victim!;
        const tierDistance = Math.abs((match.buyer.tier ?? 0) - (seller.tier ?? 0));
        const sameFederation =
          match.buyer.competitionFederationId != null &&
          match.buyer.competitionFederationId === seller.competitionFederationId;
        const compatibility = getNpcTransferCompatibilityScoreForIdentity(
          match.buyer,
          player,
          match.identity,
        );
        return {
          buyer: match.buyer,
          victim,
          score:
            (match.buyer.tier ?? 0) * 20 -
            tierDistance * 18 +
            Math.max(-20, Math.min(80, compatibility)) +
            ((player.xp ?? 0) - (victim.xp ?? 0)) * 3 +
            (sameFederation ? 18 : 0) +
            (matchesTeamCountryPreference(match.buyer, player) ? 24 : 0),
        };
      })
      .sort((a, b) => b.score - a.score || a.buyer.id - b.buyer.id);

    const contractDaysLeft = player.contractEnd ? differenceInDays(player.contractEnd, now) : 0;
    const terminationChance = getNpcBenchMutualTerminationChance({
      listedDays,
      failedOffers: failedOfferCountByPlayer.get(player.id) ?? 0,
      xp: player.xp,
      hasStructuralMatch: structuralMatches.length > 0,
      contractDaysLeft,
    });
    // Do not roll against the entire stale population. Even a 1% individual
    // chance becomes near-certain when evaluated hundreds of times per week.
    if (
      terminationChance > 0 &&
      terminationRolls < settings.NPC_BENCH_MARKET_MAX_WEEKLY_TERMINATION_ROLLS
    ) {
      terminationRolls += 1;
      if (
        Chance.rollD2(terminationChance) &&
        (await releaseLongBenchedNpc({ playerId: player.id, teamId: seller.id, date: now }))
      ) {
        actions += 1;
        usedSellerIds.add(seller.id);
        continue;
      }
    }

    const availableMatches = structuralMatches.filter(
      (match) => !buyersOnCooldown.has(match.buyer.id) && !usedBuyerIds.has(match.buyer.id),
    );
    let created = false;
    for (const match of availableMatches.slice(0, 3)) {
      if (offerAttempts >= maxActions * 4) break;
      offerAttempts += 1;
      const transfer = await sendTransferOffer(match.buyer, seller, {
        targetPlayerId: player.id,
        offerType: NPC_BENCH_MARKET_OFFER_TYPE,
        costMultiplier: getNpcBenchMarketFeeMultiplier(listedDays),
      });
      if (!transfer) continue;
      actions += 1;
      usedBuyerIds.add(match.buyer.id);
      usedSellerIds.add(seller.id);
      created = true;
      break;
    }
    if (created) continue;
  }

  return actions;
}

// Read the roster as a flat table instead of hydrating a players relation for
// every team. Keep role normalization in JS for legacy save compatibility.
// This is a fresh snapshot per sweep, not a cross-day cache: transfers, user
// actions and expiring contracts are visible on the same day.
async function loadNpcRosterHealth(npcOnly: boolean) {
  // Let SQLite aggregate the flat starter table. The previous implementation
  // hydrated every team and every starter into JS twice per calendar day.
  // Keep the exact legacy-role normalization used by isSniperRole().
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ id: number; count: bigint; snipers: bigint }>
  >(Prisma.sql`
    SELECT
      t."id" AS "id",
      COUNT(p."id") AS "count",
      COALESCE(SUM(
        CASE WHEN UPPER(
          REPLACE(REPLACE(REPLACE(TRIM(COALESCE(p."role", '')), ' ', ''), '_', ''), '-', '')
        ) IN ('AWPER', 'AWP', 'SNIPER', 'SNIPERPLAYER') THEN 1 ELSE 0 END
      ), 0) AS "snipers"
    FROM "Team" t
    LEFT JOIN "Player" p ON p."teamId" = t."id" AND p."starter" = 1
    ${npcOnly ? Prisma.sql`WHERE NOT EXISTS (SELECT 1 FROM "Profile" pr WHERE pr."teamId" = t."id")` : Prisma.empty}
    GROUP BY t."id"
    ORDER BY t."id" ASC
  `);
  return rows.map((row) => ({
    id: row.id,
    count: Number(row.count),
    snipers: Number(row.snipers),
  }));
}

async function processNPCContractExtensions(currentDate?: Date) {
  const now =
    currentDate ??
    (
      await DatabaseClient.prisma.profile.findFirst({
        select: { date: true },
      })
    )?.date;
  if (!now) return Promise.resolve();
  const prisma = DatabaseClient.prisma;
  const blockedRejoinByTeam = new Map<number, Set<number>>();

  const teams = await loadNpcRosterHealth(false);

  // Most ticks have no roster overflow. Avoid one extra read/write cycle per
  // team while still handling a five-starter duplicate-AWP roster.
  for (const team of teams.filter(
    (candidate) =>
      candidate.count > Constants.Application.SQUAD_MIN_LENGTH || candidate.snipers > 1,
  )) {
    await enforceStarterLimit({
      teamId: team.id,
      date: now,
    });
  }

  async function ensureNPCStarterFloorAndAwper(teamId: number, preferredRole?: string | null) {
    const blockedRejoin = blockedRejoinByTeam.get(teamId) || new Set<number>();
    await repairNpcTeamRoster(teamId, now, {
      preferredRole,
      blockedPlayerIds: blockedRejoin,
    });
    await recalculateTeamCountryIdentity(teamId);
  }

  const expired = await prisma.player.findMany({
    where: {
      teamId: { not: null },
      contractEnd: { lte: now },
      userControlled: false,
    },
    include: { country: { include: { continent: true } }, team: true },
    take: 40,
  });

  for (const expiredPlayer of expired) {
    // The expiry query is a batch snapshot. Other expirations in this pass can
    // move a player or change their contract, so validate ownership and expiry
    // again immediately before mutating anything.
    const player = await prisma.player.findFirst({
      where: {
        id: expiredPlayer.id,
        teamId: { not: null },
        contractEnd: { lte: now },
        userControlled: false,
      },
      include: { country: { include: { continent: true } }, team: true },
    });
    if (!player || !player.teamId || !player.team) continue;

    await closeOpenCareerStints(prisma, player.id, now);

    await prisma.player.update({
      where: { id: player.id },
      data: {
        teamId: null,
        contractEnd: null,
        starter: false,
        transferListed: true,
        lastOfferAt: now,
      },
    });

    const teamBlocked = blockedRejoinByTeam.get(player.teamId) || new Set<number>();
    teamBlocked.add(player.id);
    blockedRejoinByTeam.set(player.teamId, teamBlocked);

    await prisma.transfer.create({
      data: {
        status: Constants.TransferStatus.EXPIRED,
        from: { connect: { id: player.teamId } },
        target: { connect: { id: player.id } },
        offers: {
          create: [
            {
              status: Constants.TransferStatus.EXPIRED,
              cost: 0,
              wages: player.wages || 0,
              contractYears: 0,
            },
          ],
        },
      },
    });

    const retired = await evaluateNpcRetirement({
      playerId: player.id,
      date: now,
      requireNoRecentOffers: false,
      previousStarter: player.starter,
    });
    if (retired) {
      if (player.starter) {
        await ensureNPCStarterFloorAndAwper(player.teamId, player.role);
      }
      await recalculateTeamCountryIdentity(player.teamId);
      continue;
    }

    await tryPlaceEliteNPCFreeAgent({
      player,
      date: now,
      previousTeamId: player.teamId,
    });

    if (player.starter) {
      await ensureNPCStarterFloorAndAwper(player.teamId, player.role);
    }

    await recalculateTeamCountryIdentity(player.teamId);
  }

  // Failed repairs are retryable. Sweep all NPC teams after the expiry batch so
  // a team can recover as soon as a compatible player becomes available.
  const npcTeams = await loadNpcRosterHealth(true);
  const unhealthyNpcTeams = npcTeams.filter(
    (team) => team.count !== Constants.Application.SQUAD_MIN_LENGTH || team.snipers !== 1,
  );
  const unresolvedNpcTeamIds: number[] = [];
  const repairMarket = unhealthyNpcTeams.length ? await loadNpcRosterMarket() : undefined;
  for (const team of unhealthyNpcTeams) {
    const repaired = await repairNpcTeamRoster(team.id, now, {
      maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
      market: repairMarket,
    });
    await recalculateTeamCountryIdentity(team.id);
    if (!repaired) unresolvedNpcTeamIds.push(team.id);
  }

  // A vacancy with no compatible domestic market supply should not wait for
  // the next six-times-per-season intake. Generate only the currently acute
  // role requests, then retry those teams once. The guard prevents this
  // recovery pass from re-entering itself through calendar side effects.
  if (unresolvedNpcTeamIds.length && !npcUrgentRegenInProgress) {
    npcUrgentRegenInProgress = true;
    try {
      await generateNpcRegenIntake(true, new Set(unresolvedNpcTeamIds));
    } finally {
      npcUrgentRegenInProgress = false;
    }
  }

  const horizon = addDays(
    now,
    Constants.PlayerContractSettings.EXTENSION_EVAL_DAYS_BEFORE_END ?? 30,
  );

  const expiring = await DatabaseClient.prisma.player.findMany({
    where: {
      teamId: { not: null },
      contractEnd: { gt: now, lte: horizon },
      userControlled: false,
    },
    include: {
      team: { include: { country: { include: { continent: true } } } },
    },
    take: 20,
  });

  if (!expiring.length) return Promise.resolve();

  for (const player of shuffle(expiring).slice(0, 5)) {
    if (!player.teamId || !player.team || player.transferListed || !player.starter) continue;

    const isNationalTeam = !isInternationalTeamCountry(player.team as any);
    const betterNationalTeams = isNationalTeam
      ? await DatabaseClient.prisma.team.count({
          where: {
            id: { not: player.team.id },
            countryId: player.team.countryId,
            elo: { gt: player.team.elo || 0 },
            tier: { gte: player.team.tier ?? 0 },
          },
        })
      : 0;
    const hasBetterNationalPath = betterNationalTeams > 0;

    const tierTeams = await DatabaseClient.prisma.team.findMany({
      where: { tier: player.team.tier, profile: null },
      select: { elo: true },
      take: 100,
    });
    const avgElo = tierTeams.length
      ? tierTeams.reduce((sum, t) => sum + (t.elo || 0), 0) / tierTeams.length
      : player.team.elo || 0;

    let teamOfferPbx = (player.team.elo || 0) >= avgElo ? 82 : 30;
    const daysLeft = differenceInDays(player.contractEnd!, now);
    if (daysLeft <= 14) teamOfferPbx += 10;
    if (isNationalTeam && !hasBetterNationalPath) teamOfferPbx += 18;

    if (!Chance.rollD2(Math.max(5, Math.min(95, Math.round(teamOfferPbx))))) {
      continue;
    }

    const peakTier = await getCareerPeakTier(player.id);
    let playerAcceptPbx = 65;
    if (typeof peakTier === 'number' && peakTier < player.team.tier) {
      playerAcceptPbx -= 20;
    }
    if (isNationalTeam && !hasBetterNationalPath) {
      playerAcceptPbx += 20;
    }

    if (!Chance.rollD2(Math.max(5, Math.min(95, Math.round(playerAcceptPbx))))) {
      await DatabaseClient.prisma.player.update({
        where: { id: player.id },
        data: { transferListed: true, lastOfferAt: now },
      });
      continue;
    }

    const years = getTierContractYears(player.team.tier);
    const baseDate = player.contractEnd && player.contractEnd > now ? player.contractEnd : now;
    await DatabaseClient.prisma.player.update({
      where: { id: player.id },
      data: { contractEnd: addYears(baseDate, years), transferListed: false },
    });
  }

  return Promise.resolve();
}

async function trySignNPCFreeAgent(params: { from: NpcTransferTeam; date: Date }) {
  const { from, date } = params;

  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

  // Vacancy repair has priority over upgrades. A healthy roster may still use
  // the probabilistic upgrade path below, but a short roster is repaired even
  // when the normal signing roll fails.
  const currentTeam = await loadNpcRosterTeam(from.id);
  if (currentTeam) {
    const currentStarters = (currentTeam.players || []).filter((player) => player.starter);
    if (
      currentStarters.length < Constants.Application.SQUAD_MIN_LENGTH ||
      countStarterSnipers(currentStarters as any) !== 1
    ) {
      return repairNpcTeamRoster(from.id, date, {
        maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
      });
    }
  }

  if (!Chance.rollD2(getNPCFreeAgentSignChance(from))) {
    return Promise.resolve(false);
  }

  // keep at least one awper/sniper in team and respect role upgrade logic
  const freeAgents = await DatabaseClient.prisma.player.findMany({
    where: {
      teamId: null,
      userControlled: false,
      retiredAt: null,
      ...NPC_TEAMLESS_CANDIDATE_ELIGIBILITY,
    },
    include: {
      country: {
        include: {
          continent: true,
        },
      },
    },
    orderBy: { id: 'asc' },
  });

  if (!freeAgents.length) {
    return Promise.resolve(false);
  }

  const advancedTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);
  const roleCandidates = freeAgents.filter((player) => {
    if (!isNpcTransferCompatible(from, player)) {
      return false;
    }

    if (from.parentTeamId && !isAcademyAgeMoveAllowed(player.age, from.players as any)) {
      return false;
    }

    if ((player.xp || 0) >= 80 && (from.tier ?? 0) < advancedTierIdx) {
      return false;
    }

    const role = normalizeRole(player.role);
    // A sniper may still be an upgrade when the team already has an AWP: the
    // atomic movement will replace that starter sniper. It only rejects a
    // second AWP when no valid victim is available.
    const sameRole = (from.players || []).filter(
      (p) => p.starter && normalizeRole(p.role) === role,
    );

    if (role === 'RIFLER' && !sameRole.length) {
      return false;
    }

    return (
      sameRole.length === 0 ||
      sameRole.some((victim) =>
        canReplaceStarterWithPlayer({
          team: from,
          incoming: player,
          victim,
        }),
      )
    );
  });

  if (!roleCandidates.length) {
    return Promise.resolve(false);
  }

  const candidates = selectNPCFreeAgentCandidatesByCountryPreference(from, roleCandidates);

  if (!candidates.length) {
    return Promise.resolve(false);
  }

  const sortedCandidates = [...candidates].sort((a, b) => {
    const cohesion = getTeamNationalityCohesion(from);
    const aScore =
      (a.xp || 0) +
      getNpcTransferCompatibilityScore(from, a) +
      (matchesTeamCountryPreference(from, a) ? 45 + Math.round(cohesion * 50) : 0) -
      getVeteranOfferPenalty(a) +
      (from.parentTeamId
        ? getAcademyRecruitmentAgeScore({
            age: a.age,
            isRegen: a.isRegen,
            currentRoster: from.players as any,
          })
        : 0);
    const bScore =
      (b.xp || 0) +
      getNpcTransferCompatibilityScore(from, b) +
      (matchesTeamCountryPreference(from, b) ? 45 + Math.round(cohesion * 50) : 0) -
      getVeteranOfferPenalty(b) +
      (from.parentTeamId
        ? getAcademyRecruitmentAgeScore({
            age: b.age,
            isRegen: b.isRegen,
            currentRoster: from.players as any,
          })
        : 0);
    return bScore - aScore;
  });
  const target = sample(
    sortedCandidates.slice(0, Math.max(1, Math.min(12, sortedCandidates.length))),
  );
  if (!target) return Promise.resolve(false);

  const victim = await selectBenchVictim({
    teamPlayers: from.players as any,
    teamId: from.id,
    profile,
    now: date,
    incomingPlayerId: target.id,
    incomingRole: normalizeRole(target.role),
    incomingXp: target.xp || 0,
    incomingAge: target.age,
    incomingCountryId: target.countryId,
    incomingCountry: target.country,
  });

  if (!victim) {
    return Promise.resolve(false);
  }

  const moved = await moveNpcPlayerAtomic({
    playerId: target.id,
    expectedTeamId: null,
    targetTeam: from,
    date,
    victimId: victim.id,
    expectedRole: target.role,
  });
  if (!moved) return false;
  await scheduleNpcRetirementCheck(victim.id, date);
  const years = getTierContractYears(from.tier);

  await recalculateTeamCountryIdentity(from.id);

  Engine.Runtime.Instance.log.info(
    '%s signed free agent %s (years=%d)',
    from.name,
    target.name,
    years,
  );

  return Promise.resolve(true);
}

async function tryPlaceEliteNPCFreeAgent(params: {
  player: {
    id: number;
    name: string;
    xp?: number | null;
    age?: number | null;
    role?: string | null;
    wages?: number | null;
    countryId?: number | null;
    country?: { continent?: { code?: string | null; federationId?: number | null } | null } | null;
  };
  date: Date;
  previousTeamId?: number | null;
}) {
  const { player, date, previousTeamId } = params;

  if ((player.xp || 0) < 80) return Promise.resolve(false);

  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  const advancedTierIdx = Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);

  const topTeams = await DatabaseClient.prisma.team.findMany({
    where: {
      id: previousTeamId ? { not: previousTeamId } : undefined,
      tier: { gte: advancedTierIdx },
      OR: [{ profile: null }, ...(profile?.teamId ? [{ id: profile.teamId }] : [])],
    },
    orderBy: { elo: 'desc' },
    take: 20,
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });

  if (!topTeams.length) return Promise.resolve(false);

  const scoredTeams: Array<{ team: NpcTransferTeam; score: number }> = [];
  for (const team of topTeams) {
    if (!isNpcTransferCompatible(team, player)) {
      continue;
    }

    const victim = await selectBenchVictim({
      teamPlayers: team.players as any,
      teamId: team.id,
      profile,
      now: date,
      incomingPlayerId: player.id,
      incomingRole: normalizeRole(player.role),
      incomingXp: player.xp || 0,
      incomingAge: player.age,
      incomingCountryId: player.countryId,
      incomingCountry: player.country,
    });

    if (!victim) continue;

    let score = (team.elo || 0) / 10 + getNpcTransferCompatibilityScore(team, player);

    score -= getVeteranOfferPenalty(player);
    scoredTeams.push({ team, score });
  }

  scoredTeams.sort((a, b) => b.score - a.score);
  const topSlice = scoredTeams.slice(0, Math.max(1, Math.min(5, scoredTeams.length)));
  const targetTeam = sample(topSlice.map((entry) => entry.team));
  if (!targetTeam) return Promise.resolve(false);

  const victim = await selectBenchVictim({
    teamPlayers: targetTeam.players as any,
    teamId: targetTeam.id,
    profile,
    now: date,
    incomingPlayerId: player.id,
    incomingRole: normalizeRole(player.role),
    incomingXp: player.xp || 0,
    incomingAge: player.age,
    incomingCountryId: player.countryId,
    incomingCountry: player.country,
  });

  if (!victim || victim.userControlled) return Promise.resolve(false);

  const moved = await moveNpcPlayerAtomic({
    playerId: player.id,
    expectedTeamId: null,
    targetTeam,
    date,
    victimId: victim.id,
    expectedRole: player.role,
  });
  if (!moved) return Promise.resolve(false);
  await scheduleNpcRetirementCheck(victim.id, date);

  const years = getTierContractYears(targetTeam.tier);

  await recalculateTeamCountryIdentity(targetTeam.id);

  Engine.Runtime.Instance.log.info(
    'Elite free agent placed: %s -> %s (xp=%d, years=%d)',
    player.name,
    targetTeam.name,
    player.xp || 0,
    years,
  );

  return Promise.resolve(true);
}

async function processNPCAcademyPromotions(now: Date) {
  const seasonStart = startOfDay(new Date(Constants.NewSaveSeasonStartDate));
  const seasonDay = differenceInDays(startOfDay(now), seasonStart);
  if (((seasonDay % 7) + 7) % 7 !== 0) return;

  const prisma = DatabaseClient.prisma;
  const profile = await prisma.profile.findFirst({ select: { teamId: true, playerId: true } });
  const academies = await prisma.team.findMany({
    where: { parentTeamId: { not: null }, profile: null },
    include: NPC_TRANSFER_TEAM_INCLUDE,
    orderBy: { id: 'asc' },
  });

  for (const academySnapshot of academies) {
    let academy = academySnapshot;
    if (!academy.parentTeamId || academy.parentTeamId === profile?.teamId) continue;
    const veteranStarters = (academy.players || [])
      .filter((player) => player.starter && Number(player.age ?? 0) > 25)
      .sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0) || b.id - a.id);
    const excessVeterans = veteranStarters.slice(1);
    if (excessVeterans.length) {
      for (const veteran of excessVeterans) {
        await prisma.player.update({
          where: { id: veteran.id },
          data: { starter: false, transferListed: true, lastOfferAt: now },
        });
        await closeOpenCareerStints(prisma, veteran.id, now);
        await startCareerStint(prisma, {
          playerId: veteran.id,
          teamId: academy.id,
          tier: academy.tier,
          starter: false,
          startedAt: now,
        });
      }
      await repairNpcTeamRoster(academy.id, now, {
        blockedPlayerIds: new Set(excessVeterans.map((player) => player.id)),
        maxMoves: excessVeterans.length,
      });
      const refreshedAcademy = await loadNpcRosterTeam(academy.id);
      if (!refreshedAcademy) continue;
      academy = refreshedAcademy;
    }
    const parent = await loadNpcRosterTeam(academy.parentTeamId);
    if (!parent || parent.id === profile?.teamId) continue;

    const promotionStints = await prisma.careerStint.findMany({
      where: {
        teamId: parent.id,
        startedAt: { gte: subDays(now, 365) },
        player: {
          transfers: {
            some: {
              teamIdFrom: parent.id,
              offers: { some: { offerType: 'ACADEMY_PROMOTION' } },
            },
          },
        },
      },
      select: { playerId: true, startedAt: true },
      orderBy: { startedAt: 'desc' },
    });
    const uniquePromotionStints = promotionStints.filter(
      (stint, index, all) => all.findIndex((item) => item.playerId === stint.playerId) === index,
    );
    if (
      uniquePromotionStints.length >= ACADEMY_PROMOTION_MAX_PER_YEAR ||
      (uniquePromotionStints[0] &&
        differenceInDays(now, uniquePromotionStints[0].startedAt) < ACADEMY_PROMOTION_COOLDOWN_DAYS)
    ) {
      continue;
    }

    const academyPlayers = (academy.players || []).filter(
      (player) =>
        player.starter &&
        !player.userControlled &&
        player.id !== profile?.playerId &&
        Number(player.age ?? 99) <= 25,
    );
    const incumbents = (parent.players || []).filter(
      (player) => player.starter && !player.userControlled && player.id !== profile?.playerId,
    );
    if (!academyPlayers.length || !incumbents.length) continue;

    const establishedAcademyStints = await prisma.careerStint.findMany({
      where: {
        playerId: { in: academyPlayers.map((player) => player.id) },
        teamId: academy.id,
        endedAt: null,
        isTrial: false,
        startedAt: { lte: subDays(now, ACADEMY_PROMOTION_MIN_STINT_DAYS) },
      },
      select: { playerId: true },
    });
    const establishedAcademyPlayerIds = new Set(
      establishedAcademyStints.map((stint) => stint.playerId),
    );
    const promotionCandidates = academyPlayers.filter((player) =>
      establishedAcademyPlayerIds.has(player.id),
    );
    if (!promotionCandidates.length) continue;

    const [academyRatings, parentRatings] = await Promise.all([
      getRecentOfficialRecruitmentRatings(
        promotionCandidates.map((player) => player.id),
        academy.id,
      ),
      getRecentOfficialRecruitmentRatings(
        incumbents.map((player) => player.id),
        parent.id,
      ),
    ]);
    const comparisons = promotionCandidates.flatMap((candidate) =>
      incumbents.map((incumbent) => {
        const candidateRating = academyRatings.get(candidate.id);
        const incumbentRating = parentRatings.get(incumbent.id);
        const academySnapshot = {
          id: candidate.id,
          age: candidate.age,
          role: candidate.role,
          rating: candidateRating?.rating ?? null,
          maps: candidateRating?.maps ?? 0,
        };
        const incumbentSnapshot = {
          id: incumbent.id,
          age: incumbent.age,
          role: incumbent.role,
          rating: incumbentRating?.rating ?? null,
          maps: incumbentRating?.maps ?? 0,
        };
        return {
          candidate,
          incumbent,
          academySnapshot,
          incumbentSnapshot,
          score: getAcademyPromotionScore({
            academy: academySnapshot,
            incumbent: incumbentSnapshot,
            academyTier: academy.tier,
            parentTier: parent.tier,
          }),
        };
      }),
    );

    const choice = comparisons
      .filter((comparison) =>
        shouldPromoteAcademyPlayer({
          academy: comparison.academySnapshot,
          incumbent: comparison.incumbentSnapshot,
          academyTier: academy.tier,
          parentTier: parent.tier,
        }),
      )
      .filter((comparison) => isNpcTransferCompatible(parent, comparison.candidate))
      .sort((a, b) => b.score - a.score || a.candidate.id - b.candidate.id)[0];
    if (!choice) continue;

    const moved = await moveNpcPlayerAtomic({
      playerId: choice.candidate.id,
      expectedTeamId: academy.id,
      targetTeam: parent,
      date: now,
      victimId: choice.incumbent.id,
      expectedRole: choice.candidate.role,
      allowPlannedDonorShortage: true,
      offerType: 'ACADEMY_PROMOTION',
    });
    if (!moved) continue;

    await repairNpcTeamRoster(academy.id, now, {
      preferredRole: choice.candidate.role,
      excludedPlayerId: choice.candidate.id,
      maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
    });
    await scheduleNpcRetirementCheck(choice.incumbent.id, now);
    await recalculateTeamCountryIdentity(parent.id);
    await recalculateTeamCountryIdentity(academy.id);

    Engine.Runtime.Instance.log.info(
      'Academy promotion: %s promoted %s from %s over %s (score=%.3f)',
      parent.name,
      choice.candidate.name,
      academy.name,
      choice.incumbent.name,
      choice.score,
    );
  }
}

async function getUserAcademyStintPerformance(params: {
  playerId: number;
  teamId: number;
  since: Date;
}) {
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ kills: bigint; assists: bigint; deaths: bigint }>
  >(Prisma.sql`
    SELECT s."kills", s."assists", s."deaths"
    FROM "MatchPlayerGameStat" s
    INNER JOIN "Match" m ON m."id" = s."matchId"
    WHERE s."playerId" = ${params.playerId}
      AND m."date" >= ${params.since}
      AND m."status" = ${Constants.MatchStatus.COMPLETED}
      AND m."competitionId" IS NOT NULL
      AND (m."matchType" IS NULL OR m."matchType" <> 'FACEIT_PUG')
      AND EXISTS (
        SELECT 1 FROM "MatchToTeam" mt
        WHERE mt."matchId" = m."id" AND mt."teamId" = ${params.teamId}
      )
  `);
  const ratings = rows.map((row) =>
    Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists)),
  );
  const matchRows = await DatabaseClient.prisma.matchToTeam.findMany({
    where: {
      teamId: params.teamId,
      match: {
        date: { gte: params.since },
        status: Constants.MatchStatus.COMPLETED,
        competitionId: { not: null },
        matchType: { not: 'FACEIT_PUG' },
        players: { some: { id: params.playerId } },
      },
    },
    select: { result: true },
  });
  const points = matchRows.reduce(
    (sum, row) =>
      sum +
      (row.result === Constants.MatchResult.WIN
        ? 1
        : row.result === Constants.MatchResult.DRAW
          ? 0.5
          : 0),
    0,
  );
  return {
    maps: ratings.length,
    rating: ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : 0,
    matches: matchRows.length,
    winRate: matchRows.length ? points / matchRows.length : 0,
  };
}

type UserAcademyParent = Prisma.TeamGetPayload<{ include: { players: true } }>;

/** Creates the senior contract offer shared by the clause and merit routes. */
async function sendUserAcademyPromotionOffer(params: {
  player: Player;
  academyId: number;
  parent: UserAcademyParent;
  contractMonths: number;
  reason: string;
  clauseActivated: boolean;
  now: Date;
}) {
  const prisma = DatabaseClient.prisma;
  const { player, academyId, parent, contractMonths, reason, clauseActivated, now } = params;
  const parentRatings = await getRecentOfficialRecruitmentRatings(
    parent.players.filter((item) => item.starter).map((item) => item.id),
    parent.id,
  );
  const incumbent = parent.players
    .filter((item) => item.starter && academyRolesMatch(player.role, item.role))
    .sort(
      (a, b) => (parentRatings.get(a.id)?.rating ?? 9) - (parentRatings.get(b.id)?.rating ?? 9),
    )[0];
  const expiresAt = addDays(now, 7);
  const transfer = await prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.PLAYER_PENDING,
      from: { connect: { id: parent.id } },
      to: { connect: { id: academyId } },
      target: { connect: { id: player.id } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.PLAYER_PENDING,
            wages: player.wages ?? 0,
            cost: 0,
            contractYears: null,
            contractMonths,
            expiresAt,
            offerType: 'ACADEMY_PROMOTION_USER',
            academyPromotionPlayerId: incumbent?.id ?? player.academyPromotionPlayerId,
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });
  const managementBoard = await prisma.persona.upsert({
    where: { name: `${parent.name} Management Board` },
    update: { role: 'Management Board', teamId: parent.id },
    create: {
      name: `${parent.name} Management Board`,
      role: 'Management Board',
      teamId: parent.id,
    },
  });
  await sendEmail(
    `${parent.name} senior-team promotion offer`,
    `Hello, **${player.name}**.\n\n${reason}\n\nWe are offering you a ${contractMonths}-month permanent contract with **${parent.name}**.\n\n<button className="contract-information-button" data-contract-information="true" data-transfer-id="${transfer.id}" data-team-id="${parent.id}" data-team-name="${parent.name}" data-team-blazon="${parent.blazon ?? ''}" data-coach-name="Management Board" data-contract-months="${contractMonths}" data-player-role="${player.role ?? 'RIFLER'}" data-trial-response-tier="3" data-offer-source="LEAGUE"${clauseActivated ? ' data-academy-promotion-clause="ACTIVATED"' : ''} data-academy-parent-name="${parent.name}" data-expires-at="${expiresAt.toISOString()}">Review Senior Contract</button>`,
    managementBoard,
    now,
    true,
  );
  await scheduleOfferPauseAndExpiry(transfer.id, expiresAt);
  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
}

/**
 * Clause-free promotion: strong recent form, discounted for the academy's
 * weaker opposition, is enough. The academy coach announces it today and the
 * senior contract follows tomorrow.
 */
async function announceUserAcademyMeritPromotion(params: {
  profile: { trialTeamId: number | null };
  player: Player;
  academy: { id: number; tier: number | null };
  parent: UserAcademyParent;
  stint: { startedAt: Date };
  now: Date;
}) {
  const prisma = DatabaseClient.prisma;
  const { profile, player, academy, parent, stint, now } = params;
  if (!player.starter || profile.trialTeamId != null) return;
  if (differenceInDays(now, stint.startedAt) < ACADEMY_MERIT_MIN_STINT_DAYS) return;
  // Never promise a contract that the academy deal would not survive to see.
  if (player.contractEnd && differenceInCalendarDays(player.contractEnd, now) <= 1) return;

  // A declined or expired promotion must not be offered again right away.
  // Offers last seven days, so their in-game start is derived from the expiry.
  const recentOffer = await prisma.transfer.findFirst({
    where: {
      playerId: player.id,
      teamIdFrom: parent.id,
      offers: {
        some: {
          offerType: 'ACADEMY_PROMOTION_USER',
          expiresAt: { gt: addDays(now, 7 - ACADEMY_MERIT_COOLDOWN_DAYS) },
        },
      },
    },
    select: { id: true },
  });
  if (recentOffer) return;

  const performance = await getUserAcademyStintPerformance({
    playerId: player.id,
    teamId: academy.id,
    since: stint.startedAt,
  });
  if (performance.maps < ACADEMY_PROMOTION_MIN_MAPS) return;

  const incumbents = parent.players.filter((item) => item.starter && !item.userControlled);
  const [userRatings, parentRatings] = await Promise.all([
    getRecentOfficialRecruitmentRatings([player.id], academy.id),
    getRecentOfficialRecruitmentRatings(
      incumbents.map((item) => item.id),
      parent.id,
    ),
  ]);
  const form = userRatings.get(player.id);
  const promotion = getAcademyMeritPromotion({
    academy: {
      id: player.id,
      age: player.age,
      role: player.role,
      rating: form?.rating ?? null,
      maps: form?.maps ?? 0,
      winRate: performance.winRate,
    },
    incumbents: incumbents.map((item) => ({
      id: item.id,
      age: item.age,
      role: item.role,
      rating: parentRatings.get(item.id)?.rating ?? null,
      maps: parentRatings.get(item.id)?.maps ?? 0,
    })),
    academyTier: academy.tier,
    parentTier: parent.tier,
  });
  if (!promotion) return;

  const personas = await prisma.persona.findMany({ where: { teamId: academy.id } });
  const academyCoach =
    personas.find(
      (item) =>
        item.role === Constants.PersonaRole.MANAGER ||
        item.role === Constants.PersonaRole.ASSISTANT,
    ) ?? personas[0];

  await prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.ACADEMY_PROMOTION_CONTRACT,
      date: addDays(now, 1).toISOString(),
      payload: JSON.stringify({
        playerId: player.id,
        academyId: academy.id,
        parentId: parent.id,
      }),
    },
  });
  if (academyCoach) {
    await sendEmail(
      `The main team wants you at ${parent.name}`,
      getAcademyMeritCoachMessage({
        playerName: player.name,
        parentName: parent.name,
        hasGuarantee: player.academyPromotionClause === AcademyPromotionClause.GUARANTEE,
      }),
      academyCoach,
      now,
      true,
    );
  }
  Engine.Runtime.Instance.log.info(
    'Academy merit promotion: %s earned a contract from %s (score=%.3f)',
    player.name,
    parent.name,
    promotion.score,
  );
}

/** Delivers the senior contract the academy coach announced the day before. */
export async function onAcademyPromotionContract(entry: Calendar) {
  const { playerId, academyId, parentId } = JSON.parse(entry.payload ?? '{}') as {
    playerId?: number;
    academyId?: number;
    parentId?: number;
  };
  if (!playerId || !academyId || !parentId) return;

  const prisma = DatabaseClient.prisma;
  const [profile, player, parent, pending] = await Promise.all([
    prisma.profile.findFirst(),
    prisma.player.findUnique({ where: { id: playerId } }),
    prisma.team.findUnique({ where: { id: parentId }, include: { players: true } }),
    prisma.transfer.findFirst({
      where: {
        playerId,
        teamIdFrom: parentId,
        status: Constants.TransferStatus.PLAYER_PENDING,
      },
      select: { id: true },
    }),
  ]);
  // The user may have signed elsewhere since the announcement.
  if (!profile || !player || !parent || pending) return;
  if (profile.playerId !== playerId || profile.teamId !== academyId) return;

  await sendUserAcademyPromotionOffer({
    player,
    academyId,
    parent,
    contractMonths: rollDirectContractMonths(
      getTeamTierSlug(parent.tier) ?? TierSlug.LEAGUE_OPEN,
      3,
    ),
    reason: getAcademyMeritOfferReason(
      player.academyPromotionClause === AcademyPromotionClause.GUARANTEE,
    ),
    clauseActivated: false,
    now: profile.date,
  });
}

async function processUserAcademyPromotion(now: Date) {
  const prisma = DatabaseClient.prisma;
  const profile = await prisma.profile.findFirst({
    include: {
      player: true,
      team: { include: { parentTeam: true } },
    },
  });
  const player = profile?.player;
  const academy = profile?.team;
  // Profile eager loading supplies parentTeam without its roster, so load the
  // parent directly before promotion logic filters its players.
  const parent = academy?.parentTeamId
    ? await prisma.team.findUnique({
        where: { id: academy.parentTeamId },
        include: { players: true },
      })
    : null;
  if (!profile || !player || !academy?.parentTeamId || !parent) return;

  // The coach has already announced a contract, which arrives tomorrow. This
  // also covers the same day being replayed after the message paused the run.
  const announced = await prisma.calendar.findFirst({
    where: {
      type: Constants.CalendarEntry.ACADEMY_PROMOTION_CONTRACT,
      completed: false,
      date: { gte: startOfDay(now).toISOString() },
    },
    select: { id: true },
  });
  if (announced) return;

  const pending = await prisma.transfer.findFirst({
    where: {
      playerId: player.id,
      from: { id: parent.id },
      status: Constants.TransferStatus.PLAYER_PENDING,
    },
    select: { id: true },
  });
  if (pending) return;

  const stint = await prisma.careerStint.findFirst({
    where: { playerId: player.id, teamId: academy.id, endedAt: null, isTrial: false },
    orderBy: { startedAt: 'desc' },
  });
  if (!stint) return;

  const performance = await getUserAcademyStintPerformance({
    playerId: player.id,
    teamId: academy.id,
    since: stint.startedAt,
  });
  const priorityClause = player.academyPromotionClause === AcademyPromotionClause.PRIORITY;
  let clauseTriggered =
    player.academyPromotionClause === AcademyPromotionClause.GUARANTEE &&
    differenceInDays(now, stint.startedAt) >= ACADEMY_PROMOTION_MIN_STINT_DAYS &&
    performance.maps >= ACADEMY_PROMOTION_MIN_MAPS &&
    isAcademyGuaranteeMet({
      role: player.role,
      rating: performance.rating,
      winRate: performance.winRate,
      target: player.academyPromotionTarget,
    });

  if (priorityClause) {
    const todayStart = startOfDay(now);
    const departures = await prisma.transfer.findMany({
      where: {
        teamIdTo: parent.id,
        status: {
          in: [Constants.TransferStatus.TEAM_ACCEPTED, Constants.TransferStatus.PLAYER_ACCEPTED],
        },
        offers: { some: { createdAt: { gte: todayStart } } },
      },
      include: { target: true },
    });
    const matchingDeparture = departures.some((transfer) =>
      academyRolesMatch(player.role, transfer.target.role),
    );
    const parentStarters = parent.players.filter((item) => item.starter);
    const roleVacancy = isSniperRole(player.role)
      ? !parentStarters.some((item) => isSniperRole(item.role))
      : parentStarters.length < Constants.Application.SQUAD_MIN_LENGTH;
    clauseTriggered = matchingDeparture || roleVacancy;
  }
  if (!clauseTriggered) {
    await announceUserAcademyMeritPromotion({ profile, player, academy, parent, stint, now });
    return;
  }

  const contractMonths = priorityClause
    ? 3
    : rollDirectContractMonths(getTeamTierSlug(parent.tier) ?? TierSlug.LEAGUE_OPEN, 3);
  const reason = priorityClause
    ? 'A matching place has opened in our senior lineup, activating your promotion-priority clause.'
    : `You completed your academy target with ${normalizeRole(player.role) === 'IGL' ? `${Math.round(performance.winRate * 100)}% wins` : `a ${performance.rating.toFixed(2)} rating`}, activating your promotion guarantee.`;
  await sendUserAcademyPromotionOffer({
    player,
    academyId: academy.id,
    parent,
    contractMonths,
    reason,
    clauseActivated: true,
    now,
  });
}

export async function sendNPCTransferOffer(
  measure: <T>(phase: string, callback: () => Promise<T>) => Promise<T> = (_phase, callback) =>
    callback(),
) {
  const transferProfile = await DatabaseClient.prisma.profile.findFirst({
    select: { date: true, teamId: true },
  });
  const now = transferProfile?.date ?? new Date();
  await measure('npc-contracts-and-roster-repair', () =>
    transferProfile ? processNPCContractExtensions(now) : Promise.resolve(),
  );
  await measure('user-academy-promotion', async () => {
    await processUserAcademyPromotion(now);
  });
  await measure('npc-academy-promotions', async () => {
    await processNPCAcademyPromotions(now);
  });
  await measure('npc-stale-bench-market', async () => {
    await processLongBenchedNpcMarket(now);
  });
  await measure('npc-retirement-scheduling', () =>
    transferProfile ? scheduleExistingNpcFreeAgentRetirementChecks(now) : Promise.resolve(),
  );

  if (!Chance.rollD2(Constants.TransferSettings.PBX_NPC_CONSIDER)) {
    return Promise.resolve();
  }

  const tierSlug = Chance.pluck(Constants.Prestige, Constants.TransferSettings.PBX_NPC_TIER);
  const tierIdx = Constants.Prestige.findIndex((p) => p === tierSlug);

  const buyers = await DatabaseClient.prisma.team.findMany({
    where: {
      tier: tierIdx,
      OR: [{ profile: null }, ...(transferProfile?.teamId ? [{ id: transferProfile.teamId }] : [])],
    },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });

  if (!buyers.length) return Promise.resolve();

  const from = sampleNPCBuyer(buyers);
  if (!from) return Promise.resolve();

  if (await trySignNPCFreeAgent({ from, date: now })) {
    return Promise.resolve();
  }

  const sellersPool = await DatabaseClient.prisma.team.findMany({
    where: {
      id: { not: from.id },
      tier: { lte: from.tier },
      OR: [{ profile: null }, ...(transferProfile?.teamId ? [{ id: transferProfile.teamId }] : [])],
    },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });

  const sellers = sellersPool.filter(
    (team) => team.players.length >= Constants.Application.SQUAD_MIN_LENGTH,
  );

  if (!sellers.length) return Promise.resolve();

  const rankedSellers = sellers
    .map((team) => {
      const topXp = Math.max(...(team.players || []).map((p) => p.xp || 0), 0);
      let score = 0;

      if (matchesTeamCountryPreference(from, team)) {
        score += 50 + Math.round(getTeamNationalityCohesion(from) * 35);
      }

      if (team.tier === from.tier) {
        score +=
          from.tier >= Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED)
            ? 35
            : 15;
      }

      // lower-division same-country high-XP talent bias
      if (team.tier < from.tier) {
        const tierGap = (from.tier || 0) - (team.tier || 0);
        score += tierGap === 1 ? 34 : 12;
        score += Math.round(topXp / 500);
        const promotionCandidateBoost = Math.max(
          ...(team.players || []).map((player) =>
            getLowerLeagueTransferBoost({
              from,
              player,
              sourceTier: team.tier,
            }),
          ),
          0,
        );
        score += promotionCandidateBoost;
      }

      // keep top-tier market healthy by preferring near-tier sellers
      const tierGap = Math.abs((from.tier || 0) - (team.tier || 0));
      score -= tierGap * 12;

      return { team, score };
    })
    .sort((a, b) => b.score - a.score);

  const topSlice = rankedSellers.slice(0, Math.max(1, Math.min(8, rankedSellers.length)));
  const to = sample(topSlice.map((x) => x.team));
  if (!to) return Promise.resolve();

  const created = await sendTransferOffer(from, to);
  if (created) return Promise.resolve(created);

  // fallback: if ranked pick failed (often due XP fit), try same-tier sellers
  const sameTierSellers = sellers.filter((team) => team.tier === from.tier && team.id !== to.id);
  if (!sameTierSellers.length) return Promise.resolve();

  const fallbackTo = sample(sameTierSellers);
  if (!fallbackTo) return Promise.resolve();

  return sendTransferOffer(from, fallbackTo);
}

export async function sendTransferOffer(
  from: NpcTransferTeam,
  to: NpcTransferTeam,
  options: NpcTransferOfferOptions = {},
) {
  if (!from || !to || from.id === to.id) {
    return Promise.resolve();
  }

  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  if (to.players.length < Constants.Application.SQUAD_MIN_LENGTH) return Promise.resolve();

  const preCandidates = (to.players || [])
    .filter((player) => player.id !== profile.playerId)
    .filter((player) => options.targetPlayerId == null || player.id === options.targetPlayerId)
    .filter((player) => isNpcTransferCompatible(from, player))
    .filter(
      (player) => !from.parentTeamId || isAcademyAgeMoveAllowed(player.age, from.players as any),
    )
    .filter((player) => {
      const role = normalizeRole(player.role);

      // selling team must keep at least one sniper after sale
      if (role === 'SNIPER') {
        return true;
      }

      return true;
    })
    .filter((player) => {
      const role = normalizeRole(player.role);
      const sameRoleFrom = (from.players || []).filter((p) => normalizeRole(p.role) === role);

      // rifler always replaces rifler
      if (role === 'RIFLER' && !sameRoleFrom.length) {
        return false;
      }

      return (
        sameRoleFrom.length === 0 ||
        sameRoleFrom.some((victim) =>
          canReplaceStarterWithPlayer({
            team: from,
            incoming: player,
            victim,
          }),
        )
      );
    });

  // A player can be reached by the normal and stale-bench lanes on the same
  // day. Keep a single live negotiation instead of creating duplicate bids.
  const pendingTargets = preCandidates.length
    ? await DatabaseClient.prisma.transfer.findMany({
        where: {
          playerId: { in: preCandidates.map((player) => player.id) },
          status: Constants.TransferStatus.TEAM_PENDING,
        },
        select: { playerId: true },
      })
    : [];
  const pendingPlayerIds = new Set(pendingTargets.map((transfer) => transfer.playerId));

  const candidates: typeof preCandidates = [];
  for (const player of preCandidates.filter((candidate) => !pendingPlayerIds.has(candidate.id))) {
    // destination must keep at least 5 players and at least one sniper after benching/replacement
    const role = normalizeRole(player.role);
    const victim = await selectBenchVictim({
      teamPlayers: from.players as any,
      teamId: from.id,
      profile,
      now: profile.date,
      incomingPlayerId: player.id,
      incomingRole: role,
      incomingXp: player.xp || 0,
      incomingAge: player.age,
      incomingCountryId: player.countryId,
      incomingCountry: player.country,
    });

    if (!victim) {
      continue;
    }

    if (!ensureTeamFloorAndSniper({ players: from.players as any })) {
      continue;
    }

    candidates.push(player);
  }

  if (!candidates.length) return Promise.resolve();

  const scored = await Promise.all(
    candidates.map(async (player) => {
      let score = player.transferListed ? 85 : 0;
      score += getExpiryBoost(player.contractEnd as any, profile.date);

      const listedDays = getListedDays(player as any, profile.date);
      if (player.transferListed) {
        score += 20;
      }
      if (listedDays >= 90) {
        score += 25;
      }

      const peakTier = await getCareerPeakTier(player.id);
      if (typeof peakTier === 'number' && peakTier < from.tier) {
        score += 20;
      }

      score += getLowerLeagueTransferBoost({
        from,
        player,
        sourceTier: to.tier,
      });

      const compatibilityScore = getNpcTransferCompatibilityScore(from, player);
      if (!Number.isFinite(compatibilityScore)) {
        score = Number.NEGATIVE_INFINITY;
      } else {
        score += compatibilityScore;
      }

      if (matchesTeamCountryPreference(from, player)) {
        score +=
          Constants.TransferSettings.PBX_NPC_SAME_COUNTRY_BOOST +
          Math.round(getTeamNationalityCohesion(from) * 45);

        // allow picking strong same-country players from lower divisions
        if (to.tier < from.tier && (player.xp || 0) >= 70) {
          score += 30;
        }
      }

      score -= getVeteranOfferPenalty(player);

      if (from.parentTeamId) {
        score += getAcademyRecruitmentAgeScore({
          age: player.age,
          isRegen: player.isRegen,
          currentRoster: from.players as any,
        });
      }

      if ((to.elo || 0) > (from.elo || 0)) {
        score -= Constants.TransferSettings.PBX_NPC_SELLING_TEAM_PERFORMANCE_DAMPENER;
      }

      return { player, score };
    }),
  );

  scored.sort((a, b) => b.score - a.score || (b.player.xp || 0) - (a.player.xp || 0));

  const preferredCandidates = selectNPCTargetCandidatesByCountryPreference(
    from,
    scored.map(({ player }) => player),
  );
  if (!preferredCandidates.length) return Promise.resolve();

  const target = scored.find((entry) =>
    preferredCandidates.some((player) => player.id === entry.player.id),
  )?.player;
  if (!target) return Promise.resolve();

  const sellerPlayersAfterSale = (to.players || []).filter((player) => player.id !== target.id);
  if (!ensureTeamFloorAndSniper({ players: sellerPlayersAfterSale as any })) {
    // Use the same one-hop, role-aware plan that the acceptance path commits.
    // This keeps offer creation from promising a transfer that can only be
    // completed by recursively starving another team.
    const backfillPlan = await findNpcSellerBackfillAfterSale({
      team: to,
      date: profile.date,
      soldPlayerId: target.id,
      soldRole: target.role || '',
    });
    if (!backfillPlan) return Promise.resolve();
  }

  const fromFed = from.competitionFederationId ?? null;
  const toFed = to.competitionFederationId ?? null;
  const sameFed = fromFed && toFed ? fromFed === toFed : true;

  const peakTier = await getCareerPeakTier(target.id);
  const topProfile =
    typeof peakTier === 'number' &&
    peakTier >= Constants.Prestige.findIndex((p) => p === TierSlug.LEAGUE_ADVANCED);
  if (
    !sameFed &&
    !(topProfile && Chance.rollD2(Constants.TransferSettings.PBX_NPC_CROSS_FED_TOP))
  ) {
    return Promise.resolve();
  }

  const offerPercent = (random(95, 115) / 100) * (options.costMultiplier ?? 1);
  const cost = Math.max(0, Math.round((target.cost || 0) * offerPercent));
  const wages = Math.max(0, Math.round(((target.wages || 0) * random(95, 120)) / 100));
  const contractYears = getTierContractYears(from.tier);

  const transfer = await DatabaseClient.prisma.transfer.create({
    data: {
      status: Constants.TransferStatus.TEAM_PENDING,
      from: { connect: { id: from.id } },
      to: { connect: { id: to.id } },
      target: { connect: { id: target.id } },
      offers: {
        create: [
          {
            status: Constants.TransferStatus.TEAM_PENDING,
            cost,
            wages,
            contractYears,
            offerType: options.offerType ?? 'PERMANENT',
          },
        ],
      },
    },
    include: Eagers.transfer.include,
  });

  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.TRANSFER_PARSE,
      date: addDays(
        profile.date,
        random(
          Constants.TransferSettings.RESPONSE_MIN_DAYS,
          Constants.TransferSettings.RESPONSE_MAX_DAYS,
        ),
      ).toISOString(),
      payload: String(transfer.id),
    },
  });

  Engine.Runtime.Instance.log.info(
    '%s sent npc offer to %s for %s (years=%d)',
    from.name,
    to.name,
    target.name,
    contractYears,
  );

  return Promise.resolve(transfer);
}

async function findNpcSellerBackfillAfterSale(params: {
  team: NpcTransferTeam;
  date: Date;
  soldPlayerId: number;
  soldRole: string;
}) {
  const { team, date, soldPlayerId, soldRole } = params;
  const activePlayers = (team.players || []).filter((player) => player.id !== soldPlayerId);
  if (ensureTeamFloorAndSniper({ players: activePlayers as any })) {
    return { candidate: null, victimId: null };
  }

  const needsSniper = countStarterSnipers(activePlayers as any) === 0;
  const preferredRole = normalizeRole(soldRole);
  const desiredRole = needsSniper
    ? 'SNIPER'
    : preferredRole && !isSniperRole(preferredRole)
      ? preferredRole
      : 'RIFLER';
  const blockedPlayerIds = new Set<number>([soldPlayerId]);
  let candidate = await findNpcRosterCandidate({
    team,
    date,
    desiredRole,
    blockedPlayerIds,
    excludedPlayerIds: new Set([soldPlayerId]),
  });
  if (!candidate && needsSniper) {
    candidate = await findNpcRosterCandidate({
      team,
      date,
      desiredRole: 'RIFLER',
      blockedPlayerIds,
      excludedPlayerIds: new Set([soldPlayerId]),
    });
  }
  if (!candidate) return null;

  let victimId: number | null = null;
  if (isSniperRole(candidate.player.role) && activePlayers.filter((p) => p.starter).length >= 5) {
    victimId =
      activePlayers
        .filter((player) => player.starter && !isSniperRole(player.role) && !player.userControlled)
        .sort((a, b) => (a.xp || 0) - (b.xp || 0) || a.id - b.id)[0]?.id ?? null;
    if (victimId == null) return null;
  }

  const activeStarters = activePlayers.filter((player) => player.starter);
  const victim = victimId == null ? null : activeStarters.find((player) => player.id === victimId);
  const finalStarters = activeStarters.length + 1 - (victimId == null ? 0 : 1);
  const finalSnipers =
    countStarterSnipers(activeStarters as any) -
    (victim && isSniperRole(victim.role) ? 1 : 0) +
    (isSniperRole(candidate.player.role) ? 1 : 0);
  if (finalStarters < Constants.Application.SQUAD_MIN_LENGTH || finalSnipers !== 1) return null;

  return { candidate, victimId };
}

export async function onTransferParse(entry: Calendar) {
  const transferId = Number(entry.payload || 0);
  if (!transferId) return Promise.resolve();

  const transfer = await DatabaseClient.prisma.transfer.findFirst({
    where: { id: transferId },
    include: Eagers.transfer.include,
  });

  if (
    !transfer ||
    transfer.status !== Constants.TransferStatus.TEAM_PENDING ||
    !transfer.to ||
    transfer.from.id === transfer.to.id
  ) {
    return Promise.resolve();
  }

  const [offer] = transfer.offers;
  if (!offer) return Promise.resolve();

  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  const isBenchMarketOffer = offer.offerType === NPC_BENCH_MARKET_OFFER_TYPE;
  const activeBenchStint = isBenchMarketOffer
    ? await DatabaseClient.prisma.careerStint.findFirst({
        where: {
          playerId: transfer.target.id,
          teamId: transfer.to.id,
          starter: false,
          endedAt: null,
        },
        orderBy: { startedAt: 'desc' },
        select: { startedAt: true },
      })
    : null;
  const listedDays = isBenchMarketOffer
    ? getNpcBenchMarketListedDays(transfer.target as any, profile.date, activeBenchStint?.startedAt)
    : getListedDays(transfer.target as any, profile.date);
  let teamAcceptPbx = 60;
  if (transfer.target.transferListed) teamAcceptPbx += 20;
  const toElo = transfer.to.elo || 0;
  const fromElo = transfer.from.elo || 0;
  if (toElo > fromElo) {
    teamAcceptPbx -= Constants.TransferSettings.PBX_NPC_SELLING_TEAM_PERFORMANCE_DAMPENER;
  }
  // Apply stale-bench floors after normal selling resistance. Otherwise the
  // performance dampener silently turns a 92% year-old listing into 72%.
  if (isBenchMarketOffer && listedDays >= 90) teamAcceptPbx = Math.max(teamAcceptPbx, 80);
  if (isBenchMarketOffer && listedDays >= 180) teamAcceptPbx = Math.max(teamAcceptPbx, 85);
  if (isBenchMarketOffer && listedDays >= 365) teamAcceptPbx = Math.max(teamAcceptPbx, 92);

  if (!Chance.rollD2(Math.max(5, Math.min(95, teamAcceptPbx)))) {
    await DatabaseClient.prisma.transfer.update({
      where: { id: transfer.id },
      data: {
        status: Constants.TransferStatus.TEAM_REJECTED,
        offers: {
          updateMany: {
            where: { transferId: transfer.id, status: Constants.TransferStatus.TEAM_PENDING },
            data: { status: Constants.TransferStatus.TEAM_REJECTED },
          },
        },
      },
    });
    return Promise.resolve();
  }

  let playerAcceptPbx = 60;
  playerAcceptPbx += getExpiryBoost(transfer.target.contractEnd as any, profile.date);
  if (matchesTeamCountryPreference(transfer.from as any, transfer.target as any))
    playerAcceptPbx += 10;

  if (isBenchMarketOffer && listedDays >= 90) playerAcceptPbx = Math.max(playerAcceptPbx, 80);
  if (isBenchMarketOffer && listedDays >= 180) playerAcceptPbx = Math.max(playerAcceptPbx, 88);
  if (isBenchMarketOffer && listedDays >= 365) playerAcceptPbx = Math.max(playerAcceptPbx, 92);
  const lowerTierOffer = transfer.from.tier < transfer.to.tier;
  if (lowerTierOffer && listedDays >= 90) {
    playerAcceptPbx = Math.max(playerAcceptPbx, 92);
  }

  if (!Chance.rollD2(Math.max(5, Math.min(95, playerAcceptPbx)))) {
    await DatabaseClient.prisma.transfer.update({
      where: { id: transfer.id },
      data: {
        status: Constants.TransferStatus.PLAYER_REJECTED,
        offers: {
          updateMany: {
            where: { transferId: transfer.id, status: Constants.TransferStatus.TEAM_PENDING },
            data: { status: Constants.TransferStatus.PLAYER_REJECTED },
          },
        },
      },
    });
    return Promise.resolve();
  }

  const fromTeam = await DatabaseClient.prisma.team.findFirst({
    where: { id: transfer.from.id },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });
  const toTeam = await DatabaseClient.prisma.team.findFirst({
    where: { id: transfer.to.id },
    include: NPC_TRANSFER_TEAM_INCLUDE,
  });
  if (!fromTeam || !toTeam) return Promise.resolve();

  const liveTarget = await DatabaseClient.prisma.player.findFirst({
    where: {
      id: transfer.target.id,
      teamId: toTeam.id,
      retiredAt: null,
      userControlled: false,
    },
    include: { country: { include: { continent: true } } },
  });
  if (!liveTarget) {
    // The recorded seller no longer owns the player. Leave the pending offer
    // untouched so a later consistency pass can reject it safely.
    return Promise.resolve();
  }

  if (!isNpcTransferCompatible(fromTeam, liveTarget)) {
    await DatabaseClient.prisma.transfer.update({
      where: { id: transfer.id },
      data: {
        status: Constants.TransferStatus.TEAM_REJECTED,
        offers: {
          updateMany: {
            where: { transferId: transfer.id, status: Constants.TransferStatus.TEAM_PENDING },
            data: { status: Constants.TransferStatus.TEAM_REJECTED },
          },
        },
      },
    });
    return Promise.resolve();
  }

  // keep both teams valid after trade (>=5 players and at least one sniper each)
  if (!ensureTeamFloorAndSniper({ players: fromTeam.players as any })) {
    return Promise.resolve();
  }

  const role = normalizeRole(liveTarget.role);
  const sellerBackfillPlan = await findNpcSellerBackfillAfterSale({
    team: toTeam,
    date: profile.date,
    soldPlayerId: liveTarget.id,
    soldRole: liveTarget.role || '',
  });
  if (!sellerBackfillPlan) return Promise.resolve();

  const victim = await selectBenchVictim({
    teamPlayers: fromTeam.players as any,
    teamId: fromTeam.id,
    profile,
    now: profile.date,
    incomingPlayerId: liveTarget.id,
    incomingRole: role,
    incomingXp: liveTarget.xp || 0,
    incomingAge: liveTarget.age,
    incomingCountryId: liveTarget.countryId,
    incomingCountry: liveTarget.country,
  });

  // strict rule: incoming non-snipers must bench one lower-XP player at destination
  // (snipers always replace a starter sniper to keep a single starter sniper)
  if (!victim) {
    return Promise.resolve();
  }

  const years = offer.contractYears ?? 1;
  const contractEnd = addYears(profile.date, years);
  try {
    await DatabaseClient.prisma.$transaction(async (tx) => {
      const movedTarget = await moveNpcPlayerInTransaction(tx, {
        playerId: liveTarget.id,
        expectedTeamId: toTeam.id,
        targetTeam: fromTeam,
        date: profile.date,
        victimId: victim.id,
        createTransfer: false,
        contractEnd,
        wages: offer.wages ?? liveTarget.wages,
        expectedRole: liveTarget.role,
        allowPlannedDonorShortage: Boolean(sellerBackfillPlan.candidate),
      });
      if (!movedTarget) throw new Error('NPC target ownership changed before transfer commit');

      const pendingTransfer = await tx.transfer.findFirst({
        where: { id: transfer.id, status: Constants.TransferStatus.TEAM_PENDING },
        select: { id: true },
      });
      if (!pendingTransfer) throw new Error('NPC transfer was resolved concurrently');
      await tx.transfer.update({
        where: { id: transfer.id },
        data: {
          status: Constants.TransferStatus.PLAYER_ACCEPTED,
          offers: {
            updateMany: {
              where: { transferId: transfer.id, status: Constants.TransferStatus.TEAM_PENDING },
              data: { status: Constants.TransferStatus.PLAYER_ACCEPTED },
            },
          },
        },
      });

      if (sellerBackfillPlan.candidate) {
        const movedSeller = await moveNpcPlayerInTransaction(tx, {
          playerId: sellerBackfillPlan.candidate.player.id,
          expectedTeamId: sellerBackfillPlan.candidate.fromTeamId,
          targetTeam: toTeam,
          date: profile.date,
          victimId: sellerBackfillPlan.victimId,
          expectedRole: sellerBackfillPlan.candidate.player.role,
          allowPlannedDonorShortage: Boolean(sellerBackfillPlan.candidate.academyPromotion),
          offerType: sellerBackfillPlan.candidate.academyPromotion
            ? 'ACADEMY_PROMOTION'
            : undefined,
        });
        if (!movedSeller)
          throw new Error('NPC seller backfill candidate changed before transfer commit');
      }

      const finalSeller = await tx.team.findFirst({
        where: { id: toTeam.id },
        include: NPC_TRANSFER_TEAM_INCLUDE,
      });
      if (!finalSeller || !ensureTeamFloorAndSniper({ players: finalSeller.players as any })) {
        throw new Error('NPC seller would remain unhealthy after transfer commit');
      }
    });
  } catch (error) {
    Engine.Runtime.Instance.log.debug(
      'NPC transfer %d left pending after validation failure: %s',
      transfer.id,
      (error as Error).message,
    );
    return Promise.resolve();
  }

  await scheduleNpcRetirementCheck(victim.id, profile.date);
  if (sellerBackfillPlan.victimId != null) {
    await scheduleNpcRetirementCheck(sellerBackfillPlan.victimId, profile.date);
  }
  if (
    sellerBackfillPlan.candidate?.academyPromotion &&
    sellerBackfillPlan.candidate.academyTeamId != null
  ) {
    await repairNpcTeamRoster(sellerBackfillPlan.candidate.academyTeamId, profile.date, {
      preferredRole: sellerBackfillPlan.candidate.player.role,
      blockedPlayerIds: new Set([sellerBackfillPlan.candidate.player.id]),
      maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
    });
    await recalculateTeamCountryIdentity(sellerBackfillPlan.candidate.academyTeamId);
  }

  await recalculateTeamCountryIdentity(transfer.from.id);
  await recalculateTeamCountryIdentity(transfer.to.id);

  await DatabaseClient.prisma.calendar.deleteMany({
    where: {
      completed: false,
      payload: String(transfer.target.id),
      type: {
        in: [
          Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
          Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
          Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW,
        ],
      },
      date: { gte: profile.date.toISOString() },
    },
  });
  await DatabaseClient.prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE,
      date: contractEnd.toISOString(),
      payload: String(transfer.target.id),
    },
  });

  Engine.Runtime.Instance.log.info(
    'NPC transfer accepted: %s -> %s (%s, years=%d)',
    transfer.to.name,
    transfer.from.name,
    transfer.target.name,
    years,
  );

  return Promise.resolve();
}

/**
 * Sync teams to their current tier.
 *
 * By the time this function runs, the new season's league
 * competitions should have already been started and the
 * teams placed in their corresponding tier.
 *
 * @function
 */
export async function syncTiers() {
  // get the current season's league competitions
  const profile = await DatabaseClient.prisma.profile.findFirst();
  const competitions = await DatabaseClient.prisma.competition.findMany({
    where: {
      season: profile.season,
      tier: {
        league: {
          slug: Constants.LeagueSlug.ESPORTS_LEAGUE,
        },
      },
    },
    include: {
      competitors: true,
      tier: true,
    },
  });

  // build a transaction for all the updates
  const transaction: Prisma.PrismaPromise<Prisma.BatchPayload>[] = competitions.reduce(
    (queries: Prisma.PrismaPromise<Prisma.BatchPayload>[], competition) => {
      const prestigeIdx = getPrestigeIndexForTierSlug(competition.tier.slug);
      if (prestigeIdx < 0) {
        return queries;
      }

      queries.push(
        DatabaseClient.prisma.team.updateMany({
          where: {
            id: { in: competition.competitors.map((competitor) => competitor.teamId) },
          },
          data: {
            tier: prestigeIdx,
            prestige: prestigeIdx,
          },
        }),
      );

      return queries;
    },
    [],
  );

  // run the transaction
  return DatabaseClient.prisma.$transaction(transaction);
}

/**
 * Sync player wages.
 *
 * Currently, only the user's players can gain XP throughout the season
 * but this may change in the future. At which point this function
 * would be a mirror of the `061-wages.ts` seeder.
 *
 * @todo move the transaction logic to a shared function
 * @function
 */
export async function syncWages() {
  // get the user's squad
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

  // Teamless player: no user squad wage syncing.
  if (!profile || profile.teamId == null || !profile.team) {
    return Promise.resolve();
  }

  // build a transaction for all the updates
  const transaction = profile.team.players.map((player) => {
    const xp = new Bot.Exp(player);
    const tier = Constants.Prestige[xp.getBotTemplate().prestige];
    const wageConfigs = Constants.PlayerWages[tier as keyof typeof Constants.PlayerWages];

    if (!wageConfigs) {
      return DatabaseClient.prisma.player.update({
        where: { id: player.id },
        data: { cost: 0, wages: 0 },
      });
    }

    // build probability weights
    const wagePbxWeight = {} as Parameters<typeof Chance.roll>[number];
    wageConfigs.forEach((weight, idx) => (wagePbxWeight[idx] = weight.percent));

    // pick the wage range for the player
    const wageConfigIdx = Chance.roll(wagePbxWeight);
    const wageConfig = wageConfigs[Number(wageConfigIdx)];

    // calculate cost from wage
    const wages = random(wageConfig.low, wageConfig.high);
    const cost = wages * wageConfig.multiplier;

    return DatabaseClient.prisma.player.update({
      where: { id: player.id },
      data: { cost, wages },
    });
  });

  // run the transaction
  return DatabaseClient.prisma.$transaction(transaction);
}

async function incrementAgesSeasonal() {
  const profile = await DatabaseClient.prisma.profile.findFirst();

  if (!profile || profile.season <= 1) {
    Engine.Runtime.Instance.log.info(
      'Season start: skipping age increment for first season (season=%d).',
      profile?.season ?? 0,
    );
    return;
  }

  const res = await DatabaseClient.prisma.player.updateMany({
    where: { age: { not: null } },
    data: { age: { increment: 1 } },
  });

  Engine.Runtime.Instance.log.info('Season start: incremented age for %d players.', res.count);
}

async function enforceAcademyMentorLimitSeasonal() {
  const prisma = DatabaseClient.prisma;
  const profile = await prisma.profile.findFirst({ select: { date: true } });
  if (!profile) return;
  const academies = await prisma.team.findMany({
    where: { parentTeamId: { not: null }, profile: null },
    select: { id: true },
  });
  const [market, scoutedYouth] = await Promise.all([
    loadNpcRosterMarket(),
    // Senior clubs require FACEIT level 10 for unproven free agents. Academy
    // development can scout level 7+ youth when aging creates a mentor excess.
    prisma.player.findMany({
      where: {
        teamId: null,
        age: { lte: 25 },
        elo: { gte: 1551 },
        userControlled: false,
        retiredAt: null,
      },
      include: { country: { include: { continent: true } } },
    }),
  ]);

  for (const academy of academies) {
    for (let attempt = 0; attempt < Constants.Application.SQUAD_MIN_LENGTH; attempt++) {
      const team = await loadNpcRosterTeam(academy.id);
      if (!team) break;
      const overAge = (team.players || [])
        .filter((player) => Number(player.age ?? 0) > 25)
        .sort((a, b) => Number(b.age ?? 0) - Number(a.age ?? 0) || a.id - b.id);
      if (overAge.length <= 1) break;

      const youthPool = [
        ...(team.players || []).filter((player) => !player.starter && !player.userControlled),
        ...market.freeAgents,
        ...market.benched,
        ...scoutedYouth,
      ].filter((player) => Number(player.age ?? 100) <= 25 && !player.userControlled);
      const uniqueYouth = [...new Map(youthPool.map((player) => [player.id, player])).values()];
      let rotated = false;
      for (const veteran of overAge.filter((player) => !player.userControlled)) {
        if (veteran.starter) {
          const role = normalizeRole(veteran.role);
          const wantedRoles = role === 'SNIPER' ? ['SNIPER'] : [role, 'RIFLER', 'IGL'];
          let replaced = false;
          const tried = new Set<number>();
          for (const wantedRole of [...new Set(wantedRoles)]) {
            const candidates = sortNpcRosterCandidates(team, uniqueYouth, wantedRole).filter(
              (player) => !tried.has(player.id) && player.id !== veteran.id,
            );
            for (const candidate of candidates) {
              tried.add(candidate.id);
              replaced = await moveNpcPlayerAtomic({
                playerId: candidate.id,
                expectedTeamId: candidate.teamId,
                targetTeam: team,
                date: profile.date,
                victimId: veteran.id,
                expectedRole: candidate.role,
              });
              if (replaced) break;
            }
            if (replaced) break;
          }
          if (!replaced) continue;
        }

        const released = await prisma.player.updateMany({
          where: { id: veteran.id, teamId: team.id, starter: false },
          data: {
            teamId: null,
            contractEnd: null,
            transferListed: true,
            lastOfferAt: profile.date,
          },
        });
        if (released.count !== 1) continue;
        await closeOpenCareerStints(prisma, veteran.id, profile.date);
        await recalculateTeamCountryIdentity(team.id);
        rotated = true;
        break;
      }
      if (!rotated) {
        Engine.Runtime.Instance.log.warn(
          'Academy %s has %d players over 25 without a compatible youth replacement.',
          team.name,
          overAge.length,
        );
        break;
      }
    }
  }
}

function getSeasonalXpRegression(player: {
  age: number | null;
  starter: boolean;
  teamId: number | null;
  transferListed: boolean;
}) {
  const age = player.age ?? 0;
  const inactive = player.teamId == null || !player.starter || player.transferListed;

  if (age <= 31) return 0;
  if (age <= 33) return 1;
  if (age <= 35) return inactive ? 4 : 2;
  return inactive ? 6 : 3;
}

async function applySeasonalXpRegression() {
  const profile = await DatabaseClient.prisma.profile.findFirst();
  if (!profile || profile.season <= 1) return;

  const players = await DatabaseClient.prisma.player.findMany({
    where: {
      age: { gte: 32 },
      retiredAt: null,
    },
    select: {
      id: true,
      xp: true,
      age: true,
      starter: true,
      teamId: true,
      transferListed: true,
    },
  });

  const updates = players
    .map((player) => ({
      id: player.id,
      xp: Math.max(0, (player.xp ?? 0) - getSeasonalXpRegression(player)),
    }))
    .filter((update, index) => update.xp !== (players[index].xp ?? 0));

  if (!updates.length) return;

  await DatabaseClient.prisma.$transaction(
    updates.map((update) =>
      DatabaseClient.prisma.player.update({
        where: { id: update.id },
        data: { xp: update.xp },
      }),
    ),
  );

  Engine.Runtime.Instance.log.info(
    'Season start: applied XP regression to %d veteran players.',
    updates.length,
  );
}

async function scheduleNpcRetirementCheck(playerId: number, fromDate: Date) {
  const prisma = DatabaseClient.prisma;
  const inactivityDays = random(NPC_RETIREMENT_CHECK_MIN_DAYS, NPC_RETIREMENT_CHECK_MAX_DAYS);
  await prisma.calendar.deleteMany({
    where: {
      type: Constants.CalendarEntry.NPC_RETIREMENT_CHECK,
      completed: false,
      date: { gt: fromDate.toISOString() },
      OR: [{ payload: String(playerId) }, { payload: { startsWith: `${playerId}:` } }],
    },
  });
  await prisma.calendar.create({
    data: {
      type: Constants.CalendarEntry.NPC_RETIREMENT_CHECK,
      date: addDays(fromDate, inactivityDays).toISOString(),
      payload: `${playerId}:${inactivityDays}`,
    },
  });
}

async function scheduleExistingNpcFreeAgentRetirementChecks(now: Date) {
  const prisma = DatabaseClient.prisma;
  const [freeAgents, scheduledChecks] = await Promise.all([
    prisma.player.findMany({
      where: {
        teamId: null,
        userControlled: false,
        retiredAt: null,
        age: { gte: 30 },
      },
      select: { id: true },
    }),
    prisma.calendar.findMany({
      where: {
        type: Constants.CalendarEntry.NPC_RETIREMENT_CHECK,
        completed: false,
      },
      select: { payload: true },
    }),
  ]);
  const scheduledPlayerIds = new Set(
    scheduledChecks
      .map((entry) => Number(String(entry.payload ?? '').split(':')[0]))
      .filter((playerId) => Number.isFinite(playerId) && playerId > 0),
  );

  // Existing saves can already contain veteran free agents. Give each one an
  // individual, randomized check without retiring the group as a batch.
  await Promise.all(
    freeAgents
      .filter((player) => !scheduledPlayerIds.has(player.id))
      .map((player) => scheduleNpcRetirementCheck(player.id, now)),
  );
}

function getRegenAssetsPath() {
  // The CLI has no Electron `resourcesPath`; keep the same source-tree asset
  // lookup used by development so urgent intake/repair can run in tests and
  // headless simulations as well as in the packaged app.
  const resourcesRoot =
    is.dev() || process.env['NODE_ENV'] === 'cli'
      ? path.join(process.env.INIT_CWD || process.cwd(), 'src', 'resources')
      : process.resourcesPath || path.join(process.cwd(), 'src', 'resources');
  return path.join(resourcesRoot, 'regens');
}

async function getRegenAvatarPool() {
  if (regenAvatarPool) return regenAvatarPool;

  const assetsPath = getRegenAssetsPath();
  const regions = (Object.keys(REGEN_REGION_SETTINGS) as RegenRegion[])
    .map((region) => ({
      region,
      directory: (REGEN_REGION_SETTINGS[region] as { avatarDirectory?: string }).avatarDirectory,
    }))
    .filter((region): region is { region: RegenRegion; directory: string } => !!region.directory);
  const entries = await Promise.all(
    regions.map(async ({ region, directory }) => {
      try {
        const files = await fs.promises.readdir(path.join(assetsPath, directory));
        return files
          .filter((file) => /\.(png|jpe?g|webp)$/i.test(file))
          .map((file) => ({
            region,
            url: `${REGEN_AVATAR_URL_PREFIX}${directory}/${file}`,
          }));
      } catch (error) {
        Engine.Runtime.Instance.log.warn(
          'Unable to load regen avatars from %s: %s',
          path.join(assetsPath, directory),
          (error as Error).message,
        );
        return [];
      }
    }),
  );

  regenAvatarPool = entries.flat();
  return regenAvatarPool;
}

function parseRegenNamePools(contents: string) {
  const pools = new Map<string, string[]>();
  let currentPool: string | null = null;

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = /^===\s*([a-z_]+)(?:\s+\(\d+\))?\s*===$/i.exec(line);
    if (heading) {
      currentPool = heading[1].toLowerCase();
      if (!pools.has(currentPool)) pools.set(currentPool, []);
    } else if (currentPool && line && !/^\d[\d,]*\s+TOTAL$/i.test(line)) {
      pools.get(currentPool)!.push(line);
    }
  }

  return pools;
}

async function getRegenNamePools() {
  if (regenNamePools) return regenNamePools;

  const namesPath = path.join(getRegenAssetsPath(), REGEN_NAMES_FILENAME);
  try {
    regenNamePools = parseRegenNamePools(await fs.promises.readFile(namesPath, 'utf8'));
  } catch (error) {
    Engine.Runtime.Instance.log.warn(
      'Unable to load regen names from %s: %s',
      namesPath,
      (error as Error).message,
    );
    regenNamePools = new Map();
  }
  return regenNamePools;
}

async function scheduleNpcRegenIntakes() {
  const profile = await DatabaseClient.prisma.profile.findFirst({ select: { date: true } });
  if (!profile) return;

  const seasonStart = startOfDay(profile.date);
  const intakeDates = NPC_REGEN_INTAKE_OFFSETS_DAYS.map((offset) => addDays(seasonStart, offset));
  const existing = await DatabaseClient.prisma.calendar.findMany({
    where: {
      type: Constants.CalendarEntry.NPC_REGEN_INTAKE,
      date: { in: intakeDates.map((date) => date.toISOString()) },
    },
    select: { date: true },
  });
  const scheduledDates = new Set(existing.map((entry) => entry.date.toISOString()));
  const missingDates = intakeDates.filter((date) => !scheduledDates.has(date.toISOString()));

  if (!missingDates.length) return;

  await DatabaseClient.prisma.$transaction(
    missingDates.map((date) =>
      DatabaseClient.prisma.calendar.create({
        data: {
          date: date.toISOString(),
          type: Constants.CalendarEntry.NPC_REGEN_INTAKE,
        },
      }),
    ),
  );
}

function getNextRegenNumber(names: string[]) {
  return (
    names.reduce((highest, name) => {
      const match = /^Regen\s+(\d+)$/i.exec(name.trim());
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0) + 1
  );
}

/**
 * Creates a small, staggered, country-specific intake. Retirements are the
 * demand signal, so no players appear merely because the season has advanced.
 */
async function generateNpcRegenIntake(urgentOnly = false, repairTeamIds?: Set<number>) {
  const prisma = DatabaseClient.prisma;
  type RegenRole = 'SNIPER' | 'RIFLER';
  type RoleCounts = Record<RegenRole, number>;
  type RegionalVacancyRequest = {
    role: RegenRole;
    preferredCountryId?: number;
  };
  const [retiredPlayers, regens, availableFreeAgents, countries, usedAvatars, existingNames] =
    await Promise.all([
      // Keep retirement demand by country. A Chinese retirement must produce a
      // Chinese regen; the portrait pool must never decide the nationality.
      prisma.player.findMany({
        where: {
          userControlled: false,
          retiredAt: { not: null },
          country: REGEN_COUNTRY_FILTER,
          // A free agent who never represented a team has not left a competitive
          // career slot behind, so they must not create a regen replacement.
          careerStints: { some: { teamId: { not: null } } },
        },
        select: { countryId: true, role: true },
      }),
      prisma.player.findMany({
        where: {
          isRegen: true,
          country: REGEN_COUNTRY_FILTER,
        },
        select: { countryId: true, role: true },
      }),
      // Existing compatible free agents already represent supply. Counting
      // them before creating regens prevents every intake from adding another
      // player for the same long-lived vacancy.
      prisma.player.findMany({
        where: {
          teamId: null,
          userControlled: false,
          retiredAt: null,
          country: REGEN_COUNTRY_FILTER,
          ...NPC_TEAMLESS_CANDIDATE_ELIGIBILITY,
        },
        select: {
          countryId: true,
          role: true,
          country: { select: { code: true, continent: { select: { code: true } } } },
        },
      }),
      prisma.country.findMany({
        where: REGEN_COUNTRY_FILTER,
        select: { id: true, code: true, continent: { select: { code: true } } },
      }),
      prisma.player.findMany({
        where: {
          isRegen: true,
          avatar: { startsWith: REGEN_AVATAR_URL_PREFIX },
        },
        select: { avatar: true },
      }),
      prisma.player.findMany({ select: { name: true } }),
    ]);
  const countryRegionById = new Map<number, RegenRegion>();
  for (const country of countries) {
    const region = getRegenRegionForCountry(country);
    if (region) {
      countryRegionById.set(country.id, region);
    }
  }
  const retiredRolesByCountryId = new Map<number, Map<RegenRole, number>>();
  const regenRolesByCountryId = new Map<number, Map<RegenRole, number>>();
  const freeSupplyByCountryId = new Map<number, RoleCounts>();
  const freeSupplyByRegion = new Map<RegenRegion, RoleCounts>();
  const countryIdsByRegion = new Map<RegenRegion, number[]>();
  const getRole = (role?: string | null): RegenRole =>
    normalizeRole(role) === 'SNIPER' ? 'SNIPER' : 'RIFLER';
  const addRoleCount = (
    countsByCountry: Map<number, Map<RegenRole, number>>,
    countryId: number,
    role: RegenRole,
  ) => {
    const counts = countsByCountry.get(countryId) || new Map<RegenRole, number>();
    counts.set(role, (counts.get(role) || 0) + 1);
    countsByCountry.set(countryId, counts);
  };
  const roleCounts = (source?: Map<RegenRole, number>): RoleCounts => ({
    SNIPER: source?.get('SNIPER') || 0,
    RIFLER: source?.get('RIFLER') || 0,
  });
  const addSupply = (countryId: number, region: RegenRegion, role: RegenRole) => {
    const countryCounts = freeSupplyByCountryId.get(countryId) || { SNIPER: 0, RIFLER: 0 };
    countryCounts[role] += 1;
    freeSupplyByCountryId.set(countryId, countryCounts);
    const regionCounts = freeSupplyByRegion.get(region) || { SNIPER: 0, RIFLER: 0 };
    regionCounts[role] += 1;
    freeSupplyByRegion.set(region, regionCounts);
  };

  retiredPlayers.forEach((player) =>
    addRoleCount(retiredRolesByCountryId, player.countryId, getRole(player.role)),
  );
  regens.forEach((player) => {
    addRoleCount(regenRolesByCountryId, player.countryId, getRole(player.role));
  });
  availableFreeAgents.forEach((player) => {
    const region = countryRegionById.get(player.countryId);
    if (region) addSupply(player.countryId, region, getRole(player.role));
  });

  // Vacancies are a demand signal alongside retirement replacement. Locked
  // and national-core teams request their identity nationality; CIS teams use
  // their dominant CIS nationality when one is available. Regional teams use
  // a current starter nationality when possible, otherwise they retain a
  // region-level request which is assigned to a deterministic country below.
  const vacancyRequestsByCountryId = new Map<number, RegenRole[]>();
  const vacancyRequestsByRegion = new Map<RegenRegion, RegionalVacancyRequest[]>();
  const vacancyTeams = await prisma.team.findMany({
    where: { profile: null },
    select: {
      id: true,
      countryId: true,
      country: { select: { code: true, continent: { select: { code: true } } } },
      npcRecruitmentPolicy: true,
      players: {
        where: { starter: true },
        select: { starter: true, countryId: true, role: true, country: { select: { code: true } } },
      },
    },
  });
  const addVacancyRequest = (
    role: RegenRole,
    countryId: number | null,
    region: RegenRegion | null,
    preferredCountryId?: number,
  ) => {
    if (countryId != null && countryRegionById.has(countryId)) {
      const requests = vacancyRequestsByCountryId.get(countryId) || [];
      requests.push(role);
      vacancyRequestsByCountryId.set(countryId, requests);
      return;
    }
    if (region) {
      const requests = vacancyRequestsByRegion.get(region) || [];
      requests.push({ role, preferredCountryId });
      vacancyRequestsByRegion.set(region, requests);
    }
  };
  const regenRegionForIdentity = (identityRegion: string): RegenRegion | null => {
    // Asia is split for portraits, so use its stable east pool as the
    // deterministic fallback when a synthetic Asian team has no starter
    // nationality from which to choose. Teams with starters are assigned to
    // their actual country region above.
    return (
      (
        {
          Europe: 'europe',
          Asia: 'asia_east',
          'South America': 'south_america',
          'North America': 'north_america',
          Other: null,
        } as Record<string, RegenRegion | null>
      )[identityRegion] ?? null
    );
  };

  for (const team of vacancyTeams) {
    const starters = team.players || [];
    const sniperCount = countStarterSnipers(starters as any);
    const missingSlots = Math.max(0, Constants.Application.SQUAD_MIN_LENGTH - starters.length);
    const requestedRoles: RegenRole[] = [];
    if (missingSlots > 0) {
      for (let slot = 0; slot < missingSlots; slot += 1) {
        requestedRoles.push(slot === 0 && sniperCount === 0 ? 'SNIPER' : 'RIFLER');
      }
    } else if (sniperCount === 0) {
      requestedRoles.push('SNIPER');
    }
    if (!requestedRoles.length) continue;

    const identity = getNpcTransferTeamIdentity(team as any);
    let countryId: number | null = null;
    if (identity.type === 'national-lock' || identity.type === 'national-core') {
      countryId = identity.countryId;
    } else if (identity.type === 'cis-core' || identity.type === 'affinity-core') {
      const affinityGroup = identity.type === 'cis-core' ? 'cis' : identity.affinityGroup;
      const dominant = starters
        .filter((player) => isNpcTransferAffinityCountry(player as any, affinityGroup))
        .reduce<Map<number, number>>((counts, player) => {
          counts.set(player.countryId, (counts.get(player.countryId) || 0) + 1);
          return counts;
        }, new Map()) as Map<number, number>;
      countryId =
        [...dominant.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
    } else {
      const teamCountryCode = team.country?.code?.toLowerCase() ?? '';
      const isSyntheticRegion =
        teamCountryCode === OTHER_TEAM_COUNTRY_CODE ||
        Boolean(MIXED_REGION_STORAGE_CODES[teamCountryCode]);
      if (!isSyntheticRegion && countryRegionById.has(team.countryId)) {
        countryId = team.countryId;
      } else {
        const starterCountryCounts = new Map<number, number>();
        starters.forEach((player) => {
          if (countryRegionById.has(player.countryId)) {
            starterCountryCounts.set(
              player.countryId,
              (starterCountryCounts.get(player.countryId) || 0) + 1,
            );
          }
        });
        countryId =
          [...starterCountryCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ??
          null;
      }
    }
    const region =
      (countryId != null && countryRegionById.get(countryId)) ||
      regenRegionForIdentity(identity.region);
    for (const role of requestedRoles) {
      addVacancyRequest(role, countryId, region, countryId ?? undefined);
    }
  }

  const pendingRequests: Array<{
    countryId: number;
    role: RegenRole;
    urgent?: boolean;
  }> = [];
  const consumeCountrySupply = (countryId: number, role: RegenRole, amount: number) => {
    const counts = freeSupplyByCountryId.get(countryId);
    const consumed = Math.min(amount, counts?.[role] || 0);
    if (!consumed) return 0;
    counts![role] -= consumed;
    const region = countryRegionById.get(countryId);
    if (region) {
      const regionCounts = freeSupplyByRegion.get(region);
      if (regionCounts) regionCounts[role] = Math.max(0, regionCounts[role] - consumed);
    }
    return consumed;
  };
  const consumeRegionSupply = (region: RegenRegion, role: RegenRole, amount: number) => {
    let remaining = amount;
    for (const countryId of countryIdsByRegion.get(region) || []) {
      if (!remaining) break;
      remaining -= consumeCountrySupply(countryId, role, remaining);
    }
    return amount - remaining;
  };
  const addCountryDemand = (
    countryId: number,
    role: RegenRole,
    required: number,
    urgentCount = 0,
  ) => {
    if (!required) return;
    const supplied = consumeCountrySupply(countryId, role, required);
    for (let index = supplied; index < required; index += 1) {
      pendingRequests.push({
        countryId,
        role,
        urgent: index - supplied < urgentCount,
      });
    }
  };

  for (const country of countries) {
    const region = countryRegionById.get(country.id);
    if (!region) continue;
    const retired = roleCounts(retiredRolesByCountryId.get(country.id));
    const existingRegens = roleCounts(regenRolesByCountryId.get(country.id));
    const vacancy = vacancyRequestsByCountryId.get(country.id) || [];
    const vacancyCounts: RoleCounts = {
      SNIPER: vacancy.filter((role) => role === 'SNIPER').length,
      RIFLER: vacancy.filter((role) => role === 'RIFLER').length,
    };
    for (const role of ['SNIPER', 'RIFLER'] as RegenRole[]) {
      const retirementShortage = Math.max(0, retired[role] - existingRegens[role]);
      const required = Math.max(retirementShortage, vacancyCounts[role]);
      addCountryDemand(country.id, role, required, vacancyCounts[role]);
    }
    if (!countryIdsByRegion.has(region)) countryIdsByRegion.set(region, []);
    countryIdsByRegion.get(region)!.push(country.id);
  }
  for (const ids of countryIdsByRegion.values()) ids.sort((a, b) => a - b);

  for (const [region, requests] of vacancyRequestsByRegion.entries()) {
    const requestCounts: RoleCounts = {
      SNIPER: requests.filter((request) => request.role === 'SNIPER').length,
      RIFLER: requests.filter((request) => request.role === 'RIFLER').length,
    };
    for (const role of ['SNIPER', 'RIFLER'] as RegenRole[]) {
      const required = requestCounts[role];
      if (!required) continue;
      const supplied = consumeRegionSupply(region, role, required);
      const preferredCountries = requests
        .filter((request) => request.role === role && request.preferredCountryId != null)
        .map((request) => request.preferredCountryId!)
        .filter((countryId, index, all) => all.indexOf(countryId) === index)
        .sort((a, b) => a - b);
      const fallbackCountries = countryIdsByRegion.get(region) || [];
      const targetCountries = preferredCountries.length ? preferredCountries : fallbackCountries;
      if (!targetCountries.length) continue;
      for (let index = supplied; index < required; index += 1) {
        pendingRequests.push({
          countryId: targetCountries[index % targetCountries.length],
          role,
          urgent: true,
        });
      }
    }
  }
  const pendingReplacements = pendingRequests.length;
  // Vacancy requests are acute and are serviced in this same intake. Routine
  // historical retirement demand is deliberately chunked so a large backlog
  // cannot create an unbounded burst, while the shortage remains visible to
  // the next scheduled intake.
  const urgentRequests = pendingRequests.filter((request) => request.urgent);
  const routineRequests = pendingRequests.filter((request) => !request.urgent);
  const requestsToCreate = [
    ...urgentRequests,
    ...(urgentOnly ? [] : routineRequests.slice(0, NPC_REGEN_INTAKE_MAX_BATCH_SIZE)),
  ];
  const intakeSize = requestsToCreate.length;
  if (!intakeSize) return;

  const usedAvatarUrls = new Set(
    usedAvatars.flatMap((player) => (player.avatar ? [player.avatar] : [])),
  );
  const availableAvatars = (await getRegenAvatarPool()).filter(
    (avatar) => !usedAvatarUrls.has(avatar.url),
  );
  const profile = await prisma.profile.findFirst({ select: { date: true } });
  if (!profile) return;

  let nextRegenNumber = getNextRegenNumber(existingNames.map((player) => player.name));
  const usedNames = new Set(existingNames.map((player) => player.name.trim().toLocaleLowerCase()));
  const namePools = await getRegenNamePools();
  const availableNamesByRegion = new Map<RegenRegion, string[]>();
  for (const region of Object.keys(REGEN_REGION_SETTINGS) as RegenRegion[]) {
    const namePool = (REGEN_REGION_SETTINGS[region] as { namePool?: string }).namePool;
    if (!namePool) continue;
    availableNamesByRegion.set(
      region,
      shuffle(
        (namePools.get(namePool) || []).filter(
          (name) => !usedNames.has(name.trim().toLocaleLowerCase()),
        ),
      ),
    );
  }
  const createData: Prisma.PlayerUncheckedCreateInput[] = [];
  for (let index = 0; index < intakeSize; index += 1) {
    const request = requestsToCreate[index];
    const countryId = request.countryId;
    const country = countries.find((item) => item.id === countryId);
    const region = countryRegionById.get(countryId);
    if (!country || !region) continue;

    const regionalNames = availableNamesByRegion.get(region);
    // Regions backed by a curated pool cannot create placeholder identities.
    const name = regionalNames ? regionalNames.pop() : `Regen ${nextRegenNumber++}`;
    if (!name) continue;

    const regionalAvatarIndexes = availableAvatars
      .map((avatar, avatarIndex) => (avatar.region === region ? avatarIndex : -1))
      .filter((avatarIndex) => avatarIndex >= 0);
    const avatarIndex = regionalAvatarIndexes.length ? sample(regionalAvatarIndexes)! : -1;
    const avatar = avatarIndex >= 0 ? availableAvatars[avatarIndex] : null;
    // A directory can intentionally be shared by multiple regions. Remove
    // every entry for the selected URL so one intake cannot assign the same
    // portrait twice through two regional aliases.
    if (avatar) {
      for (
        let candidateIndex = availableAvatars.length - 1;
        candidateIndex >= 0;
        candidateIndex -= 1
      ) {
        if (availableAvatars[candidateIndex].url === avatar.url) {
          availableAvatars.splice(candidateIndex, 1);
        }
      }
    }
    const regionSettings = REGEN_REGION_SETTINGS[region];

    const isSniper = request.role === 'SNIPER';
    createData.push({
      name,
      countryId: country.id,
      avatar: avatar?.url || null,
      age: random(16, 19),
      xp: random(regionSettings.xp[0], regionSettings.xp[1]),
      elo: random(regionSettings.elo[0], regionSettings.elo[1]),
      role: isSniper ? Constants.PlayerRole.SNIPER : Constants.PlayerRole.RIFLER,
      personality: sample(isSniper ? REGEN_SNIPER_PERSONALITIES : REGEN_RIFLE_PERSONALITIES),
      starter: false,
      transferListed: true,
      isRegen: true,
      generatedAt: profile.date,
    });
  }

  if (!createData.length) return;
  await prisma.$transaction(createData.map((data) => prisma.player.create({ data })));
  const repairTeams = await prisma.team.findMany({
    where: {
      profile: null,
      ...(repairTeamIds?.size ? { id: { in: [...repairTeamIds] } } : {}),
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const repairMarket = await loadNpcRosterMarket();
  for (const team of repairTeams) {
    await repairNpcTeamRoster(team.id, profile.date, {
      maxMoves: Constants.Application.SQUAD_MIN_LENGTH + 1,
      market: repairMarket,
    });
    await recalculateTeamCountryIdentity(team.id);
  }
  Engine.Runtime.Instance.log.info(
    'Generated %d regen%s (%d pending replacement%s remain).',
    createData.length,
    createData.length === 1 ? '' : 's',
    Math.max(0, pendingReplacements - createData.length),
    pendingReplacements - createData.length === 1 ? '' : 's',
  );
}

export async function onNpcRegenIntake(_: Calendar) {
  await generateNpcRegenIntake(false);
}

// Kept private to normal game flows but exposed for deterministic integration
// tests that exercise the real Prisma transaction and repair paths.
export const __npcWorldgenTest = {
  findNpcBenchMarketVictim,
  getRegenAvatarPool,
  prepareNpcBenchMarketBuyer,
  parseRegenNamePools,
  createMatchdays,
  getNpcBenchMarketListedDays,
  getNpcBenchMarketPriorityScore,
  getNpcBenchMutualTerminationChance,
  getActiveUserTeamId,
  loadNpcRosterHealth,
  moveNpcPlayerAtomic,
  processLongBenchedNpcMarket,
  processNPCContractExtensions,
  repairNpcTeamRoster,
  generateNpcRegenIntake,
  trySignNPCFreeAgent,
  tryPlaceEliteNPCFreeAgent,
};

async function evaluateNpcRetirement(params: {
  playerId: number;
  date: Date;
  requireNoRecentOffers: boolean;
  inactivityDays?: number;
  previousStarter?: boolean;
}) {
  const { playerId, date, requireNoRecentOffers, inactivityDays = 60, previousStarter } = params;
  const prisma = DatabaseClient.prisma;
  const player = await prisma.player.findFirst({
    where: { id: playerId, userControlled: false, retiredAt: null },
    select: {
      id: true,
      name: true,
      age: true,
      xp: true,
      starter: true,
      teamId: true,
      countryId: true,
      transferListed: true,
      team: { select: { tier: true } },
      careerStints: { select: { tier: true } },
    },
  });

  if (!player || (player.age ?? 0) < 30) return false;

  const inactive = player.teamId == null || (!player.starter && player.transferListed);
  if (!inactive) return false;

  if (requireNoRecentOffers) {
    const recentOffer = await prisma.offer.findFirst({
      where: {
        createdAt: { gt: subDays(date, inactivityDays) },
        transfer: { playerId: player.id },
      },
      select: { id: true },
    });
    if (recentOffer) {
      await scheduleNpcRetirementCheck(player.id, date);
      return false;
    }
  }

  const peakTier = Math.max(
    player.team?.tier ?? -1,
    ...player.careerStints.map((stint) => stint.tier ?? -1),
  );
  const { hasViableNationalContinuation, careerTrophyPoints } = await readRetirementEvidence(
    player,
    peakTier,
    CAREER_COMPLETION_TIER_SLUGS,
  );
  const retirementChance = getNpcRetirementChance({
    ...player,
    starter: previousStarter ?? player.starter,
    hasViableNationalContinuation,
    careerTrophyPoints,
  });

  if (!Chance.rollD2(retirementChance)) {
    await scheduleNpcRetirementCheck(player.id, date);
    return false;
  }

  await closeOpenCareerStints(prisma, player.id, date);
  // Build the story before the team link is cleared. The news classifier needs
  // the player's final bench/team state to decide between a farewell article,
  // a title-based article, and a lower-division short.
  const retirementNewsItem = await News.createNpcRetirementItem({
    playerId: player.id,
    publishedAt: date,
  });
  await prisma.player.update({
    where: { id: player.id },
    data: {
      teamId: null,
      contractEnd: null,
      starter: false,
      transferListed: false,
      lastOfferAt: null,
      retiredAt: date,
    },
  });
  if (retirementNewsItem) {
    WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
      Constants.IPCRoute.NEWS_ITEMS_UPDATED,
    );
  }
  Engine.Runtime.Instance.log.info(
    'Retired NPC %s (id=%d age=%d xp=%d chance=%d nationalContinuation=%s trophyPoints=%d).',
    player.name,
    player.id,
    player.age ?? 0,
    player.xp ?? 0,
    retirementChance,
    hasViableNationalContinuation,
    careerTrophyPoints,
  );
  return true;
}

export async function onNpcRetirementCheck(entry: Calendar) {
  const [rawPlayerId, rawInactivityDays] = String(entry.payload ?? '').split(':');
  const playerId = Number(rawPlayerId);
  const parsedInactivityDays = Number(rawInactivityDays);
  const inactivityDays = Number.isFinite(parsedInactivityDays)
    ? Math.max(
        NPC_RETIREMENT_CHECK_MIN_DAYS,
        Math.min(NPC_RETIREMENT_CHECK_MAX_DAYS, parsedInactivityDays),
      )
    : 60;
  const profile = await DatabaseClient.prisma.profile.findFirst();
  if (!profile || !Number.isFinite(playerId) || playerId <= 0) return;

  await evaluateNpcRetirement({
    playerId,
    date: profile.date,
    requireNoRecentOffers: true,
    inactivityDays,
  });
}

/**
 * Engine loop handler.
 *
 * Starts the provided competition.
 *
 * @param entry Engine loop input data.
 * @function
 */
export async function onCompetitionStart(entry: Calendar) {
  const startTime = performance.now();
  // find the competition for this calendar entry item
  let competition = await DatabaseClient.prisma.competition.findFirst({
    where: {
      id: parseInt(entry.payload),
    },
    include: Eagers.competition.include,
  });

  Engine.Runtime.Instance.log.debug('Starting %s...', competition.tier.name);

  const regionalMajorFederation = getRegionalMajorFederation(competition.tier.slug);
  if (regionalMajorFederation && competition.federation.slug !== regionalMajorFederation) {
    Engine.Runtime.Instance.log.warn(
      'Skipping invalid regional Major competition %s - %s.',
      competition.federation.name,
      competition.tier.name,
    );
    await DatabaseClient.prisma.competitionToTeam.deleteMany({
      where: { competitionId: competition.id },
    });
    return DatabaseClient.prisma.competition.update({
      where: { id: competition.id },
      data: { status: Constants.CompetitionStatus.COMPLETED },
    });
  }

  const protectedQualifierTeamIds = new Set(
    await Autofill.getOpenQualifierProtectedTeamIds(competition.tier.slug),
  );
  if (
    protectedQualifierTeamIds.size &&
    competition.competitors.some((competitor) => protectedQualifierTeamIds.has(competitor.teamId))
  ) {
    const seasonStartItem = Autofill.Items.find(
      (item) =>
        item.on === Constants.CalendarEntry.SEASON_START && item.tierSlug === competition.tier.slug,
    );
    const tier = await DatabaseClient.prisma.tier.findFirst({
      where: { id: competition.tier.id },
      include: Eagers.tier.include,
    });
    if (seasonStartItem && tier) {
      const repairedTeams = await Autofill.parse(seasonStartItem, tier, competition.federation);
      await DatabaseClient.prisma.$transaction([
        DatabaseClient.prisma.competitionToTeam.deleteMany({
          where: { competitionId: competition.id },
        }),
        ...repairedTeams.map((team) =>
          DatabaseClient.prisma.competitionToTeam.create({
            data: { competitionId: competition.id, teamId: team.id },
          }),
        ),
      ]);
      competition = await DatabaseClient.prisma.competition.findFirst({
        where: { id: competition.id },
        include: Eagers.competition.include,
      });
    }
  }

  const isIemRegionalQualifier =
    competition.tier.slug === Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER ||
    competition.tier.slug === Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER;
  const tierSize = isIemRegionalQualifier
    ? IEM_QUALIFIER_SIZE[competition.federation.slug as Constants.FederationSlug] ||
      competition.tier.size
    : competition.tier.league.slug === Constants.LeagueSlug.ESPORTS_LEAGUE
      ? Util.getLeagueTierSize(
          competition.tier.slug as Constants.TierSlug,
          competition.federation.slug as Constants.FederationSlug,
          competition.tier.size,
        )
      : competition.tier.size;

  // if autofill was triggered then we must reload the competition
  // model with the updated competitor relationships
  const autofill = Autofill.Items.filter(
    (item) =>
      item.on === Constants.CalendarEntry.COMPETITION_START &&
      item.tierSlug === competition.tier.slug,
  );
  const tiers = await DatabaseClient.prisma.tier.findMany({
    where: {
      slug: competition.tier.slug,
    },
    include: Eagers.tier.include,
  });
  const teams = flatten(
    await Promise.all(
      autofill.map(async (item) => {
        const tier = tiers.find((tier) => tier.slug === item.tierSlug);
        return Autofill.parse(item, tier, competition.federation);
      }),
    ),
  );

  if (competition.tier.slug === Constants.TierSlug.LEAGUE_PRO && teams.length < 16) {
    // EPL receives 16 clubs from regional Advanced playoffs. If an academy
    // cannot join its parent, the next finisher inherits that region's slot.
    const regionalSlots: Array<[Constants.FederationSlug, number]> = [
      [Constants.FederationSlug.ESPORTS_EUROPA, 8],
      [Constants.FederationSlug.ESPORTS_AMERICAS, 4],
      [Constants.FederationSlug.ESPORTS_ASIA, 3],
      [Constants.FederationSlug.ESPORTS_OCE, 1],
    ];
    const selected = new Map(
      [...competition.competitors.map((entry) => entry.team), ...teams].map((team) => [
        team.id,
        team,
      ]),
    );
    for (const [region, quota] of regionalSlots) {
      const playoff = await DatabaseClient.prisma.competition.findFirst({
        where: {
          season: competition.season,
          tier: { slug: Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS },
          federation: { slug: region },
        },
        include: {
          competitors: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            include: { team: { include: { parentTeam: true } } },
          },
        },
      });
      if (!playoff) continue;
      const playoffIds = new Set(playoff.competitors.map((entry) => entry.teamId));
      let claimed = teams.filter((team) => playoffIds.has(team.id)).length;
      for (const entry of playoff.competitors) {
        if (claimed >= quota) break;
        const candidate = entry.team;
        if (!candidate || selected.has(candidate.id)) continue;
        if (candidate.parentTeamId) continue;
        if ([...selected.values()].some((team) => team.parentTeamId === candidate.id)) continue;
        teams.push(candidate);
        selected.set(candidate.id, candidate);
        claimed++;
      }
    }
  }

  // RMR open qualifiers carry every eligible entrant forward. Their seeded
  // sizes are historical field counts and must not truncate the live pool.
  const openQualifierSize =
    competition.tier.slug.startsWith('major:') && competition.tier.slug.includes('open-qualifier')
      ? Math.max(tierSize, competition.competitors.length + teams.length)
      : tierSize;

  if (teams.length > 0) {
    // Some competitions are deliberately assembled in multiple passes. Keep
    // only the number of season-start entries that can coexist with this
    // start-time field, then append unique qualifiers. Besides preventing new
    // overfills, this repairs scheduled competitions created by the faulty
    // academy-integrity backfill before they generate any matches.
    const incomingLimit = Math.min(openQualifierSize, teams.length);
    const retainedLimit = Math.max(0, openQualifierSize - incomingLimit);
    const retained = [...competition.competitors]
      .sort((a, b) => a.id - b.id)
      .slice(0, retainedLimit);
    const retainedTeamIds = new Set(retained.map((competitor) => competitor.teamId));
    const incomingTeams = teams
      .filter(
        (team, index, all) => all.findIndex((candidate) => candidate.id === team.id) === index,
      )
      .filter((team) => !retainedTeamIds.has(team.id))
      .slice(0, openQualifierSize - retained.length);

    await DatabaseClient.prisma.$transaction([
      DatabaseClient.prisma.competitionToTeam.deleteMany({
        where: {
          competitionId: competition.id,
          ...(retained.length
            ? { id: { notIn: retained.map((competitor) => competitor.id) } }
            : {}),
        },
      }),
      ...incomingTeams.map((team) =>
        DatabaseClient.prisma.competitionToTeam.create({
          data: { competitionId: competition.id, teamId: team.id },
        }),
      ),
    ]);
    competition = await DatabaseClient.prisma.competition.findFirst({
      where: { id: competition.id },
      include: Eagers.competition.include,
    });
  }

  if (competition.tier.slug === Constants.TierSlug.LEAGUE_PRO) {
    const proPrestige = Constants.Prestige.findIndex(
      (prestige) => prestige === Constants.TierSlug.LEAGUE_PRO,
    );
    const eplTeams = await DatabaseClient.prisma.team.findMany({
      where: {
        id: { in: competition.competitors.map((competitor) => competitor.teamId) },
      },
      select: {
        id: true,
      },
    });
    await DatabaseClient.prisma.$transaction(
      eplTeams.map((team) =>
        DatabaseClient.prisma.team.update({
          where: { id: team.id },
          data: {
            tier: proPrestige,
            prestige: proPrestige,
          },
        }),
      ),
    );
  }

  // create and start the tournament
  const competitorCount = competition.competitors.length;
  const swissConfig = Constants.TierSwissConfig[competition.tier.slug as Constants.TierSlug];
  const swissTierSize = swissConfig
    ? Math.min(swissConfig.maxTeams, openQualifierSize)
    : openQualifierSize;
  const tournamentSize = Math.min(swissTierSize, competitorCount);
  if (tournamentSize < 4) {
    Engine.Runtime.Instance.log.warn(
      'Skipping %s - %s due to insufficient competitors (%d).',
      competition.federation.name,
      competition.tier.name,
      competitorCount,
    );
    return DatabaseClient.prisma.competition.update({
      where: { id: competition.id },
      data: { status: Constants.CompetitionStatus.COMPLETED },
    });
  }
  const tournamentOptions:
    | Clux.GroupStageOptions
    | Clux.DuelOptions
    | {
        iemGroup: true;
        last: Constants.BracketIdentifier.LOWER;
        short: true;
        skipUpperFinal?: boolean;
      }
    | {
        groupSize: number;
        groupSwiss: true;
        maxLosses: number;
        maxRounds: number;
        maxWins: number;
      }
    | {
        swiss: {
          maxLosses: number;
          maxRounds: number;
          maxWins: number;
        };
      } = swissConfig
    ? {
        swiss: {
          maxLosses: swissConfig.maxLosses,
          maxRounds: swissConfig.maxRounds,
          maxWins: swissConfig.maxWins,
        },
      }
    : competition.tier.groupSize &&
        GROUP_SWISS_TIERS.has(competition.tier.slug as Constants.TierSlug)
      ? {
          groupSize: Math.min(competition.tier.groupSize, tournamentSize),
          groupSwiss: true,
          maxLosses: 2,
          maxRounds: 3,
          maxWins: 2,
        }
      : competition.tier.groupSize
        ? {
            groupSize: Math.min(competition.tier.groupSize, tournamentSize),
            meetTwice: false,
            // ESEA teams level on points are separated by round difference.
            scoresBreak: ESEA_REGULAR_SEASON_TIERS.has(competition.tier.slug as Constants.TierSlug),
          }
        : IEM_GROUP_TIERS.has(competition.tier.slug as Constants.TierSlug)
          ? {
              iemGroup: true,
              last: Constants.BracketIdentifier.LOWER,
              short: true,
              ...(competition.tier.slug === Constants.TierSlug.MAJOR_ASIA_RMR
                ? { skipUpperFinal: true }
                : {}),
            }
          : DOUBLE_ELIMINATION_TIERS.has(competition.tier.slug as Constants.TierSlug)
            ? {
                last: Constants.BracketIdentifier.LOWER,
                short: true,
              }
            : {
                short: true,
                ...(competition.tier.slug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS &&
                competition.federation.slug === Constants.FederationSlug.ESPORTS_ASIA
                  ? { last: Constants.BracketIdentifier.LOWER }
                  : {}),
              };
  const initialTournamentCompetitors = SEEDED_TOURNAMENT_TIERS.has(
    competition.tier.slug as Constants.TierSlug,
  )
    ? seedTournamentCompetitors(competition.competitors, competition).slice(0, tournamentSize)
    : shuffle(competition.competitors).slice(0, tournamentSize);
  const tournamentCompetitors = await separateAcademyPairsAcrossGroups(
    initialTournamentCompetitors,
    tournamentOptions,
  );
  const tournament = new Tournament(tournamentSize, tournamentOptions);

  tournament.addCompetitors(tournamentCompetitors.map((competitor) => competitor.id));
  tournament.start();

  const qualifierDecidingRound = getMajorOpenQualifierDecidingRound(
    competition.tier.slug as Constants.TierSlug,
    competition.federation.slug as Constants.FederationSlug,
    tournamentSize,
  );

  // collect map pool
  const profile = await DatabaseClient.prisma.profile.findFirst();
  const mapPool = await DatabaseClient.prisma.mapPool.findMany({
    where: {
      gameVersion: {
        slug: Util.loadSettings(profile.settings).general.game,
      },
      position: {
        not: null,
      },
    },
    orderBy: {
      position: 'asc',
    },
    include: Eagers.mapPool.include,
  });

  // register matches
  await Promise.all(
    tournament.$base
      .rounds()
      .filter((round) => !qualifierDecidingRound || round[0]?.id.r <= qualifierDecidingRound)
      .map((round) => {
        const randomRoundMap = sample(mapPool)?.gameMap.name || mapPool[0]?.gameMap.name;
        const vetoPlaceholderMap = mapPool[0]?.gameMap.name || randomRoundMap;
        return createMatchdays(round, tournament, competition, randomRoundMap, vetoPlaceholderMap);
      }),
  );

  await syncCompetitionEndDate(competition.id, false, qualifierDecidingRound);

  // Persist seed/group assignments in bulk with the tournament state.
  const result = await DatabaseClient.prisma.$transaction(async (tx) => {
    const seeded = tournament.competitors.map((id) => ({
      id,
      data: {
        seed: tournament.getSeedByCompetitorId(id),
        group: tournament.getGroupByCompetitorId(id),
      },
    }));
    let updated = 0;
    for (const statement of numericUpdateBatches('CompetitionToTeam', seeded))
      updated += await tx.$executeRaw(statement);
    if (updated !== seeded.length) throw new Error('Missing competitor while starting tournament');
    return tx.competition.update({
      where: { id: competition.id },
      data: {
        status: Constants.CompetitionStatus.STARTED,
        tournament: JSON.stringify(tournament.save()),
      },
    });
  });
  const elapsed = performance.now() - startTime;
  if (elapsed >= 100)
    Engine.Runtime.Instance.log.info(
      'Competition start %s / %s: %dms, %d competitors, %d bracket matches',
      competition.tier.slug,
      competition.federation.slug,
      Math.round(elapsed),
      tournament.competitors.length,
      tournament.$base.rounds().flat().length,
    );

  await Promise.all([
    sendMajorOpenQualifierCoachMessage({
      competitionId: competition.id,
      qualifierTierSlug: competition.tier.slug,
      outcome: 'start',
    }),
    sendMajorRmrCoachMessageEvent({
      competitionId: competition.id,
      rmrTierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      rmrLocation: competition.location,
      outcome: 'start',
    }),
    sendMajorChallengersCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome: 'start',
    }),
    (async () => {
      if (competition.tier.slug !== Constants.TierSlug.MAJOR_LEGENDS_STAGE) return null;
      const profile = await DatabaseClient.prisma.profile.findFirst({ select: { teamId: true } });
      if (!profile?.teamId) return null;
      const challengersParticipant = await DatabaseClient.prisma.competitionToTeam.findFirst({
        where: {
          teamId: profile.teamId,
          competition: {
            season: competition.season,
            tier: { slug: Constants.TierSlug.MAJOR_CHALLENGERS_STAGE },
          },
        },
        select: { id: true },
      });
      return sendMajorLegendsCoachMessageEvent({
        competitionId: competition.id,
        tierSlug: competition.tier.slug,
        season: competition.season ?? 0,
        location: competition.location,
        outcome: 'start',
        entryPath: challengersParticipant ? 'promoted' : 'direct',
      });
    })(),
    sendMajorPlayoffsCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome: 'start',
    }),
    sendEseaCashCupCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaOceaniaCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaAsiaOpenCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaAsiaAdvancedCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaEuAmericasOpenCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaEuAmericasIntermediateCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaEuAmericasAdvancedCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendEseaEuAmericasMainCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendIemCologneQualifierCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendIemKrakowQualifierCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendIemCologneCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendBlastFinalsCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome: 'start',
    }),
    sendEslChallengerCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome: 'start',
    }),
    sendEslProLeagueCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendCctGlobalFinalsCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      location: competition.location,
      outcome: 'start',
    }),
    sendIemKrakowCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
    sendCctSeriesCoachMessageEvent({
      competitionId: competition.id,
      tierSlug: competition.tier.slug,
      federationSlug: competition.federation.slug,
      season: competition.season ?? 0,
      outcome: 'start',
    }),
  ]);

  return result;
}

/**
 * Engine loop handler.
 *
 * Sends a scheduled e-mail.
 *
 * @param entry Engine loop input data.
 * @function
 */
export async function onEmailSend(entry: Calendar) {
  const payload = JSON.parse(entry.payload) as Parameters<typeof sendEmail>;
  return sendEmail(...payload);
}

/**
 * Engine loop handler.
 *
 * Runs all actionable items that are required
 * when starting a new season.
 *
 * @function
 */
export async function onSeasonStart() {
  Engine.Runtime.Instance.log.info('Starting the season...');
  return createWelcomeEmail()
    .then(scheduleNextSeasonStart)
    .then(bumpSeasonNumber)
    .then(rotateMapPoolForNewSeason)
    .then(() => syncLeagueSchedule(DatabaseClient.prisma as unknown as PrismaClient))
    .then(createCompetitions)
    .then(incrementAgesSeasonal)
    .then(enforceAcademyMentorLimitSeasonal)
    .then(applySeasonalXpRegression)
    .then(scheduleNpcRegenIntakes)
    .then(syncTiers)
    .then(syncWages);
}

/**
 * Engine loop handler.
 *
 * Simulates an NPC match.
 *
 * @param entry Engine loop input data.
 * @function
 */
export async function onMatchdayNPC(
  entry: Calendar,
  report?: (phase: string, elapsedMs: number) => void,
  options: {
    deferPersistence?: boolean;
    match?: NpcMatchdayRecord;
    careerProfile?: Prisma.ProfileGetPayload<{
      include: { player: { include: { country: true; careerStints: true } } };
    }> | null;
    forcedSeriesScore?: { home: number; away: number };
    simulateMatchStats?: boolean;
    forcedPlayerStats?: { playerId: number; kills: number; deaths: number; assists: number };
  } = {},
) {
  const phase = phaseClock(report);
  const match =
    options.match ??
    (await DatabaseClient.prisma.match.findFirst({
      where: { id: Number(entry.payload) },
      include: NPC_MATCHDAY_INCLUDE,
    }));

  phase('match-read');
  if (!match) {
    Engine.Runtime.Instance.log.warn(
      'Cannot simulate missing match id=%s. Skipping.',
      entry.payload,
    );
    return Promise.resolve();
  }
  if (entry.type === Constants.CalendarEntry.MATCHDAY_USER) {
    Engine.Runtime.Instance.log.debug('Found match(id=%d) with status: %s', match.id, match.status);
  }

  if (match.status !== Constants.MatchStatus.READY) {
    Engine.Runtime.Instance.log.warn(
      'Cannot simulate match. Invalid match state: %s. Skipping.',
      match.status,
    );
    return Promise.resolve();
  }

  // load sim settings if this is a user matchday
  const simulator = new Simulator.Score();
  const careerProfile =
    'careerProfile' in options
      ? options.careerProfile
      : await DatabaseClient.prisma.profile.findFirst({
          include: { player: { include: { country: true, careerStints: true } } },
        });
  // A benched user remains contracted to their team, but their future fixtures
  // are deliberately converted to NPC matchdays. Those matches still need the
  // full simulation pipeline for the active roster; otherwise only the series
  // score is persisted and the team match page has no player statistics.
  const involvesCareerTeam =
    careerProfile?.teamId != null &&
    match.competitors.some((competitor) => competitor.teamId === careerProfile.teamId);
  const simulateNpcMatchStats =
    options.simulateMatchStats === true ||
    Boolean(careerProfile?.simulateNpcMatchStats) ||
    (entry.type === Constants.CalendarEntry.MATCHDAY_NPC && involvesCareerTeam);
  let userMatchdayProfile: Awaited<ReturnType<typeof DatabaseClient.prisma.profile.findFirst>>;

  if (entry.type === Constants.CalendarEntry.MATCHDAY_USER) {
    userMatchdayProfile = careerProfile;
    const settings = Util.loadSettings(careerProfile.settings);
    simulator.mode = settings.general.simulationMode;
    simulator.userPlayerId = careerProfile.playerId;
    const trialCompetitor = careerProfile.trialTeamId
      ? match.competitors.find((competitor) => competitor.teamId === careerProfile.trialTeamId)
      : undefined;
    simulator.userTeamId = trialCompetitor?.teamId ?? careerProfile.teamId;
    if (careerProfile.trialTeamId && careerProfile.player) {
      if (trialCompetitor) {
        trialCompetitor.team.players = [
          ...trialCompetitor.team.players.filter(
            (player) =>
              player.id !== careerProfile.playerId &&
              player.id !== careerProfile.trialReplacedPlayerId,
          ),
          careerProfile.player,
        ];
      }
    }
  }

  // are draws allowed?
  if (!match.competition.tier.groupSize) {
    simulator.allowDraw = false;
  }

  // sim the game
  const [home, away] = match.competitors;
  const simulation =
    match.games.length === 1
      ? {
          maps: [simulator.generate([home.team, away.team])],
          score: null as Simulator.MapScore | null,
        }
      : simulator.generateSeriesDetailed([home.team, away.team], match.games.length);
  if (options.forcedSeriesScore) {
    const requestedHomeWins = Math.max(0, Math.trunc(options.forcedSeriesScore.home));
    const requestedAwayWins = Math.max(0, Math.trunc(options.forcedSeriesScore.away));
    const requiredMaps = Math.min(
      match.games.length,
      Math.max(1, requestedHomeWins + requestedAwayWins),
    );
    const winners = [
      ...Array.from({ length: requestedHomeWins }, () => home.team.id),
      ...Array.from({ length: requestedAwayWins }, () => away.team.id),
    ].slice(0, requiredMaps);
    simulation.maps = winners.map((winnerId, index) => {
      const loserId = winnerId === home.team.id ? away.team.id : home.team.id;
      const loserScore = Math.max(4, 9 - index);
      return { [winnerId]: 13, [loserId]: loserScore };
    });
    simulation.score = {
      [home.team.id]: winners.filter((id) => id === home.team.id).length,
      [away.team.id]: winners.filter((id) => id === away.team.id).length,
    };
  }
  const simulationResult =
    simulation.score ??
    ({
      [home.team.id]: simulation.maps[0][home.team.id],
      [away.team.id]: simulation.maps[0][away.team.id],
    } as Simulator.MapScore);

  // Defensive guard: cup matches cannot end in a draw. In edge cases where
  // sim inputs produce an equal scoreline (e.g. malformed probability table),
  // force a 1-score margin so the bracket can progress deterministically.
  if (!simulator.allowDraw && simulationResult[home.team.id] === simulationResult[away.team.id]) {
    const homeWinsTiebreak = home.team.elo >= away.team.elo;
    if (homeWinsTiebreak) {
      simulationResult[home.team.id] += 1;
    } else {
      simulationResult[away.team.id] += 1;
    }

    if (match.games.length === 1) {
      simulation.maps[0] = { ...simulationResult };
    }
  }

  const simulatedMaps = simulation.maps
    .map((score, idx) => ({
      game: match.games[idx],
      score,
    }))
    .filter((map) => !!map.game);
  const simulatedStats = simulateNpcMatchStats
    ? buildSimulatedMatchEvents({
        away,
        home,
        maps: simulatedMaps,
        matchDate: match.date,
        matchId: match.id,
        requiredPlayer:
          entry.type === Constants.CalendarEntry.MATCHDAY_USER ? careerProfile?.player : undefined,
        requiredTeamId:
          entry.type === Constants.CalendarEntry.MATCHDAY_USER ? simulator.userTeamId : undefined,
        forcedPlayerStats: options.forcedPlayerStats,
      })
    : { events: [], playerIds: [] };

  // check if we need to award earnings to user for a win (only if user has a team)
  if (
    entry.type === Constants.CalendarEntry.MATCHDAY_USER &&
    simulator.userTeamId != null &&
    Simulator.getMatchResult(simulator.userTeamId, simulationResult) === Constants.MatchResult.WIN
  ) {
    const profile = await DatabaseClient.prisma.profile.findFirst();
    if (profile.teamId != null) {
      await DatabaseClient.prisma.team.update({
        where: {
          id: profile.teamId,
        },
        data: {
          earnings: {
            increment: Constants.GameSettings.WIN_AWARD_AMOUNT,
          },
        },
      });
    }
  }

  // apply elo deltas
  const homeActualScore =
    Constants.EloScore[Simulator.getMatchResult(home.team.id, simulationResult)];
  const awayActualScore =
    Constants.EloScore[Simulator.getMatchResult(away.team.id, simulationResult)];
  const deltas = [
    Util.getTeamRankingPointDelta(home.team.elo, away.team.elo, homeActualScore, {
      tierSlug: match.competition?.tier?.slug,
      leagueSlug: match.competition?.tier?.league?.slug,
      competitionFederationId: match.competition?.federationId,
      ownCompetitionFederationId: home.team.competitionFederationId,
      opponentCompetitionFederationId: away.team.competitionFederationId,
      ownTier: home.team.tier,
      opponentTier: away.team.tier,
    }),
    Util.getTeamRankingPointDelta(away.team.elo, home.team.elo, awayActualScore, {
      tierSlug: match.competition?.tier?.slug,
      leagueSlug: match.competition?.tier?.league?.slug,
      competitionFederationId: match.competition?.federationId,
      ownCompetitionFederationId: away.team.competitionFederationId,
      opponentCompetitionFederationId: home.team.competitionFederationId,
      ownTier: away.team.tier,
      opponentTier: home.team.tier,
    }),
  ];

  phase('match-simulation');
  // Deferred (batched) NPC matches commit their XP with the match result.
  const deferredXpUpdates: Array<{ id: number; data: { xp: number } }> | undefined =
    options.deferPersistence ? [] : undefined;
  await XpEconomy.applyMatchXpFromSim({
    collectXpUpdates: deferredXpUpdates,
    matchContext: match,
    matchId: match.id,
    homeTeam: home.team,
    awayTeam: away.team,
    simulationResult,
    allowDraw: simulator.allowDraw,
    profile:
      entry.type === Constants.CalendarEntry.MATCHDAY_USER
        ? {
            id: userMatchdayProfile?.id,
            teamId: simulator.userTeamId,
            playerId: simulator.userPlayerId,
          }
        : undefined,
  });

  phase('match-xp');
  const buildWrites = (
    client: Pick<typeof DatabaseClient.prisma, 'team' | 'match' | 'game' | '$executeRaw'>,
    collector?: MatchWriteCollector,
    bulk?: NpcMatchBulkWrites,
  ) => {
    const numericWrites = (
      table: Parameters<typeof numericUpdateBatches>[0],
      rows: Parameters<typeof numericUpdateBatches>[1],
    ) => {
      if (collector) {
        collector.set(table, [...(collector.get(table) ?? []), ...rows]);
        return [];
      }
      return numericUpdateBatches(table, rows).map((statement) => client.$executeRaw(statement));
    };
    const transaction: Prisma.PrismaPromise<unknown>[] = [
      ...(deferredXpUpdates?.length ? numericWrites('Player', deferredXpUpdates) : []),
    ];
    transaction.push(...(collector
      ? [
          ...numericWrites(
            'Team',
            match.competitors.map((competitor, index) => ({
              id: competitor.team.id,
              data: { elo: Util.clampElo(competitor.team.elo + deltas[index]) },
            })),
          ),
          ...numericWrites('Match', [
            { id: match.id, data: { status: Constants.MatchStatus.COMPLETED } },
          ]),
        ]
      : [
          ...deltas.map((delta, teamIdx) =>
            client.team.update({
              where: {
                id: match.competitors[teamIdx].team.id,
              },
              data: {
                elo: Util.clampElo(match.competitors[teamIdx].team.elo + delta),
              },
            }),
          ),
          client.match.update({
            where: {
              id: Number(entry.payload),
            },
            data: {
              status: Constants.MatchStatus.COMPLETED,
            },
          }),
        ]));

    transaction.push(
      ...numericWrites(
        'MatchToTeam',
        match.competitors.map((competitor) => ({
          id: competitor.id,
          data: {
            score: simulationResult[competitor.team.id],
            result: Simulator.getMatchResult(competitor.team.id, simulationResult),
          },
        })),
      ),
    );
    if (simulateNpcMatchStats) {
      if (bulk) {
        bulk.links.push({ matchId: match.id, playerIds: simulatedStats.playerIds });
      } else {
        transaction.push(
          ...matchPlayerLinkBatches(match.id, simulatedStats.playerIds).map((statement) =>
            client.$executeRaw(statement),
          ),
        );
      }
    }
    if (simulateNpcMatchStats && simulatedMaps.length) {
      if (bulk) {
        bulk.games.push({ matchId: match.id, gameIds: simulatedMaps.map(({ game }) => game.id) });
      } else {
        transaction.push(
          client.game.updateMany({
            where: { id: { in: simulatedMaps.map(({ game }) => game.id) }, matchId: match.id },
            data: { status: Constants.MatchStatus.COMPLETED },
          }),
        );
      }
      transaction.push(
        ...numericWrites(
          'GameToTeam',
          simulatedMaps.flatMap(({ game, score }) =>
            game.teams.map((team) => ({
              id: team.id,
              data: {
                score: score[team.teamId ?? 0],
                result: Simulator.getMatchResult(team.teamId ?? 0, score),
              },
            })),
          ),
        ),
      );
    }

    const scoresEnd = transaction.length;
    if (bulk) {
      for (const event of simulatedStats.events) bulk.events.push(event);
      for (const row of buildSimulatedMatchPlayerGameStats(simulatedStats.events)) {
        bulk.stats.push(row);
      }
      return { transaction, scoresEnd, eventsEnd: transaction.length };
    }
    transaction.push(...createSimulatedMatchEventBatches(simulatedStats.events, client));
    const eventsEnd = transaction.length;
    transaction.push(...createSimulatedMatchPlayerGameStatUpserts(simulatedStats.events, client));
    return { transaction, scoresEnd, eventsEnd };
  };

  // Profile only a small deterministic sample, keeping the fast array
  // transaction path for the other matches. Both paths remain atomic.
  if (options.deferPersistence) {
    const deferred: DeferredNpcMatchPersistence = {
      kind: 'deferred-npc-match-persistence',
      matchId: match.id,
      teamIds: match.competitors.flatMap((competitor) =>
        competitor.teamId == null ? [] : [competitor.teamId],
      ),
      createTransaction: (collector, bulk) =>
        buildWrites(DatabaseClient.prisma, collector, bulk).transaction,
    };
    phase('match-build-writes');
    return deferred;
  }

  const samplePersistence = Boolean(report) && match.id % 100 === 0;
  const writes = samplePersistence ? undefined : buildWrites(DatabaseClient.prisma);
  phase('match-build-writes');
  const persistenceStarted = performance.now();
  const result = samplePersistence
    ? await DatabaseClient.prisma.$transaction(async (tx) => {
        const { transaction, scoresEnd, eventsEnd } = buildWrites(tx);
        let started = performance.now();
        const results: unknown[] = [];
        for (let index = 0; index < transaction.length; index += 1) {
          results.push(await transaction[index]);
          if (
            index + 1 === scoresEnd ||
            index + 1 === eventsEnd ||
            index + 1 === transaction.length
          ) {
            const now = performance.now();
            report?.(
              index + 1 === scoresEnd
                ? 'sample-persist-scores-links'
                : index + 1 === eventsEnd
                  ? 'sample-persist-events'
                  : 'sample-persist-stats',
              now - started,
            );
            started = now;
          }
        }
        return results;
      })
    : await DatabaseClient.prisma.$transaction(writes!.transaction);
  if (samplePersistence) report?.('sample-persist-total', performance.now() - persistenceStarted);
  phase('match-persist');
  if (entry.type === Constants.CalendarEntry.MATCHDAY_USER) {
    await progressActiveFaceitTrial(
      match.competitors.flatMap((competitor) =>
        competitor.teamId == null ? [] : [competitor.teamId],
      ),
    );
  }
  return result;
}

/**
 * Simulate an adjacent run of NPC matchdays in calendar order, then commit
 * independent matches together. A repeated team is a hard boundary: its first
 * match is committed before the second one is even read, so Elo, lineups and
 * every other live database value retain their existing sequential semantics.
 */
export async function onMatchdayNPCBatch(
  entries: Calendar[],
  report?: (phase: string, elapsedMs: number) => void,
) {
  if (!entries.length) return Promise.resolve();
  const matchIds = entries.map((entry) => Number(entry.payload)).filter(Number.isFinite);
  const preflightStarted = performance.now();
  const [preflight, careerProfile] = await Promise.all([
    DatabaseClient.prisma.match.findMany({
      where: { id: { in: matchIds } },
      select: { id: true, competitors: { select: { teamId: true } } },
    }),
    DatabaseClient.prisma.profile.findFirst({
      include: { player: { include: { country: true, careerStints: true } } },
    }),
  ]);
  report?.('match-batch-preflight', performance.now() - preflightStarted);
  const teamIdsByMatchId = new Map(
    preflight.map((match) => [
      match.id,
      match.competitors.flatMap((competitor) =>
        competitor.teamId == null ? [] : [competitor.teamId],
      ),
    ]),
  );

  const segments: Calendar[][] = [];
  let segment: Calendar[] = [];
  let segmentTeamIds = new Set<number>();
  for (const entry of entries) {
    const teamIds = teamIdsByMatchId.get(Number(entry.payload)) ?? [];
    if (segment.length && teamIds.some((teamId) => segmentTeamIds.has(teamId))) {
      segments.push(segment);
      segment = [];
      segmentTeamIds = new Set<number>();
    }
    segment.push(entry);
    teamIds.forEach((teamId) => segmentTeamIds.add(teamId));
  }
  if (segment.length) segments.push(segment);

  for (const currentSegment of segments) {
    const ids = currentSegment.map((entry) => Number(entry.payload)).filter(Number.isFinite);
    const readStarted = performance.now();
    const matches = await DatabaseClient.prisma.match.findMany({
      where: { id: { in: ids } },
      include: NPC_MATCHDAY_INCLUDE,
    });
    const matchesById = new Map(matches.map((match) => [match.id, match]));
    const readElapsed = performance.now() - readStarted;
    report?.('match-read', readElapsed);
    report?.('match-batch-read', readElapsed);

    const deferred: DeferredNpcMatchPersistence[] = [];
    for (const entry of currentSegment) {
      const result = await onMatchdayNPC(entry, report, {
        deferPersistence: true,
        match: matchesById.get(Number(entry.payload)),
        careerProfile,
      });
      if (isDeferredNpcMatchPersistence(result)) deferred.push(result);
    }
    if (!deferred.length) continue;

    for (const persistenceBatch of chunk(deferred, 25)) {
      const persistStarted = performance.now();
      try {
        // Teams are disjoint within this segment. Collect numeric writes across
        // matches while retaining event insertion order and the existing atomic
        // 25-match boundary. Dependent matches still read after this commit.
        // Event, statistic, lineup-link and map-status rows are gathered the
        // same way and written with a handful of multi-row statements, in match
        // order, instead of several statements per match.
        const collector: MatchWriteCollector = new Map();
        const bulk: NpcMatchBulkWrites = { links: [], games: [], events: [], stats: [] };
        const writes = persistenceBatch.flatMap((match) => match.createTransaction(collector, bulk));
        const numericWrites = [...collector].flatMap(([table, rows]) =>
          numericUpdateBatches(table, rows).map((statement) =>
            DatabaseClient.prisma.$executeRaw(statement),
          ),
        );
        await DatabaseClient.prisma.$transaction([
          ...numericWrites,
          ...writes,
          ...createNpcMatchBulkWriteStatements(bulk),
        ]);
      } catch (error) {
        // The batch is atomic. Retry match-by-match so a malformed/stale row
        // keeps the former failure isolation rather than blocking unrelated
        // simulated matches from the same calendar run.
        Engine.Runtime.Instance.log.warn(
          'NPC match batch commit failed (%d matches); retrying sequentially: %s',
          persistenceBatch.length,
          (error as Error).message,
        );
        for (const match of persistenceBatch) {
          await DatabaseClient.prisma.$transaction(match.createTransaction());
        }
      }
      const elapsed = performance.now() - persistStarted;
      report?.('match-persist', elapsed);
      report?.('match-batch-persist', elapsed);
    }
  }

  return Promise.resolve();
}

export async function onPlayerContractExpire(entry: Calendar) {
  const playerId = Number(entry.payload);
  const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  const player = await DatabaseClient.prisma.player.findFirst({
    where: { id: playerId },
    include: { team: { include: { personas: true, parentTeam: true } } },
  });
  if (!player) return Promise.resolve();

  if (player.id !== profile.playerId) return Promise.resolve();

  const oldTeamId = player.teamId;
  const today = profile.date;
  // Expiry events run by local calendar day, so hour offsets on the same day
  // must not make an otherwise-due contract look like it is still active.
  const contractEndsAfterToday =
    player.contractEnd != null && differenceInCalendarDays(player.contractEnd, today) > 0;
  if (oldTeamId == null || contractEndsAfterToday) return;
  const activeTrialTeamId =
    profile.trialTeamId != null && profile.trialTeamId !== oldTeamId
      ? profile.trialTeamId
      : null;

  if (activeTrialTeamId != null) {
    // The parent contract ends, but the separate trial stint continues.
    await DatabaseClient.prisma.careerStint.updateMany({
      where: { playerId: player.id, teamId: oldTeamId, endedAt: null },
      data: { endedAt: today },
    });
  } else {
    await closeOpenCareerStints(DatabaseClient.prisma, player.id, today);
  }

  // Make user free agent again
  await DatabaseClient.prisma.player.update({
    where: { id: player.id },
    data: {
      teamId: null,
      contractEnd: null,
      academyPromotionClause: null,
      academyPromotionTarget: null,
      academyPromotionPlayerId: null,
    },
  });

  const updatedProfile = await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: {
      teamId: activeTrialTeamId,
      faceitRecruitmentOutcome: 'TEAM_EXIT',
      faceitRecruitmentMatches: 0,
      faceitRecruitmentMinimumMatches: 3,
      faceitRecruitmentOutcomeBoost: 5,
    },
    ...Eagers.profile,
  });

  // Revert remaining USER matchdays for the old team back to NPC
  if (oldTeamId != null) {
    await recalculateTeamCountryIdentity(oldTeamId);
    const futureMatches = await DatabaseClient.prisma.match.findMany({
      where: {
        date: { gte: today.toISOString() },
        competitors: { some: { teamId: oldTeamId } },
        ...(activeTrialTeamId != null
          ? { NOT: { competitors: { some: { teamId: activeTrialTeamId } } } }
          : {}),
      },
      select: { id: true },
    });

    const matchIds = futureMatches.map((m) => String(m.id));

    if (matchIds.length) {
      await DatabaseClient.prisma.calendar.updateMany({
        where: {
          payload: { in: matchIds },
          date: { gte: today.toISOString() },
          type: Constants.CalendarEntry.MATCHDAY_USER,
        },
        data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
      });
    }
  }

  // Push profile update to renderer
  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;
  if (mainWindow) {
    mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, updatedProfile);
  }

  const locale = getLocale(profile);
  const team = player.team;
  const persona =
    team?.personas.find((item) => item.role === Constants.PersonaRole.MANAGER) ??
    team?.personas.find((item) => item.role === Constants.PersonaRole.ASSISTANT) ??
    team?.personas[0];

  if (persona && team) {
    const academyFailureContent = team.parentTeamId
      ? `Hey **${player.name}**,\n\nYour academy contract has reached its end. ${player.academyPromotionClause === AcademyPromotionClause.GUARANTEE ? 'The agreed senior-promotion target was not reached over the full stint, so the guarantee was not activated. ' : ''}After reviewing your development and our current roster plans, we have decided not to extend the agreement.\n\nThis ends your time with **${team.name}**. Thank you for the work you put in while you were here.`
      : null;
    const content =
      academyFailureContent ??
      Sqrl.render(locale.templates.ContractExpiredPlayer.CONTENT, {
        profile,
        player,
        team,
      });
    const trialGoodLuck =
      activeTrialTeamId != null && profile.trialTeam
        ? `\n\nGood luck with your trial at **${profile.trialTeam.name}**!`
        : '';
    await sendEmail(
      Sqrl.render(locale.templates.ContractExpiredPlayer.SUBJECT, {
        profile,
        player,
        team,
      }),
      `${content.trimEnd()}${trialGoodLuck}`,
      persona,
      profile.date,
      true,
    );
  }

  return Promise.resolve();
}

/**
 * Engine loop handler.
 *
 * Stops the engine loop when the user has a
 * match to play and lets the renderer know.
 *
 * @param entry Engine loop input data.
 * @function
 */
export async function onMatchdayUser(entry: Calendar) {
  // Load profile (still useful for logging / future logic).
  const profile = await DatabaseClient.prisma.profile.findFirst();
  if (!profile) {
    return Promise.resolve();
  }

  // Skip if this match has already been played.
  const match = await DatabaseClient.prisma.match.findFirst({
    where: {
      id: Number(entry.payload),
    },
  });

  if (!match || match.status === Constants.MatchStatus.COMPLETED) {
    return Promise.resolve();
  }

  Engine.Runtime.Instance.log.info(
    'User matchday detected on %s (player career). Stopping engine loop...',
    format(entry.date, Constants.Settings.calendar.calendarDateFormat),
  );

  // Returning false tells the engine loop to halt and hand control to the renderer.
  return Promise.resolve(false);
}

export async function onTransferOfferExpiryCheck(entry: Calendar) {
  const prisma = DatabaseClient.prisma;

  const profile = await prisma.profile.findFirst(Eagers.profile);
  if (!profile) return Promise.resolve();

  const now = profile.date;
  const transferId = Number(entry.payload || 0);
  if (!transferId) return Promise.resolve();

  const transfer = await prisma.transfer.findFirst({
    where: { id: transferId },
    include: {
      ...Eagers.transfer.include,
      offers: { orderBy: { id: 'desc' } },
      from: { include: { personas: true } },
    },
  });
  if (!transfer) return Promise.resolve();

  // Only handle user-targeted pending transfers
  if (transfer.playerId !== profile.playerId) return Promise.resolve();
  if (transfer.status !== Constants.TransferStatus.PLAYER_PENDING) return Promise.resolve();

  const pendingOffer = transfer.offers.find(
    (o) => o.status === Constants.TransferStatus.PLAYER_PENDING,
  );
  if (!pendingOffer?.expiresAt) return Promise.resolve();

  const daysLeft = differenceInDays(pendingOffer.expiresAt, now);

  if (daysLeft > 1) return Promise.resolve();

  const isTrialOffer = pendingOffer.offerType === 'TRIAL';

  if (daysLeft === 1 && isTrialOffer) {
    const persona =
      transfer.from?.personas?.find(
        (p) =>
          p.role === Constants.PersonaRole.MANAGER || p.role === Constants.PersonaRole.ASSISTANT,
      ) ?? transfer.from?.personas?.[0];
    if (persona) {
      await sendEmail(
        `Trial Offer Follow-up from ${transfer.from.name}`,
        getTrialReminderResponse(pendingOffer.trialBand),
        persona,
        now,
        true,
      );
    }
    WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
    Engine.Runtime.Instance.stop();
    // Returning false tells the calendar tick to terminate before onTickEnd
    // advances the in-game date. Without this, the reminder tick advances to
    // the expiry day and the offer can be processed twice.
    return Promise.resolve(false);
  }

  // Exactly 1 day before expiry: pause the calendar loop
  if (daysLeft === 1) {
    Engine.Runtime.Instance.stop();
    return Promise.resolve();
  }

  const isExtension = profile.teamId != null && transfer.from?.id === profile.teamId;

  await prisma.$transaction(async (tx) => {
    await tx.offer.updateMany({
      where: {
        id: pendingOffer.id,
        status: Constants.TransferStatus.PLAYER_PENDING,
      },
      data: { status: Constants.TransferStatus.EXPIRED },
    });

    await tx.transfer.updateMany({
      where: {
        id: transfer.id,
        status: Constants.TransferStatus.PLAYER_PENDING,
      },
      data: { status: Constants.TransferStatus.EXPIRED },
    });
  });

  if (!isExtension) {
    const recovery =
      pendingOffer.offerType === 'TRIAL'
        ? { outcome: 'TRIAL_EXPIRED', boost: 0 }
        : pendingOffer.offerType === 'TRIAL_CONTRACT'
          ? { outcome: 'TRIAL_CONTRACT_EXPIRED', boost: 10 }
          : { outcome: 'PERMANENT_EXPIRED', boost: 5 };
    await prisma.profile.update({
      where: { id: profile.id },
      data: {
        faceitRecruitmentOutcome: recovery.outcome,
        faceitRecruitmentMatches: 0,
        faceitRecruitmentMinimumMatches: 3,
        faceitRecruitmentOutcomeBoost: recovery.boost,
      },
    });
  }

  WindowManager.sendAll(Constants.IPCRoute.TRANSFER_UPDATE);
  return Promise.resolve();
}

async function scheduleOfferPauseAndExpiry(transferId: number, expiresAt: Date) {
  const prisma = DatabaseClient.prisma;

  const type = Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK;
  const payload = String(transferId);

  const pauseAt = addDays(expiresAt, -1);

  await prisma.calendar.upsert({
    where: {
      date_type_payload: {
        date: pauseAt.toISOString(),
        type,
        payload,
      },
    },
    update: {},
    create: {
      date: pauseAt.toISOString(),
      type,
      payload,
    },
  });

  await prisma.calendar.upsert({
    where: {
      date_type_payload: {
        date: expiresAt.toISOString(),
        type,
        payload,
      },
    },
    update: {},
    create: {
      date: expiresAt.toISOString(),
      type,
      payload,
    },
  });
}

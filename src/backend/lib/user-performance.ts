import { Constants, Util } from '@liga/shared';
import { Prisma } from '@prisma/client';
import DatabaseClient from './database-client';
import { backfillMissingMatchPlayerGameStats } from './match-player-game-stats';

export const USER_PERFORMANCE_SETTINGS = {
  mapLimit: 15,
  matchLimit: 10,
  minimumMaps: 8,
  minimumMatches: 5,
  graceDays: 30,
  severeScore: 0.3,
  criticalRating: 0.8,
  criticalRatingMinimumMaps: 10,
} as const;

type PerformanceRole = 'RIFLER' | 'AWPER' | 'IGL';

type RoleProfile = {
  floor: number;
  target: number;
  weights: { individual: number; team: number; trend: number };
};

type TierProfile = {
  ratingAdjustment: number;
  poorScore: number;
  secureScore: number;
  poorReviewsRequired: number;
  severeReviewsRequired: number;
  benchChanceBonus: number;
};

const TIER_PROFILES: Record<string, TierProfile> = {
  'league:open': {
    ratingAdjustment: -0.04,
    poorScore: 0.47,
    secureScore: 0.53,
    poorReviewsRequired: 3,
    severeReviewsRequired: 2,
    benchChanceBonus: -5,
  },
  'league:intermediate': {
    ratingAdjustment: -0.02,
    poorScore: 0.49,
    secureScore: 0.54,
    poorReviewsRequired: 3,
    severeReviewsRequired: 2,
    benchChanceBonus: 0,
  },
  'league:main': {
    ratingAdjustment: 0,
    poorScore: 0.5,
    secureScore: 0.55,
    poorReviewsRequired: 3,
    severeReviewsRequired: 2,
    benchChanceBonus: 0,
  },
  'league:advanced': {
    ratingAdjustment: 0.03,
    poorScore: 0.53,
    secureScore: 0.58,
    poorReviewsRequired: 2,
    severeReviewsRequired: 1,
    benchChanceBonus: 10,
  },
  'league:pro': {
    ratingAdjustment: 0.05,
    poorScore: 0.56,
    secureScore: 0.6,
    poorReviewsRequired: 2,
    severeReviewsRequired: 1,
    benchChanceBonus: 15,
  },
};

const ROLE_PROFILES: Record<PerformanceRole, RoleProfile> = {
  RIFLER: {
    floor: 0.78,
    target: 1.05,
    weights: { individual: 0.7, team: 0.2, trend: 0.1 },
  },
  AWPER: {
    floor: 0.82,
    target: 1.1,
    weights: { individual: 0.7, team: 0.2, trend: 0.1 },
  },
  IGL: {
    floor: 0.72,
    target: 0.95,
    weights: { individual: 0.3, team: 0.55, trend: 0.15 },
  },
};

export type UserPerformanceEvaluation = {
  role: PerformanceRole;
  tierSlug: string;
  maps: number;
  matches: number;
  rating: number | null;
  recentFiveRating: number | null;
  previousRating: number | null;
  ratingTrend: number | null;
  actualPoints: number;
  actualWinRate: number | null;
  expectedPoints: number;
  expectedWinRate: number | null;
  resultsDelta: number | null;
  individualScore: number;
  teamScore: number;
  trendScore: number;
  performanceScore: number;
  poorScore: number;
  secureScore: number;
  poorReviewsRequired: number;
  severeReviewsRequired: number;
  benchChanceBonus: number;
  hasEnoughEvidence: boolean;
};

export type UserPerformanceReview = {
  previousPoorStreak: number;
  poorStreak: number;
  recovered: boolean;
  warningLevel: 0 | 1 | 2;
  benchEligible: boolean;
  severe: boolean;
  benchChance: number;
};

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function normalizePerformanceRole(role: unknown): PerformanceRole {
  const normalized = String(role ?? '').toUpperCase();
  if (normalized === 'IGL') return 'IGL';
  if (normalized === 'AWPER' || normalized === 'SNIPER') return 'AWPER';
  return 'RIFLER';
}

export function getUserPerformanceRoleProfile(role: unknown) {
  return ROLE_PROFILES[normalizePerformanceRole(role)];
}

function getTierProfile(tierSlug: unknown) {
  const normalized = String(tierSlug ?? 'league:main')
    .toLowerCase()
    .replace(/:playoffs$/, '');
  return {
    tierSlug: TIER_PROFILES[normalized] ? normalized : 'league:main',
    profile: TIER_PROFILES[normalized] ?? TIER_PROFILES['league:main'],
  };
}

function weightedAverage(values: number[]) {
  if (!values.length) return null;
  let total = 0;
  let totalWeight = 0;
  values.forEach((value, index) => {
    const weight = values.length === 1 ? 1 : 2 - index / (values.length - 1);
    total += value * weight;
    totalWeight += weight;
  });
  return total / totalWeight;
}

function plainAverage(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function expectedMatchPoints(teamElo: number, opponentElo: number) {
  return 1 / (1 + 10 ** ((opponentElo - teamElo) / 400));
}

export function scoreUserPerformance(input: {
  role: unknown;
  tierSlug?: unknown;
  ratings: number[];
  actualPoints: number;
  expectedPoints: number;
  matches: number;
}): UserPerformanceEvaluation {
  const role = normalizePerformanceRole(input.role);
  const profile = ROLE_PROFILES[role];
  const tier = getTierProfile(input.tierSlug);
  const rating = weightedAverage(input.ratings);
  const recentFiveRating = plainAverage(input.ratings.slice(0, 5));
  const previousRating = plainAverage(input.ratings.slice(5, 15));
  const ratingTrend =
    recentFiveRating != null && previousRating != null ? recentFiveRating - previousRating : null;
  const actualWinRate = input.matches ? input.actualPoints / input.matches : null;
  const expectedWinRate = input.matches ? input.expectedPoints / input.matches : null;
  const resultsDelta =
    actualWinRate != null && expectedWinRate != null ? actualWinRate - expectedWinRate : null;

  const individualScore =
    rating == null
      ? 0.5
      : clamp01(
          (rating - (profile.floor + tier.profile.ratingAdjustment)) /
            (profile.target - profile.floor),
        );
  // Meeting Elo expectations scores 0.60. Falling 30 percentage points short
  // scores zero; exceeding expectations by 20 points scores one.
  const teamScore = resultsDelta == null ? 0.5 : clamp01((resultsDelta + 0.3) / 0.5);
  // A 15-point rating downswing scores zero and a 15-point upswing scores one.
  const trendScore = ratingTrend == null ? 0.5 : clamp01((ratingTrend + 0.15) / 0.3);
  const performanceScore =
    individualScore * profile.weights.individual +
    teamScore * profile.weights.team +
    trendScore * profile.weights.trend;

  return {
    role,
    tierSlug: tier.tierSlug,
    maps: input.ratings.length,
    matches: input.matches,
    rating,
    recentFiveRating,
    previousRating,
    ratingTrend,
    actualPoints: input.actualPoints,
    actualWinRate,
    expectedPoints: input.expectedPoints,
    expectedWinRate,
    resultsDelta,
    individualScore,
    teamScore,
    trendScore,
    performanceScore,
    poorScore: tier.profile.poorScore,
    secureScore: tier.profile.secureScore,
    poorReviewsRequired: tier.profile.poorReviewsRequired,
    severeReviewsRequired: tier.profile.severeReviewsRequired,
    benchChanceBonus: tier.profile.benchChanceBonus,
    hasEnoughEvidence:
      input.ratings.length >= USER_PERFORMANCE_SETTINGS.minimumMaps &&
      input.matches >= USER_PERFORMANCE_SETTINGS.minimumMatches,
  };
}

export function reviewUserPerformance(
  evaluation: UserPerformanceEvaluation,
  previousPoorStreak: number,
): UserPerformanceReview {
  if (!evaluation.hasEnoughEvidence) {
    return {
      previousPoorStreak,
      poorStreak: previousPoorStreak,
      recovered: false,
      warningLevel: 0,
      benchEligible: false,
      severe: false,
      benchChance: 0,
    };
  }

  let poorStreak = previousPoorStreak;
  if (evaluation.performanceScore >= evaluation.secureScore) poorStreak = 0;
  else if (evaluation.performanceScore >= evaluation.poorScore) {
    poorStreak = Math.max(0, previousPoorStreak - 1);
  } else poorStreak = previousPoorStreak + 1;

  const { severe, benchEligible } = getUserPerformanceBenchEligibility(evaluation, poorStreak);
  const baseChance =
    evaluation.performanceScore < 0.3 ? 85 : evaluation.performanceScore < 0.4 ? 55 : 25;
  const benchChance = benchEligible
    ? Math.max(
        5,
        Math.min(
          95,
          baseChance +
            evaluation.benchChanceBonus +
            Math.max(0, poorStreak - evaluation.poorReviewsRequired) * 10,
        ),
      )
    : 0;

  return {
    previousPoorStreak,
    poorStreak,
    recovered: previousPoorStreak > 0 && poorStreak === 0,
    warningLevel:
      poorStreak >= Math.max(1, evaluation.poorReviewsRequired - 1) ? 2 : poorStreak === 1 ? 1 : 0,
    benchEligible,
    severe,
    benchChance,
  };
}

export function getUserPerformanceBenchEligibility(
  evaluation: UserPerformanceEvaluation,
  poorStreak: number,
) {
  const tierRatingAdjustment = getTierProfile(evaluation.tierSlug).profile.ratingAdjustment;
  const criticalRating =
    evaluation.maps >= USER_PERFORMANCE_SETTINGS.criticalRatingMinimumMaps &&
    evaluation.rating != null &&
    evaluation.rating < USER_PERFORMANCE_SETTINGS.criticalRating + tierRatingAdjustment;
  const severe =
    evaluation.performanceScore < USER_PERFORMANCE_SETTINGS.severeScore || criticalRating;
  return {
    severe,
    benchEligible:
      evaluation.hasEnoughEvidence &&
      (poorStreak >= evaluation.poorReviewsRequired ||
        (severe && poorStreak >= evaluation.severeReviewsRequired)),
  };
}

export async function evaluateUserPerformance(params: {
  playerId: number;
  teamId: number;
  role: unknown;
  since?: Date | null;
}) {
  const { playerId, teamId, role, since = null } = params;
  await backfillMissingMatchPlayerGameStats();
  const sinceSql = since ? Prisma.sql`AND m."date" >= ${since.toISOString()}` : Prisma.empty;
  const rows = await DatabaseClient.prisma.$queryRaw<
    Array<{ kills: number; deaths: number; assists: number }>
  >(Prisma.sql`
    SELECT
      s."kills" AS "kills",
      s."deaths" AS "deaths",
      s."assists" AS "assists"
    FROM "MatchPlayerGameStat" s
    INNER JOIN "Match" m ON m."id" = s."matchId"
    WHERE s."playerId" = ${playerId}
      AND m."status" = ${Constants.MatchStatus.COMPLETED}
      AND m."competitionId" IS NOT NULL
      AND m."matchType" <> 'FACEIT_PUG'
      ${sinceSql}
      AND EXISTS (
        SELECT 1 FROM "MatchToTeam" mt
        WHERE mt."matchId" = m."id" AND mt."teamId" = ${teamId}
      )
    ORDER BY m."date" DESC, s."gameKey" DESC
    LIMIT ${USER_PERFORMANCE_SETTINGS.mapLimit}
  `);
  const ratings = rows.map((row) =>
    Util.getPlayerRating(Number(row.kills), Number(row.deaths), Number(row.assists)),
  );

  const matches = await DatabaseClient.prisma.match.findMany({
    where: {
      status: Constants.MatchStatus.COMPLETED,
      competitionId: { not: null },
      matchType: { not: 'FACEIT_PUG' },
      ...(since ? { date: { gte: since.toISOString() } } : {}),
      players: { some: { id: playerId } },
      competitors: { some: { teamId } },
    },
    select: {
      competitors: {
        select: { teamId: true, result: true, team: { select: { elo: true } } },
      },
    },
    orderBy: { date: 'desc' },
    take: USER_PERFORMANCE_SETTINGS.matchLimit,
  });
  const userTeam = await DatabaseClient.prisma.team.findUnique({
    where: { id: teamId },
    select: { elo: true, tier: true },
  });
  const teamElo = Number(userTeam?.elo ?? 1000);
  let actualPoints = 0;
  let expectedPoints = 0;
  for (const match of matches) {
    const user = match.competitors.find((competitor) => competitor.teamId === teamId);
    const opponent = match.competitors.find((competitor) => competitor.teamId !== teamId);
    if (user?.result === Constants.MatchResult.WIN) actualPoints += 1;
    else if (user?.result === Constants.MatchResult.DRAW) actualPoints += 0.5;
    expectedPoints += expectedMatchPoints(teamElo, Number(opponent?.team?.elo ?? 1000));
  }

  return scoreUserPerformance({
    role,
    tierSlug:
      typeof userTeam?.tier === 'number' ? Constants.Prestige[userTeam.tier] : 'league:main',
    ratings,
    actualPoints,
    expectedPoints,
    matches: matches.length,
  });
}

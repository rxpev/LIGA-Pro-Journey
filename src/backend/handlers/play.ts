/**
 * Play IPC handlers.
 *
 * @module
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import log from 'electron-log';
import { ipcMain } from 'electron';
import { flatten, merge, sample } from 'lodash';
import { Constants, Eagers, Util } from '@liga/shared';
import Tournament from '@liga/shared/tournament';
import { saveFaceitResult } from '@liga/backend/lib/save-result';
import { persistMatchPlayerGameStats } from '@liga/backend/lib/match-player-game-stats';
import * as XpEconomy from '@liga/backend/lib/xp-economy';
import { getMajorOpenQualifierConfig } from '@liga/backend/lib/major-open-qualifier-coach-messages';
import { getMajorRmrConfig } from '@liga/backend/lib/major-rmr-coach-messages';
import {
  DatabaseClient,
  ArenaMode,
  Game,
  Scorebot,
  sealActiveSaveIntegrity,
  Simulator,
  WindowManager,
  Worldgen,
} from '@liga/backend/lib';

let exhibitionRootSavePromise: Promise<string> | null = null;

type TournamentRevealPayload = {
  outcome: 'qualified' | 'champions' | 'eliminated' | 'playoffs' | 'promoted';
  tournamentName: string;
  startDate: string;
  endDate: string | null;
  teamName: string;
  teamBlazon: string | null;
  background:
    | 'blast'
    | 'cct'
    | 'cct-global'
    | 'cologne'
    | 'esea'
    | 'esl-challenger'
    | 'esl-pro-league'
    | 'krakow'
    | 'major'
    | 'major-challengers'
    | 'rmr';
  thumbnail: string;
  placement?: string | null;
  postgameMatchId: number;
  fireworks: boolean;
};

function getBracketRound(payload: string) {
  try {
    const round = Number((JSON.parse(payload) as { r?: number }).r);
    return Number.isFinite(round) ? round : null;
  } catch (_) {
    return null;
  }
}

async function getQualifierReveal(params: {
  match: Prisma.MatchGetPayload<typeof Eagers.match>;
  userTeamId: number | null;
  userWon: boolean;
  scoreByTeamId: Record<number, number>;
}): Promise<TournamentRevealPayload | null> {
  const { match, userTeamId, userWon, scoreByTeamId } = params;
  const tierSlug = match.competition?.tier.slug;
  const config =
    tierSlug === Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER
      ? {
          eventName: 'IEM Cologne',
          targetTier: Constants.TierSlug.IEM_COLOGNE_GROUP_A,
          background: 'cologne' as const,
        }
      : tierSlug === Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER
        ? {
            eventName: 'IEM Krakow',
            targetTier: Constants.TierSlug.IEM_KRAKOW_GROUP_A,
            background: 'krakow' as const,
          }
        : null;

  if (!config || !match.competition || !userTeamId) return null;
  const team = match.competitors.find((competitor) => competitor.teamId === userTeamId)?.team;
  if (!team) return null;

  let outcome: TournamentRevealPayload['outcome'] = 'eliminated';
  let displayedCompetition = match.competition;
  if (userWon) {
    const currentRound = getBracketRound(match.payload);
    if (currentRound == null) return null;
    const competitionMatches = await DatabaseClient.prisma.match.findMany({
      where: { competitionId: match.competition.id },
      select: { payload: true },
    });
    const finalRound = Math.max(
      ...competitionMatches.flatMap((item) => {
        const round = getBracketRound(item.payload);
        return round == null ? [] : [round];
      }),
    );
    if (currentRound !== finalRound) return null;

    outcome = 'qualified';
    displayedCompetition =
      (await DatabaseClient.prisma.competition.findFirst({
        where: {
          season: match.competition.season,
          tier: { slug: config.targetTier },
        },
        include: Eagers.competition.include,
      })) ?? match.competition;
  }

  const [startEntry, endEntry, dateBounds] = await Promise.all([
    DatabaseClient.prisma.calendar.findFirst({
      where: {
        type: Constants.CalendarEntry.COMPETITION_START,
        payload: String(displayedCompetition.id),
      },
      orderBy: { date: 'asc' },
    }),
    DatabaseClient.prisma.calendar.findFirst({
      where: {
        type: Constants.CalendarEntry.COMPETITION_END,
        payload: String(displayedCompetition.id),
      },
      orderBy: { date: 'desc' },
    }),
    DatabaseClient.prisma.match.aggregate({
      where: { competitionId: displayedCompetition.id },
      _min: { date: true },
      _max: { date: true },
    }),
  ]);
  const startDate = startEntry?.date ?? dateBounds._min.date ?? match.date;
  const endDate = endEntry?.date ?? dateBounds._max.date ?? startDate;
  const year = startDate.getFullYear();
  let placement: string | null = null;
  if (outcome === 'eliminated' && match.competition.tournament) {
    const tournament = Tournament.restore(JSON.parse(match.competition.tournament));
    scoreTournamentMatch(tournament, match.competition, match, scoreByTeamId);
    placement = getTournamentPlacement({
      tournament,
      competition: match.competition,
      userTeamId,
      knockout: true,
    });
  }

  return {
    outcome,
    tournamentName:
      outcome === 'qualified'
        ? `${config.eventName} ${year}`
        : `${config.eventName} Open Qualifier ${year}`,
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
    teamName: team.name,
    teamBlazon: team.blazon,
    background: config.background,
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
    placement,
    postgameMatchId: match.id,
    fireworks: outcome === 'qualified',
  };
}

const ESEA_REGULAR_TIERS = new Set<string>([
  Constants.TierSlug.LEAGUE_OPEN,
  Constants.TierSlug.LEAGUE_INTERMEDIATE,
  Constants.TierSlug.LEAGUE_MAIN,
  Constants.TierSlug.LEAGUE_ADVANCED,
]);

const ESEA_PLAYOFF_TIERS = new Set<string>([
  Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS,
  Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS,
  Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS,
]);

const ESEA_DIVISION_NAMES: Partial<Record<Constants.TierSlug, string>> = {
  [Constants.TierSlug.LEAGUE_OPEN]: 'ESEA Open',
  [Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS]: 'ESEA Open Playoffs',
  [Constants.TierSlug.LEAGUE_INTERMEDIATE]: 'ESEA Intermediate',
  [Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS]: 'ESEA Intermediate Playoffs',
  [Constants.TierSlug.LEAGUE_MAIN]: 'ESEA Main',
  [Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS]: 'ESEA Main Playoffs',
  [Constants.TierSlug.LEAGUE_ADVANCED]: 'ESEA Advanced',
  [Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS]: 'ESEA Advanced Playoffs',
};

function formatKnockoutPlacement(position: number, size: number) {
  let start = 1;
  let count = 1;
  while (start <= size) {
    const end = Math.min(size, start + count - 1);
    if (position >= start && position <= end) {
      const label =
        start === end
          ? Util.toOrdinalSuffix(start)
          : `${Util.toOrdinalSuffix(start)}–${Util.toOrdinalSuffix(end)}`;
      return `${label} place`;
    }
    start = end + 1;
    if (start > 2) count *= 2;
  }
  return `${Util.toOrdinalSuffix(position)} place`;
}

function scoreTournamentMatch(
  tournament: Tournament,
  competition: Prisma.MatchGetPayload<typeof Eagers.match>['competition'],
  match: Prisma.MatchGetPayload<typeof Eagers.match>,
  scoreByTeamId: Record<number, number>,
) {
  if (!competition) return;
  try {
    const bracketMatch = tournament.$base.findMatch(JSON.parse(match.payload));
    if (!bracketMatch) return;
    const scores = bracketMatch.p.map((seed: number) => {
      const competitorId = tournament.getCompetitorBySeed(seed);
      const competitor = competition.competitors.find((entry) => entry.id === competitorId);
      return competitor?.teamId == null ? 0 : (scoreByTeamId[competitor.teamId] ?? 0);
    });
    tournament.$base.score(bracketMatch.id, scores);
  } catch (_) {
    // The devtools end-of-day path may already have persisted this score.
  }
}

function getTournamentPlacement(params: {
  tournament: Tournament;
  competition: NonNullable<Prisma.MatchGetPayload<typeof Eagers.match>['competition']>;
  userTeamId: number;
  knockout: boolean;
}) {
  const competitor = params.competition.competitors.find(
    (entry) => entry.teamId === params.userTeamId,
  );
  if (!competitor) return null;
  const seed = params.tournament.getSeedByCompetitorId(competitor.id);
  const standing = params.tournament.$base.results().find((entry) => entry.seed === seed);
  const position = standing?.gpos || standing?.pos || competitor.position;
  if (!position) return null;
  return params.knockout
    ? formatKnockoutPlacement(position, params.tournament.size)
    : `${Util.toOrdinalSuffix(position)} place`;
}

function getEseaPromotionTarget(tierSlug: Constants.TierSlug, federationSlug: string) {
  if (tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS) return 'ESL Pro League';
  if (tierSlug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS) return 'ESEA Advanced';
  if (tierSlug === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS) return 'ESEA Main';
  if (tierSlug === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS) {
    const skipsMiddleDivisions = [
      Constants.FederationSlug.ESPORTS_ASIA,
      Constants.FederationSlug.ESPORTS_OCE,
    ].includes(federationSlug as Constants.FederationSlug);
    return skipsMiddleDivisions ? 'ESEA Advanced' : 'ESEA Intermediate';
  }
  return null;
}

function isEseaPromotionWin(params: {
  tierSlug: Constants.TierSlug;
  federationSlug: string;
  round: number;
  payload: string;
}) {
  const { tierSlug, federationSlug, round, payload } = params;
  if (
    tierSlug === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS ||
    tierSlug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS
  ) {
    return round === 1;
  }
  if (tierSlug === Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS) {
    return round === (federationSlug === Constants.FederationSlug.ESPORTS_OCE ? 2 : 1);
  }
  if (tierSlug !== Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS) return false;
  if (federationSlug === Constants.FederationSlug.ESPORTS_EUROPA) return round === 1;
  if (federationSlug === Constants.FederationSlug.ESPORTS_AMERICAS) return round === 2;
  if (federationSlug === Constants.FederationSlug.ESPORTS_OCE) return round === 3;
  if (federationSlug === Constants.FederationSlug.ESPORTS_ASIA) {
    try {
      const id = JSON.parse(payload) as { r?: number; s?: number };
      return id.r === 3 && id.s === Constants.BracketIdentifier.LOWER;
    } catch (_) {
      return false;
    }
  }
  return false;
}

async function getCompetitionDates(competitionId: number, fallback: Date) {
  const [startEntry, endEntry, bounds] = await Promise.all([
    DatabaseClient.prisma.calendar.findFirst({
      where: { type: Constants.CalendarEntry.COMPETITION_START, payload: String(competitionId) },
      orderBy: { date: 'asc' },
    }),
    DatabaseClient.prisma.calendar.findFirst({
      where: { type: Constants.CalendarEntry.COMPETITION_END, payload: String(competitionId) },
      orderBy: { date: 'desc' },
    }),
    DatabaseClient.prisma.match.aggregate({
      where: { competitionId },
      _min: { date: true },
      _max: { date: true },
    }),
  ]);
  return {
    start: startEntry?.date ?? bounds._min.date ?? fallback,
    end: endEntry?.date ?? bounds._max.date ?? fallback,
  };
}

async function getEseaReveal(params: {
  match: Prisma.MatchGetPayload<typeof Eagers.match>;
  userTeamId: number | null;
  userWon: boolean;
  scoreByTeamId: Record<number, number>;
}): Promise<TournamentRevealPayload | null> {
  const { match, userTeamId, userWon, scoreByTeamId } = params;
  const competition = match.competition;
  const tierSlug = competition?.tier.slug as Constants.TierSlug | undefined;
  if (
    !competition ||
    !tierSlug ||
    !userTeamId ||
    (!ESEA_REGULAR_TIERS.has(tierSlug) && !ESEA_PLAYOFF_TIERS.has(tierSlug))
  ) {
    return null;
  }
  const team = match.competitors.find((entry) => entry.teamId === userTeamId)?.team;
  if (!team) return null;

  let outcome: TournamentRevealPayload['outcome'] | null = null;
  let tournamentName = ESEA_DIVISION_NAMES[tierSlug] ?? competition.tier.name;
  let displayedCompetitionId = competition.id;
  let displayedDateFallback = match.date;
  let placement: string | null = null;
  let background: TournamentRevealPayload['background'] = 'esea';
  let thumbnail = '';
  const qualifyForCct = async () => {
    const cctTier =
      competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE
        ? Constants.TierSlug.CCT_OCE_SERIES
        : Constants.TierSlug.CCT_SERIES;
    const cctCompetition = await DatabaseClient.prisma.competition.findFirst({
      where: {
        season: competition.season,
        federationId: competition.federationId,
        tier: { slug: cctTier },
      },
      include: Eagers.competition.include,
    });
    outcome = 'qualified';
    tournamentName = 'CCT Series';
    displayedCompetitionId = cctCompetition?.id ?? competition.id;
    background = 'cct';
    const regionSuffix =
      competition.federation.slug === Constants.FederationSlug.ESPORTS_EUROPA
        ? 'eu'
        : competition.federation.slug === Constants.FederationSlug.ESPORTS_AMERICAS
          ? 'am'
          : competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE
            ? 'oce'
            : 'as';
    thumbnail = `resources://competitions/thumbnail/cct-${regionSuffix}.png`;
  };
  const qualifyForEslChallenger = async () => {
    const challenger = await DatabaseClient.prisma.competition.findFirst({
      where: {
        season: competition.season,
        tier: { slug: Constants.TierSlug.ESL_CHALLENGER },
        federation: { slug: Constants.FederationSlug.ESPORTS_WORLD },
      },
      include: Eagers.competition.include,
    });
    outcome = 'qualified';
    tournamentName = 'ESL Challenger';
    displayedCompetitionId = challenger?.id ?? competition.id;
    background = 'esl-challenger';
    thumbnail = '';
  };

  if (ESEA_REGULAR_TIERS.has(tierSlug)) {
    if (!competition.tournament) return null;
    const tournament = Tournament.restore(JSON.parse(competition.tournament));
    if (!tournament.$base.isDone()) {
      scoreTournamentMatch(tournament, competition, match, scoreByTeamId);
    }
    if (!tournament.$base.isDone()) return null;

    const userCompetitor = competition.competitors.find((entry) => entry.teamId === userTeamId);
    if (!userCompetitor) return null;
    const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
    const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
    const position = standing?.pos ?? Number.MAX_SAFE_INTEGER;
    const playoffTier = `${tierSlug}:playoffs` as Constants.TierSlug;
    const playoffCompetition = await DatabaseClient.prisma.competition.findFirst({
      where: {
        season: competition.season,
        federationId: competition.federationId,
        tier: { slug: playoffTier },
      },
      include: Eagers.competition.include,
    });
    const playoffSize = playoffCompetition
      ? Util.getLeagueTierSize(
          playoffTier,
          competition.federation.slug as Constants.FederationSlug,
          playoffCompetition.tier.size,
        )
      : 0;
    if (position <= playoffSize) {
      outcome = 'playoffs';
      tournamentName = `${ESEA_DIVISION_NAMES[tierSlug]} Playoffs`;
      displayedCompetitionId = playoffCompetition?.id ?? competition.id;
      displayedDateFallback = playoffCompetition
        ? new Date(
            match.date.getTime() + playoffCompetition.tier.triggerOffsetDays * 24 * 60 * 60 * 1000,
          )
        : match.date;
    } else {
      const asiaOpenCctQualified =
        tierSlug === Constants.TierSlug.LEAGUE_OPEN &&
        competition.federation.slug === Constants.FederationSlug.ESPORTS_ASIA &&
        position <= 12;
      if (asiaOpenCctQualified) {
        await qualifyForCct();
      } else {
        outcome = 'eliminated';
        placement = getTournamentPlacement({
          tournament,
          competition,
          userTeamId,
          knockout: false,
        });
      }
    }
  } else {
    const round = getBracketRound(match.payload);
    if (round == null) return null;
    let playoffTournament: Tournament | null = null;
    let playoffPlacement: string | null = null;
    if (competition.tournament) {
      playoffTournament = Tournament.restore(JSON.parse(competition.tournament));
      scoreTournamentMatch(playoffTournament, competition, match, scoreByTeamId);
      playoffPlacement = getTournamentPlacement({
        tournament: playoffTournament,
        competition,
        userTeamId,
        knockout: true,
      });
    }

    if (userWon && playoffTournament?.$base.isDone() && playoffPlacement?.startsWith('1st')) {
      outcome = 'champions';
      tournamentName = (ESEA_DIVISION_NAMES[tierSlug] ?? competition.tier.name).replace(
        ' Playoffs',
        '',
      );
    } else if (!userWon) {
      const numericPlacement = Number(playoffPlacement?.match(/^\d+/)?.[0]);
      const euOrAmericas = [
        Constants.FederationSlug.ESPORTS_EUROPA,
        Constants.FederationSlug.ESPORTS_AMERICAS,
      ].includes(competition.federation.slug as Constants.FederationSlug);
      const cctQualified =
        (euOrAmericas &&
          tierSlug === Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS &&
          round === 1) ||
        (euOrAmericas && tierSlug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS && round === 1) ||
        (competition.federation.slug === Constants.FederationSlug.ESPORTS_ASIA &&
          tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS &&
          numericPlacement >= 5 &&
          numericPlacement <= 8) ||
        (competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE &&
          tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS &&
          numericPlacement >= 2 &&
          numericPlacement <= 6);
      if (cctQualified) {
        await qualifyForCct();
      } else {
        const challengerQualified =
          (competition.federation.slug === Constants.FederationSlug.ESPORTS_EUROPA &&
            tierSlug === Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS &&
            numericPlacement <= 4) ||
          (competition.federation.slug === Constants.FederationSlug.ESPORTS_AMERICAS &&
            tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS &&
            numericPlacement <= 2) ||
          ([Constants.FederationSlug.ESPORTS_ASIA, Constants.FederationSlug.ESPORTS_OCE].includes(
            competition.federation.slug as Constants.FederationSlug,
          ) &&
            tierSlug === Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS &&
            numericPlacement === 1);
        if (challengerQualified) {
          await qualifyForEslChallenger();
        } else {
          outcome = 'eliminated';
          placement = playoffPlacement;
        }
      }
    } else if (
      isEseaPromotionWin({
        tierSlug,
        federationSlug: competition.federation.slug,
        round,
        payload: match.payload,
      })
    ) {
      outcome = 'promoted';
      tournamentName =
        getEseaPromotionTarget(tierSlug, competition.federation.slug) ?? tournamentName;
    } else {
      return null;
    }
  }

  const dates = await getCompetitionDates(displayedCompetitionId, displayedDateFallback);
  return {
    outcome,
    tournamentName,
    startDate: dates.start.toISOString(),
    endDate: dates.end.toISOString(),
    teamName: team.name,
    teamBlazon: team.blazon,
    background,
    thumbnail,
    placement,
    postgameMatchId: match.id,
    fireworks: outcome === 'champions',
  };
}

const GENERIC_KNOCKOUT_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.ESEA_CASH_CUP,
  Constants.TierSlug.CCT_SERIES_PLAYOFFS,
  Constants.TierSlug.CCT_OCE_PLAYOFFS,
  Constants.TierSlug.CCT_GLOBAL_FINALS,
  Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
  Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
  Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
]);

const GENERIC_STAGE_CONFIG: Partial<
  Record<
    Constants.TierSlug,
    {
      name: string;
      background: TournamentRevealPayload['background'];
      thumbnail?: string;
      targetTier?: Constants.TierSlug;
      targetName?: string;
      wins?: number;
      losses?: number;
    }
  >
> = {
  [Constants.TierSlug.ESEA_CASH_CUP]: {
    name: 'ESEA Cash Cup',
    background: 'esea',
  },
  [Constants.TierSlug.CCT_SERIES]: {
    name: 'CCT Series',
    background: 'cct',
    targetTier: Constants.TierSlug.CCT_SERIES_PLAYOFFS,
    targetName: 'CCT Series Playoffs',
    wins: 3,
    losses: 3,
  },
  [Constants.TierSlug.CCT_OCE_SERIES]: {
    name: 'CCT Series',
    background: 'cct',
    targetTier: Constants.TierSlug.CCT_OCE_PLAYOFFS,
    targetName: 'CCT Series Playoffs',
    wins: 2,
    losses: 2,
  },
  [Constants.TierSlug.CCT_SERIES_PLAYOFFS]: { name: 'CCT Series', background: 'cct' },
  [Constants.TierSlug.CCT_OCE_PLAYOFFS]: { name: 'CCT Series', background: 'cct' },
  [Constants.TierSlug.CCT_GLOBAL_FINALS]: {
    name: 'CCT Global Finals',
    background: 'cct-global',
    thumbnail: 'resources://competitions/thumbnail/cct-global-finals.png',
  },
  [Constants.TierSlug.ESL_CHALLENGER]: {
    name: 'ESL Challenger',
    background: 'esl-challenger',
    targetTier: Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
    targetName: 'ESL Challenger Playoffs',
    wins: 2,
    losses: 2,
  },
  [Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS]: {
    name: 'ESL Challenger',
    background: 'esl-challenger',
  },
  [Constants.TierSlug.LEAGUE_PRO]: {
    name: 'ESL Pro League',
    background: 'esl-pro-league',
    targetTier: Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
    targetName: 'ESL Pro League Playoffs',
  },
  [Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]: {
    name: 'ESL Pro League',
    background: 'esl-pro-league',
  },
  [Constants.TierSlug.MAJOR_CHALLENGERS_STAGE]: {
    name: 'Major Challengers Stage',
    background: 'major-challengers',
    targetTier: Constants.TierSlug.MAJOR_LEGENDS_STAGE,
    targetName: 'Major',
    wins: 3,
    losses: 3,
  },
  [Constants.TierSlug.MAJOR_LEGENDS_STAGE]: {
    name: 'Major',
    background: 'major',
    targetTier: Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
    targetName: 'Major Playoffs',
    wins: 3,
    losses: 3,
  },
  [Constants.TierSlug.MAJOR_CHAMPIONS_STAGE]: { name: 'Major', background: 'major' },
  [Constants.TierSlug.IEM_COLOGNE_GROUP_A]: {
    name: 'IEM Cologne',
    background: 'cologne',
    targetTier: Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
    targetName: 'IEM Cologne Playoffs',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
  [Constants.TierSlug.IEM_COLOGNE_GROUP_B]: {
    name: 'IEM Cologne',
    background: 'cologne',
    targetTier: Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
    targetName: 'IEM Cologne Playoffs',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
  [Constants.TierSlug.IEM_COLOGNE_PLAYOFFS]: {
    name: 'IEM Cologne',
    background: 'cologne',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
  [Constants.TierSlug.IEM_KRAKOW_GROUP_A]: {
    name: 'IEM Krakow',
    background: 'krakow',
    targetTier: Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
    targetName: 'IEM Krakow Playoffs',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
  [Constants.TierSlug.IEM_KRAKOW_GROUP_B]: {
    name: 'IEM Krakow',
    background: 'krakow',
    targetTier: Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
    targetName: 'IEM Krakow Playoffs',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
  [Constants.TierSlug.IEM_KRAKOW_PLAYOFFS]: {
    name: 'IEM Krakow',
    background: 'krakow',
    thumbnail: 'resources://competitions/thumbnail/iem-cologne-krakow.png',
  },
};

function getMajorThumbnail(organizer?: string | null) {
  const normalized = organizer?.toLowerCase() ?? '';
  const suffix = normalized.includes('blast')
    ? 'blast'
    : normalized.includes('starladder')
      ? 'starladder'
      : normalized.includes('perfect world')
        ? 'pw'
        : normalized.includes('iem')
          ? 'iem'
          : 'pgl';
  return `resources://competitions/thumbnail/major-${suffix}.png`;
}

async function findStageCompetition(
  competition: NonNullable<Prisma.MatchGetPayload<typeof Eagers.match>['competition']>,
  targetTier: Constants.TierSlug,
) {
  return DatabaseClient.prisma.competition.findFirst({
    where: {
      season: competition.season,
      tier: { slug: targetTier },
      OR: [
        { federationId: competition.federationId },
        { federation: { slug: Constants.FederationSlug.ESPORTS_WORLD } },
      ],
    },
    include: Eagers.competition.include,
  });
}

const COMBINED_GROUP_STAGE_TIERS = new Set<Constants.TierSlug>([
  Constants.TierSlug.CCT_OCE_SERIES,
  Constants.TierSlug.ESL_CHALLENGER,
  Constants.TierSlug.LEAGUE_PRO,
]);

async function getCombinedGroupPosition(params: {
  competition: NonNullable<Prisma.MatchGetPayload<typeof Eagers.match>['competition']>;
  currentMatch: Prisma.MatchGetPayload<typeof Eagers.match>;
  scoreByTeamId: Record<number, number>;
  tournament: Tournament;
  userTeamId: number;
}) {
  const { competition, currentMatch, scoreByTeamId, tournament, userTeamId } = params;
  const standings = tournament.$base.results();
  const standingByCompetitorId = new Map(
    standings.map((standing) => [tournament.getCompetitorBySeed(standing.seed), standing]),
  );
  const userCompetitor = competition.competitors.find((entry) => entry.teamId === userTeamId);
  const userStanding = userCompetitor ? standingByCompetitorId.get(userCompetitor.id) : undefined;
  if (!userCompetitor || !userStanding) return null;

  const getGroup = (competitorId: number, fallback: number) => {
    const standing = standingByCompetitorId.get(competitorId);
    return standing && 'grp' in standing && typeof standing.grp === 'number'
      ? standing.grp
      : fallback;
  };
  const userGroup = getGroup(userCompetitor.id, userCompetitor.group);
  const matches = await DatabaseClient.prisma.match.findMany({
    where: { competitionId: competition.id },
    select: {
      id: true,
      status: true,
      competitors: { select: { score: true, teamId: true } },
    },
  });
  const roundDifferenceByTeamId = new Map<number, number>();

  matches.forEach((stageMatch) => {
    if (
      stageMatch.id !== currentMatch.id &&
      stageMatch.status !== Constants.MatchStatus.COMPLETED
    ) {
      return;
    }
    const [home, away] = stageMatch.competitors.filter((entry) => entry.teamId != null);
    if (!home?.teamId || !away?.teamId) return;
    const homeScore =
      stageMatch.id === currentMatch.id ? (scoreByTeamId[home.teamId] ?? home.score) : home.score;
    const awayScore =
      stageMatch.id === currentMatch.id ? (scoreByTeamId[away.teamId] ?? away.score) : away.score;
    const difference = homeScore - awayScore;
    roundDifferenceByTeamId.set(
      home.teamId,
      (roundDifferenceByTeamId.get(home.teamId) || 0) + difference,
    );
    roundDifferenceByTeamId.set(
      away.teamId,
      (roundDifferenceByTeamId.get(away.teamId) || 0) - difference,
    );
  });

  const group = competition.competitors
    .filter(
      (competitor) =>
        competitor.teamId != null && getGroup(competitor.id, competitor.group) === userGroup,
    )
    .sort((a, b) => {
      const aStanding = standingByCompetitorId.get(a.id);
      const bStanding = standingByCompetitorId.get(b.id);
      return (
        (bStanding?.wins ?? b.win) - (aStanding?.wins ?? a.win) ||
        (aStanding?.losses ?? a.loss) - (bStanding?.losses ?? b.loss) ||
        (roundDifferenceByTeamId.get(b.teamId!) || 0) -
          (roundDifferenceByTeamId.get(a.teamId!) || 0) ||
        a.position - b.position ||
        (a.team?.name ?? '').localeCompare(b.team?.name ?? '')
      );
    });
  const index = group.findIndex((competitor) => competitor.id === userCompetitor.id);
  return index < 0 ? null : index + 1;
}

async function getGenericTournamentReveal(params: {
  match: Prisma.MatchGetPayload<typeof Eagers.match>;
  userTeamId: number | null;
  userWon: boolean;
  scoreByTeamId: Record<number, number>;
}): Promise<TournamentRevealPayload | null> {
  const { match, userTeamId, userWon, scoreByTeamId } = params;
  const competition = match.competition;
  const tierSlug = competition?.tier.slug as Constants.TierSlug | undefined;
  if (!competition || !tierSlug || !userTeamId || !competition.tournament) return null;
  const team = match.competitors.find((entry) => entry.teamId === userTeamId)?.team;
  if (!team) return null;

  const majorOpen = getMajorOpenQualifierConfig(tierSlug);
  const rmr = getMajorRmrConfig(tierSlug);
  const blast = tierSlug === Constants.TierSlug.BLAST_FINALS;
  const config = GENERIC_STAGE_CONFIG[tierSlug];
  if (!config && !majorOpen && !rmr && !blast) return null;

  const tournament = Tournament.restore(JSON.parse(competition.tournament));
  scoreTournamentMatch(tournament, competition, match, scoreByTeamId);
  const userCompetitor = competition.competitors.find((entry) => entry.teamId === userTeamId);
  if (!userCompetitor) return null;
  const userSeed = tournament.getSeedByCompetitorId(userCompetitor.id);
  const standing = tournament.$base.results().find((entry) => entry.seed === userSeed);
  const position = standing?.gpos || standing?.pos || userCompetitor.position;
  const matchId = (() => {
    try {
      return JSON.parse(match.payload) as { r?: number; s?: number };
    } catch (_) {
      return {};
    }
  })();

  let outcome: TournamentRevealPayload['outcome'] | null = null;
  let eventName = config?.name ?? (blast ? 'BLAST Finals' : 'RMR');
  let targetCompetitionId = competition.id;
  let dateFallback = match.date;
  let placement: string | null = null;
  let thumbnail = config?.thumbnail ?? '';
  let background: TournamentRevealPayload['background'] = config?.background ?? 'rmr';

  if (majorOpen) {
    background = 'rmr';
    eventName = `${majorOpen.region} RMR Open Qualifier`;
    thumbnail = `resources://competitions/thumbnail/rmr-${majorOpen.region === 'Europe' ? 'eu' : majorOpen.region === 'Americas' ? 'am' : 'as'}.png`;
    const decidingRound = Util.getSingleEliminationQualificationRound(
      tournament.size,
      majorOpen.qualificationPlaces,
    );
    if (userWon && matchId.r === decidingRound) {
      outcome = 'qualified';
      eventName = `${majorOpen.region} RMR`;
      const targetTier =
        majorOpen.region === 'Europe'
          ? majorOpen.qualifierNumber <= 2
            ? Constants.TierSlug.MAJOR_EUROPE_RMR_A
            : Constants.TierSlug.MAJOR_EUROPE_RMR_B
          : majorOpen.region === 'Americas'
            ? Constants.TierSlug.MAJOR_AMERICAS_RMR
            : Constants.TierSlug.MAJOR_ASIA_RMR;
      const target = await findStageCompetition(competition, targetTier);
      targetCompetitionId = target?.id ?? competition.id;
    } else if (!userWon) {
      outcome = 'eliminated';
    }
  } else if (rmr) {
    background = 'rmr';
    thumbnail = `resources://competitions/thumbnail/rmr-${rmr.region === 'Europe' ? 'eu' : rmr.region === 'Americas' ? 'am' : 'as'}.png`;
    eventName = `${rmr.region} RMR`;
    const qualified =
      rmr.qualificationWins != null
        ? (standing?.wins ?? 0) >= rmr.qualificationWins
        : position <= rmr.qualificationPlaces;
    if (qualified) {
      outcome = 'qualified';
      const directLegendsPlaces =
        tierSlug === Constants.TierSlug.MAJOR_AMERICAS_RMR
          ? 1
          : [Constants.TierSlug.MAJOR_EUROPE_RMR_A, Constants.TierSlug.MAJOR_EUROPE_RMR_B].includes(
                tierSlug,
              )
            ? tierSlug === Constants.TierSlug.MAJOR_EUROPE_RMR_A
              ? 4
              : 3
            : 0;
      const directLegends = position <= directLegendsPlaces;
      eventName = directLegends ? 'Major' : 'Major Challengers Stage';
      const targetTier = directLegends
        ? Constants.TierSlug.MAJOR_LEGENDS_STAGE
        : Constants.TierSlug.MAJOR_CHALLENGERS_STAGE;
      const target = await findStageCompetition(competition, targetTier);
      targetCompetitionId = target?.id ?? competition.id;
      background = directLegends ? 'major' : 'major-challengers';
      thumbnail = getMajorThumbnail(competition.organizer);
    } else if (!userWon && (standing?.losses ?? 0) >= rmr.eliminationLosses) {
      outcome = 'eliminated';
    }
  } else if (blast) {
    background = 'blast';
    thumbnail = 'resources://competitions/thumbnail/blast-finals.png';
    if (userWon && matchId.s === Constants.BracketIdentifier.LOWER && matchId.r === 5) {
      outcome = 'champions';
    } else if (!userWon && matchId.s === Constants.BracketIdentifier.LOWER) {
      outcome = 'eliminated';
    }
  } else if (
    [
      Constants.TierSlug.IEM_COLOGNE_GROUP_A,
      Constants.TierSlug.IEM_COLOGNE_GROUP_B,
      Constants.TierSlug.IEM_KRAKOW_GROUP_A,
      Constants.TierSlug.IEM_KRAKOW_GROUP_B,
    ].includes(tierSlug)
  ) {
    const lower = matchId.s === Constants.BracketIdentifier.LOWER;
    const upper = matchId.s === Constants.BracketIdentifier.UPPER;
    if (lower && !userWon) outcome = 'eliminated';
    if ((upper && matchId.r === 3) || (lower && matchId.r === 3 && userWon)) {
      outcome = 'playoffs';
    }
  } else if (tierSlug === Constants.TierSlug.LEAGUE_PRO) {
    if (!tournament.$base.isDone()) return null;
    outcome = (standing?.gpos || standing?.pos || 99) <= 2 ? 'playoffs' : 'eliminated';
  } else if (config?.wins != null && config.losses != null) {
    if ((standing?.wins ?? 0) >= config.wins) {
      outcome = tierSlug === Constants.TierSlug.MAJOR_CHALLENGERS_STAGE ? 'qualified' : 'playoffs';
    } else if (!userWon && (standing?.losses ?? 0) >= config.losses) outcome = 'eliminated';
  } else if (GENERIC_KNOCKOUT_TIERS.has(tierSlug)) {
    const cctGlobalQuota =
      tierSlug === Constants.TierSlug.CCT_SERIES_PLAYOFFS
        ? competition.federation.slug === Constants.FederationSlug.ESPORTS_EUROPA
          ? 4
          : competition.federation.slug === Constants.FederationSlug.ESPORTS_AMERICAS
            ? 2
            : 1
        : tierSlug === Constants.TierSlug.CCT_OCE_PLAYOFFS
          ? 1
          : 0;
    if (userWon && tournament.$base.isDone() && position === 1) outcome = 'champions';
    else if (
      userWon &&
      cctGlobalQuota > 0 &&
      matchId.r === Util.getSingleEliminationQualificationRound(tournament.size, cctGlobalQuota)
    ) {
      outcome = 'qualified';
      eventName = 'CCT Global Finals';
      background = 'cct-global';
      thumbnail = 'resources://competitions/thumbnail/cct-global-finals.png';
      const target = await findStageCompetition(competition, Constants.TierSlug.CCT_GLOBAL_FINALS);
      targetCompetitionId = target?.id ?? competition.id;
    } else if (!userWon) {
      outcome = 'eliminated';
    }
  }

  if (!outcome) return null;
  if ((outcome === 'playoffs' || outcome === 'qualified') && config?.targetTier) {
    eventName = config.targetName ?? eventName;
    const target = await findStageCompetition(competition, config.targetTier);
    if (target) {
      targetCompetitionId = target.id;
      dateFallback = new Date(
        match.date.getTime() + target.tier.triggerOffsetDays * 24 * 60 * 60 * 1000,
      );
    }
  }
  if (outcome === 'eliminated') {
    placement = getTournamentPlacement({
      tournament,
      competition,
      userTeamId,
      knockout: GENERIC_KNOCKOUT_TIERS.has(tierSlug) || Boolean(majorOpen) || blast,
    });
    const combinedGroupPosition = COMBINED_GROUP_STAGE_TIERS.has(tierSlug)
      ? await getCombinedGroupPosition({
          competition,
          currentMatch: match,
          scoreByTeamId,
          tournament,
          userTeamId,
        })
      : null;
    const combinedPlacementRange = Util.getCombinedEventPlacementRange({
      tierSlug,
      groupPosition:
        combinedGroupPosition ?? standing?.gpos ?? standing?.pos ?? userCompetitor.position,
      wins: standing?.wins ?? userCompetitor.win,
      losses: standing?.losses ?? userCompetitor.loss,
    });
    if (combinedPlacementRange) {
      const [start, end] = combinedPlacementRange;
      placement =
        start === end
          ? `${Util.toOrdinalSuffix(start)} place`
          : `${Util.toOrdinalSuffix(start)}–${Util.toOrdinalSuffix(end)} place`;
    }
    if (
      [
        Constants.TierSlug.IEM_COLOGNE_GROUP_A,
        Constants.TierSlug.IEM_COLOGNE_GROUP_B,
        Constants.TierSlug.IEM_KRAKOW_GROUP_A,
        Constants.TierSlug.IEM_KRAKOW_GROUP_B,
      ].includes(tierSlug) &&
      matchId.s === Constants.BracketIdentifier.LOWER
    ) {
      placement =
        matchId.r === 1
          ? '13th–16th place'
          : matchId.r === 2
            ? '9th–12th place'
            : matchId.r === 3
              ? '7th–8th place'
              : placement;
    }
    if (blast && matchId.s === Constants.BracketIdentifier.LOWER) {
      placement =
        matchId.r === 1
          ? '7th–8th place'
          : matchId.r === 2
            ? '5th–6th place'
            : matchId.r === 3
              ? '4th place'
              : matchId.r === 4
                ? '3rd place'
                : matchId.r === 5
                  ? '2nd place'
                  : placement;
    }
  }
  if (
    [
      Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
      Constants.TierSlug.MAJOR_LEGENDS_STAGE,
      Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
    ].includes(tierSlug)
  ) {
    thumbnail = getMajorThumbnail(competition.organizer);
  }
  if (background === 'cct' && !thumbnail) {
    const regionSuffix =
      competition.federation.slug === Constants.FederationSlug.ESPORTS_EUROPA
        ? 'eu'
        : competition.federation.slug === Constants.FederationSlug.ESPORTS_AMERICAS
          ? 'am'
          : competition.federation.slug === Constants.FederationSlug.ESPORTS_OCE
            ? 'oce'
            : 'as';
    thumbnail = `resources://competitions/thumbnail/cct-${regionSuffix}.png`;
  }

  const dates = await getCompetitionDates(targetCompetitionId, dateFallback);
  return {
    outcome,
    tournamentName: `${eventName} ${dates.start.getFullYear()}`,
    startDate: dates.start.toISOString(),
    endDate: dates.end.toISOString(),
    teamName: team.name,
    teamBlazon: team.blazon,
    background,
    thumbnail,
    placement,
    postgameMatchId: match.id,
    fireworks: outcome === 'champions' || (Boolean(majorOpen) && outcome === 'qualified'),
  };
}

export async function getPostMatchTournamentReveal(params: {
  match: Prisma.MatchGetPayload<typeof Eagers.match>;
  userTeamId: number | null;
  userWon?: boolean;
  scoreByTeamId?: Record<number, number>;
}) {
  const { match, userTeamId } = params;
  const userCompetitor = match.competitors.find((entry) => entry.teamId === userTeamId);
  const userWon = params.userWon ?? userCompetitor?.result === Constants.MatchResult.WIN;
  const scoreByTeamId =
    params.scoreByTeamId ??
    Object.fromEntries(
      match.competitors.flatMap((entry) =>
        entry.teamId == null ? [] : [[entry.teamId, entry.score]],
      ),
    );

  return (
    (await getQualifierReveal({ match, userTeamId, userWon, scoreByTeamId })) ??
    (await getEseaReveal({ match, userTeamId, userWon, scoreByTeamId })) ??
    getGenericTournamentReveal({ match, userTeamId, userWon, scoreByTeamId })
  );
}

async function getExhibitionRootSavePath() {
  exhibitionRootSavePromise ??= (async () => {
    const rootSave = await DatabaseClient.initSave(0);
    await DatabaseClient.migrate(0);
    return rootSave.path;
  })().catch((error) => {
    exhibitionRootSavePromise = null;
    throw error;
  });

  return exhibitionRootSavePromise;
}

async function withExhibitionRootPrisma<T>(callback: (prisma: PrismaClient) => Promise<T>) {
  const rootSavePath = await getExhibitionRootSavePath();
  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: `file:${rootSavePath}?connection_limit=1`,
      },
    },
  });

  try {
    return await callback(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Register the IPC event handlers.
 *
 * @function
 */
export default function () {
  ipcMain.handle(Constants.IPCRoute.PLAY_EXHIBITION_FEDERATIONS, async () =>
    withExhibitionRootPrisma((prisma) => prisma.federation.findMany()),
  );

  ipcMain.handle(
    Constants.IPCRoute.PLAY_EXHIBITION_TEAMS,
    async (_, query: Prisma.TeamFindManyArgs) =>
      withExhibitionRootPrisma((prisma) => prisma.team.findMany(query)),
  );

  ipcMain.handle(
    Constants.IPCRoute.PLAY_EXHIBITION_PLAYERS,
    async (_, query?: Prisma.PlayerFindManyArgs) =>
      withExhibitionRootPrisma((prisma) => prisma.player.findMany(query)),
  );

  ipcMain.handle(
    Constants.IPCRoute.PLAY_EXHIBITION,
    async (
      event,
      settings: typeof Constants.Settings,
      teamIds: Array<number>,
      teamId: number,
      rosterOverrides: Array<{ teamId: number; playerIds: Array<number> }> = [],
      spectating = false,
      customGameOptions: Constants.CustomGameOptions = { mode: 'classic' },
    ) => {
      let previousPath = '';
      try {
        previousPath = DatabaseClient.path;
      } catch (_) {
        previousPath = Util.getSaveFileName(0);
      }
      const previousPathMatch = previousPath?.match(/save_(\d+)\.db$/);
      const previousSaveId = Number(previousPathMatch?.[1] ?? 0);
      const exhibitionSaveId = Number(`9${Date.now()}`);
      const rootSavePath = await getExhibitionRootSavePath();
      const exhibitionSavePath = path.join(
        DatabaseClient.basePath,
        Util.getSaveFileName(exhibitionSaveId),
      );
      let postgamePayload: unknown = null;
      const landingWindow = WindowManager.get(Constants.WindowIdentifier.Landing);
      let minimizedForClientLaunch = false;
      const sendProgress = (status: string) => {
        event.sender.send(Constants.IPCRoute.PLAY_PROGRESS, { status });

        if (status === 'STARTING_CLIENT' && !minimizedForClientLaunch) {
          minimizedForClientLaunch = true;
          setTimeout(() => landingWindow.minimize(), 250);
        }
      };

      sendProgress('PREPARING_MATCH');

      sendProgress('COPYING_FILES');
      await fs.promises.mkdir(path.dirname(exhibitionSavePath), { recursive: true });
      await fs.promises.copyFile(rootSavePath, exhibitionSavePath);
      await DatabaseClient.connect(exhibitionSaveId);

      try {
        type TeamWithPlayers = Prisma.TeamGetPayload<typeof Eagers.team>;

        // configure map override if none selected
        const mapPool = await DatabaseClient.prisma.mapPool.findMany({
          where: {
            gameVersion: { slug: settings.general.game },
          },
          include: Eagers.mapPool.include,
        });
        const selectedMap =
          settings.matchRules.mapOverride || sample(mapPool)?.gameMap.name || 'de_dust2';

        // grab team info
        const [homeRaw, awayRaw] = await Promise.all(
          teamIds.map((id) =>
            DatabaseClient.prisma.team.findFirst<typeof Eagers.team>({
              where: { id },
              include: Eagers.team.include,
            }),
          ),
        );
        let selectedUserPlayerId: number | null = null;
        const deathmatchPlayerLimit =
          customGameOptions.mode === 'deathmatch'
            ? customGameOptions.deathmatch?.playerLimit
            : undefined;
        const maxRosterSize =
          deathmatchPlayerLimit && deathmatchPlayerLimit > 0
            ? Math.floor(deathmatchPlayerLimit / 2)
            : Constants.Application.SQUAD_MIN_LENGTH;

        const applyRosterOverride = async (
          team: TeamWithPlayers | null,
        ): Promise<TeamWithPlayers | null> => {
          if (!team) {
            return team;
          }

          const override = rosterOverrides.find((entry) => entry.teamId === team.id);

          if (!override) {
            return team;
          }

          const uniquePlayerIds = [...new Set(override.playerIds)].slice(0, maxRosterSize);
          const includesYou = !spectating && team.id === teamId && uniquePlayerIds.includes(-1);
          const rosterIds = uniquePlayerIds.filter((playerId) => playerId !== -1);
          const teamPlayerMap = new Map(team.players.map((player) => [player.id, player]));
          const externalPlayerIds = rosterIds.filter((playerId) => !teamPlayerMap.has(playerId));
          const externalPlayers = externalPlayerIds.length
            ? await DatabaseClient.prisma.player.findMany({
                where: { id: { in: externalPlayerIds } },
              })
            : [];
          const externalPlayerMap = new Map(externalPlayers.map((player) => [player.id, player]));
          const forcedPlayers = rosterIds
            .map((playerId) => teamPlayerMap.get(playerId) || externalPlayerMap.get(playerId))
            .filter((player): player is (typeof team.players)[number] => Boolean(player));
          // An override is the complete selection, including deliberately empty slots.
          let lineup = forcedPlayers;

          if (!spectating && team.id === teamId && customGameOptions.mode === 'chaos') {
            const controlPlayer =
              (includesYou
                ? team.players.find((player) => !rosterIds.includes(player.id))?.id ||
                  team.players[0]?.id
                : lineup[0]?.id) || null;
            selectedUserPlayerId = controlPlayer;

            if (includesYou && controlPlayer) {
              const userPlayer = team.players.find((player) => player.id === controlPlayer);

              if (userPlayer) {
                lineup = uniquePlayerIds
                  .map((playerId) =>
                    playerId === -1
                      ? userPlayer
                      : teamPlayerMap.get(playerId) || externalPlayerMap.get(playerId),
                  )
                  .filter((player): player is (typeof team.players)[number] => Boolean(player))
                  .slice(0, maxRosterSize);
              }
            }
          } else if (!spectating && team.id === teamId) {
            const awperIdx = lineup.findIndex(
              (player) =>
                player.role === Constants.UserRole.AWPER ||
                player.role === Constants.PlayerRole.SNIPER,
            );
            const sourceIdx = awperIdx >= 0 ? awperIdx : 0;

            if (includesYou) {
              const controlPlayer =
                team.players.find((player) => !rosterIds.includes(player.id)) ||
                team.players[sourceIdx] ||
                team.players[0];
              selectedUserPlayerId = controlPlayer.id;

              if (!lineup.some((player) => player.id === controlPlayer.id)) {
                lineup = [...lineup, controlPlayer].slice(0, maxRosterSize);
              }
            } else if (lineup.length > 0 && !selectedUserPlayerId) {
              selectedUserPlayerId = lineup[sourceIdx].id;
            }
          }

          return {
            ...team,
            players: lineup.map((player, index) => ({
              ...player,
              starter: index < maxRosterSize && player.id !== selectedUserPlayerId,
            })),
          };
        };
        const [home, away] = await Promise.all([
          applyRosterOverride(homeRaw),
          applyRosterOverride(awayRaw),
        ]);

        if (!home || !away) {
          throw new Error('Could not resolve exhibition teams.');
        }

        if (customGameOptions.mode === 'chaos') {
          [home, away].forEach((team) => {
            const isUserTeam = team.id === teamId;
            team.name = isUserTeam ? 'Your Team' : 'Enemy Team';
            team.slug = isUserTeam ? 'chaos-your-team' : 'chaos-enemy-team';
          });
        }

        const homeIds = new Set(home.players.map((player) => player.id));
        const awayOriginalPlayers = [...away.players];
        away.players = away.players.filter((player) => !homeIds.has(player.id));
        if (away.players.length < maxRosterSize) {
          const awayFallback = awayOriginalPlayers
            .filter(
              (player) =>
                !homeIds.has(player.id) && !away.players.some((entry) => entry.id === player.id),
            )
            .slice(0, maxRosterSize - away.players.length);
          away.players = [...away.players, ...awayFallback];
        }

        // grab user's chosen team
        const userTeam = [home, away].find((team) => team.id === teamId);

        if (!userTeam || (!spectating && !userTeam.players.length)) {
          throw new Error('Select a player on your team to control.');
        }
        if (!home.players.length && !away.players.length) {
          throw new Error('Select at least one player to spectate.');
        }

        // load federation and tier info
        const federation = await DatabaseClient.prisma.federation.findFirst({
          where: {
            slug: Constants.FederationSlug.ESPORTS_WORLD,
          },
        });

        // since this is an exhibition match we must
        // manually build the match-related objects
        const profile = {
          teamId: userTeam.id,
          playerId: spectating ? -1 : selectedUserPlayerId || userTeam.players[0].id,
          settings: JSON.stringify(settings),
        } as Prisma.ProfileGetPayload<unknown>;

        const tier = {
          name: 'Exhibition',
          slug: Constants.TierSlug.EXHIBITION_FRIENDLY,
          groupSize: 0,
          league: {
            name: 'Exhibition',
          },
        } as Prisma.TierGetPayload<{ include: { league: true } }>;

        const match = {
          customGameOptions,
          games: [
            {
              status: Constants.MatchStatus.READY,
              num: 1,
              map: selectedMap,
              teams: [home, away].map((team, seed) => ({
                seed: seed + 1,
                teamId: team.id,
                team,
              })),
            },
          ],
          competitors: [home, away].map((team) => ({
            teamId: team.id,
            team,
          })),
          competition: {
            federation,
            tier,
            competitors: [home, away].map((team) => ({
              teamId: team.id,
              team: team as Omit<typeof team, 'players' | 'country'>,
            })),
          },
        } as unknown as Prisma.MatchGetPayload<typeof Eagers.match>;

        // start the server and play the match
        const gameServer = new Game.Server(profile, match, null, spectating);
        gameServer.onProgress(sendProgress);
        gameServer.onCleanup(() => ArenaMode.disable(settings));
        gameServer.onClientConnected(async () => {
          await ArenaMode.startCrowdLoop(settings);
        });
        await ArenaMode.runForMatch(settings, match, () => gameServer.start());
        sendProgress('SAVING_RESULTS');

        const sideTeamIds = gameServer.getSideTeamIds();
        const [tScore, ctScore] = gameServer.result.score;
        const scoreByTeamId = {
          [sideTeamIds?.t ?? home.id]: tScore,
          [sideTeamIds?.ct ?? away.id]: ctScore,
        };

        postgamePayload = {
          type: 'exhibition',
          mode: customGameOptions.mode,
          map: gameServer.matchGame.map,
          game: settings.general.game,
          teams: [home, away].map((team) => ({
            id: team.id,
            name: team.name,
            blazon: customGameOptions.mode === 'chaos' ? null : team.blazon,
            score: scoreByTeamId[team.id] ?? 0,
            players: team.players.map((player) => ({
              id: player.id,
              name: !spectating && player.id === selectedUserPlayerId ? 'YOU' : player.name,
              matchName: player.name,
              country: 'country' in player ? player.country : null,
            })),
          })),
          fallbackPlayerId: selectedUserPlayerId,
          events: gameServer.scorebotEvents.map((event) => ({
            type: event.type,
            payload: {
              ...event.payload,
              timestamp: event.payload.timestamp.toISOString(),
            },
          })),
        };
      } finally {
        const cleanupStartedAt = Date.now();
        await DatabaseClient.disconnect();
        log.debug(
          'Exhibition cleanup: disconnected temporary database in %dms.',
          Date.now() - cleanupStartedAt,
        );

        const reconnectStartedAt = Date.now();
        await DatabaseClient.connect(previousSaveId);
        log.debug(
          'Exhibition cleanup: reconnected previous database in %dms.',
          Date.now() - reconnectStartedAt,
        );

        fs.promises.unlink(exhibitionSavePath).catch((error) => {
          log.warn('Could not remove temporary exhibition save %s: %s', exhibitionSavePath, error);
        });
      }

      if (postgamePayload) {
        WindowManager.get(Constants.WindowIdentifier.Landing, false)?.restore();
        WindowManager.send(Constants.WindowIdentifier.Modal, {
          target: '/postgame',
          payload: postgamePayload,
        });
      }
    },
  );
  ipcMain.handle(Constants.IPCRoute.PLAY_START, async (event, spectating?: boolean) => {
    // grab today's match
    const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);
    const entry = await DatabaseClient.prisma.calendar.findFirst({
      where: {
        date: profile.date,
        type: Constants.CalendarEntry.MATCHDAY_USER,
      },
    });
    const match = await DatabaseClient.prisma.match.findFirst({
      where: {
        id: Number(entry.payload),
      },
      include: Eagers.match.include,
    });
    const activeFaceitMatch = await DatabaseClient.prisma.match.findFirst({
      where: {
        profileId: profile.id,
        matchType: 'FACEIT_PUG',
        status: {
          in: [
            Constants.MatchStatus.READY,
            Constants.MatchStatus.WAITING,
            Constants.MatchStatus.PLAYING,
          ],
        },
      },
      select: { id: true },
    });

    if (activeFaceitMatch) {
      throw new Error('PLAY_BLOCKED_LIVE_FACEIT_MATCH');
    }

    const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main);
    let minimizedForClientLaunch = false;
    const sendProgress = (status: string) => {
      if (status === 'STARTING_CLIENT' && !minimizedForClientLaunch) {
        minimizedForClientLaunch = true;
        mainWindow.minimize();
      }

      event.sender.send(Constants.IPCRoute.PLAY_PROGRESS, { status });
    };

    sendProgress('PREPARING_MATCH');

    // load on-the-fly settings
    let settingsLocalStorage: string;

    try {
      settingsLocalStorage = await mainWindow.webContents.executeJavaScript(
        'localStorage.getItem("settings");',
      );
    } catch (_) {
      log.warn('Could not load on-the-fly settings.');
    }

    if (settingsLocalStorage) {
      const settingsLocal = JSON.parse(settingsLocalStorage);
      const settingsRemote = Util.loadSettings(profile.settings);
      profile.settings = JSON.stringify(merge({}, settingsRemote, settingsLocal));
    }

    const settings = Util.loadSettings(profile.settings);

    // start the server and play the match
    const gameServer = new Game.Server(profile, match, null, spectating);
    gameServer.onProgress(sendProgress);
    gameServer.onCleanup(() => ArenaMode.disable(settings));
    gameServer.onClientConnected(async () => {
      await ArenaMode.startCrowdLoop(settings);
    });
    await ArenaMode.runForMatch(settings, match, () => gameServer.start());
    sendProgress('SAVING_RESULTS');
    const [home, away] = match.competitors;
    const sideTeamIds = gameServer.getSideTeamIds();
    const [tScore, ctScore] = gameServer.result.score;
    const scoreByTeamId = {
      [sideTeamIds?.t ?? home.teamId]: tScore,
      [sideTeamIds?.ct ?? away.teamId]: ctScore,
    };
    const homeScore = scoreByTeamId[home.teamId] ?? 0;
    const awayScore = scoreByTeamId[away.teamId] ?? 0;
    const gameScore = {
      [home.teamId]: homeScore,
      [away.teamId]: awayScore,
    };
    const globalScore = {
      [home.teamId]:
        match.games.length > 1
          ? home.score +
            Number(Simulator.getMatchResult(home.teamId, gameScore) === Constants.MatchResult.WIN)
          : gameScore[home.teamId],
      [away.teamId]:
        match.games.length > 1
          ? away.score +
            Number(Simulator.getMatchResult(away.teamId, gameScore) === Constants.MatchResult.WIN)
          : gameScore[away.teamId],
    };
    const winsToClinch = Math.floor(match.games.length / 2) + 1;
    const matchCompleted = Object.values(globalScore).some((score) => score >= winsToClinch);

    // add the user back into the list of players
    // to record match events properly
    const players = flatten(gameServer.competitors.map((competitor) => competitor.team.players));
    players.push(profile.player);

    // update the match record and create the match events database entries
    await DatabaseClient.prisma.$transaction(async (tx) => {
      await tx.match.update({
        where: { id: match.id },
        data: {
          status: matchCompleted ? Constants.MatchStatus.COMPLETED : match.status,
          competitors: {
            update: match.competitors.map((competitor) => ({
              where: { id: competitor.id },
              data: {
                score: globalScore[competitor.teamId],
                result: matchCompleted
                  ? Simulator.getMatchResult(competitor.teamId, globalScore)
                  : competitor.result,
              },
            })),
          },
          games: {
            update: {
              where: { id: gameServer.matchGame.id },
              data: {
                status: Constants.MatchStatus.COMPLETED,
                teams: {
                  update: gameServer.matchGame.teams.map((team) => ({
                    where: {
                      id: team.id,
                    },
                    data: {
                      score: gameScore[team.teamId],
                      result: Simulator.getMatchResult(team.teamId, gameScore),
                    },
                  })),
                },
              },
            },
          },
          players: {
            connect: players.map((player) => ({ id: player.id })),
          },
          events: {
            create: (() => {
              // in order to record things under the correct half we must sort the
              // entries by their timestamp and keep manual track of the rounds
              let half = 0;
              let rounds = 1;

              return gameServer.scorebotEvents
                .sort((a, b) => a.payload.timestamp.getTime() - b.payload.timestamp.getTime())
                .map((event) => {
                  switch (event.type) {
                    case Scorebot.EventIdentifier.PLAYER_ASSISTED: {
                      const eventAssisted = event.payload as Scorebot.EventPayloadPlayerAssisted;
                      const assist = players.find(
                        (player) => player.name === eventAssisted.assist.name,
                      );
                      const victim = players.find(
                        (player) => player.name === eventAssisted.victim.name,
                      );
                      return {
                        half,
                        payload: JSON.stringify(event),
                        timestamp: eventAssisted.timestamp,
                        assist: {
                          connect: {
                            id: assist?.id || profile.playerId,
                          },
                        },
                        game: {
                          connect: {
                            id: gameServer.matchGame.id,
                          },
                        },
                        victim: {
                          connect: {
                            id: victim?.id || profile.playerId,
                          },
                        },
                      };
                    }
                    case Scorebot.EventIdentifier.PLAYER_KILLED: {
                      const eventKilled = event.payload as Scorebot.EventPayloadPlayerKilled;
                      const attacker = players.find(
                        (player) => player.name === eventKilled.attacker.name,
                      );
                      const victim = players.find(
                        (player) => player.name === eventKilled.victim.name,
                      );
                      return {
                        half,
                        headshot: eventKilled.headshot,
                        payload: JSON.stringify(event),
                        timestamp: eventKilled.timestamp,
                        weapon: eventKilled.weapon,
                        attacker: {
                          connect: {
                            id: attacker?.id || profile.playerId,
                          },
                        },
                        game: {
                          connect: {
                            id: gameServer.matchGame.id,
                          },
                        },
                        victim: {
                          connect: {
                            id: victim?.id || profile.playerId,
                          },
                        },
                      };
                    }
                    default: {
                      const eventRoundOver = event.payload as Scorebot.EventPayloadRoundOver;
                      const currentHalf = half;
                      const { maxRounds, maxRoundsOvertime } = settings.matchRules;

                      // invert score on odd-numbered halves
                      let invert = half % 2 === 1;

                      // handle overtime conditions where we only swap
                      // on 1st-half of odd-numbered segments
                      //
                      // [  /  ] [  /  ] [  /  ]
                      //  ^           ^   ^
                      //
                      // when an overtime starts, the sides are not swapped, so
                      // every odd-numbered overtime means teams have swapped
                      if (rounds > maxRounds) {
                        const roundsOvertime = rounds - maxRounds;
                        const overtimeCount = Math.ceil(roundsOvertime / maxRoundsOvertime);

                        if (overtimeCount % 2 === 1) {
                          invert = half % 2 === 0; // swap on 1st-half
                        }

                        // figure out if we've reached half-time in this overtime segment
                        const overtimeRound = ((roundsOvertime - 1) % maxRoundsOvertime) + 1;
                        half =
                          overtimeRound === maxRoundsOvertime / 2 ||
                          overtimeRound === maxRoundsOvertime
                            ? ++half
                            : half;
                      } else {
                        half = rounds === maxRounds / 2 || rounds === maxRounds ? ++half : half;
                      }

                      // update round value
                      rounds += 1;

                      // now we can return the data
                      const winnerSideAtStart = invert
                        ? 1 - eventRoundOver.winner
                        : eventRoundOver.winner;
                      const winnerTeamId =
                        winnerSideAtStart === 0
                          ? (sideTeamIds?.t ?? match.competitors[0].teamId)
                          : (sideTeamIds?.ct ?? match.competitors[1].teamId);
                      const winnerCompetitorId =
                        match.competitors.find((competitor) => competitor.teamId === winnerTeamId)
                          ?.id ??
                        match.competitors[
                          invert ? 1 - eventRoundOver.winner : eventRoundOver.winner
                        ].id;

                      return {
                        half: currentHalf,
                        payload: JSON.stringify(event),
                        result: eventRoundOver.event,
                        timestamp: eventRoundOver.timestamp,
                        game: {
                          connect: {
                            id: gameServer.matchGame.id,
                          },
                        },
                        winner: {
                          connect: {
                            id: winnerCompetitorId,
                          },
                        },
                      };
                    }
                  }
                });
            })(),
          },
        },
      });
      await persistMatchPlayerGameStats([match.id], tx);
    });

    if (matchCompleted) {
      await XpEconomy.applyMatchXpFromCompletedMatch({
        matchId: match.id,
        profile: { id: profile.id, teamId: profile.teamId, playerId: profile.playerId },
      });
    }

    // bail early if match isn't completed yet and send a profile
    // update so that the match status gets refreshed
    if (!matchCompleted) {
      mainWindow.restore();
      mainWindow.webContents.send(Constants.IPCRoute.PROFILES_CURRENT, profile);
      return WindowManager.send(Constants.WindowIdentifier.Modal, {
        target: '/postgame',
        payload: match.id,
      });
    }

    // clean up on-the-fly settings
    if (settingsLocalStorage) {
      try {
        await mainWindow.webContents.executeJavaScript('localStorage.removeItem("settings");');
      } catch (_) {
        log.warn('Could not remove on-the-fly settings.');
      }
    }

    // apply elo deltas
    const homeActualScore = Constants.EloScore[Simulator.getMatchResult(home.team.id, globalScore)];
    const awayActualScore = Constants.EloScore[Simulator.getMatchResult(away.team.id, globalScore)];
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
    await Promise.all(
      deltas.map((delta, teamIdx) =>
        DatabaseClient.prisma.team.update({
          where: {
            id: match.competitors[teamIdx].team.id,
          },
          data: {
            elo: Util.clampElo(match.competitors[teamIdx].team.elo + delta),
          },
        }),
      ),
    );

    // check if user won any awards
    await Worldgen.sendUserAward(match.competition);
    await Worldgen.progressActiveFaceitTrial(
      match.competitors.flatMap((competitor) =>
        competitor.teamId == null ? [] : [competitor.teamId],
      ),
    );
    await sealActiveSaveIntegrity();

    const userTeamId = profile.teamId;
    const userWon =
      userTeamId != null &&
      Simulator.getMatchResult(userTeamId, globalScore) === Constants.MatchResult.WIN;
    const tournamentReveal = await getPostMatchTournamentReveal({
      match,
      userTeamId,
      userWon,
      scoreByTeamId: globalScore,
    });

    // restore window and open the play modal
    mainWindow.restore();
    if (tournamentReveal) {
      return WindowManager.send(
        Constants.WindowIdentifier.Main,
        {
          target: '/tournament-reveal',
          payload: tournamentReveal,
        },
        0,
      );
    }
    WindowManager.send(Constants.WindowIdentifier.Modal, {
      target: '/postgame',
      payload: match.id,
    });
  });
}

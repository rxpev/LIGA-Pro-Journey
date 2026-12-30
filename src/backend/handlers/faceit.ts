import { ipcMain } from 'electron';
import { cleanupStaleFaceitMatchRooms, DatabaseClient, Worldgen } from '@liga/backend/lib';
import log from 'electron-log';
import { levelFromElo } from '@liga/backend/lib/levels';
import { FaceitMatchmaker } from '@liga/backend/lib/matchmaker';
import { Server as Game } from '@liga/backend/lib/game';
import { Constants } from '@liga/shared';
import { saveFaceitResult } from '@liga/backend/lib/save-result';
import {
  computeLifetimeStats,
  getRecentMatches,
  isFaceitKillEvent,
} from '@liga/backend/lib/faceitstats';
import { Eagers } from '@liga/shared';
import { sample } from 'lodash';
import { Engine } from '@liga/backend/lib';
import { Util } from '@liga/shared';
import { FACEIT_PLACEMENT_MATCHES } from '@liga/backend/lib/faceit-placement';
import {
  getFaceitRecruitmentPlan,
  getFaceitInactivityWeeks,
} from '@liga/backend/lib/faceit-recruitment';
import {
  getOfficialScoutingPlan,
  getOfficialScoutingQuality,
} from '@liga/backend/lib/passive-scouting';
import { computeOfficialScoutingEvidence } from '@liga/backend/lib/worldgen';

// ------------------------------
// Types sent to frontend
// ------------------------------
type MatchPlayer = {
  id: number;
  name: string;
  elo: number;
  level: number;
  role: string | null;
  personality: string | null;
  userControlled: boolean;
  countryId: number;
  teamId: number | null;
  queueId?: string;
  queueType?: 'COUNTRY' | 'TEAM' | 'BOTH';
};

export type MatchRoom = {
  matchId: string;
  teamA: MatchPlayer[];
  teamB: MatchPlayer[];
  expectedWinA: number;
  expectedWinB: number;
  eloGain: number;
  eloLoss: number;
  selectedMap?: string;
  persistedMatchId?: number;
};

function getLocalDayRange(d: Date) {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return { start, end };
}

async function getFaceitDailyState(prisma: any, profile: any) {
  const d = profile.date instanceof Date ? profile.date : new Date(profile.date);
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  // Pull matchday entries for today
  const matchdayEntries = profile.teamId
    ? await prisma.calendar.findMany({
        where: {
          date: { gte: start, lt: end },
          type: Constants.CalendarEntry.MATCHDAY_USER,
        },
        select: { id: true, payload: true },
      })
    : [];
  const matchIds = matchdayEntries
    .map((e: any) => Number(e.payload))
    .filter((n: number) => Number.isFinite(n) && n > 0);

  // Is any matchday match still unplayed?
  const hasPendingUserMatchday =
    matchIds.length > 0 &&
    (await prisma.match.count({
      where: {
        id: { in: matchIds },
        status: { not: Constants.MatchStatus.COMPLETED },
      },
    })) > 0;
  const hasLiveUserMatchday =
    matchIds.length > 0 &&
    (await prisma.match.count({
      where: {
        id: { in: matchIds },
        status: Constants.MatchStatus.PLAYING,
      },
    })) > 0;
  const playedToday = await prisma.match.count({
    where: {
      profileId: profile.id,
      matchType: 'FACEIT_PUG',
      date: { gte: start, lt: end },
      status: Constants.MatchStatus.COMPLETED,
    },
  });
  const maxToday = hasPendingUserMatchday ? 2 : 3;
  return {
    inGameDateIso: start.toISOString(),
    hasPendingUserMatchday,
    hasLiveUserMatchday,
    playedToday,
    maxToday,
  };
}

async function advanceOneDayFromFaceit(prisma: any, profileId: number) {
  const profile = await prisma.profile.findFirst({ where: { id: profileId } });
  if (!profile) return;
  const settings = Util.loadSettings(profile.settings);
  await Engine.Runtime.Instance.start(1);
}

async function getFaceitLeaderboard(
  prisma: any,
  baseProfile: any,
  options?: {
    federationId?: number;
    countryCode?: string;
    limit?: number;
  },
) {
  // The dashboard requests this every simulated day. Read only the columns
  // the leaderboard uses in one joined query instead of hydrating every
  // player with nested country/continent/federation/team objects. The rows
  // keep the previous id order (table order) and expose the same values, so
  // ranking and tie order are unchanged.
  const rows = await prisma.$queryRawUnsafe(
    `SELECT
       p."id" AS "id",
       p."name" AS "name",
       p."elo" AS "elo",
       c."code" AS "countryCode",
       c."name" AS "countryName",
       cf."id" AS "countryFederationId",
       cf."slug" AS "countryFederationSlug",
       t."id" AS "teamId",
       t."competitionFederationId" AS "teamCompetitionFederationId",
       tf."slug" AS "teamCompetitionFederationSlug"
     FROM "Player" p
     LEFT JOIN "Country" c ON c."id" = p."countryId"
     LEFT JOIN "Continent" ct ON ct."id" = c."continentId"
     LEFT JOIN "Federation" cf ON cf."id" = ct."federationId"
     LEFT JOIN "Team" t ON t."id" = p."teamId"
     LEFT JOIN "Federation" tf ON tf."id" = t."competitionFederationId"
     ORDER BY p."id" ASC`,
  );
  const toNumber = (value: unknown) => (value == null ? null : Number(value));
  const players = (rows as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.id),
    name: row.name as string | null,
    elo: toNumber(row.elo),
    country:
      row.countryCode == null && row.countryName == null
        ? null
        : {
            code: row.countryCode as string | null,
            name: row.countryName as string | null,
            continent: {
              federation:
                row.countryFederationId == null
                  ? null
                  : {
                      id: Number(row.countryFederationId),
                      slug: row.countryFederationSlug as string | null,
                    },
            },
          },
    team:
      row.teamId == null
        ? null
        : {
            competitionFederationId: toNumber(row.teamCompetitionFederationId),
            competitionFederation:
              row.teamCompetitionFederationId == null
                ? null
                : { slug: row.teamCompetitionFederationSlug as string | null },
          },
  }));

  const rankedEntries = players
    .map((player: any) => {
      const playerElo = player.id === baseProfile.playerId ? baseProfile.faceitElo : player.elo;

      return {
        playerId: player.id,
        nickname: player.name || 'Unknown',
        countryCode: player.country?.code?.toLowerCase() || null,
        countryName: player.country?.name || null,
        federationId:
          player.team?.competitionFederationId ?? player.country?.continent?.federation?.id ?? null,
        federationSlug:
          player.team?.competitionFederation?.slug ||
          player.country?.continent?.federation?.slug ||
          null,
        faceitElo: playerElo,
        faceitLevel: playerElo > 0 ? levelFromElo(playerElo) : 0,
      };
    })
    .filter((entry: any) => entry.faceitElo > 0)
    .filter((entry: any) => {
      if (options?.federationId == null) return true;
      return entry.federationId === options.federationId;
    })
    .filter((entry: any) => {
      if (!options?.countryCode) return true;
      return entry.countryCode?.toUpperCase() === options.countryCode.toUpperCase();
    })
    .sort((a: any, b: any) => b.faceitElo - a.faceitElo);

  const limited =
    typeof options?.limit === 'number' ? rankedEntries.slice(0, options.limit) : rankedEntries;

  return limited.map((entry: any, index: number) => ({
    rank: index + 1,
    ...entry,
  }));
}

// ------------------------------------------------------
// Build minimal pseudo-match for Game(Server)
// ------------------------------------------------------
function getFaceitTeamName(team: MatchPlayer[], fallback: string): string {
  if (!team || team.length === 0) return fallback;
  return `Team_${team[0].name}`;
}
function buildFaceitPseudoMatch(profile: any, room: MatchRoom, dbMatchId: number) {
  const teamAName = getFaceitTeamName(room.teamA, 'Team_A');
  const teamBName = getFaceitTeamName(room.teamB, 'Team_B');

  const teamA = {
    id: 1,
    name: teamAName,
    slug: teamAName.toLowerCase().replace(/\s+/g, '-'),
    countryId: profile.player?.countryId ?? 0,
    country: profile.player?.country ?? { code: 'EU' },
    players: room.teamA,
    blazon: '',
    tier: 1,
  };

  const teamB = {
    id: 2,
    name: teamBName,
    slug: teamBName.toLowerCase().replace(/\s+/g, '-'),
    countryId: profile.player?.countryId ?? 0,
    country: profile.player?.country ?? { code: 'EU' },
    players: room.teamB,
    blazon: '',
    tier: 1,
  };

  return {
    isFaceit: true,
    faceitRoom: room,
    id: dbMatchId,

    round: 1,
    totalRounds: 1,
    status: Constants.MatchStatus.READY,

    competition: {
      id: 0,
      name: 'FACEIT',
      slug: 'faceit',
      federation: { id: 0, name: 'FACEIT', slug: 'faceit' },
      tier: {
        id: 0,
        name: 'FACEIT',
        slug: 'faceit',
        groupSize: 0,
        league: { id: 0, name: 'FACEIT', slug: 'faceit' },
      },
      competitors: [
        { id: 1, teamId: 1, team: teamA },
        { id: 2, teamId: 2, team: teamB },
      ],
    },

    competitors: [
      { id: 1, teamId: 1, team: teamA },
      { id: 2, teamId: 2, team: teamB },
    ],

    games: [
      {
        id: 0,
        matchId: dbMatchId,
        map: null,
        status: Constants.MatchStatus.READY,

        teams: [
          {
            id: 1,
            teamId: 1,
            score: 0,
            result: null,
          },
          {
            id: 2,
            teamId: 2,
            score: 0,
            result: null,
          },
        ],
      },
    ],

    _count: { events: 0 },
  } as any;
}

async function findPendingFaceitMatchRoom(prisma: any, profileId: number) {
  const pendingMatch = await prisma.match.findFirst({
    where: {
      profileId,
      matchType: 'FACEIT_PUG',
      status: Constants.MatchStatus.READY,
      faceitEloDelta: null,
      faceitRating: null,
      faceitIsWin: null,
    },
    orderBy: { id: 'desc' },
    select: { id: true, payload: true },
  });

  if (!pendingMatch?.payload) {
    return null;
  }

  try {
    const room = JSON.parse(pendingMatch.payload);
    if (!room?.teamA || !room?.teamB) {
      return null;
    }

    return {
      matchId: pendingMatch.id,
      room: {
        ...room,
        persistedMatchId: pendingMatch.id,
      },
    };
  } catch (error) {
    log.warn('Failed to parse pending FACEIT match room payload', error);
    return null;
  }
}

async function findActiveFaceitMatch(prisma: any, profileId: number) {
  return prisma.match.findFirst({
    where: {
      profileId,
      matchType: 'FACEIT_PUG',
      status: {
        in: [
          Constants.MatchStatus.READY,
          Constants.MatchStatus.WAITING,
          Constants.MatchStatus.PLAYING,
        ],
      },
    },
    orderBy: { id: 'desc' },
    select: { id: true, status: true },
  });
}

async function createPendingFaceitMatchRoom(prisma: any, profile: any, room: MatchRoom) {
  const existing = await findPendingFaceitMatchRoom(prisma, profile.id);
  if (existing) {
    const persistedRoom = {
      ...room,
      persistedMatchId: existing.matchId,
    };

    await prisma.match.update({
      where: { id: existing.matchId },
      data: {
        payload: JSON.stringify(persistedRoom),
      },
    });

    return {
      matchId: existing.matchId,
      room: persistedRoom,
    };
  }

  const match = await prisma.match.create({
    data: {
      matchType: 'FACEIT_PUG',
      payload: JSON.stringify(room),
      profileId: profile.id,
      date: profile.date.toISOString(),
      status: Constants.MatchStatus.READY,
      competitors: {
        create: [
          { teamId: 1, seed: 0, score: 0, result: null },
          { teamId: 2, seed: 1, score: 0, result: null },
        ],
      },
    },
  });

  return {
    matchId: match.id,
    room: {
      ...room,
      persistedMatchId: match.id,
    },
  };
}

async function getDetailedFaceitStats(prisma: any, profile: any) {
  const playerId = profile.playerId;
  const matches = await prisma.match.findMany({
    where: {
      profileId: profile.id,
      matchType: 'FACEIT_PUG',
      status: Constants.MatchStatus.COMPLETED,
    },
    include: {
      events: true,
      games: true,
    },
    orderBy: { date: 'desc' },
  });

  const mapStats: Record<string, any> = {};
  const weaponStats: Record<string, any> = {};
  let kills = 0;
  let deaths = 0;
  let headshots = 0;
  let wins = 0;
  let highestKills = 0;
  const eloHistoryDesc: Array<{
    matchId: number;
    date: Date;
    elo: number;
    eloDelta: number;
    map: string;
  }> = [];
  let currentEloAfterMatch = Number(profile.faceitElo || 0);

  for (const match of matches) {
    eloHistoryDesc.push({
      matchId: match.id,
      date: match.date,
      elo: currentEloAfterMatch,
      eloDelta: Number(match.faceitEloDelta || 0),
      map: match.games?.[0]?.map || 'unknown',
    });
    currentEloAfterMatch =
      match.faceitRating != null ? 0 : currentEloAfterMatch - Number(match.faceitEloDelta || 0);

    const mapSlug = match.games?.[0]?.map || 'unknown';
    let matchKills = 0;
    let matchDeaths = 0;
    let matchHeadshots = 0;

    for (const event of match.events || []) {
      if (!isFaceitKillEvent(event)) continue;

      if (event.attackerId === playerId) {
        const rawWeapon = String(event.weapon || '')
          .replace(/^weapon_/, '')
          .toLowerCase();
        const weapon = ['incgrenade', 'inferno', 'molotov'].includes(rawWeapon)
          ? 'molotov'
          : rawWeapon;

        matchKills++;
        if (event.headshot) matchHeadshots++;

        if (weapon) {
          const weaponEntry = weaponStats[weapon] || {
            kills: 0,
            headshots: 0,
          };
          weaponEntry.kills += 1;
          if (event.headshot) weaponEntry.headshots += 1;
          weaponStats[weapon] = weaponEntry;
        }
      }
      if (event.victimId === playerId) {
        matchDeaths++;
      }
    }

    const mapEntry = mapStats[mapSlug] || {
      kills: 0,
      deaths: 0,
      headshots: 0,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      highestKills: 0,
    };

    mapEntry.kills += matchKills;
    mapEntry.deaths += matchDeaths;
    mapEntry.headshots += matchHeadshots;
    mapEntry.matchesPlayed += 1;
    mapEntry.wins += match.faceitIsWin === true ? 1 : 0;
    mapEntry.losses += match.faceitIsWin === true ? 0 : 1;
    mapEntry.highestKills = Math.max(mapEntry.highestKills, matchKills);
    mapStats[mapSlug] = mapEntry;

    kills += matchKills;
    deaths += matchDeaths;
    headshots += matchHeadshots;
    wins += match.faceitIsWin === true ? 1 : 0;
    highestKills = Math.max(highestKills, matchKills);
  }

  const matchesPlayed = matches.length;
  const losses = matchesPlayed - wins;

  const normalize = (entry: any) => ({
    kills: entry.kills,
    deaths: entry.deaths,
    hsPercent: entry.kills > 0 ? (entry.headshots / entry.kills) * 100 : 0,
    kdRatio: entry.deaths > 0 ? entry.kills / entry.deaths : entry.kills,
    highestKills: entry.highestKills,
    matchesPlayed: entry.matchesPlayed,
    wins: entry.wins,
    losses: entry.losses,
    winRate: entry.matchesPlayed > 0 ? (entry.wins / entry.matchesPlayed) * 100 : 0,
  });

  const byMap: Record<string, any> = {};
  for (const [mapSlug, entry] of Object.entries(mapStats)) {
    byMap[mapSlug] = normalize(entry);
  }

  const byWeapon = Object.entries(weaponStats)
    .map(([weapon, entry]) => ({
      weapon,
      kills: entry.kills,
      headshots: entry.headshots,
      hsPercent: entry.kills > 0 ? (entry.headshots / entry.kills) * 100 : 0,
    }))
    .sort(
      (a, b) => b.kills - a.kills || b.hsPercent - a.hsPercent || a.weapon.localeCompare(b.weapon),
    );

  const eloHistory = [...eloHistoryDesc].reverse();

  return {
    allTime: normalize({
      kills,
      deaths,
      headshots,
      highestKills,
      matchesPlayed,
      wins,
      losses,
    }),
    byMap,
    byWeapon,
    eloHistory,
  };
}

export default function registerFaceitHandlers() {
  const serializeFriend = (friend: {
    id: number;
    name: string;
    elo: number;
    role: string | null;
    countryId: number;
    teamId: number | null;
    team: { countryId: number } | null;
  }) => ({
    id: friend.id,
    name: friend.name,
    elo: friend.elo,
    level: levelFromElo(friend.elo),
    role: friend.role,
    countryId: friend.countryId,
    teamId: friend.teamId,
    teamCountryId: friend.team?.countryId ?? null,
  });

  const loadFriends = async () => {
    const prisma = await DatabaseClient.connect();
    const rows = await prisma.faceitFriend.findMany({
      orderBy: { createdAt: 'asc' },
      include: { player: { include: { team: { select: { countryId: true } } } } },
    });
    return rows.map((row) => serializeFriend(row.player));
  };

  ipcMain.handle('faceit:getFriends', loadFriends);

  ipcMain.handle('faceit:addFriend', async (_, playerId: number) => {
    const prisma = await DatabaseClient.connect();
    const normalizedPlayerId = Number(playerId);
    if (!Number.isInteger(normalizedPlayerId) || normalizedPlayerId <= 0) {
      throw new Error('Invalid FACEIT friend player ID.');
    }

    const player = await prisma.player.findUnique({ where: { id: normalizedPlayerId } });
    if (!player) throw new Error('FACEIT friend player not found.');

    const existingFriend = await prisma.faceitFriend.findUnique({
      where: { playerId: normalizedPlayerId },
    });
    if (existingFriend) return loadFriends();

    const friendCount = await prisma.faceitFriend.count();
    if (friendCount >= 30) throw new Error('FACEIT friend list is full.');

    await prisma.faceitFriend.create({ data: { playerId: normalizedPlayerId } });
    return loadFriends();
  });

  ipcMain.handle('faceit:removeFriend', async (_, playerId: number) => {
    const prisma = await DatabaseClient.connect();
    const normalizedPlayerId = Number(playerId);
    if (!Number.isInteger(normalizedPlayerId) || normalizedPlayerId <= 0) {
      throw new Error('Invalid FACEIT friend player ID.');
    }

    await prisma.faceitFriend.deleteMany({ where: { playerId: normalizedPlayerId } });
    return loadFriends();
  });

  ipcMain.handle('faceit:importFriends', async (_, playerIds: number[]) => {
    const prisma = await DatabaseClient.connect();
    const existingCount = await prisma.faceitFriend.count();
    if (existingCount > 0) return loadFriends();

    const normalizedIds = Array.from(
      new Set(
        (Array.isArray(playerIds) ? playerIds : [])
          .map(Number)
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ).slice(0, 30);
    if (!normalizedIds.length) return [];

    const validPlayers = await prisma.player.findMany({
      where: { id: { in: normalizedIds } },
      select: { id: true },
    });
    await prisma.$transaction(
      validPlayers.map(({ id }) =>
        prisma.faceitFriend.upsert({
          where: { playerId: id },
          update: {},
          create: { playerId: id },
        }),
      ),
    );
    return loadFriends();
  });

  // ------------------------------------------------------
  // GET FACEIT PROFILE
  // ------------------------------------------------------
  ipcMain.handle('faceit:getProfile', async () => {
    try {
      const prisma = await DatabaseClient.connect();
      const profile = await prisma.profile.findFirst();

      if (!profile) throw new Error('No active profile found');

      const fullPlayer = profile.playerId
        ? await prisma.player.findFirst({
            where: { id: profile.playerId },
            include: {
              country: {
                include: {
                  continent: true,
                },
              },
              team: {
                select: {
                  competitionFederationId: true,
                },
              },
            },
          })
        : null;

      const recent = await getRecentMatches(profile.id);
      const lifetime = await computeLifetimeStats(profile.id, profile.playerId);
      const recent20 = await computeLifetimeStats(profile.id, profile.playerId, 20);
      const daily = await getFaceitDailyState(prisma, profile);
      const federationSlug = fullPlayer?.country?.continent?.federationId
        ? ((
            await prisma.federation.findUnique({
              where: { id: fullPlayer.country.continent.federationId },
              select: { slug: true },
            })
          )?.slug as Constants.FederationSlug | undefined)
        : undefined;
      const officialEvidence = profile.playerId
        ? await computeOfficialScoutingEvidence(profile.playerId, profile.date)
        : null;
      const faceitRecruitment = federationSlug
        ? getFaceitRecruitmentPlan({
            federation: federationSlug,
            matchCount: Math.max(lifetime.matchesPlayed ?? 0, recent20.matchesPlayed ?? 0),
            elo: profile.faceitElo ?? 0,
            xp: fullPlayer?.xp ?? 0,
            kd: recent20.kdRatio ?? lifetime.kdRatio ?? 1,
            winRatePct: recent20.winRate ?? lifetime.winRate ?? 50,
            officialRating: officialEvidence?.rating,
            officialMaps: officialEvidence?.maps,
            lastPlayedAt: recent[0]?.date,
            now: profile.date,
          })
        : null;
      const officialScouting = officialEvidence
        ? getOfficialScoutingPlan({
            evidence: officialEvidence,
            quality: getOfficialScoutingQuality({
              evidence: officialEvidence,
              promotionCount: 0,
              titleReputation: 0,
              majorWinner: false,
            }),
            transferListed: fullPlayer?.transferListed ?? false,
          })
        : null;
      const minimumElo = federationSlug === Constants.FederationSlug.ESPORTS_EUROPA ? 2001 : 0;
      const pendingOffers = profile.playerId
        ? await prisma.transfer.count({
            where: { playerId: profile.playerId, status: Constants.TransferStatus.PLAYER_PENDING },
          })
        : 0;
      const faceitOfferBlockedReason =
        pendingOffers > 0
          ? 'Respond to your pending offer to resume FACEIT scouting'
          : profile.teamId != null && fullPlayer?.transferListed !== true
            ? 'FACEIT scouting is paused while you are on a team'
            : profile.faceitRecruitmentOutcome != null &&
                profile.faceitRecruitmentMatches < profile.faceitRecruitmentMinimumMatches
              ? `Play ${profile.faceitRecruitmentMinimumMatches - profile.faceitRecruitmentMatches} more FACEIT matches to resume scouting`
              : null;
      const leaderboard = fullPlayer
        ? await getFaceitLeaderboard(prisma, profile, {
            federationId:
              fullPlayer?.team?.competitionFederationId ??
              fullPlayer?.country?.continent?.federationId,
            limit: 10,
          })
        : [];
      return {
        faceitElo: profile.faceitElo,
        faceitLevel: profile.faceitElo > 0 ? levelFromElo(profile.faceitElo) : 0,
        placementMatchesPlayed: Math.min(lifetime.matchesPlayed, FACEIT_PLACEMENT_MATCHES),
        placementMatchesRequired: FACEIT_PLACEMENT_MATCHES,
        recent,
        lifetime,
        leaderboard,
        offerProgress: {
          federationSlug: federationSlug ?? null,
          faceit: faceitRecruitment
            ? {
                ...faceitRecruitment,
                offerChance: faceitOfferBlockedReason
                  ? 0
                  : faceitRecruitment.guaranteed
                    ? 100
                    : faceitRecruitment.offerChance,
                blockedReason: faceitOfferBlockedReason,
                minimumElo,
              }
            : null,
          advance: officialScouting
            ? {
                chance: officialScouting.weeklyChance,
                band: officialScouting.band,
                matches: officialEvidence?.matches ?? 0,
                maps: officialEvidence?.maps ?? 0,
              }
            : null,
        },

        daily: {
          playedToday: daily.playedToday,
          maxToday: daily.maxToday,
          hasPendingUserMatchday: daily.hasPendingUserMatchday,
          hasLiveUserMatchday: daily.hasLiveUserMatchday,
          date: daily.inGameDateIso,
        },
      };
    } catch (err) {
      log.error(err);
      throw err;
    }
  });

  ipcMain.handle(
    'faceit:getLeaderboard',
    async (
      _event,
      args?: {
        page?: number;
        perPage?: number;
        region?: 'ALL' | 'EUROPE' | 'AMERICAS' | 'ASIA' | 'OCEANIA';
        countryCode?: string;
      },
    ) => {
      const prisma = await DatabaseClient.connect();
      const profile = await prisma.profile.findFirst();
      if (!profile) throw new Error('No active profile found');

      const regionToFederationSlug: Record<string, string | null> = {
        ALL: null,
        EUROPE: Constants.FederationSlug.ESPORTS_EUROPA,
        AMERICAS: Constants.FederationSlug.ESPORTS_AMERICAS,
        ASIA: Constants.FederationSlug.ESPORTS_ASIA,
        OCEANIA: Constants.FederationSlug.ESPORTS_OCE,
      };

      const rawRegion = String(args?.region || 'ALL').toUpperCase();
      const region = Object.keys(regionToFederationSlug).includes(rawRegion) ? rawRegion : 'ALL';
      const federationSlug = regionToFederationSlug[region];

      let federationId: number | undefined;
      if (federationSlug) {
        const federation = await prisma.federation.findFirst({ where: { slug: federationSlug } });
        federationId = federation?.id;
      }

      const countryCode = args?.countryCode ? String(args.countryCode).toUpperCase() : undefined;
      const page = Math.max(1, Math.floor(Number(args?.page) || 1));
      const perPage = Math.max(1, Math.floor(Number(args?.perPage) || 50));

      const regionEntries = await getFaceitLeaderboard(prisma, profile, {
        federationId,
      });

      const allEntries = countryCode
        ? regionEntries.filter((entry: any) => entry.countryCode?.toUpperCase() === countryCode)
        : regionEntries;

      const countriesByCode = new Map<string, string>();
      regionEntries.forEach((entry: any) => {
        if (entry.countryCode) {
          countriesByCode.set(
            entry.countryCode.toUpperCase(),
            entry.countryName || entry.countryCode.toUpperCase(),
          );
        }
      });

      const total = allEntries.length;
      const totalPages = total === 0 ? 0 : Math.ceil(total / perPage);
      const offset = (page - 1) * perPage;

      return {
        entries: allEntries.slice(offset, offset + perPage),
        page,
        perPage,
        total,
        totalPages,
        region,
        countryCode: countryCode || null,
        availableCountries: Array.from(countriesByCode.entries())
          .map(([code, name]) => ({ code, name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
  );

  // ------------------------------------------------------
  // GET RECENT MATCHES
  // ------------------------------------------------------
  ipcMain.handle('faceit:getRecentMatches', async () => {
    const prisma = await DatabaseClient.connect();
    const profile = await prisma.profile.findFirst({ include: { player: true } });
    if (!profile) throw new Error('No active profile');
    return getRecentMatches(profile.id);
  });

  // ------------------------------------------------------
  // GET LIFETIME STATISTICS
  // ------------------------------------------------------
  ipcMain.handle('faceit:getLifetimeStats', async () => {
    const prisma = await DatabaseClient.connect();
    const profile = await prisma.profile.findFirst({ include: { player: true } });
    if (!profile) throw new Error('No active profile');
    return computeLifetimeStats(profile.id, profile.playerId);
  });

  ipcMain.handle('faceit:getLast20Stats', async () => {
    const prisma = await DatabaseClient.connect();
    const profile = await prisma.profile.findFirst({ include: { player: true } });
    if (!profile) throw new Error('No active profile');

    return computeLifetimeStats(profile.id, profile.playerId, 20);
  });

  ipcMain.handle('faceit:getDetailedStats', async () => {
    const prisma = await DatabaseClient.connect();
    const profile = await prisma.profile.findFirst({ include: { player: true } });
    if (!profile) throw new Error('No active profile');
    return getDetailedFaceitStats(prisma, profile);
  });

  // ------------------------------------------------------
  // QUEUE PUG
  // ------------------------------------------------------
  ipcMain.handle(
    'faceit:queuePug',
    async (_, payload?: { queueElo?: number; maxPartyEloDelta?: number }) => {
      try {
        await DatabaseClient.connect();
        const prisma = DatabaseClient.prisma;

        const profile = await prisma.profile.findFirst({
          include: {
            player: {
              include: {
                country: {
                  include: {
                    continent: { include: { federation: true } },
                  },
                },
              },
            },
          },
        });

        if (!profile) throw new Error('No active profile found');

        await cleanupStaleFaceitMatchRooms(prisma, profile);

        const daily = await getFaceitDailyState(prisma, profile);
        if (daily.hasLiveUserMatchday) {
          throw new Error('FACEIT_BLOCKED_LIVE_MATCHDAY_USER');
        }

        const pending = await findPendingFaceitMatchRoom(prisma, profile.id);
        if (pending) {
          return pending;
        }

        const active = await findActiveFaceitMatch(prisma, profile.id);
        if (active) {
          throw new Error('FACEIT_BLOCKED_ACTIVE_MATCH');
        }

        if (daily.playedToday >= daily.maxToday) {
          throw new Error(
            daily.hasPendingUserMatchday
              ? 'FACEIT_BLOCKED_MATCHDAY_USER_TODAY'
              : 'FACEIT_BLOCKED_DAILY_LIMIT',
          );
        }

        const requestedQueueElo = Number(payload?.queueElo);
        const queueElo = Number.isFinite(requestedQueueElo)
          ? Math.max(100, Math.min(5000, Math.round(requestedQueueElo)))
          : undefined;

        const requestedMaxPartyDelta = Number(payload?.maxPartyEloDelta);
        const maxPartyEloDelta = Number.isFinite(requestedMaxPartyDelta)
          ? Math.max(0, Math.min(5000, Math.round(requestedMaxPartyDelta)))
          : undefined;

        const user = {
          id: profile.player.id,
          name: profile.player.name,
          elo: profile.faceitElo,
          queueElo,
          maxPartyEloDelta,
        };

        const room = await FaceitMatchmaker.createMatchRoom(prisma, user);

        return { room, matchId: null };
      } catch (err) {
        log.error(err);
        throw err;
      }
    },
  );

  ipcMain.handle('faceit:getPendingMatchRoom', async () => {
    try {
      await DatabaseClient.connect();
      const prisma = DatabaseClient.prisma;
      const profile = await prisma.profile.findFirst();
      if (!profile) throw new Error('No active profile found');

      await cleanupStaleFaceitMatchRooms(prisma, profile);

      return findPendingFaceitMatchRoom(prisma, profile.id);
    } catch (err) {
      log.error(err);
      throw err;
    }
  });

  ipcMain.handle('faceit:getActiveMatch', async () => {
    try {
      await DatabaseClient.connect();
      const prisma = DatabaseClient.prisma;
      const profile = await prisma.profile.findFirst();
      if (!profile) throw new Error('No active profile found');

      await cleanupStaleFaceitMatchRooms(prisma, profile);

      return findActiveFaceitMatch(prisma, profile.id);
    } catch (err) {
      log.error(err);
      throw err;
    }
  });

  ipcMain.handle('faceit:persistMatchRoom', async (_, room: MatchRoom) => {
    try {
      await DatabaseClient.connect();
      const prisma = DatabaseClient.prisma;
      const profile = await prisma.profile.findFirst();
      if (!profile) throw new Error('No active profile found');

      await cleanupStaleFaceitMatchRooms(prisma, profile);

      return createPendingFaceitMatchRoom(prisma, profile, room);
    } catch (err) {
      log.error(err);
      throw err;
    }
  });

  // ------------------------------------------------------
  // START FACEIT MATCH
  // ------------------------------------------------------
  ipcMain.handle('faceit:startMatch', async (event, room: MatchRoom) => {
    try {
      await DatabaseClient.connect();
      const prisma = DatabaseClient.prisma;

      const profile = await prisma.profile.findFirst({
        include: { player: { include: { country: true } } },
      });

      if (!profile) throw new Error('No active profile found');

      await cleanupStaleFaceitMatchRooms(prisma, profile);

      const settings = profile.settings ? JSON.parse(profile.settings) : Constants.Settings;

      const mapPool = await prisma.mapPool.findMany({
        where: {
          gameVersion: { slug: settings.general.game },
        },
        include: Eagers.mapPool.include,
      });

      const selectedMapFromUi = room.selectedMap;

      const selectedMap =
        selectedMapFromUi || (mapPool.length > 0 ? mapPool[0].gameMap.name : 'de_inferno');

      settings.matchRules.mapOverride = selectedMap;

      // only applied to this match's in-memory settings so
      // the server, live score, and saved result all agree
      if (settings.matchRules.faceitShortMatches) {
        settings.matchRules.maxRounds = Constants.GameSettings.SERVER_CVAR_MAXROUNDS_FACEIT_SHORT;
      }

      profile.settings = JSON.stringify(settings);

      const requestedMatchId = Number(room.persistedMatchId);
      const activeMatch = await findActiveFaceitMatch(prisma, profile.id);
      if (
        activeMatch &&
        (!Number.isInteger(requestedMatchId) || activeMatch.id !== requestedMatchId)
      ) {
        throw new Error('FACEIT_BLOCKED_ACTIVE_MATCH');
      }

      if (activeMatch && activeMatch.status !== Constants.MatchStatus.READY) {
        throw new Error('FACEIT_BLOCKED_ACTIVE_MATCH');
      }

      const pendingMatch = Number.isInteger(requestedMatchId)
        ? await prisma.match.findFirst({
            where: {
              id: requestedMatchId,
              profileId: profile.id,
              matchType: 'FACEIT_PUG',
              status: Constants.MatchStatus.READY,
            },
            include: { games: true },
          })
        : null;

      const daily = await getFaceitDailyState(prisma, profile);
      if (daily.hasLiveUserMatchday) {
        throw new Error('FACEIT_BLOCKED_LIVE_MATCHDAY_USER');
      }

      if (!pendingMatch && daily.playedToday >= daily.maxToday) {
        throw new Error(
          daily.hasPendingUserMatchday
            ? 'FACEIT_BLOCKED_MATCHDAY_USER_TODAY'
            : 'FACEIT_BLOCKED_DAILY_LIMIT',
        );
      }

      const dbMatch =
        pendingMatch ||
        (await prisma.match.create({
          data: {
            matchType: 'FACEIT_PUG',
            payload: JSON.stringify(room),
            profileId: profile.id,
            date: profile.date.toISOString(),
            status: Constants.MatchStatus.READY,
            competitors: {
              create: [
                { teamId: 1, seed: 0, score: 0, result: null },
                { teamId: 2, seed: 1, score: 0, result: null },
              ],
            },
          },
          include: { games: true },
        }));

      const realMatchId = dbMatch.id;

      await prisma.match.update({
        where: { id: realMatchId },
        data: {
          payload: JSON.stringify({
            ...room,
            selectedMap,
            persistedMatchId: realMatchId,
          }),
          date: profile.date.toISOString(),
        },
      });

      if (!dbMatch.games?.length) {
        await prisma.game.create({
          data: {
            matchId: realMatchId,
            num: 1,
            map: selectedMap,
            status: Constants.MatchStatus.READY,
            teams: {
              create: [
                { teamId: 1, seed: 0, score: 0, result: null },
                { teamId: 2, seed: 1, score: 0, result: null },
              ],
            },
          },
        });
      } else {
        await prisma.game.updateMany({
          where: { matchId: realMatchId },
          data: { map: selectedMap },
        });
      }

      const match = buildFaceitPseudoMatch(profile, room, realMatchId);
      match.games[0].map = selectedMap;

      const game = new Game(profile, match, null, false);
      game.onProgress((status) => {
        event.sender.send(Constants.IPCRoute.PLAY_PROGRESS, { status });
      });
      await prisma.match.update({
        where: { id: realMatchId },
        data: { status: Constants.MatchStatus.PLAYING },
      });
      await prisma.game.updateMany({
        where: { matchId: realMatchId, status: { not: Constants.MatchStatus.COMPLETED } },
        data: { status: Constants.MatchStatus.PLAYING },
      });

      try {
        await game.start();
      } catch (error) {
        await prisma.match.update({
          where: { id: realMatchId },
          data: { status: Constants.MatchStatus.READY },
        });
        await prisma.game.updateMany({
          where: { matchId: realMatchId, status: Constants.MatchStatus.PLAYING },
          data: { status: Constants.MatchStatus.READY },
        });
        throw error;
      }

      const sides = game.getFaceitSides();
      await prisma.match.update({
        where: { id: realMatchId },
        data: {
          payload: JSON.stringify({
            ...room,
            selectedMap,
            persistedMatchId: realMatchId,
            sides,
          }),
        },
      });

      const previousFaceitMatches = await getRecentMatches(profile.id);
      const inactivityWeeks = getFaceitInactivityWeeks(
        profile.date,
        previousFaceitMatches[0]?.date,
      );

      await saveFaceitResult(game, realMatchId, profile);

      await Worldgen.sendUserFaceitOffer({ inactivityWeeks });

      const dailyAfter = await getFaceitDailyState(prisma, profile);

      if (!dailyAfter.hasPendingUserMatchday && dailyAfter.playedToday === 3) {
        await advanceOneDayFromFaceit(prisma, profile.id);
      }

      return { ok: true, matchId: realMatchId };
    } catch (err) {
      log.error(err);
      throw err;
    }
  });

  // ------------------------------------------------------
  // GET MATCH DATA (scoreboard)
  // ------------------------------------------------------
  ipcMain.handle('faceit:getMatchData', async (_, matchId: number | string | null | undefined) => {
    await DatabaseClient.connect();
    const prisma = DatabaseClient.prisma;

    const numericId = Number(matchId);

    if (!Number.isInteger(numericId) || numericId <= 0) {
      log.warn(`faceit:getMatchData called with invalid match id: ${String(matchId)}`);
      return { match: null, players: [], events: [] };
    }

    const match = await prisma.match.findFirst({
      where: { id: numericId },
      include: {
        players: true,
        events: true,
        competitors: true,
        games: {
          include: { teams: true },
        },
      },
    });

    if (!match) return { match: null, players: [], events: [] };

    return {
      match,
      players: match.players,
      events: match.events.map((e) => ({
        id: e.id,
        type: JSON.parse(e.payload).type,
        payload: JSON.parse(e.payload).payload,
        attackerId: e.attackerId,
        victimId: e.victimId,
        assistId: e.assistId,
        headshot: e.headshot,
      })),
    };
  });
}

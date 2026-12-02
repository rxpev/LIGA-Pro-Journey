/**
 * Match IPC handlers.
 *
 * @module
 */
import Tournament from '@liga/shared/tournament';
import { ipcMain } from 'electron';
import { differenceBy } from 'lodash';
import { Constants, Eagers, Util } from '@liga/shared';
import { CompetitionMvps, DatabaseClient } from '@liga/backend/lib';
import { Prisma } from '@prisma/client';

type MatchVetoInput = {
  type?: string;
  map?: string;
  teamId?: number | null;
};

type GlobalPlayerStatsParams = {
  competitionId?: number;
  competitionIds?: number[];
  currentDate?: Date | string;
  countryCode?: string;
  federationSlug?: string;
  matchType?: 'LAN' | 'ONLINE';
  name?: string;
  page?: number;
  pageSize?: number;
  sort?: 'rating' | 'kills' | 'deaths' | 'maps' | 'majorWins' | 'name' | 'team';
  role?: string;
  teamId?: number;
  tierId?: number;
  transferStatus?: 'active' | 'freeAgent' | 'listed' | 'retired';
  year?: string;
};

type GlobalPlayerStatsRow = {
  id: number;
  name: string;
  avatar?: string | null;
  country?: { code: string; name: string } | null;
  team?: {
    id: number;
    name: string;
    blazon?: string | null;
    tier?: number | null;
    tierSlug?: string | null;
  } | null;
  rating: number;
  kills: number;
  deaths: number;
  assists: number;
  maps: number;
  majorWins: number;
  firstMajorWinAt: number | null;
  mvp?: {
    score: number;
    rating: number;
    maps: number;
    placement: number;
  } | null;
};

const GLOBAL_PLAYER_STATS_CACHE_TTL_MS = 60_000;
const globalPlayerStatsCache = new Map<
  string,
  { createdAt: number; players: GlobalPlayerStatsRow[] }
>();

function normalizeRawDateTimestamp(value: bigint | Date | number | string | null): number | null {
  if (value == null) {
    return null;
  }

  if (value instanceof Date) {
    return value.getTime();
  }

  if (typeof value === 'bigint' || typeof value === 'number') {
    const timestamp = Number(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  const numericTimestamp = Number(value);
  if (Number.isFinite(numericTimestamp)) {
    return numericTimestamp;
  }

  const parsedTimestamp = new Date(value).getTime();
  return Number.isFinite(parsedTimestamp) ? parsedTimestamp : null;
}

function getGlobalPlayerStatsCacheKey(params: GlobalPlayerStatsParams) {
  return JSON.stringify({
    competitionId: params.competitionId || 0,
    competitionIds: [...new Set(params.competitionIds || [])].sort((a, b) => a - b),
    currentDate: params.currentDate ? new Date(params.currentDate).toISOString() : '',
    countryCode: params.countryCode || '',
    federationSlug: params.federationSlug || '',
    matchType: params.matchType || '',
    name: params.name || '',
    role: params.role || '',
    teamId: params.teamId || 0,
    tierId: params.tierId ?? '',
    transferStatus: params.transferStatus || '',
    year: params.year || '',
  });
}

function sortGlobalPlayerStats(
  players: GlobalPlayerStatsRow[],
  sort: NonNullable<GlobalPlayerStatsParams['sort']>,
) {
  const sorted = [...players];

  sorted.sort((a, b) => {
    if (sort === 'name') {
      return a.name.localeCompare(b.name);
    }

    if (sort === 'team') {
      return (a.team?.name || '').localeCompare(b.team?.name || '') || a.name.localeCompare(b.name);
    }

    if (sort === 'majorWins') {
      const firstWinDelta =
        (normalizeRawDateTimestamp(a.firstMajorWinAt) ?? Number.MAX_SAFE_INTEGER) -
        (normalizeRawDateTimestamp(b.firstMajorWinAt) ?? Number.MAX_SAFE_INTEGER);

      return (
        b.majorWins - a.majorWins ||
        firstWinDelta ||
        b.maps - a.maps ||
        a.name.localeCompare(b.name)
      );
    }

    return (
      Number(b[sort] || 0) - Number(a[sort] || 0) || b.maps - a.maps || a.name.localeCompare(b.name)
    );
  });

  return sorted;
}

async function ensureMatchVetoTable() {
  await DatabaseClient.prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MatchVeto" (
      "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
      "type" TEXT NOT NULL,
      "map" TEXT NOT NULL,
      "matchId" INTEGER NOT NULL,
      "teamId" INTEGER,
      CONSTRAINT "MatchVeto_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT "MatchVeto_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE SET NULL ON UPDATE CASCADE
    )
  `);
}

async function ensureMatchPlayerGameStatTable() {
  await DatabaseClient.prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MatchPlayerGameStat" (
      "playerId" INTEGER NOT NULL,
      "matchId" INTEGER NOT NULL,
      "gameKey" INTEGER NOT NULL,
      "kills" INTEGER NOT NULL DEFAULT 0,
      "assists" INTEGER NOT NULL DEFAULT 0,
      "deaths" INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY ("playerId", "matchId", "gameKey")
    )
  `);
  await DatabaseClient.prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MatchPlayerGameStat_matchId_idx"
    ON "MatchPlayerGameStat"("matchId")
  `);
  await DatabaseClient.prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MatchPlayerGameStat_playerId_idx"
    ON "MatchPlayerGameStat"("playerId")
  `);
}

async function backfillMissingMatchPlayerGameStats() {
  await ensureMatchPlayerGameStatTable();

  while (true) {
    const matches = await DatabaseClient.prisma.$queryRawUnsafe<Array<{ id: number }>>(`
      SELECT "Match"."id" AS "id"
      FROM "Match"
      WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
        AND "Match"."competitionId" IS NOT NULL
        AND "Match"."matchType" <> 'FACEIT_PUG'
        AND EXISTS (
          SELECT 1 FROM "MatchEvent"
          WHERE "MatchEvent"."matchId" = "Match"."id"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "MatchPlayerGameStat"
          WHERE "MatchPlayerGameStat"."matchId" = "Match"."id"
        )
      ORDER BY "Match"."id" ASC
      LIMIT 500
    `);

    if (!matches.length) {
      break;
    }

    const matchIds = matches.map((match) => match.id);

    await DatabaseClient.prisma.$executeRawUnsafe(
      `
        INSERT OR REPLACE INTO "MatchPlayerGameStat" (
          "playerId",
          "matchId",
          "gameKey",
          "kills",
          "assists",
          "deaths"
        )
        WITH "candidateEvents" AS (
          SELECT
            "MatchEvent"."matchId",
            COALESCE("MatchEvent"."gameId", 0 - "MatchEvent"."matchId") AS "gameKey",
            "MatchEvent"."attackerId",
            "MatchEvent"."assistId",
            "MatchEvent"."victimId"
          FROM "MatchEvent"
          WHERE "MatchEvent"."matchId" IN (${matchIds.map(() => '?').join(',')})
        ),
        "playerGames" AS (
          SELECT DISTINCT
            "candidateEvents"."matchId",
            "candidateEvents"."gameKey",
            "candidateEvents"."attackerId" AS "playerId"
          FROM "candidateEvents"
          WHERE "candidateEvents"."attackerId" IS NOT NULL
          UNION
          SELECT DISTINCT
            "candidateEvents"."matchId",
            "candidateEvents"."gameKey",
            "candidateEvents"."assistId" AS "playerId"
          FROM "candidateEvents"
          WHERE "candidateEvents"."assistId" IS NOT NULL
          UNION
          SELECT DISTINCT
            "candidateEvents"."matchId",
            "candidateEvents"."gameKey",
            "candidateEvents"."victimId" AS "playerId"
          FROM "candidateEvents"
          WHERE "candidateEvents"."victimId" IS NOT NULL
        )
        SELECT
          "playerGames"."playerId",
          "playerGames"."matchId",
          "playerGames"."gameKey",
          SUM(CASE WHEN "candidateEvents"."attackerId" = "playerGames"."playerId" THEN 1 ELSE 0 END) AS "kills",
          SUM(CASE WHEN "candidateEvents"."assistId" = "playerGames"."playerId" THEN 1 ELSE 0 END) AS "assists",
          SUM(CASE WHEN "candidateEvents"."victimId" = "playerGames"."playerId" AND "candidateEvents"."assistId" IS NULL THEN 1 ELSE 0 END) AS "deaths"
        FROM "playerGames"
        INNER JOIN "candidateEvents"
          ON "candidateEvents"."matchId" = "playerGames"."matchId"
          AND "candidateEvents"."gameKey" = "playerGames"."gameKey"
        GROUP BY "playerGames"."playerId", "playerGames"."matchId", "playerGames"."gameKey"
      `,
      ...matchIds,
    );
  }
}

/**
 * Register the IPC event handlers.
 *
 * @function
 */
export default function () {
  ipcMain.handle(Constants.IPCRoute.MATCH_FIND, (_, query: Prisma.MatchFindFirstArgs) =>
    DatabaseClient.prisma.match.findFirst(query),
  );
  ipcMain.handle(Constants.IPCRoute.MATCH_FIND_VETO_LIST, async (_, id: number) => {
    await ensureMatchVetoTable();

    return DatabaseClient.prisma.$queryRaw<
      Array<{ id: number; type: string; map: string; teamId: number | null }>
    >`SELECT "id", "type", "map", "teamId" FROM "MatchVeto" WHERE "matchId" = ${id} ORDER BY "id" ASC`;
  });
  ipcMain.handle(
    Constants.IPCRoute.MATCH_UPDATE_MAP_LIST,
    async (_, id: number, maps: Array<string>) => {
      const match = await DatabaseClient.prisma.match.findFirst({
        ...Eagers.match,
        where: { id },
      });

      // Map setup is only for an unstarted series. Reopening pregame must not
      // rewrite the veto or turn a completed first map back into a live map.
      if (
        match.status === Constants.MatchStatus.PLAYING ||
        match.status === Constants.MatchStatus.COMPLETED ||
        match.games.some(
          (game) =>
            game.status === Constants.MatchStatus.PLAYING ||
            game.status === Constants.MatchStatus.COMPLETED,
        )
      ) {
        return match;
      }

      // update the tourney object metadata with the map list
      const tournament = Tournament.restore(JSON.parse(match.competition.tournament));
      tournament.$base.findMatch(JSON.parse(match.payload)).data['maps'] = maps;

      // update the match database record with the map list
      return DatabaseClient.prisma.match.update({
        where: { id },
        data: {
          status: Constants.MatchStatus.PLAYING,
          competition: {
            update: {
              tournament: JSON.stringify(tournament.save()),
            },
          },
          games: {
            update: match.games.map((game, gameIdx) => ({
              where: { id: game.id },
              data: {
                map: maps[gameIdx],
                status: gameIdx === 0 ? Constants.MatchStatus.PLAYING : game.status,
                // ensure competitors have been added
                // to the current game in the series
                //
                // @todo: remove after beta
                teams: {
                  create: differenceBy(match.competitors, game.teams, 'teamId').map(
                    (competitor) => ({
                      teamId: competitor.teamId,
                      seed: competitor.seed,
                    }),
                  ),
                },
              },
            })),
          },
        },
      });
    },
  );
  ipcMain.handle(
    Constants.IPCRoute.MATCH_UPDATE_VETO_LIST,
    async (_, id: number, data: Array<MatchVetoInput>) => {
      const vetoes = data.filter((item) => !!item.type && !!item.map);
      await ensureMatchVetoTable();

      await DatabaseClient.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`DELETE FROM "MatchVeto" WHERE "matchId" = ${id}`;

        for (const item of vetoes) {
          await tx.$executeRaw`
            INSERT INTO "MatchVeto" ("type", "map", "matchId", "teamId")
            VALUES (${item.type}, ${item.map}, ${id}, ${item.teamId ?? null})
          `;
        }
      });

      return true;
    },
  );
  ipcMain.handle(Constants.IPCRoute.MATCHES_ALL, (_, query: Prisma.MatchFindManyArgs) =>
    DatabaseClient.prisma.match.findMany(query),
  );
  ipcMain.handle(Constants.IPCRoute.MATCHES_COUNT, (_, where?: Prisma.MatchWhereInput) =>
    DatabaseClient.prisma.match.count({ where }),
  );
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_PLAYER_STAT_MATCHES,
    async (_, query: Prisma.MatchFindManyArgs, playerId: number) => {
      if (!Number.isFinite(playerId)) return [];

      const matchRows = await DatabaseClient.prisma.$queryRaw<Array<{ matchId: number }>>`
        WITH "playerMatches" AS (
          SELECT "matchId" FROM "MatchPlayerGameStat" WHERE "playerId" = ${playerId}
          UNION
          SELECT "matchId" FROM "MatchEvent" WHERE "attackerId" = ${playerId}
          UNION
          SELECT "matchId" FROM "MatchEvent" WHERE "assistId" = ${playerId}
          UNION
          SELECT "matchId" FROM "MatchEvent" WHERE "victimId" = ${playerId}
        )
        SELECT "playerMatches"."matchId" AS "matchId"
        FROM "playerMatches"
        INNER JOIN "Match" ON "Match"."id" = "playerMatches"."matchId"
        WHERE 1 = 1
          AND "Match"."status" = ${Constants.MatchStatus.COMPLETED}
          AND "Match"."competitionId" IS NOT NULL
          AND "Match"."matchType" <> 'FACEIT_PUG'
      `;
      const matchIds = matchRows.map((row) => row.matchId);
      if (!matchIds.length) return [];

      return DatabaseClient.prisma.match.findMany({
        ...query,
        where: {
          AND: [query.where || {}, { id: { in: matchIds } }],
        },
      });
    },
  );
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_GLOBAL_PLAYER_STATS,
    async (_, params: GlobalPlayerStatsParams) => {
      const page = Math.max(1, Number(params.page || 1));
      const pageSize = Math.max(1, Math.min(100, Number(params.pageSize || 20)));
      const sort = params.sort || 'rating';
      const cacheKey = getGlobalPlayerStatsCacheKey(params);
      const cached = globalPlayerStatsCache.get(cacheKey);
      const basePlayers =
        cached && Date.now() - cached.createdAt < GLOBAL_PLAYER_STATS_CACHE_TTL_MS
          ? cached.players
          : await (async () => {
              const matchWhere = [
                '"Match"."status" = ?',
                '"Match"."competitionId" IS NOT NULL',
                '"Match"."matchType" <> \'FACEIT_PUG\'',
              ];
              const matchParams: unknown[] = [Constants.MatchStatus.COMPLETED];

              const competitionIds = [
                ...new Set(
                  (params.competitionIds?.length
                    ? params.competitionIds
                    : [params.competitionId]
                  ).filter((id): id is number => Number.isFinite(id) && id > 0),
                ),
              ];

              if (competitionIds.length) {
                matchWhere.push(
                  `"Match"."competitionId" IN (${competitionIds.map(() => '?').join(',')})`,
                );
                matchParams.push(...competitionIds);
              }

              if (params.matchType) {
                matchWhere.push(`
                  EXISTS (
                    SELECT 1
                    FROM "Competition" AS "MatchCompetition"
                    INNER JOIN "Tier" AS "MatchTier"
                      ON "MatchTier"."id" = "MatchCompetition"."tierId"
                    WHERE "MatchCompetition"."id" = "Match"."competitionId"
                      AND "MatchTier"."lan" = ?
                  )
                `);
                matchParams.push(params.matchType === 'LAN' ? 1 : 0);
              }

              if (params.year) {
                const year = Number(params.year);
                if (Number.isFinite(year)) {
                  const start = new Date(year, 0, 1, 0, 0, 0, 0);
                  const end = new Date(year, 11, 31, 23, 59, 59, 999);

                  if (params.currentDate) {
                    const current = new Date(params.currentDate);
                    if (current.getFullYear() === year && current < end) {
                      end.setTime(current.getTime());
                      end.setHours(23, 59, 59, 999);
                    }
                  }

                  matchWhere.push('"Match"."date" >= ?');
                  matchParams.push(start);
                  matchWhere.push('"Match"."date" <= ?');
                  matchParams.push(end);
                }
              }

              const playerWhere = ['1 = 1'];
              const playerParams: unknown[] = [];
              const seasonEnd = params.year
                ? new Date(Number(params.year), 11, 31, 23, 59, 59, 999)
                : null;
              const teamAlias = seasonEnd ? '"SeasonTeam"' : '"Team"';
              const seasonTeamJoin = seasonEnd
                ? `
                  LEFT JOIN "CareerStint" AS "SeasonStint"
                    ON "SeasonStint"."playerId" = "Player"."id"
                    AND "SeasonStint"."startedAt" <= ?
                    AND (
                      "SeasonStint"."endedAt" IS NULL
                      OR "SeasonStint"."endedAt" >= ?
                    )
                  LEFT JOIN "Team" AS "SeasonTeam"
                    ON "SeasonTeam"."id" = "SeasonStint"."teamId"
                  LEFT JOIN (
                    SELECT
                      "HistoricalCompetitor"."teamId" AS "teamId",
                      MIN("HistoricalTier"."slug") AS "tierSlug"
                    FROM "CompetitionToTeam" AS "HistoricalCompetitor"
                    INNER JOIN "Competition" AS "HistoricalCompetition"
                      ON "HistoricalCompetition"."id" = "HistoricalCompetitor"."competitionId"
                    INNER JOIN "Tier" AS "HistoricalTier"
                      ON "HistoricalTier"."id" = "HistoricalCompetition"."tierId"
                    WHERE "HistoricalCompetition"."season" = ${Number(params.year) - 2025}
                      AND "HistoricalTier"."slug" IN (${Constants.Prestige.map((slug) => `'${slug}'`).join(',')})
                    GROUP BY "HistoricalCompetitor"."teamId"
                  ) AS "HistoricalDivision"
                    ON "HistoricalDivision"."teamId" = "SeasonTeam"."id"
                `
                : '';
              const seasonTeamParams: unknown[] = seasonEnd ? [seasonEnd, seasonEnd] : [];
              const historicalTierSelect = seasonEnd ? '"HistoricalDivision"."tierSlug"' : 'NULL';
              if (params.teamId) {
                playerWhere.push(`${teamAlias}."id" = ?`);
                playerParams.push(params.teamId);
              }
              if (params.tierId !== undefined && params.tierId !== null) {
                playerWhere.push(`${teamAlias}."tier" = ?`);
                playerParams.push(params.tierId);
              }
              if (params.federationSlug) {
                playerWhere.push('"Federation"."slug" = ?');
                playerParams.push(params.federationSlug);
              }
              if (params.countryCode) {
                playerWhere.push('"Country"."code" = ?');
                playerParams.push(params.countryCode);
              }
              if (params.role) {
                playerWhere.push('"Player"."role" = ?');
                playerParams.push(params.role);
              }
              if (params.transferStatus === 'listed') {
                playerWhere.push(
                  '"Player"."transferListed" = 1',
                  '"Player"."teamId" IS NOT NULL',
                  '"Player"."starter" = 0',
                  '"Player"."retiredAt" IS NULL',
                );
              }
              if (params.transferStatus === 'active') {
                playerWhere.push('"Player"."teamId" IS NOT NULL', '"Player"."retiredAt" IS NULL');
              }
              if (params.transferStatus === 'freeAgent') {
                playerWhere.push(
                  '"Player"."teamId" IS NULL',
                  '"Player"."transferListed" = 1',
                  '"Player"."retiredAt" IS NULL',
                );
              }
              if (params.transferStatus === 'retired') {
                playerWhere.push('"Player"."retiredAt" IS NOT NULL');
              }
              if (params.name) {
                playerWhere.push('"Player"."name" LIKE ?');
                playerParams.push(`%${params.name}%`);
              }

              const playerCandidates = await DatabaseClient.prisma.$queryRawUnsafe<
                Array<{
                  id: number;
                  name: string;
                  avatar: string | null;
                  countryCode: string | null;
                  countryName: string | null;
                  teamId: number | null;
                  teamName: string | null;
                  teamBlazon: string | null;
                  teamTier: number | null;
                  teamTierSlug: string | null;
                }>
              >(
                `
                  SELECT
                    "Player"."id" AS "id",
                    "Player"."name" AS "name",
                    "Player"."avatar" AS "avatar",
                    "Country"."code" AS "countryCode",
                    "Country"."name" AS "countryName",
                    ${teamAlias}."id" AS "teamId",
                    ${teamAlias}."name" AS "teamName",
                    ${teamAlias}."blazon" AS "teamBlazon",
                    ${teamAlias}."tier" AS "teamTier",
                    ${historicalTierSelect} AS "teamTierSlug"
                  FROM "Player"
                  LEFT JOIN "Country" ON "Country"."id" = "Player"."countryId"
                  LEFT JOIN "Team" ON "Team"."id" = "Player"."teamId"
                  ${seasonTeamJoin}
                  LEFT JOIN "Federation" ON "Federation"."id" = ${teamAlias}."competitionFederationId"
                  WHERE ${playerWhere.join(' AND ')}
                  ORDER BY "Player"."id" ASC
                `,
                ...seasonTeamParams,
                ...playerParams,
              );

              const byPlayer = new Map<
                number,
                GlobalPlayerStatsRow & { ratingMaps: number; ratingSum: number }
              >();
              const playerById = new Map(playerCandidates.map((player) => [player.id, player]));
              const playerIds = playerCandidates.map((player) => player.id);
              if (playerIds.length) {
                const statRows = await DatabaseClient.prisma.$queryRawUnsafe<
                  Array<{
                    playerId: number;
                    kills: bigint | number;
                    assists: bigint | number;
                    deaths: bigint | number;
                  }>
                >(
                  `
                    SELECT
                      "MatchPlayerGameStat"."playerId" AS "playerId",
                      "MatchPlayerGameStat"."kills" AS "kills",
                      "MatchPlayerGameStat"."assists" AS "assists",
                      "MatchPlayerGameStat"."deaths" AS "deaths"
                    FROM "MatchPlayerGameStat"
                    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
                    INNER JOIN "Player" ON "Player"."id" = "MatchPlayerGameStat"."playerId"
                    LEFT JOIN "Country" ON "Country"."id" = "Player"."countryId"
                    LEFT JOIN "Team" ON "Team"."id" = "Player"."teamId"
                    ${seasonTeamJoin}
                    LEFT JOIN "Federation" ON "Federation"."id" = ${teamAlias}."competitionFederationId"
                    WHERE ${matchWhere.join(' AND ')}
                      AND ${playerWhere.join(' AND ')}
                  `,
                  ...seasonTeamParams,
                  ...matchParams,
                  ...playerParams,
                );

                statRows.forEach((row) => {
                  const candidate = playerById.get(row.playerId);
                  if (!candidate) return;
                  const kills = Number(row.kills);
                  const assists = Number(row.assists);
                  const deaths = Number(row.deaths);
                  const player = byPlayer.get(row.playerId) || {
                    id: row.playerId,
                    name: candidate.name,
                    avatar: candidate.avatar,
                    country:
                      candidate.countryCode && candidate.countryName
                        ? { code: candidate.countryCode, name: candidate.countryName }
                        : null,
                    team: candidate.teamId
                      ? {
                          id: candidate.teamId,
                          name: candidate.teamName || '',
                          blazon: candidate.teamBlazon,
                          tier: candidate.teamTier,
                          tierSlug: candidate.teamTierSlug,
                        }
                      : null,
                    rating: 0,
                    kills: 0,
                    deaths: 0,
                    assists: 0,
                    maps: 0,
                    majorWins: 0,
                    firstMajorWinAt: null,
                    ratingMaps: 0,
                    ratingSum: 0,
                  };

                  player.kills += kills;
                  player.deaths += deaths;
                  player.assists += assists;
                  player.maps += 1;
                  player.ratingMaps += 1;
                  player.ratingSum += Util.getPlayerRating(kills, deaths, assists);
                  byPlayer.set(row.playerId, player);
                });
              }

              const players = [...byPlayer.values()].map(
                ({ ratingMaps, ratingSum, ...player }) => ({
                  ...player,
                  rating: ratingMaps ? ratingSum / ratingMaps : 0,
                }),
              );

              if (players.length) {
                const playerIds = players.map((player) => player.id);
                const majorWinRows = await DatabaseClient.prisma.$queryRawUnsafe<
                  Array<{
                    firstMajorWinAt: bigint | Date | number | string | null;
                    majorWins: bigint | number;
                    playerId: bigint | number;
                  }>
                >(
                  `
                    SELECT
                      "CareerStint"."playerId" AS "playerId",
                      COUNT(DISTINCT "Competition"."id") AS "majorWins",
                      MIN("FinalMatch"."date") AS "firstMajorWinAt"
                    FROM "Competition"
                    INNER JOIN "Tier" ON "Tier"."id" = "Competition"."tierId"
                    INNER JOIN "CompetitionToTeam" AS "Winner"
                      ON "Winner"."competitionId" = "Competition"."id"
                      AND "Winner"."position" = 1
                      AND "Winner"."teamId" IS NOT NULL
                    INNER JOIN "Match" AS "FinalMatch"
                      ON "FinalMatch"."id" = (
                        SELECT "ChampionshipMatch"."id"
                        FROM "Match" AS "ChampionshipMatch"
                        WHERE "ChampionshipMatch"."competitionId" = "Competition"."id"
                        ORDER BY "ChampionshipMatch"."date" DESC, "ChampionshipMatch"."id" DESC
                        LIMIT 1
                      )
                    INNER JOIN "CareerStint"
                      ON "CareerStint"."teamId" = "Winner"."teamId"
                      AND "CareerStint"."starter" = 1
                      AND "CareerStint"."startedAt" <= "FinalMatch"."date"
                      AND (
                        "CareerStint"."endedAt" IS NULL
                        OR "CareerStint"."endedAt" >= "FinalMatch"."date"
                      )
                    WHERE "Competition"."status" = ?
                      AND "Tier"."slug" = ?
                      AND "CareerStint"."playerId" IN (${playerIds.map(() => '?').join(',')})
                    GROUP BY "CareerStint"."playerId"
                  `,
                  Constants.CompetitionStatus.COMPLETED,
                  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
                  ...playerIds,
                );
                const majorWinsByPlayerId = new Map(
                  majorWinRows.map((row) => [
                    Number(row.playerId),
                    {
                      firstMajorWinAt: normalizeRawDateTimestamp(row.firstMajorWinAt),
                      wins: Number(row.majorWins),
                    },
                  ]),
                );

                players.forEach((player) => {
                  const majorRecord = majorWinsByPlayerId.get(player.id);
                  player.majorWins = majorRecord?.wins || 0;
                  player.firstMajorWinAt = majorRecord?.firstMajorWinAt || null;
                });
              }

              if (competitionIds.length && players.length) {
                const playerIds = players.map((player) => player.id);
                const teamRows = await DatabaseClient.prisma.$queryRawUnsafe<
                  Array<{
                    playerId: number;
                    teamId: number;
                    teamName: string;
                    teamBlazon: string | null;
                    teamTier: number | null;
                    evidence: bigint | number;
                  }>
                >(
                  `
                    SELECT
                      "MatchPlayerGameStat"."playerId" AS "playerId",
                      "Team"."id" AS "teamId",
                      "Team"."name" AS "teamName",
                      "Team"."blazon" AS "teamBlazon",
                      "Team"."tier" AS "teamTier",
                      COUNT(*) AS "evidence"
                    FROM "MatchPlayerGameStat"
                    INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
                    INNER JOIN "CareerStint"
                      ON "CareerStint"."playerId" = "MatchPlayerGameStat"."playerId"
                      AND "CareerStint"."startedAt" <= "Match"."date"
                      AND (
                        "CareerStint"."endedAt" IS NULL
                        OR "CareerStint"."endedAt" >= "Match"."date"
                      )
                    INNER JOIN "MatchToTeam"
                      ON "MatchToTeam"."matchId" = "Match"."id"
                      AND "MatchToTeam"."teamId" = "CareerStint"."teamId"
                    INNER JOIN "Team" ON "Team"."id" = "CareerStint"."teamId"
                    WHERE ${matchWhere.join(' AND ')}
                      AND "MatchPlayerGameStat"."playerId" IN (${playerIds.map(() => '?').join(',')})
                    GROUP BY
                      "MatchPlayerGameStat"."playerId",
                      "Team"."id",
                      "Team"."name",
                      "Team"."blazon",
                      "Team"."tier"
                    ORDER BY
                      "MatchPlayerGameStat"."playerId" ASC,
                      "evidence" DESC,
                      "Team"."name" ASC
                  `,
                  ...matchParams,
                  ...playerIds,
                );
                const teamByPlayerId = new Map<number, (typeof teamRows)[number]>();

                teamRows.forEach((row) => {
                  if (!teamByPlayerId.has(row.playerId)) {
                    teamByPlayerId.set(row.playerId, row);
                  }
                });

                players.forEach((player) => {
                  const team = teamByPlayerId.get(player.id);

                  if (team) {
                    player.team = {
                      id: team.teamId,
                      name: team.teamName,
                      blazon: team.teamBlazon,
                      tier: team.teamTier,
                    };
                  }
                });
              }

              globalPlayerStatsCache.set(cacheKey, { createdAt: Date.now(), players });
              return players;
            })();

      const sortablePlayers =
        sort === 'majorWins' ? basePlayers.filter((player) => player.majorWins > 0) : basePlayers;
      const sorted = sortGlobalPlayerStats(sortablePlayers, sort);
      const start = (page - 1) * pageSize;
      const mvpByPlayerId = new Map<
        number,
        { score: number; rating: number; maps: number; placement: number }
      >();

      if (params.competitionId) {
        const mvps = await CompetitionMvps.findCompetitionMvps({
          competitionId: params.competitionId,
        });

        mvps.forEach((mvp) => {
          mvpByPlayerId.set(mvp.playerId, {
            score: mvp.score,
            rating: mvp.rating,
            maps: mvp.maps,
            placement: mvp.placement,
          });
        });
      }

      return {
        players: sorted.slice(start, start + pageSize).map((player) => ({
          ...player,
          mvp: mvpByPlayerId.get(player.id) || null,
        })),
        total: sorted.length,
      };
    },
  );
  ipcMain.handle(Constants.IPCRoute.MATCHES_PLAYER_RATING_GAMES, async (_, playerId: number) => {
    if (!Number.isFinite(playerId)) {
      return [];
    }

    const rows = await DatabaseClient.prisma.$queryRaw<
      Array<{
        date: Date | string;
        teamIds: string | null;
        kills: bigint | number;
        assists: bigint | number;
        deaths: bigint | number;
      }>
    >`
      SELECT
        "Match"."date" AS "date",
        (
          SELECT GROUP_CONCAT("MatchToTeam"."teamId")
          FROM "MatchToTeam"
          WHERE "MatchToTeam"."matchId" = "MatchPlayerGameStat"."matchId"
            AND "MatchToTeam"."teamId" IS NOT NULL
        ) AS "teamIds",
        "MatchPlayerGameStat"."kills" AS "kills",
        "MatchPlayerGameStat"."assists" AS "assists",
        "MatchPlayerGameStat"."deaths" AS "deaths"
      FROM "MatchPlayerGameStat"
      INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
      WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
        AND "Match"."competitionId" IS NOT NULL
        AND "Match"."matchType" <> 'FACEIT_PUG'
        AND "MatchPlayerGameStat"."playerId" = ${playerId}
      ORDER BY "Match"."date" DESC
    `;

    return rows
      .map((row) => {
        const rating = Util.getPlayerRating(
          Number(row.kills),
          Number(row.deaths),
          Number(row.assists),
        );

        if (!Number.isFinite(rating)) {
          return null;
        }

        return {
          date: row.date,
          teamIds: String(row.teamIds || '')
            .split(',')
            .map(Number)
            .filter(Number.isFinite),
          rating,
        };
      })
      .filter(Boolean);
  });
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_PLAYERS_RATING_GAMES,
    async (_, requestedPlayerIds: number[], teamId: number) => {
      const playerIds = [...new Set(requestedPlayerIds.filter(Number.isFinite))];
      if (!playerIds.length) {
        return {};
      }

      const rows = await DatabaseClient.prisma.$queryRawUnsafe<
        Array<{
          playerId: number;
          date: Date | string;
          teamIds: string | null;
          kills: bigint | number;
          assists: bigint | number;
          deaths: bigint | number;
        }>
      >(
        `
          SELECT
            "MatchPlayerGameStat"."playerId" AS "playerId",
            "Match"."date" AS "date",
            (
              SELECT GROUP_CONCAT("MatchToTeam"."teamId")
              FROM "MatchToTeam"
              WHERE "MatchToTeam"."matchId" = "MatchPlayerGameStat"."matchId"
                AND "MatchToTeam"."teamId" IS NOT NULL
            ) AS "teamIds",
            "MatchPlayerGameStat"."kills" AS "kills",
            "MatchPlayerGameStat"."assists" AS "assists",
            "MatchPlayerGameStat"."deaths" AS "deaths"
          FROM "MatchPlayerGameStat"
          INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
          WHERE "Match"."status" = ?
            AND "Match"."competitionId" IS NOT NULL
            AND "Match"."matchType" <> 'FACEIT_PUG'
            AND "MatchPlayerGameStat"."playerId" IN (${playerIds.map(() => '?').join(',')})
            AND EXISTS (
              SELECT 1 FROM "MatchToTeam"
              WHERE "MatchToTeam"."matchId" = "Match"."id"
                AND "MatchToTeam"."teamId" = ?
            )
          ORDER BY "Match"."date" DESC
        `,
        Constants.MatchStatus.COMPLETED,
        ...playerIds,
        teamId,
      );
      const gamesByPlayer: Record<
        number,
        Array<{ date: Date | string; teamIds: number[]; rating: number }>
      > = Object.fromEntries(
        playerIds.map(
          (
            playerId,
          ): [number, Array<{ date: Date | string; teamIds: number[]; rating: number }>] => [
            playerId,
            [],
          ],
        ),
      );

      rows.forEach((row) => {
        const rating = Util.getPlayerRating(
          Number(row.kills),
          Number(row.deaths),
          Number(row.assists),
        );

        if (Number.isFinite(rating)) {
          gamesByPlayer[row.playerId].push({
            date: row.date,
            teamIds: String(row.teamIds || '')
              .split(',')
              .map(Number)
              .filter(Number.isFinite),
            rating,
          });
        }
      });

      return gamesByPlayer;
    },
  );
  ipcMain.handle(Constants.IPCRoute.MATCHES_PLAYER_ALL_TIME_STATS, async (_, playerId: number) => {
    if (!Number.isFinite(playerId)) {
      return null;
    }

    const rows = await DatabaseClient.prisma.$queryRaw<
      Array<{
        assists: bigint | number;
        deaths: bigint | number;
        kills: bigint | number;
        rounds: bigint | number | null;
      }>
    >`
        SELECT
          "MatchPlayerGameStat"."kills" AS "kills",
          "MatchPlayerGameStat"."assists" AS "assists",
          "MatchPlayerGameStat"."deaths" AS "deaths",
          COALESCE(
            (
              SELECT SUM("GameToTeam"."score")
              FROM "GameToTeam"
              WHERE "GameToTeam"."gameId" = "Game"."id"
            ),
            "Match"."totalRounds"
          ) AS "rounds"
        FROM "MatchPlayerGameStat"
        INNER JOIN "Match" ON "Match"."id" = "MatchPlayerGameStat"."matchId"
        LEFT JOIN "Game" ON "Game"."id" = "MatchPlayerGameStat"."gameKey"
        WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
          AND "Match"."competitionId" IS NOT NULL
          AND "Match"."matchType" <> 'FACEIT_PUG'
          AND "MatchPlayerGameStat"."playerId" = ${playerId}
      `;

    if (!rows.length) {
      return null;
    }

    const totals = rows.reduce<{
      assists: number;
      deaths: number;
      kills: number;
      ratingMaps: number;
      ratingSum: number;
      rounds: number;
    }>(
      (acc, row) => {
        const assists = Number(row.assists);
        const deaths = Number(row.deaths);
        const kills = Number(row.kills);
        const rounds = Number(row.rounds || 0);
        const rating = Util.getPlayerRating(kills, deaths, assists);

        acc.assists += assists;
        acc.deaths += deaths;
        acc.kills += kills;
        acc.rounds += Number.isFinite(rounds) ? rounds : 0;
        acc.ratingMaps += Number.isFinite(rating) ? 1 : 0;
        acc.ratingSum += Number.isFinite(rating) ? rating : 0;

        return acc;
      },
      {
        assists: 0,
        deaths: 0,
        kills: 0,
        ratingMaps: 0,
        ratingSum: 0,
        rounds: 0,
      },
    );

    return {
      assists: totals.assists,
      deaths: totals.deaths,
      dpr: totals.rounds ? totals.deaths / totals.rounds : null,
      kills: totals.kills,
      kpr: totals.rounds ? totals.kills / totals.rounds : null,
      maps: rows.length,
      rating: totals.ratingMaps ? totals.ratingSum / totals.ratingMaps : null,
    };
  });
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_RECENT_PLAYER_RATINGS,
    async (
      _,
      data: {
        teamIds?: number[];
        from?: Date | string;
        to?: Date | string;
      },
    ) => {
      const teamIds = [...new Set((data.teamIds || []).filter(Number.isFinite))];
      if (!teamIds.length || !data.from || !data.to) {
        return {};
      }

      const rows = await DatabaseClient.prisma.$queryRaw<
        Array<{
          playerId: number;
          gameKey: number;
          kills: bigint | number;
          assists: bigint | number;
          deaths: bigint | number;
        }>
      >`
        WITH "candidateEvents" AS (
          SELECT
            "MatchEvent"."matchId",
            COALESCE("MatchEvent"."gameId", 0 - "MatchEvent"."matchId") AS "gameKey",
            "MatchEvent"."attackerId",
            "MatchEvent"."assistId",
            "MatchEvent"."victimId"
          FROM "MatchEvent"
          INNER JOIN "Match" ON "Match"."id" = "MatchEvent"."matchId"
          WHERE "Match"."status" = ${Constants.MatchStatus.COMPLETED}
            AND "Match"."competitionId" IS NOT NULL
            AND "Match"."matchType" <> 'FACEIT_PUG'
            AND "Match"."date" >= ${new Date(data.from)}
            AND "Match"."date" <= ${new Date(data.to)}
            AND EXISTS (
              SELECT 1 FROM "MatchToTeam"
              WHERE "MatchToTeam"."matchId" = "Match"."id"
                AND "MatchToTeam"."teamId" IN (${Prisma.join(teamIds)})
            )
        ),
        "playerGames" AS (
          SELECT DISTINCT "candidateEvents"."gameKey", "candidateEvents"."attackerId" AS "playerId"
          FROM "candidateEvents"
          INNER JOIN "Player" ON "Player"."id" = "candidateEvents"."attackerId"
          WHERE "candidateEvents"."attackerId" IS NOT NULL
            AND "Player"."teamId" IN (${Prisma.join(teamIds)})
          UNION
          SELECT DISTINCT "candidateEvents"."gameKey", "candidateEvents"."assistId" AS "playerId"
          FROM "candidateEvents"
          INNER JOIN "Player" ON "Player"."id" = "candidateEvents"."assistId"
          WHERE "candidateEvents"."assistId" IS NOT NULL
            AND "Player"."teamId" IN (${Prisma.join(teamIds)})
          UNION
          SELECT DISTINCT "candidateEvents"."gameKey", "candidateEvents"."victimId" AS "playerId"
          FROM "candidateEvents"
          INNER JOIN "Player" ON "Player"."id" = "candidateEvents"."victimId"
          WHERE "candidateEvents"."victimId" IS NOT NULL
            AND "Player"."teamId" IN (${Prisma.join(teamIds)})
        )
        SELECT
          "playerGames"."playerId",
          "playerGames"."gameKey",
          SUM(CASE WHEN "candidateEvents"."attackerId" = "playerGames"."playerId" THEN 1 ELSE 0 END) AS "kills",
          SUM(CASE WHEN "candidateEvents"."assistId" = "playerGames"."playerId" THEN 1 ELSE 0 END) AS "assists",
          SUM(CASE WHEN "candidateEvents"."victimId" = "playerGames"."playerId" AND "candidateEvents"."assistId" IS NULL THEN 1 ELSE 0 END) AS "deaths"
        FROM "playerGames"
        INNER JOIN "candidateEvents" ON "candidateEvents"."gameKey" = "playerGames"."gameKey"
        GROUP BY "playerGames"."playerId", "playerGames"."gameKey"
      `;

      const ratingRows: Record<number, { maps: number; ratingSum: number }> = {};
      rows.forEach((row) => {
        const kills = Number(row.kills);
        const assists = Number(row.assists);
        const deaths = Number(row.deaths);
        const rating = Util.getPlayerRating(kills, deaths, assists);

        if (!Number.isFinite(rating)) {
          return;
        }

        if (!ratingRows[row.playerId]) {
          ratingRows[row.playerId] = { maps: 0, ratingSum: 0 };
        }

        ratingRows[row.playerId].maps += 1;
        ratingRows[row.playerId].ratingSum += rating;
      });

      return Object.fromEntries(
        Object.entries(ratingRows).map(([playerId, row]) => [
          Number(playerId),
          {
            maps: row.maps,
            rating: row.maps ? row.ratingSum / row.maps : 0,
          },
        ]),
      );
    },
  );
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_PREVIOUS,
    async (_, query: Partial<Prisma.MatchFindManyArgs> = {}, id: number, limit = 5) => {
      const profile = await DatabaseClient.prisma.profile.findFirst();
      return DatabaseClient.prisma.match.findMany({
        ...query,
        take: limit,
        where: {
          AND: [
            query.where ?? {},
            {
              competitionId: { not: null }, // <- prevents match.competition === null
              date: { lte: profile.date.toISOString() },
              competitors: { some: { teamId: id } },
              status: Constants.MatchStatus.COMPLETED,
            },
          ],
        },
        orderBy: { date: 'desc' },
      });
    },
  );
  ipcMain.handle(
    Constants.IPCRoute.MATCHES_UPCOMING,
    async (_, query: Partial<Prisma.MatchFindManyArgs> = {}, limit = 5) => {
      const profile = await DatabaseClient.prisma.profile.findFirst();
      // Teamless safety: no upcoming team matches.
      if (!profile?.teamId) {
        return [];
      }
      return DatabaseClient.prisma.match.findMany({
        ...query,
        take: limit,
        where: {
          AND: [
            query.where ?? {},
            {
              competitionId: { not: null },
              date: { gte: profile.date.toISOString() },
              competitors: { some: { teamId: profile.teamId } },
              status: { not: Constants.MatchStatus.COMPLETED },
            },
          ],
        },
        orderBy: { date: 'asc' },
      });
    },
  );
}

import type { Prisma } from '@prisma/client';
import { Constants } from '@liga/shared';
import DatabaseClient from './database-client';

type StatsClient = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;

export async function ensureMatchPlayerGameStatTable(client: StatsClient = DatabaseClient.prisma) {
  await client.$executeRawUnsafe(`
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
  await client.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MatchPlayerGameStat_matchId_idx"
    ON "MatchPlayerGameStat"("matchId")
  `);
  await client.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "MatchPlayerGameStat_playerId_idx"
    ON "MatchPlayerGameStat"("playerId")
  `);
}

/** Summarize saved events inside the transaction that completes a played map. */
export async function persistMatchPlayerGameStats(
  matchIds: number[],
  client: StatsClient = DatabaseClient.prisma,
  overwrite = true,
) {
  if (!matchIds.length) return;
  return client.$executeRawUnsafe(
    `
        INSERT OR ${overwrite ? 'REPLACE' : 'IGNORE'} INTO "MatchPlayerGameStat" (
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

/** Repair missing player/map summaries, preserving all existing statistics. */
export async function backfillMissingMatchPlayerGameStats(
  client: StatsClient = DatabaseClient.prisma,
) {
  await ensureMatchPlayerGameStatTable(client);
  let afterId = 0;
  while (true) {
    const matches = await client.$queryRawUnsafe<Array<{ id: number }>>(
      `SELECT m.id FROM "Match" m
       WHERE m.id > ? AND m.status = ?
         AND m.competitionId IS NOT NULL AND m.matchType <> 'FACEIT_PUG'
         AND EXISTS (
           SELECT 1 FROM "MatchEvent" e WHERE e.matchId = m.id
             AND EXISTS (
               SELECT 1 FROM (
                 SELECT e.attackerId AS playerId UNION SELECT e.assistId UNION SELECT e.victimId
               ) p WHERE p.playerId IS NOT NULL AND NOT EXISTS (
                 SELECT 1 FROM "MatchPlayerGameStat" s
                 WHERE s.matchId = m.id AND s.playerId = p.playerId
                   AND s.gameKey = COALESCE(e.gameId, 0 - m.id)
               )
             )
         )
       ORDER BY m.id LIMIT 500`,
      afterId,
      Constants.MatchStatus.COMPLETED,
    );
    if (!matches.length) break;
    await persistMatchPlayerGameStats(
      matches.map((match) => match.id),
      client,
      false,
    );
    afterId = matches[matches.length - 1].id;
  }
}

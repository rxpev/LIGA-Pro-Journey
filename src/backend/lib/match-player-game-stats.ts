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

/**
 * Per-client record of what the last backfill pass has already proven
 * complete. The full scan below checks every saved kill event against its
 * summary row, which grows to ~1M events per simulated season and used to run
 * on every competition finish, scouting check and news pass.
 *
 * `MatchEvent` and `Match` use AUTOINCREMENT ids, events are append-only and
 * summary rows are only ever inserted (INSERT OR REPLACE/IGNORE never removes a
 * key). After a pass, a summary can therefore only become missing again for:
 *  - an event inserted after the pass (id above `maxEventId`), or
 *  - a match that became an eligible COMPLETED match after the pass.
 * Later passes check exactly those matches with the same query, so they find
 * and insert the same rows the full scan would. The one code path that deletes
 * summaries calls `invalidateMatchPlayerGameStatBackfill()`, which forces the
 * next call back to a full scan. As a further guard, connection-local SQLite
 * triggers count any deleted or re-keyed summary row and any edited kill event
 * (whatever code did it); a changed count also forces a full scan. The record
 * lives in memory only and is keyed by the Prisma client, so reconnecting or
 * switching saves always starts with a full scan as before.
 */
type BackfillState = {
  maxEventId: number;
  changeToken: string;
  verifiedMatchIds: Set<number>;
};
const backfillStates = new WeakMap<object, BackfillState>();

/** Forget backfill progress so the next call performs a full scan. */
export function invalidateMatchPlayerGameStatBackfill(client?: object) {
  if (client) backfillStates.delete(client);
  else backfillStates.delete(DatabaseClient.prisma);
}

const MISSING_STATS_MATCH_QUERY = (restrictToIds?: number[]) =>
  `SELECT m.id FROM "Match" m
       WHERE m.id > ? AND m.status = ?
         AND m.competitionId IS NOT NULL AND m.matchType <> 'FACEIT_PUG'
         ${restrictToIds ? `AND m.id IN (${restrictToIds.map(() => '?').join(',')})` : ''}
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
       ORDER BY m.id LIMIT 500`;

async function readBackfillSnapshot(client: StatsClient) {
  const [maxEvent, completedMatches] = await Promise.all([
    client.$queryRawUnsafe<Array<{ maxId: number | bigint | null }>>(
      `SELECT MAX(rowid) AS maxId FROM "MatchEvent"`,
    ),
    client.$queryRawUnsafe<Array<{ id: number | bigint }>>(
      `SELECT m.id FROM "Match" m
       WHERE m.status = ? AND m.competitionId IS NOT NULL AND m.matchType <> 'FACEIT_PUG'`,
      Constants.MatchStatus.COMPLETED,
    ),
  ]);
  return {
    maxEventId: Number(maxEvent[0]?.maxId ?? 0),
    completedMatchIds: completedMatches.map((match) => Number(match.id)),
  };
}

/**
 * Returns a token that changes whenever a summary row is deleted or re-keyed,
 * or a kill event is edited, on this connection. TEMP objects belong to the
 * connection, so a new connection also yields a new token.
 */
async function readChangeToken(client: StatsClient) {
  try {
    const rows = await client.$queryRawUnsafe<Array<{ token: string; n: number | bigint }>>(
      `SELECT token, n FROM temp."lpj_stat_backfill_changes"`,
    );
    if (rows.length === 1) return `${rows[0].token}:${Number(rows[0].n)}`;
  } catch (_) {
    // Not created on this connection yet.
  }
  const token = `${Date.now().toString(36)}${Math.floor(performance.now() * 1000).toString(36)}`;
  try {
    await client.$executeRawUnsafe(
      `CREATE TEMP TABLE IF NOT EXISTS "lpj_stat_backfill_changes" (token TEXT NOT NULL, n INTEGER NOT NULL)`,
    );
    await client.$executeRawUnsafe(`DELETE FROM temp."lpj_stat_backfill_changes"`);
    await client.$executeRawUnsafe(
      `INSERT INTO temp."lpj_stat_backfill_changes" (token, n) VALUES (?, 0)`,
      token,
    );
    // Trigger bodies may not use schema-qualified names; inside a TEMP
    // trigger the unqualified name resolves to the TEMP table above.
    const bump = `BEGIN UPDATE "lpj_stat_backfill_changes" SET n = n + 1; END`;
    await client.$executeRawUnsafe(
      `CREATE TEMP TRIGGER IF NOT EXISTS "lpj_stat_backfill_stat_delete"
       AFTER DELETE ON main."MatchPlayerGameStat" ${bump}`,
    );
    await client.$executeRawUnsafe(
      `CREATE TEMP TRIGGER IF NOT EXISTS "lpj_stat_backfill_stat_rekey"
       AFTER UPDATE OF "playerId", "matchId", "gameKey" ON main."MatchPlayerGameStat" ${bump}`,
    );
    await client.$executeRawUnsafe(
      `CREATE TEMP TRIGGER IF NOT EXISTS "lpj_stat_backfill_event_edit"
       AFTER UPDATE OF "matchId", "gameId", "attackerId", "assistId", "victimId"
       ON main."MatchEvent" ${bump}`,
    );
    return `${token}:0`;
  } catch (_) {
    // Without change tracking, never trust earlier progress: remove any
    // partial setup and return a token that can never repeat, so every call is
    // a full scan (the original behaviour).
    await client
      .$executeRawUnsafe(`DROP TABLE IF EXISTS temp."lpj_stat_backfill_changes"`)
      .catch((): number => 0);
    untrackedTokenCounter += 1;
    return `untracked:${token}:${untrackedTokenCounter}`;
  }
}

let untrackedTokenCounter = 0;

async function backfillMatches(client: StatsClient, restrictToIds?: number[]) {
  // Restricted passes are chunked so a large candidate set never exceeds
  // SQLite's bound-parameter limit. Chunks are ascending and disjoint, so the
  // pages and their insert order match the unrestricted scan.
  const chunks = restrictToIds
    ? Array.from({ length: Math.ceil(restrictToIds.length / 400) }, (_, index) =>
        restrictToIds.slice(index * 400, index * 400 + 400),
      )
    : [undefined];
  for (const ids of chunks) {
    let afterId = 0;
    while (true) {
      const matches = await client.$queryRawUnsafe<Array<{ id: number }>>(
        MISSING_STATS_MATCH_QUERY(ids),
        afterId,
        Constants.MatchStatus.COMPLETED,
        ...(ids ?? []),
      );
      if (!matches.length) break;
      await persistMatchPlayerGameStats(
        matches.map((match) => match.id),
        client,
        false,
      );
      afterId = Number(matches[matches.length - 1].id);
    }
  }
}

/** Repair missing player/map summaries, preserving all existing statistics. */
export async function backfillMissingMatchPlayerGameStats(
  client: StatsClient = DatabaseClient.prisma,
) {
  const state = backfillStates.get(client);
  if (!state || (await readChangeToken(client)) !== state.changeToken) {
    await ensureMatchPlayerGameStatTable(client);
    // Snapshot before scanning: anything written after this point is
    // re-checked by the next call, anything before it is covered by the scan.
    const snapshot = await readBackfillSnapshot(client);
    const changeToken = await readChangeToken(client);
    await backfillMatches(client);
    backfillStates.set(client, {
      maxEventId: snapshot.maxEventId,
      changeToken,
      verifiedMatchIds: new Set(snapshot.completedMatchIds),
    });
    return;
  }

  const snapshot = await readBackfillSnapshot(client);
  const candidates = new Set<number>();
  for (const id of snapshot.completedMatchIds) {
    if (!state.verifiedMatchIds.has(id)) candidates.add(id);
  }
  if (snapshot.maxEventId > state.maxEventId) {
    const newEventMatches = await client.$queryRawUnsafe<Array<{ matchId: number | bigint }>>(
      `SELECT DISTINCT matchId FROM "MatchEvent" WHERE rowid > ? AND rowid <= ?`,
      state.maxEventId,
      snapshot.maxEventId,
    );
    newEventMatches.forEach((row) => candidates.add(Number(row.matchId)));
  }
  if (candidates.size) {
    await backfillMatches(
      client,
      [...candidates].sort((a, b) => a - b),
    );
  }
  state.maxEventId = Math.max(state.maxEventId, snapshot.maxEventId);
  snapshot.completedMatchIds.forEach((id) => state.verifiedMatchIds.add(id));
}

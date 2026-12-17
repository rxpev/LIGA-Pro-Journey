/**
 * Database IPC handlers.
 *
 * @module
 */
import log from 'electron-log';
import { ipcMain } from 'electron';
import { Prisma } from '@prisma/client';
import {
  CompetitionMvps,
  DatabaseClient,
  DiscordPresence,
  WindowManager,
  disconnectActiveDatabaseWithIntegrity,
} from '@liga/backend/lib';
import { Util, Constants, Eagers } from '@liga/shared';
import { verifyFaceitEloIntegrity } from '@liga/backend/lib/faceit-elo-integrity';
import {
  removeLegacySaveIntegrity,
  sealSaveIntegrity,
  verifySaveIntegrity,
} from '@liga/backend/lib/save-integrity';
import { isSaveIntegrityDevModeEnabled } from '@liga/backend/lib/save-integrity-dev-mode';

export default function registerDatabaseHandlers() {
  // CONNECT
  ipcMain.handle(Constants.IPCRoute.DATABASE_CONNECT, async (_, id?: string) => {
    const databaseId = parseInt(id) || 0;
    log.debug('Database connect requested for save %d.', databaseId);

    await Util.sleep(200);

    const saveIntegrityDevMode = isSaveIntegrityDevModeEnabled();
    let saveIntegrity: Awaited<ReturnType<typeof verifySaveIntegrity>> | undefined;
    const prisma = await DatabaseClient.connect(databaseId, {
      beforeMaintenance:
        databaseId !== 0 && !saveIntegrityDevMode
          ? async (client, savePath) => {
              saveIntegrity = await verifySaveIntegrity(client as any, savePath);
            }
          : undefined,
    });

    let profile = await prisma.profile.findFirst();

    if (!profile) {
      log.warn('Database connect for save %d finished without a profile.', databaseId);
      return;
    }

    if (databaseId !== 0) {
      if (saveIntegrityDevMode) {
        log.warn(
          'Save integrity development mode is enabled; skipping verification for %s.',
          DatabaseClient.path,
        );
      }

      if (saveIntegrity) {
        if (!saveIntegrity.valid) {
          log.warn(
            'Could not restore save integrity after verification failed: actual=%s expected=%s',
            saveIntegrity.actualDigest,
            saveIntegrity.expectedDigest,
          );
        }

        if (saveIntegrity.restored) {
          log.warn(
            'Restored protected save data from the last integrity seal for %s.',
            DatabaseClient.path,
          );
          profile = await prisma.profile.findFirst();
          if (!profile) return;
        }

        if (saveIntegrity.resealed) {
          log.warn(
            'Detected a stale integrity seal with newer world history; accepted and resealed %s without a partial rollback.',
            DatabaseClient.path,
          );
        }

        if (saveIntegrity.initialized) {
          log.info('Initialized save integrity seal for %s.', DatabaseClient.path);
        }
      }

      await removeLegacySaveIntegrity(DatabaseClient.path);
    }

    let faceitEloIntegrity = await verifyFaceitEloIntegrity(prisma, profile);

    if (!faceitEloIntegrity.valid && faceitEloIntegrity.repairable && databaseId !== 0) {
      log.warn(
        'Repairing FACEIT ELO from match history: actual=%d expected=%d',
        faceitEloIntegrity.actualElo,
        faceitEloIntegrity.expectedElo,
      );

      profile = await prisma.profile.update({
        where: { id: profile.id },
        data: { faceitElo: faceitEloIntegrity.expectedElo },
      });
      if (!isSaveIntegrityDevModeEnabled()) {
        await sealSaveIntegrity(prisma as any, DatabaseClient.path);
      }
      faceitEloIntegrity = await verifyFaceitEloIntegrity(prisma, profile);
    }

    if (!faceitEloIntegrity.valid) {
      log.warn(
        'Blocked save load because FACEIT ELO integrity failed: actual=%d expected=%d invalidDeltaMatchIds=%j',
        faceitEloIntegrity.actualElo,
        faceitEloIntegrity.expectedElo,
        faceitEloIntegrity.invalidDeltaMatchIds,
      );

      await DatabaseClient.disconnect();
      await DatabaseClient.connect(0);

      return {
        blocked: true,
        reason: 'FACEIT_ELO_TAMPERED',
      };
    }

    // Load profile settings
    const settings = Util.loadSettings(profile.settings);
    log.transports.console.level = settings.general.logLevel as log.LogLevel;
    log.transports.file.level = settings.general.logLevel as log.LogLevel;
    void DiscordPresence.setEnabled(settings.general.discordPresence).catch((error) =>
      log.debug('Discord Rich Presence startup failed', error),
    );

    const updatedProfile = await prisma.profile.update({
      where: { id: profile.id },
      data: { updatedAt: new Date().toISOString() },
    });

    // Maintenance and the updated-at write happen after verification. Seal
    // their final, known-good state so the next load compares like with like.
    if (databaseId !== 0 && !saveIntegrityDevMode) {
      await sealSaveIntegrity(prisma as any, DatabaseClient.path);
    }

    log.debug('Database connect finished for save %d.', databaseId);
    return updatedProfile;
  });

  // DISCONNECT
  ipcMain.handle(Constants.IPCRoute.DATABASE_DISCONNECT, async () => {
    await Util.sleep(2000);
    return disconnectActiveDatabaseWithIntegrity();
  });

  ipcMain.handle(Constants.IPCRoute.DATABASE_CURRENT, async () => {
    return DatabaseClient.id;
  });
  // GENERIC QUERIES
  ipcMain.handle(
    Constants.IPCRoute.COMPETITIONS_ALL,
    async (_, query: Prisma.CompetitionFindManyArgs) => {
      const prisma = await DatabaseClient.connect();
      return prisma.competition.findMany(query);
    },
  );

  ipcMain.handle(
    Constants.IPCRoute.COMPETITIONS_FIND,
    async (_, query: Prisma.CompetitionFindFirstArgs) => {
      const prisma = await DatabaseClient.connect();
      return prisma.competition.findFirst(query);
    },
  );

  ipcMain.handle(
    Constants.IPCRoute.COMPETITIONS_MVPS,
    async (_, options: { competitionId?: number; playerId?: number } = {}) => {
      await DatabaseClient.connect();
      return CompetitionMvps.findCompetitionMvps(options);
    },
  );

  ipcMain.handle(
    Constants.IPCRoute.COMPETITIONS_PARTICIPANT_LINEUP,
    async (_, competitionId: number, teamId: number) => {
      const prisma = await DatabaseClient.connect();
      const competition = await prisma.competition.findFirst({
        where: { id: competitionId },
        select: {
          id: true,
          season: true,
          matches: {
            select: {
              date: true,
            },
            orderBy: {
              date: 'asc',
            },
          },
        },
      });

      if (!competition) {
        return [];
      }

      let competitionStart = competition.matches[0]?.date;
      let competitionEnd =
        competition.matches[competition.matches.length - 1]?.date ?? competitionStart;

      // Fallback for legacy competitions that have no match rows:
      // infer season window from all matches tied to the same season.
      if (!competitionStart || !competitionEnd) {
        const seasonWindow = await prisma.match.findMany({
          where: {
            competition: {
              season: competition.season,
            },
          },
          select: {
            date: true,
          },
          orderBy: {
            date: 'asc',
          },
        });

        competitionStart = seasonWindow[0]?.date;
        competitionEnd = seasonWindow[seasonWindow.length - 1]?.date ?? competitionStart;
      }

      // If we still can't infer a date window, use historical team stints only
      // (never current roster snapshot) and pick the five most recent players.
      if (!competitionStart || !competitionEnd) {
        const historical = await prisma.careerStint.findMany({
          where: { teamId },
          include: {
            player: {
              select: {
                id: true,
                name: true,
                country: {
                  select: {
                    code: true,
                    name: true,
                    continent: { select: { code: true } },
                  },
                },
              },
            },
          },
          orderBy: {
            startedAt: 'desc',
          },
        });

        const deduped = new Map<number, (typeof historical)[number]['player']>();
        for (const stint of historical) {
          if (!deduped.has(stint.playerId)) {
            deduped.set(stint.playerId, stint.player);
          }
          if (deduped.size >= Constants.GameSettings.SQUAD_STARTERS_NUM) {
            break;
          }
        }

        return Array.from(deduped.values());
      }

      const overlappingStints = await prisma.careerStint.findMany({
        where: {
          teamId,
          startedAt: {
            lte: competitionEnd,
          },
          OR: [
            { endedAt: null },
            {
              endedAt: {
                gte: competitionStart,
              },
            },
          ],
        },
        include: {
          player: {
            select: {
              id: true,
              name: true,
              country: {
                select: {
                  code: true,
                  name: true,
                  continent: { select: { code: true } },
                },
              },
            },
          },
        },
      });

      if (!overlappingStints.length) {
        // If there's no overlap (data gaps), pick closest stints around that date window.
        const nearbyStints = await prisma.careerStint.findMany({
          where: {
            teamId,
            startedAt: {
              lte: competitionEnd,
            },
          },
          include: {
            player: {
              select: {
                id: true,
                name: true,
                country: {
                  select: {
                    code: true,
                    name: true,
                    continent: { select: { code: true } },
                  },
                },
              },
            },
          },
          orderBy: {
            startedAt: 'desc',
          },
        });

        const byPlayer = new Map<number, (typeof nearbyStints)[number]['player']>();
        for (const stint of nearbyStints) {
          if (!byPlayer.has(stint.playerId)) {
            byPlayer.set(stint.playerId, stint.player);
          }
          if (byPlayer.size >= Constants.GameSettings.SQUAD_STARTERS_NUM) {
            break;
          }
        }

        return Array.from(byPlayer.values());
      }

      const byPlayerId = new Map<
        number,
        {
          player: {
            id: number;
            name: string;
            country: {
              code: string;
            };
          };
          starterEvidence: number;
          overlapMs: number;
          firstSeen: number;
        }
      >();

      for (const stint of overlappingStints) {
        const overlapStart = Math.max(stint.startedAt.getTime(), competitionStart.getTime());
        const overlapEnd = Math.min(
          (stint.endedAt ?? competitionEnd).getTime(),
          competitionEnd.getTime(),
        );
        const overlapMs = Math.max(0, overlapEnd - overlapStart);

        const current = byPlayerId.get(stint.playerId);
        if (!current) {
          byPlayerId.set(stint.playerId, {
            player: stint.player,
            starterEvidence: stint.starter ? 1 : 0,
            overlapMs,
            firstSeen: stint.startedAt.getTime(),
          });
          continue;
        }

        current.starterEvidence += stint.starter ? 1 : 0;
        current.overlapMs += overlapMs;
        current.firstSeen = Math.min(current.firstSeen, stint.startedAt.getTime());
      }

      return Array.from(byPlayerId.values())
        .sort(
          (a, b) =>
            b.starterEvidence - a.starterEvidence ||
            b.overlapMs - a.overlapMs ||
            a.firstSeen - b.firstSeen ||
            a.player.name.localeCompare(b.player.name),
        )
        .slice(0, Constants.GameSettings.SQUAD_STARTERS_NUM)
        .map((entry) => entry.player);
    },
  );

  ipcMain.handle(Constants.IPCRoute.COMPETITIONS_WINNERS, async (_, id: string) => {
    const prisma = await DatabaseClient.connect();

    const competition = await prisma.competition.findFirst({
      where: { id: Number(id) },
    });

    if (!competition) {
      return [];
    }

    const competitions = await prisma.competition.findMany({
      include: Eagers.competition.include,
      orderBy: { season: 'desc' },
      where: {
        tierId: competition.tierId,
        federationId: competition.federationId,
        season: { lt: competition.season },
        status: Constants.CompetitionStatus.COMPLETED,
      },
    });

    return competitions
      .map((c) => c.competitors.sort((a, b) => a.position - b.position)[0])
      .filter((winner) => Boolean(winner?.team));
  });

  ipcMain.handle(Constants.IPCRoute.CONTINENTS_ALL, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.continent.findMany(query);
  });

  ipcMain.handle(Constants.IPCRoute.EMAILS_ALL, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.email.findMany(query);
  });

  ipcMain.handle(Constants.IPCRoute.EMAILS_DELETE, async (_, ids) => {
    const prisma = await DatabaseClient.connect();
    return prisma.email.deleteMany({ where: { id: { in: ids } } });
  });

  ipcMain.handle(Constants.IPCRoute.EMAILS_NOTIFY, async (_, id: number) => {
    const prisma = await DatabaseClient.connect();
    const email = await prisma.email.findUnique({
      where: { id },
      include: Eagers.email.include,
    });
    if (!email) return;

    // Let the fullscreen reveal close before the normal toast and sound begin.
    setTimeout(() => {
      WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
        Constants.IPCRoute.EMAILS_NEW,
        email,
      );
    }, 300);
  });

  ipcMain.handle(Constants.IPCRoute.EMAILS_UPDATE_DIALOGUE, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    const dialogue = await prisma.dialogue.update(query);

    return prisma.email.findFirst({
      where: { id: dialogue.emailId },
      include: Eagers.email.include,
    });
  });

  ipcMain.handle(Constants.IPCRoute.EMAILS_UPDATE_MANY, async (_, query) => {
    const prisma = await DatabaseClient.connect();

    await prisma.email.updateMany(query);

    return prisma.email.findMany({
      where: { id: { in: (query.where.id as Prisma.IntFilter).in } },
      include: Eagers.email.include,
    });
  });

  ipcMain.handle(Constants.IPCRoute.FEDERATIONS_ALL, async () => {
    const prisma = await DatabaseClient.connect();
    return prisma.federation.findMany();
  });

  ipcMain.handle(Constants.IPCRoute.PLAYERS_ALL, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.player.findMany(query);
  });

  // Career-stint history for the transfer feed (dashboard + transfer history
  // modal). Returns exactly what `player.findMany` returned for the renderer's
  // history query (players with at least one stint in table order, stints by
  // startedAt/id, each with id/name/blazon of its team), but as one joined
  // read instead of hydrating every player and stint through nested relation
  // queries. The dashboard requests this on every simulated day.
  ipcMain.handle(Constants.IPCRoute.PLAYERS_TRANSFER_HISTORY, async () => {
    const prisma = await DatabaseClient.connect();
    const rows = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(`
      SELECT
        p."id" AS "playerId",
        p."name" AS "playerName",
        p."avatar" AS "playerAvatar",
        s."id" AS "stintId",
        s."teamId" AS "teamId",
        s."starter" AS "starter",
        s."isTrial" AS "isTrial",
        s."startedAt" AS "startedAt",
        s."endedAt" AS "endedAt",
        t."id" AS "stintTeamId",
        t."name" AS "stintTeamName",
        t."blazon" AS "stintTeamBlazon"
      FROM "CareerStint" s
      INNER JOIN "Player" p ON p."id" = s."playerId"
      LEFT JOIN "Team" t ON t."id" = s."teamId"
      ORDER BY p."id" ASC, s."startedAt" ASC, s."id" ASC
    `);
    const toNumber = (value: unknown) => (value == null ? null : Number(value));
    const toBoolean = (value: unknown) =>
      value === true || value === 1 || value === BigInt(1) || value === '1' || value === 'true';
    const toDate = (value: unknown) =>
      value == null
        ? null
        : value instanceof Date
          ? value
          : new Date(typeof value === 'bigint' ? Number(value) : (value as string | number));
    const players: Array<{
      id: number;
      name: string;
      avatar: string | null;
      careerStints: Array<{
        id: number;
        teamId: number | null;
        starter: boolean;
        isTrial: boolean;
        startedAt: Date;
        endedAt: Date | null;
        team: { id: number; name: string; blazon: string } | null;
      }>;
    }> = [];
    for (const row of rows) {
      const playerId = Number(row.playerId);
      let player = players[players.length - 1];
      if (!player || player.id !== playerId) {
        player = {
          id: playerId,
          name: row.playerName as string,
          avatar: (row.playerAvatar as string | null) ?? null,
          careerStints: [],
        };
        players.push(player);
      }
      player.careerStints.push({
        id: Number(row.stintId),
        teamId: toNumber(row.teamId),
        starter: toBoolean(row.starter),
        isTrial: toBoolean(row.isTrial),
        startedAt: toDate(row.startedAt),
        endedAt: toDate(row.endedAt),
        team:
          row.stintTeamId == null
            ? null
            : {
                id: Number(row.stintTeamId),
                name: row.stintTeamName as string,
                blazon: row.stintTeamBlazon as string,
              },
      });
    }
    return players;
  });

  ipcMain.handle(Constants.IPCRoute.PLAYERS_COUNT, async (_, where) => {
    const prisma = await DatabaseClient.connect();
    return prisma.player.count({ where });
  });

  ipcMain.handle(Constants.IPCRoute.PLAYERS_FIND, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.player.findFirst(query);
  });

  ipcMain.handle(Constants.IPCRoute.TEAM_RANKING, async (_, id) => {
    const prisma = await DatabaseClient.connect();
    return prisma.team.getWorldRanking(id);
  });

  ipcMain.handle(Constants.IPCRoute.TEAM_RANKING_HISTORY, async (_, id: number) => {
    const prisma = await DatabaseClient.connect();
    return prisma.team.getWorldRankingHistory(id);
  });

  ipcMain.handle(
    Constants.IPCRoute.TEAM_COMPETITION_RANKINGS,
    async (_, competitionId: number, teamIds?: number[]) => {
      const prisma = await DatabaseClient.connect();
      return prisma.team.getCompetitionWorldRankings(competitionId, teamIds);
    },
  );

  ipcMain.handle(Constants.IPCRoute.TEAM_TRANSFERS, async (_, id: number) => {
    const prisma = await DatabaseClient.connect();

    return prisma.transfer.findMany({
      include: Eagers.transfer.include,
      where: {
        OR: [
          {
            status: Constants.TransferStatus.PLAYER_ACCEPTED,
            OR: [{ from: { id } }, { to: { id } }],
          },
          {
            status: Constants.TransferStatus.TEAM_ACCEPTED,
            teamIdTo: id,
            offers: {
              some: { cost: 0 },
            },
          },
          {
            status: Constants.TransferStatus.EXPIRED,
            teamIdFrom: id,
          },
        ],
      },
      orderBy: { id: 'desc' },
    });
  });

  ipcMain.handle(Constants.IPCRoute.TEAMS_ALL, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.team.findMany(query);
  });

  ipcMain.handle(Constants.IPCRoute.TEAMS_CREATE, async (_, data) => {
    const prisma = await DatabaseClient.connect();
    return prisma.team.create({ data });
  });

  ipcMain.handle(Constants.IPCRoute.TEAMS_UPDATE, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.team.update(query);
  });

  ipcMain.handle(Constants.IPCRoute.TIERS_ALL, async (_, query) => {
    const prisma = await DatabaseClient.connect();
    return prisma.tier.findMany(query);
  });
}

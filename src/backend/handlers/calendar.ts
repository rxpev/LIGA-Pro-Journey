/**
 * Calendar IPC handlers.
 */

import { ipcMain } from 'electron';
import {
  add,
  addDays,
  differenceInDays,
  endOfDay,
  endOfMonth,
  format,
  getISODay,
  isSameDay,
  startOfDay,
} from 'date-fns';
import { Prisma, Calendar } from '@prisma/client';
import {
  DatabaseClient,
  cleanupStaleFaceitMatchRooms,
  disconnectActiveDatabaseWithIntegrity,
  Engine,
  News,
  sealActiveSaveIntegrity,
  WindowManager,
  Worldgen,
} from '@liga/backend/lib';
import { Bot, Eagers, Constants, Util } from '@liga/shared';
import { getPostMatchTournamentReveal } from '@liga/backend/handlers/play';
import { numericUpdateBatches, rankingSnapshotStatement } from '../lib/simulation-bulk-writes';

/**
 * Prevents the main window from closing immediately while the calendar advances.
 */
function disableClose(event: Electron.Event) {
  event.preventDefault();
  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main);
  mainWindow.webContents.send(Constants.IPCRoute.CALENDAR_CONFIRM_CLOSE);
}
const calendarPhaseTimings = new Map<string, { count: number; totalMs: number }>();
let tickStartedAt = 0;
let tickDate: Date | undefined;

function recordCalendarPhase(phase: string, elapsedMs: number) {
  const timing = calendarPhaseTimings.get(phase) || { count: 0, totalMs: 0 };
  timing.count += 1;
  timing.totalMs += elapsedMs;
  calendarPhaseTimings.set(phase, timing);
}
async function measureCalendarPhase<T>(phase: string, callback: () => Promise<T>) {
  const startedAt = performance.now();
  try {
    return await callback();
  } finally {
    const elapsedMs = performance.now() - startedAt;
    recordCalendarPhase(phase, elapsedMs);
  }
}
async function resetDatabaseForMainMenu() {
  const careerSaveId = DatabaseClient.id;
  await disconnectActiveDatabaseWithIntegrity();
  try {
    await DatabaseClient.connect(0);
  } catch (error) {
    // Keep the still-open main window usable when the landing/root database
    // cannot be initialized. Without this recovery every subsequent IPC route
    // dereferences a missing Prisma client.
    if (careerSaveId > 0) {
      await DatabaseClient.connect(careerSaveId).catch(() => Promise.resolve());
    }
    throw error;
  }
}

/**
 * Recreate missing due competition-start entries.
 *
 * This is a safety net for cases where a competition remains SCHEDULED
 * past its due start date but has no pending COMPETITION_START entry.
 */
async function reconcileDueCompetitionStarts(
  profile: NonNullable<Awaited<ReturnType<typeof DatabaseClient.prisma.profile.findFirst>>>,
) {
  const seasonStart = await DatabaseClient.prisma.calendar.findFirst({
    where: {
      type: Constants.CalendarEntry.SEASON_START,
      date: { lte: profile.date.toISOString() },
    },
    orderBy: { date: 'desc' },
  });

  if (!seasonStart) {
    return;
  }

  const competitions = await DatabaseClient.prisma.competition.findMany({
    where: {
      season: profile.season,
      status: Constants.CompetitionStatus.SCHEDULED,
      tier: {
        triggerOffsetDays: null,
      },
    },
    include: {
      tier: {
        include: {
          league: true,
        },
      },
      federation: true,
    },
  });

  for (const competition of competitions) {
    const dueDate = addDays(seasonStart.date, competition.tier.league.startOffsetDays);
    if (profile.date < dueDate) {
      continue;
    }

    const pendingStart = await DatabaseClient.prisma.calendar.findFirst({
      where: {
        type: Constants.CalendarEntry.COMPETITION_START,
        payload: competition.id.toString(),
        completed: false,
      },
      select: { id: true },
    });

    if (pendingStart) {
      continue;
    }

    await DatabaseClient.prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.COMPETITION_START,
        date: profile.date.toISOString(),
        payload: competition.id.toString(),
      },
    });
  }
}

/**
 * Requeue stale matchdays that were created for a previous calendar day but
 * never processed. This can happen when a competition creates matchdays during
 * the same tick as its start event.
 */
async function reconcileOverdueMatchdays(
  profile: NonNullable<Awaited<ReturnType<typeof DatabaseClient.prisma.profile.findFirst>>>,
) {
  const today = startOfDay(profile.date);
  const overdueEntries = await DatabaseClient.prisma.calendar.findMany({
    where: {
      completed: false,
      date: { lt: today.toISOString() },
      type: {
        in: [Constants.CalendarEntry.MATCHDAY_NPC, Constants.CalendarEntry.MATCHDAY_USER],
      },
    },
  });

  for (const entry of overdueEntries) {
    const matchId = Number(entry.payload);
    if (!Number.isFinite(matchId)) {
      continue;
    }

    const match = await DatabaseClient.prisma.match.findFirst({
      where: {
        id: matchId,
        matchType: { not: 'FACEIT_PUG' },
        status: { not: Constants.MatchStatus.COMPLETED },
      },
      select: { id: true },
    });

    if (!match) {
      continue;
    }

    await DatabaseClient.prisma.$transaction([
      DatabaseClient.prisma.calendar.update({
        where: { id: entry.id },
        data: { date: profile.date.toISOString() },
      }),
      DatabaseClient.prisma.match.update({
        where: { id: match.id },
        data: { date: profile.date.toISOString() },
      }),
    ]);
  }
}

/** Keep enough upcoming fixtures user-controlled to finish an active trial. */
async function reconcileActiveTrialMatchdays(
  profile: NonNullable<Awaited<ReturnType<typeof DatabaseClient.prisma.profile.findFirst>>>,
) {
  if (!profile.trialTeamId || !profile.playerId) return;

  const remaining = Math.max(0, (profile.trialSeriesTarget ?? 3) - profile.trialSeriesPlayed);
  if (!remaining) return;

  const matches = await DatabaseClient.prisma.match.findMany({
    where: {
      date: { gte: profile.date },
      status: Constants.MatchStatus.READY,
      matchType: { not: 'FACEIT_PUG' },
      competitors: { some: { teamId: profile.trialTeamId } },
    },
    orderBy: { date: 'asc' },
    take: remaining,
    select: { id: true },
  });
  if (!matches.length) return;

  await DatabaseClient.prisma.calendar.updateMany({
    where: {
      payload: { in: matches.map((match) => String(match.id)) },
      type: Constants.CalendarEntry.MATCHDAY_NPC,
      completed: false,
    },
    data: { type: Constants.CalendarEntry.MATCHDAY_USER },
  });
}

/** Ensure new and legacy careers always have one recurring passive-scouting check. */
async function reconcilePlayerScoutingCheck(
  profile: NonNullable<Awaited<ReturnType<typeof DatabaseClient.prisma.profile.findFirst>>>,
) {
  if (!profile.playerId) return;
  const existing = await DatabaseClient.prisma.calendar.findFirst({
    where: {
      type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
      payload: String(profile.playerId),
      completed: false,
    },
    orderBy: { date: 'asc' },
  });
  if (!existing) {
    await DatabaseClient.prisma.calendar.create({
      data: {
        type: Constants.CalendarEntry.PLAYER_SCOUTING_CHECK,
        payload: String(profile.playerId),
        date: addDays(profile.date, 7),
      },
    });
  } else if (existing.date < startOfDay(profile.date)) {
    await DatabaseClient.prisma.calendar.update({
      where: { id: existing.id },
      data: { date: profile.date },
    });
  }
}

/**
 * Calendar runs commit thousands of small transactions (match results, events,
 * transfers, news). With the default `synchronous=FULL`, SQLite flushes the WAL
 * to disk on every one of those commits, which is slow on Windows. While the
 * calendar advances, use `NORMAL`: every commit stays atomic and the save can
 * never be corrupted, only an OS crash or power cut could drop the very last
 * simulated days. When the run ends, FULL is restored and the WAL is
 * checkpointed so the finished run is on disk before the integrity seal is
 * written, exactly as before.
 */
async function setCalendarRunDurability(fastCommits: boolean) {
  try {
    await DatabaseClient.prisma.$queryRawUnsafe(
      `PRAGMA synchronous = ${fastCommits ? 'NORMAL' : 'FULL'}`,
    );
    if (!fastCommits) {
      await DatabaseClient.prisma.$queryRawUnsafe('PRAGMA wal_checkpoint(FULL)');
    }
  } catch (error) {
    Engine.Runtime.Instance.log.warn(
      'Could not change SQLite synchronous mode for the calendar run: %s',
      (error as Error)?.message,
    );
  }
}

/**
 * Engine middleware: start of each tick.
 */
async function onTickStart() {
  tickStartedAt = performance.now();
  Engine.Runtime.Instance.log.info(
    'Running %s middleware...',
    Engine.MiddlewareType.TICK_START.toUpperCase(),
  );

  const profile = await DatabaseClient.prisma.profile.findFirst();
  if (!profile) return Promise.resolve();
  tickDate = profile.date;

  await measureCalendarPhase('reconcile-competition-starts', () =>
    reconcileDueCompetitionStarts(profile),
  );
  await measureCalendarPhase('reconcile-matchdays', () => reconcileOverdueMatchdays(profile));
  await measureCalendarPhase('reconcile-trial-matchdays', () =>
    reconcileActiveTrialMatchdays(profile),
  );
  await measureCalendarPhase('reconcile-player-scouting', () =>
    reconcilePlayerScoutingCheck(profile),
  );

  // Fetch global calendar events for today (calendar-day window, not exact timestamp).
  // This avoids missing entries due to timezone/DST/millisecond drift.
  const from = startOfDay(profile.date);
  const to = endOfDay(profile.date);
  Engine.Runtime.Instance.input = await DatabaseClient.prisma.calendar.findMany({
    where: {
      date: {
        gte: from.toISOString(),
        lte: to.toISOString(),
      },
      completed: false,
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });

  Engine.Runtime.Instance.log.info(
    "Today's date is: %s",
    format(profile.date, Constants.Settings.calendar.calendarDateFormat),
  );
  Engine.Runtime.Instance.log.info('%d items to run.', Engine.Runtime.Instance.input.length);

  return Promise.resolve();
}

/**
 * Engine middleware: end of each tick.
 */
async function onTickEnd(input: Calendar[], status?: Engine.LoopStatus) {
  // A handler can legitimately cancel or replace an entry while processing
  // today's input (for example, when it reschedules contract checks). Mark
  // only entries that still exist rather than failing the entire calendar run
  // when one has been removed.
  await measureCalendarPhase('calendar-completion', async () => {
    for (let offset = 0; offset < input.length; offset += 500) {
      await DatabaseClient.prisma.calendar.updateMany({
        where: { id: { in: input.slice(offset, offset + 500).map((entry) => entry.id) } },
        data: { completed: true },
      });
    }
  });

  const updatedCompetitions = await measureCalendarPhase('record-match-results', () =>
    Worldgen.recordMatchResults(recordCalendarPhase),
  );

  // npc transfers
  await measureCalendarPhase('npc-transfers', () =>
    Worldgen.sendNPCTransferOffer(measureCalendarPhase),
  );

  // keep team country identities synced even for teams that did not pass
  // through a direct roster-change recalculation hook this tick
  await measureCalendarPhase('team-country-identities', () =>
    Worldgen.recalculateAllTeamCountryIdentities(),
  );

  let profile = await DatabaseClient.prisma.profile.findFirst();
  // Automatic news used to rebuild its entire historical statistics view after
  // every calendar day. Keep stories on their actual dates by doing a cheap
  // due-date check, then only loading the full generator when it has work.
  const hasNewsRelevantCalendarWork = input.some((entry) =>
    [
      Constants.CalendarEntry.TRANSFER_PARSE,
      Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
      Constants.CalendarEntry.NPC_RETIREMENT_CHECK,
    ].includes(entry.type as Constants.CalendarEntry),
  );
  const hasCompletedCompetition = updatedCompetitions.some(
    (competition) => competition.status === Constants.CompetitionStatus.COMPLETED,
  );
  const newsItems = await measureCalendarPhase(
    'automatic-news',
    async (): Promise<Awaited<ReturnType<typeof News.generateAutomaticItems>>> => {
      const hasAutomaticItemsDue = profile.simulateNpcMatchStats
        ? await News.hasAutomaticItemsDue(profile.date)
        : false;
      const shouldGenerateAutomaticNews =
        profile.simulateNpcMatchStats &&
        (hasNewsRelevantCalendarWork || hasCompletedCompetition || hasAutomaticItemsDue);
      return shouldGenerateAutomaticNews ? News.generateAutomaticItems(profile.date) : [];
    },
  );
  if (newsItems.length > 0) {
    WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
      Constants.IPCRoute.NEWS_ITEMS_UPDATED,
    );
  }

  // If stopped, do not advance day
  if (status === Engine.LoopStatus.TERMINATED || Engine.Runtime.Instance.stopRequested) {
    // Results and roster changes above are committed even when a message pauses
    // the day. Refresh the dashboard so it cannot offer the completed match again.
    WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents.send(
      Constants.IPCRoute.PROFILES_CURRENT,
      profile,
    );
    Engine.Runtime.Instance.log.info('Stopping...');
    return Promise.resolve();
  }

  // Store a stable monthly ranking table after all results for the final day
  // have been applied, before moving the in-game date into the next month.
  if (isSameDay(profile.date, endOfMonth(profile.date))) {
    const snapshotDate = endOfDay(profile.date);
    await measureCalendarPhase('monthly-rankings', () =>
      DatabaseClient.prisma.$executeRaw(rankingSnapshotStatement(snapshotDate)),
    );
  }

  // Advance day
  profile = await DatabaseClient.prisma.profile.update({
    where: { id: profile.id },
    data: { date: addDays(profile.date, 1).toISOString() },
  });

  const isStartOfIsoWeek = getISODay(profile.date) === 1;
  if (isStartOfIsoWeek) {
    await measureCalendarPhase('weekly-faceit', () =>
      simulateWeeklyNpcFaceitElo(DatabaseClient.prisma, profile.playerId),
    );
  }

  const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false)?.webContents;
  if (mainWindow) mainWindow.send(Constants.IPCRoute.PROFILES_CURRENT, profile);

  const elapsed = performance.now() - tickStartedAt;
  if (elapsed >= 1000 && tickDate)
    Engine.Runtime.Instance.log.info(
      'Slow calendar day %s: %dms, %d calendar entries, %d NPC matches',
      format(tickDate, 'yyyy-MM-dd'),
      Math.round(elapsed),
      input.length,
      input.filter((entry) => entry.type === Constants.CalendarEntry.MATCHDAY_NPC).length,
    );

  return Promise.resolve();
}

const WEEKLY_NPC_FACEIT_ELO_SAMPLE_MIN = 300;
const WEEKLY_NPC_FACEIT_ELO_SAMPLE_MAX = 500;

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function randomInt(min: number, max: number) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function randomSample<T>(items: T[], sampleSize: number) {
  const copy = [...items];

  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy.slice(0, sampleSize);
}

function highEloPressure(elo = 0) {
  if (elo >= 5000) return 0.55;
  if (elo >= 4750) return 0.48;
  if (elo >= 4500) return 0.4;
  if (elo >= 4250) return 0.34;
  if (elo >= 4000) return 0.28;
  if (elo >= 3750) return 0.21;
  if (elo >= 3500) return 0.15;
  if (elo >= 3250) return 0.1;
  if (elo >= 3000) return 0.06;
  if (elo >= 2750) return 0.03;

  return 0;
}

function highEloGainMultiplier(elo = 0) {
  if (elo >= 5000) return 0;
  if (elo >= 4750) return 0.15;
  if (elo >= 4500) return 0.25;
  if (elo >= 4250) return 0.35;
  if (elo >= 4000) return 0.45;
  if (elo >= 3750) return 0.55;
  if (elo >= 3500) return 0.65;
  if (elo >= 3250) return 0.75;
  if (elo >= 3000) return 0.85;
  if (elo >= 2750) return 0.92;

  return 1;
}

function highEloLossMultiplier(elo = 0, xp = 0) {
  const lowXpMultiplier = xp < 35 ? 1.45 : xp < 50 ? 1.25 : 1;

  if (elo >= 5000) return 2.2 * lowXpMultiplier;
  if (elo >= 4750) return 1.9 * lowXpMultiplier;
  if (elo >= 4500) return 1.65 * lowXpMultiplier;
  if (elo >= 4250) return 1.45 * lowXpMultiplier;
  if (elo >= 4000) return 1.3 * lowXpMultiplier;
  if (elo >= 3750) return 1.18;
  if (elo >= 3500) return 1.1;

  return 1;
}

function randomWeeklyFaceitDelta() {
  // Max weekly movement is +/-50, biased toward +/-25 and +/-30.
  const weightedDeltas: Array<{ delta: number; weight: number }> = [
    { delta: -50, weight: 4 },
    { delta: -40, weight: 6 },
    { delta: -30, weight: 15 },
    { delta: -25, weight: 18 },
    { delta: -20, weight: 8 },
    { delta: -10, weight: 6 },
    { delta: 0, weight: 4 },
    { delta: 10, weight: 6 },
    { delta: 20, weight: 8 },
    { delta: 25, weight: 18 },
    { delta: 30, weight: 15 },
    { delta: 40, weight: 6 },
    { delta: 50, weight: 4 },
  ];

  const totalWeight = weightedDeltas.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * totalWeight;

  for (const entry of weightedDeltas) {
    roll -= entry.weight;
    if (roll <= 0) {
      return entry.delta;
    }
  }

  return 0;
}

function randomWeeklyFaceitDeltaForXp(xp = 0, elo = 0) {
  const rawDelta = randomWeeklyFaceitDelta();

  if (rawDelta === 0) {
    return 0;
  }

  const magnitude = Math.abs(rawDelta);
  const xpGainBias = xp >= 80 ? 0.16 : xp >= 65 ? 0.1 : xp >= 50 ? 0.06 : 0;
  const lowXpHighEloPressure = xp < 50 && elo >= 4000 ? 0.12 : 0;
  const gainChance = clampNumber(
    0.5 + xpGainBias - highEloPressure(elo) - lowXpHighEloPressure,
    0.08,
    0.72,
  );
  const gainRoll = Math.random() < gainChance;

  if (gainRoll) {
    const gainMultiplier = highEloGainMultiplier(elo) * (xp < 50 && elo >= 4000 ? 0.5 : 1);
    return Math.round(magnitude * gainMultiplier);
  }

  return -Math.round(magnitude * highEloLossMultiplier(elo, xp));
}

async function simulateWeeklyNpcFaceitElo(
  prisma: typeof DatabaseClient.prisma,
  userPlayerId?: number | null,
) {
  const eligiblePlayers = await prisma.player.findMany({
    where: userPlayerId ? { id: { not: userPlayerId } } : {},
    select: {
      id: true,
      xp: true,
      elo: true,
    },
  });
  const sampleSize = Math.min(
    eligiblePlayers.length,
    randomInt(WEEKLY_NPC_FACEIT_ELO_SAMPLE_MIN, WEEKLY_NPC_FACEIT_ELO_SAMPLE_MAX),
  );
  const players = randomSample(eligiblePlayers, sampleSize);

  const chunkSize = 500;
  for (let i = 0; i < players.length; i += chunkSize) {
    const chunk = players.slice(i, i + chunkSize);

    // Draw the same deltas in the same player order. SQL increments the
    // current database value, rather than assigning the earlier snapshot.
    const updates = chunk.map((player) => ({
      id: player.id,
      data: { elo: randomWeeklyFaceitDeltaForXp(player.xp, player.elo) },
    }));
    await prisma.$transaction(
      numericUpdateBatches('Player', updates, true).map((statement) =>
        prisma.$executeRaw(statement),
      ),
    );

    await prisma.player.updateMany({
      where: {
        id: { in: chunk.map((player) => player.id) },
        elo: { gt: 5000 },
      },
      data: { elo: 5000 },
    });

    await prisma.player.updateMany({
      where: {
        id: { in: chunk.map((player) => player.id) },
        elo: { lt: 100 },
      },
      data: { elo: 100 },
    });
  }

  Engine.Runtime.Instance.log.info(
    'Weekly FACEIT Elo simulation applied to %d of %d eligible NPC players.',
    players.length,
    eligiblePlayers.length,
  );
}

/**
 * Engine middleware: end of loop cycle.
 *
 *
 */
async function onLoopFinish() {
  Engine.Runtime.Instance.log.info(
    'Running %s middleware...',
    Engine.MiddlewareType.LOOP_FINISH.toUpperCase(),
  );

  for (const [phase, timing] of calendarPhaseTimings) {
    Engine.Runtime.Instance.log.info(
      'Calendar phase %s: total=%dms avg=%dms calls=%d',
      phase,
      Math.round(timing.totalMs),
      Math.round(timing.totalMs / timing.count),
      timing.count,
    );
  }
  calendarPhaseTimings.clear();
  const tournamentCacheStats = Worldgen.clearRecordMatchResultsCache();
  if (tournamentCacheStats.hits + tournamentCacheStats.misses > 0) {
    Engine.Runtime.Instance.log.info(
      'Tournament cache: hits=%d misses=%d',
      tournamentCacheStats.hits,
      tournamentCacheStats.misses,
    );
  }

  return Promise.resolve();
}

/**
 * Register calendar handlers.
 */
export default function () {
  const registerEvent = (type: string, callback: Engine.MiddlewareCallback) =>
    Engine.Runtime.Instance.register(type, (entry, status) =>
      measureCalendarPhase(`event-${type}`, () => callback(entry, status)),
    );
  // Engine middleware registration.
  Engine.Runtime.Instance.register(Engine.MiddlewareType.TICK_START, onTickStart);
  Engine.Runtime.Instance.register(Engine.MiddlewareType.TICK_END, onTickEnd);
  Engine.Runtime.Instance.register(Engine.MiddlewareType.LOOP_FINISH, onLoopFinish);

  // Worldgen handlers (global world events).
  registerEvent(Constants.CalendarEntry.COMPETITION_START, Worldgen.onCompetitionStart);
  registerEvent(Constants.CalendarEntry.EMAIL_SEND, Worldgen.onEmailSend);
  Engine.Runtime.Instance.registerBatch(Constants.CalendarEntry.MATCHDAY_NPC, (entries) =>
    measureCalendarPhase('npc-matchday', () =>
      Worldgen.onMatchdayNPCBatch(entries as Calendar[], recordCalendarPhase),
    ),
  );

  Engine.Runtime.Instance.register(
    Constants.CalendarEntry.MATCHDAY_USER,
    async (entry: Calendar) => {
      const profile = await DatabaseClient.prisma.profile.findFirst({
        include: { player: { select: { starter: true } } },
      });

      // A benched player remains contracted to the team. Existing saves can
      // therefore still contain user matchdays created before the benching,
      // and later tournament rounds may be scheduled after it. Demote both
      // teamless and benched-user fixtures so the NPC simulation (including
      // player statistics) runs instead of stopping at the user match screen.
      const activeTrial = profile?.trialTeamId != null;
      if (!activeTrial && (!profile?.teamId || profile.player?.starter !== true)) {
        await DatabaseClient.prisma.calendar.update({
          where: { id: entry.id },
          data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
        });

        return Worldgen.onMatchdayNPC({
          ...(entry as Calendar),
          type: Constants.CalendarEntry.MATCHDAY_NPC,
        });
      }

      return Worldgen.onMatchdayUser(entry as Calendar);
    },
  );

  registerEvent(Constants.CalendarEntry.SEASON_START, Worldgen.onSeasonStart);
  registerEvent(Constants.CalendarEntry.PLAYER_CONTRACT_EXPIRE, Worldgen.onPlayerContractExpire);
  registerEvent(Constants.CalendarEntry.PLAYER_SCOUTING_CHECK, Worldgen.onPlayerScoutingCheck);
  registerEvent(Constants.CalendarEntry.PLAYER_CONTRACT_REVIEW, Worldgen.onPlayerContractReview);
  registerEvent(
    Constants.CalendarEntry.PLAYER_CONTRACT_EXTENSION_EVAL,
    Worldgen.onPlayerContractExtensionEval,
  );
  registerEvent(Constants.CalendarEntry.NPC_RETIREMENT_CHECK, Worldgen.onNpcRetirementCheck);
  registerEvent(Constants.CalendarEntry.NPC_REGEN_INTAKE, Worldgen.onNpcRegenIntake);
  registerEvent(
    Constants.CalendarEntry.TRANSFER_OFFER_EXPIRY_CHECK,
    Worldgen.onTransferOfferExpiryCheck,
  );
  registerEvent(Constants.CalendarEntry.TRIAL_CONTRACT_OFFER, Worldgen.onTrialContractOffer);
  registerEvent(
    Constants.CalendarEntry.ACADEMY_PROMOTION_CONTRACT,
    Worldgen.onAcademyPromotionContract,
  );
  registerEvent(Constants.CalendarEntry.TRANSFER_PARSE, Worldgen.onTransferParse);

  // IPC: create calendar entry.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_CREATE, (_, data: Prisma.CalendarCreateInput) =>
    DatabaseClient.prisma.calendar.create({ data }),
  );

  // IPC: confirm closing the main window while the calendar is advancing.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_CONFIRM_CLOSE, async () => {
    await resetDatabaseForMainMenu();
    WindowManager.get(Constants.WindowIdentifier.Landing);
    WindowManager.get(Constants.WindowIdentifier.Main, false)?.destroy();
  });

  // IPC: return to the main menu unless the calendar is still advancing.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_REQUEST_MAIN_MENU, async () => {
    const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main, false);
    if (!mainWindow) return;

    if (mainWindow.listeners('close').includes(disableClose)) {
      mainWindow.webContents.send(Constants.IPCRoute.CALENDAR_CONFIRM_CLOSE);
      return;
    }

    await resetDatabaseForMainMenu();
    WindowManager.get(Constants.WindowIdentifier.Landing);
    mainWindow.close();
  });

  // IPC: find calendar entry.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_FIND, (_, query: Prisma.CalendarFindFirstArgs) =>
    DatabaseClient.prisma.calendar.findFirst(query),
  );

  // IPC: start calendar simulation.
  ipcMain.handle(
    Constants.IPCRoute.CALENDAR_START,
    async (_, max?: number, saveId?: number | null) => {
      const mainWindow = WindowManager.get(Constants.WindowIdentifier.Main);
      mainWindow.on('close', disableClose);
      WindowManager.disableMenu(Constants.WindowIdentifier.Main);

      try {
        const normalizedSaveId = Number(saveId);
        if (Number.isFinite(normalizedSaveId) && normalizedSaveId > 0) {
          await DatabaseClient.connect(normalizedSaveId);
        } else {
          await DatabaseClient.connect();
        }

        const profile = await DatabaseClient.prisma.profile.findFirst();
        const settings = Util.loadSettings(profile.settings);

        await cleanupStaleFaceitMatchRooms(DatabaseClient.prisma, profile);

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
          throw new Error('CALENDAR_BLOCKED_FACEIT_MATCHROOM');
        }

        // First-run logic for competitions remains unchanged.
        if (!(await DatabaseClient.prisma.competition.count())) {
          Engine.Runtime.Instance.log.debug('First run detected. Advancing 1 day...');

          await Engine.Runtime.Instance.start(1, true);
          return Promise.resolve();
        }

        let days = max;
        if (!max) {
          const from = profile.date;
          const to = add(from, { [settings.calendar.unit]: settings.calendar.maxIterations });
          days = differenceInDays(to, from);
        }

        await setCalendarRunDurability(true);
        await Engine.Runtime.Instance.start(days);
      } finally {
        try {
          if (DatabaseClient.connected) await setCalendarRunDurability(false);
          // Calendar simulation commits directly to SQLite. Refresh the
          // protected snapshot at the same completion boundary so a later
          // crash cannot leave years of history paired with the initial seal.
          await sealActiveSaveIntegrity({ throwOnError: true });
        } finally {
          mainWindow.off('close', disableClose);
          WindowManager.enableMenu(Constants.WindowIdentifier.Main);
        }
      }
      return Promise.resolve();
    },
  );

  // IPC: stop calendar.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_STOP, () => {
    Engine.Runtime.Instance.stop();
  });

  // IPC: simulate matchday for the user.
  ipcMain.handle(Constants.IPCRoute.CALENDAR_SIM, async () => {
    const profile = await DatabaseClient.prisma.profile.findFirst(Eagers.profile);

    // No team → no user matchday allowed.
    if (!profile.teamId) return null;

    const entry = await DatabaseClient.prisma.calendar.findFirst({
      where: {
        date: profile.date.toISOString(),
        type: Constants.CalendarEntry.MATCHDAY_USER,
      },
    });

    if (!entry) return null;

    Engine.Runtime.Instance.log.debug(
      'Received request to sim for match(payload=%s) on %s',
      entry.payload,
      format(entry.date, Constants.Settings.calendar.calendarDateFormat),
    );

    // Simulate NPC behavior for user match.
    const effectiveEntry =
      profile.trialTeamId != null || profile.player?.starter === true
        ? entry
        : await DatabaseClient.prisma.calendar.update({
            where: { id: entry.id },
            data: { type: Constants.CalendarEntry.MATCHDAY_NPC },
          });
    await Worldgen.onMatchdayNPC(effectiveEntry);

    // Reward XP if the user's team won.
    const match = await DatabaseClient.prisma.match.findFirst({
      where: { id: Number(entry.payload) },
      include: Eagers.match.include,
    });

    const userTeam = match.competitors.find((c) => c.teamId === profile.teamId);

    if (userTeam && userTeam.result === Constants.MatchResult.WIN) {
      await DatabaseClient.prisma.$transaction(
        profile.team.players.map((player) =>
          DatabaseClient.prisma.player.update({
            where: { id: player.id },
            data: { xp: player.xp },
          }),
        ),
      );
    }

    const tournamentReveal = await getPostMatchTournamentReveal({
      match,
      userTeamId: profile.teamId,
    });
    if (tournamentReveal) {
      WindowManager.send(
        Constants.WindowIdentifier.Main,
        {
          target: '/tournament-reveal',
          payload: tournamentReveal,
        },
        0,
      );
    }

    return match;
  });
}

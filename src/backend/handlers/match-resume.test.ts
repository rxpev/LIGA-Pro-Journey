import assert from 'node:assert/strict';
import Module from 'node:module';
import { Constants, Eagers, Util } from '@liga/shared';

// Exercise the real IPC handler with an isolated in-memory persistence boundary.
// No Electron process or user save is needed.
const handlers = new Map<string, (...args: any[]) => any>();
let match: any;
let writes = 0;
const prisma = {
  match: {
    findFirst: async () => structuredClone(match),
    update: async ({ data }: any) => {
      writes++;
      match.status = data.status;
      for (const update of data.games.update) {
        Object.assign(
          match.games.find((game: any) => game.id === update.where.id),
          {
            map: update.data.map,
            status: update.data.status,
          },
        );
      }
      return structuredClone(match);
    },
  },
};
const moduleLoader = Module as any;
const originalLoad = moduleLoader._load;
moduleLoader._load = function (id: string, ...args: any[]) {
  if (id === 'electron')
    return { ipcMain: { handle: (route: string, handler: any) => handlers.set(route, handler) } };
  if (id === '@liga/backend/lib') return { DatabaseClient: { prisma } };
  if (id === '@liga/shared/tournament')
    return {
      __esModule: true,
      default: {
        restore: () => ({
          $base: { findMatch: () => ({ data: {} }) },
          save: () => ({}),
        }),
      },
    };
  if (id === '@liga/shared') return { Constants, Eagers, Util };
  return originalLoad.call(this, id, ...args);
};
try {
  require('./match').default();
} finally {
  moduleLoader._load = originalLoad;
}

async function main() {
  const setup = handlers.get(Constants.IPCRoute.MATCH_UPDATE_MAP_LIST)!;
  for (const bestOf of [1, 3, 5]) {
    const maps = ['de_inferno', 'de_vertigo', 'de_nuke', 'de_mirage', 'de_anubis'].slice(0, bestOf);
    match = {
      id: 1,
      status: Constants.MatchStatus.READY,
      competition: { tournament: '{}' },
      payload: '{}',
      competitors: [],
      games: maps.map((_, num) => ({
        id: num + 1,
        num,
        map: '',
        status: Constants.MatchStatus.READY,
        teams: [] as Array<{ teamId: number; score: number }>,
      })),
    };
    writes = 0;
    await setup(null, 1, maps);
    assert.equal(writes, 1, 'initial setup writes the chosen maps');
    assert.equal(match.games[0].status, Constants.MatchStatus.PLAYING);
    assert.deepEqual(
      match.games.map((game: any) => game.map),
      maps,
    );
    await setup(null, 1, [...maps].reverse());
    assert.equal(writes, 1, 'retrying setup of a live map is a no-op');

    for (let completed = 1; completed <= bestOf; completed++) {
      match.games[completed - 1].status = Constants.MatchStatus.COMPLETED;
      match.games[completed - 1].teams = [
        { teamId: 1, score: 13 },
        { teamId: 2, score: 7 },
      ];
      match.status =
        completed === bestOf ? Constants.MatchStatus.COMPLETED : Constants.MatchStatus.PLAYING;
      // Simulate persistence and reopening before calling setup from pregame.
      match = JSON.parse(JSON.stringify(match));
      const saved = structuredClone(match);
      await setup(null, 1, [...maps].reverse());
      assert.deepEqual(
        match,
        saved,
        `BO${bestOf}: preserve maps, scores and statuses after ${completed} maps`,
      );
      assert.equal(writes, 1);
      assert.equal(
        match.games.find((game: any) => game.status !== Constants.MatchStatus.COMPLETED)?.num,
        completed < bestOf ? completed : undefined,
      );
    }
    // Defend progress even when the parent match status is stale.
    match.status = Constants.MatchStatus.READY;
    await setup(null, 1, maps);
    assert.equal(writes, 1);
  }
  console.log('Series resume regression tests passed (BO1, BO3, BO5).');
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

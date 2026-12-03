const fs = require('node:fs');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');
const Module = require('node:module');

// Exercise the production SQL against SQLite without Electron or a user's save.
const filename = require.resolve('./match-player-game-stats.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = new Module(filename, module);
loaded.require = (name) => {
  if (name === '@liga/shared') return { Constants: { MatchStatus: { COMPLETED: 3 } } };
  if (name === './database-client') return { __esModule: true, default: {} };
  return require(name);
};
loaded._compile(compiled, filename);
const { persistMatchPlayerGameStats, backfillMissingMatchPlayerGameStats } = loaded.exports;
const db = new DatabaseSync(':memory:');
const client = {
  $executeRawUnsafe: async (sql, ...args) => Number(db.prepare(sql).run(...args).changes),
  $queryRawUnsafe: async (sql, ...args) => db.prepare(sql).all(...args),
};
async function main() {
  db.exec(`
    CREATE TABLE "Match" (id INTEGER PRIMARY KEY, status INTEGER, competitionId INTEGER, matchType TEXT);
    CREATE TABLE MatchEvent (matchId INTEGER, gameId INTEGER, attackerId INTEGER, assistId INTEGER, victimId INTEGER);
    INSERT INTO "Match" VALUES (1,4,9,'LEAGUE'),(2,3,9,'LEAGUE'),(3,3,NULL,'FACEIT_PUG'),(4,3,9,'LEAGUE'),(5,3,9,'LEAGUE');
    INSERT INTO MatchEvent VALUES
      (1,10,101,NULL,102),(1,10,NULL,103,102),
      (1,11,102,NULL,101),
      (2,20,101,NULL,102),(2,21,102,NULL,101),
      (3,30,101,NULL,102),(4,NULL,101,NULL,102),
      (5,50,NULL,NULL,NULL);
  `);
  await backfillMissingMatchPlayerGameStats(client);
  assert.equal(db.prepare('SELECT count(*) n FROM MatchPlayerGameStat WHERE matchId=1').get().n, 0);
  db.exec('BEGIN');
  await persistMatchPlayerGameStats([1], client);
  db.exec('COMMIT');
  assert.deepEqual(
    {
      ...db
        .prepare(
          'SELECT kills,assists,deaths FROM MatchPlayerGameStat WHERE matchId=1 AND gameKey=10 AND playerId=102',
        )
        .get(),
    },
    { kills: 0, assists: 0, deaths: 1 },
  );
  assert.equal(
    db
      .prepare(
        'SELECT assists FROM MatchPlayerGameStat WHERE matchId=1 AND gameKey=10 AND playerId=103',
      )
      .get().assists,
    1,
  );
  assert.equal(
    db.prepare('SELECT count(*) n FROM MatchPlayerGameStat WHERE matchId=1 AND playerId=101').get()
      .n,
    2,
  );
  const before = db
    .prepare('SELECT * FROM MatchPlayerGameStat ORDER BY matchId,gameKey,playerId')
    .all();
  await persistMatchPlayerGameStats([1], client);
  assert.deepEqual(
    db.prepare('SELECT * FROM MatchPlayerGameStat ORDER BY matchId,gameKey,playerId').all(),
    before,
  );
  db.exec('BEGIN');
  db.exec('INSERT INTO MatchEvent VALUES (1,11,101,NULL,102)');
  await persistMatchPlayerGameStats([1], client);
  db.exec('ROLLBACK');
  assert.deepEqual(
    db.prepare('SELECT * FROM MatchPlayerGameStat ORDER BY matchId,gameKey,playerId').all(),
    before,
  );
  db.exec(
    'DELETE FROM MatchPlayerGameStat WHERE matchId=2 AND gameKey=21; UPDATE MatchPlayerGameStat SET kills=99 WHERE matchId=2 AND gameKey=20 AND playerId=101',
  );
  await backfillMissingMatchPlayerGameStats(client);
  assert.equal(db.prepare('SELECT count(*) n FROM MatchPlayerGameStat WHERE matchId=2').get().n, 4);
  assert.equal(
    db
      .prepare(
        'SELECT kills FROM MatchPlayerGameStat WHERE matchId=2 AND gameKey=20 AND playerId=101',
      )
      .get().kills,
    99,
  );
  assert.equal(db.prepare('SELECT count(*) n FROM MatchPlayerGameStat WHERE matchId=3').get().n, 0);
  assert.equal(
    db.prepare('SELECT gameKey FROM MatchPlayerGameStat WHERE matchId=4 LIMIT 1').get().gameKey,
    -4,
  );
  const repaired = db
    .prepare('SELECT * FROM MatchPlayerGameStat ORDER BY matchId,gameKey,playerId')
    .all();
  await backfillMissingMatchPlayerGameStats(client);
  assert.deepEqual(
    db.prepare('SELECT * FROM MatchPlayerGameStat ORDER BY matchId,gameKey,playerId').all(),
    repaired,
  );
  db.close();
  console.log(
    'Played-map persistence, rollback, partial repair, FACEIT exclusion, legacy maps and idempotence passed.',
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

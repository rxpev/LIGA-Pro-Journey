import assert from 'node:assert/strict';
import { buildRmrDailyArticle, RmrDailyMatch } from './news-rmr';

const alpha = { id: 1, name: 'Alpha' };
const bravo = { id: 2, name: 'Bravo' };

function match(id: number, options: Partial<RmrDailyMatch> = {}): RmrDailyMatch {
  return {
    id,
    payload: JSON.stringify({ s: 1, r: 1, m: id }),
    round: 1,
    roundLabel: 'Swiss Round #1',
    winner: alpha,
    loser: bravo,
    winnerScore: 1,
    loserScore: 0,
    winnerRecord: { wins: 1, losses: 0 },
    loserRecord: { wins: 0, losses: 1 },
    maps: [{ name: 'de_ancient', winner: alpha, loser: bravo, winnerScore: 13, loserScore: 8 }],
    players: [],
    ...options,
  };
}

const europe = { id: 20, name: 'Europe RMR A 2026', city: 'Bucharest' };

const opening = buildRmrDailyArticle({
  competition: europe,
  kind: 'europe-a',
  stageComplete: false,
  matches: [match(1)],
});
assert.equal(opening.headline, 'Europe RMR A 2026 kicks off with opening Swiss round');
assert.match(opening.body, /16 teams began their pursuit of 8 Major spots/);
assert.match(opening.body, /## Opening Matches/);
assert.match(opening.body, /move to 1-0/);

const europeDeciders = buildRmrDailyArticle({
  competition: { ...europe, name: 'Europe RMR B 2026' },
  kind: 'europe-b',
  stageComplete: false,
  matches: [
    match(2, {
      round: 4,
      winnerRecord: { wins: 3, losses: 1 },
      loserRecord: { wins: 2, losses: 2 },
    }),
    match(3, {
      round: 4,
      winnerRecord: { wins: 2, losses: 2 },
      loserRecord: { wins: 1, losses: 3 },
    }),
  ],
});
assert.match(europeDeciders.headline, /Alpha Major-bound/);
assert.match(europeDeciders.body, /punch their ticket to the Major with a 3-1 campaign/);
assert.match(europeDeciders.body, /out of the RMR at 1-3/);

const europeAMidStage = buildRmrDailyArticle({
  competition: europe,
  kind: 'europe-a',
  stageComplete: false,
  matches: [match(7, { round: 2, winnerRecord: { wins: 2, losses: 0 } })],
});
const europeBMidStage = buildRmrDailyArticle({
  competition: { ...europe, name: 'Europe RMR B 2026' },
  kind: 'europe-b',
  stageComplete: false,
  matches: [match(8, { round: 2, winnerRecord: { wins: 2, losses: 0 } })],
});
assert.equal(europeAMidStage.headline, 'Europe RMR A 2026: qualification picture begins to clear');
assert.equal(europeBMidStage.headline, 'Swiss standings tighten at Europe RMR B 2026');
assert.notEqual(europeAMidStage.headline, europeBMidStage.headline);
assert.notEqual(europeAMidStage.summary, europeBMidStage.summary);

const europeLegendsQualifier = buildRmrDailyArticle({
  competition: europe,
  kind: 'europe-a',
  majorStageByTeamId: { [alpha.id]: 'legends' },
  stageComplete: false,
  matches: [
    match(9, {
      round: 3,
      winnerRecord: { wins: 3, losses: 0 },
      loserRecord: { wins: 2, losses: 1 },
    }),
  ],
});
assert.match(europeLegendsQualifier.headline, /book Legends Stage spots/);
assert.match(europeLegendsQualifier.body, /ticket to the Major's Legends Stage/);

const europeChallengersQualifier = buildRmrDailyArticle({
  competition: { ...europe, name: 'Europe RMR B 2026' },
  kind: 'europe-b',
  majorStageByTeamId: { [alpha.id]: 'challengers' },
  stageComplete: false,
  matches: [
    match(10, {
      round: 5,
      winnerRecord: { wins: 3, losses: 2 },
      loserRecord: { wins: 2, losses: 3 },
    }),
  ],
});
assert.match(europeChallengersQualifier.headline, /bound for Challengers Stage/);
assert.match(europeChallengersQualifier.body, /Major's Challengers Stage/);

const completedEurope = buildRmrDailyArticle({
  competition: europe,
  kind: 'europe-a',
  majorStageByTeamId: {
    1: 'legends',
    2: 'legends',
    3: 'legends',
    4: 'legends',
    5: 'challengers',
    6: 'challengers',
    7: 'challengers',
    8: 'challengers',
  },
  stageComplete: true,
  matches: [match(11, { round: 5 })],
});
assert.match(
  completedEurope.body,
  /4 advancing directly to the Legends Stage and 4 entering the Challengers Stage/,
);

const americas = buildRmrDailyArticle({
  competition: { id: 21, name: 'Americas RMR 2026', city: 'Monterrey' },
  kind: 'americas',
  stageComplete: false,
  matches: [
    match(4, {
      round: 2,
      winnerRecord: { wins: 2, losses: 0 },
      loserRecord: { wins: 0, losses: 2 },
    }),
  ],
});
assert.match(americas.headline, /Bravo bow out/);
assert.match(americas.body, /sending .* out of the RMR at 0-2/);

const asiaQualification = buildRmrDailyArticle({
  competition: { id: 22, name: 'Asia RMR 2026', city: 'Shanghai' },
  kind: 'asia',
  stageComplete: false,
  matches: [match(5, { round: 2, roundLabel: 'Upper semi-finals', winnerScore: 2 })],
});
assert.match(asiaQualification.headline, /Alpha qualify for the Major/);
assert.match(asiaQualification.body, /double-elimination bracket/);
assert.match(asiaQualification.body, /## Major Qualification Matches/);
assert.match(asiaQualification.body, /lock in one of the three Major berths/);

const asiaFinal = buildRmrDailyArticle({
  competition: { id: 22, name: 'Asia RMR 2026', city: 'Shanghai' },
  kind: 'asia',
  stageComplete: true,
  matches: [match(6, { round: 3, roundLabel: 'Lower final', winnerScore: 2 })],
});
assert.equal(asiaFinal.headline, 'Asia RMR 2026 concludes with Major field locked in');
assert.match(asiaFinal.body, /claim the last available Major spot/);
assert.match(asiaFinal.body, /::match-panel\{matchId=6\}/);

console.log('RMR daily news tests passed');

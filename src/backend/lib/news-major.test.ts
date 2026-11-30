import assert from 'node:assert/strict';
import { buildMajorDailyArticle, MajorDailyMatch } from './news-major';

const alpha = { id: 1, name: 'Alpha' };
const bravo = { id: 2, name: 'Bravo' };

function match(id: number, options: Partial<MajorDailyMatch> = {}): MajorDailyMatch {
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

const competition = { id: 10, name: 'PGL Major Berlin 2026', city: 'Berlin' };

const opening = buildMajorDailyArticle({
  competition,
  stage: 'challengers',
  stageComplete: false,
  matches: [match(1)],
});
assert.equal(opening.headline, 'PGL Major Berlin 2026 gets under way');
assert.match(opening.body, /opening round of Swiss play/);
assert.match(opening.body, /## Opening Matches/);
assert.doesNotMatch(opening.body, /## 0-0 Matches/);
assert.match(opening.body, /1-0 pool/);

const roundThreePools = buildMajorDailyArticle({
  competition,
  stage: 'challengers',
  stageComplete: false,
  matches: [
    match(7, {
      round: 3,
      winnerRecord: { wins: 3, losses: 0 },
      loserRecord: { wins: 2, losses: 1 },
    }),
    match(8, {
      round: 3,
      winnerRecord: { wins: 2, losses: 1 },
      loserRecord: { wins: 1, losses: 2 },
    }),
    match(9, {
      round: 3,
      winnerRecord: { wins: 1, losses: 2 },
      loserRecord: { wins: 0, losses: 3 },
    }),
  ],
});
const twoZeroHeader = roundThreePools.body.indexOf('## 2-0 Matches');
const oneOneHeader = roundThreePools.body.indexOf('## 1-1 Matches');
const zeroTwoHeader = roundThreePools.body.indexOf('## 0-2 Matches');
assert.ok(twoZeroHeader > -1);
assert.ok(oneOneHeader > twoZeroHeader);
assert.ok(zeroTwoHeader > oneOneHeader);
assert.equal(roundThreePools.body.match(/::article-divider/g)?.length, 2);

const qualification = buildMajorDailyArticle({
  competition,
  stage: 'challengers',
  stageComplete: false,
  matches: [
    match(2, {
      round: 4,
      roundLabel: 'Swiss Round #4',
      winnerRecord: { wins: 3, losses: 1 },
      loserRecord: { wins: 2, losses: 2 },
    }),
  ],
});
assert.match(qualification.headline, /book Legends Stage spots/);
assert.match(qualification.body, /complete a 3-1 run to advance to the Legends Stage/);
assert.match(qualification.body, /2-2 pool/);

const elimination = buildMajorDailyArticle({
  competition,
  stage: 'legends',
  stageComplete: false,
  matches: [
    match(3, {
      round: 5,
      roundLabel: 'Swiss Round #5',
      winnerRecord: { wins: 3, losses: 2 },
      loserRecord: { wins: 2, losses: 3 },
    }),
  ],
});
assert.match(elimination.body, /secure a place in the Major playoffs/);
assert.match(elimination.body, /eliminated at 2-3/);

const legendsComplete = buildMajorDailyArticle({
  competition,
  stage: 'legends',
  stageComplete: true,
  matches: [match(4, { round: 5 })],
});
assert.equal(
  legendsComplete.headline,
  'PGL Major Berlin 2026 playoff bracket set as Legends Stage concludes',
);

const quarterfinal = buildMajorDailyArticle({
  competition,
  stage: 'champions',
  stageComplete: false,
  matches: [match(5, { roundLabel: 'Quarter-finals', winnerScore: 2, loserScore: 1 })],
});
assert.match(quarterfinal.headline, /book PGL Major Berlin 2026 semifinal spots/);
assert.match(quarterfinal.body, /Champions Stage .* got under way/);
assert.match(quarterfinal.body, /5th–8th place with \$137,500/);
assert.doesNotMatch(quarterfinal.body, /## \d-\d Matches/);

const final = buildMajorDailyArticle({
  competition,
  stage: 'champions',
  stageComplete: true,
  matches: [match(6, { roundLabel: 'Grand final', winnerScore: 3, loserScore: 1 })],
});
assert.equal(final.headline, 'Alpha win PGL Major Berlin 2026');
assert.match(final.body, /crowned Major champions and take home \$1,000,000/);
assert.match(final.body, /runners-up with \$450,000/);
assert.match(final.body, /::match-panel\{matchId=6\}/);

console.log('Major daily news tests passed');

import assert from 'node:assert/strict';
import { Constants } from '@liga/shared';
import {
  buildIemEventDailyArticle,
  IemEventArticleInput,
  IemEventDailyMatch,
} from './news-iem-events';

const alpha = { id: 1, name: 'Alpha' };
const bravo = { id: 2, name: 'Bravo' };

function match(
  id: number,
  section: Constants.BracketIdentifier,
  round: number,
  options: Partial<IemEventDailyMatch> = {},
): IemEventDailyMatch {
  return {
    id,
    date: new Date('2026-07-28T12:00:00Z'),
    payload: JSON.stringify({ s: section, r: round, m: 1 }),
    roundLabel: 'Lower final',
    stage: 'groups',
    groupLabel: 'Group A',
    winner: alpha,
    loser: bravo,
    winnerScore: 2,
    loserScore: 1,
    maps: [
      { name: 'de_ancient', winner: alpha, loser: bravo, winnerScore: 13, loserScore: 8 },
      { name: 'de_nuke', winner: bravo, loser: alpha, winnerScore: 13, loserScore: 10 },
      { name: 'de_inferno', winner: alpha, loser: bravo, winnerScore: 13, loserScore: 9 },
    ],
    players: [],
    ...options,
  };
}

const base: Omit<IemEventArticleInput, 'matches' | 'groupsComplete'> = {
  competition: { id: 10, name: 'IEM Cologne 2026', city: 'Cologne' },
  publishedAt: new Date('2026-07-28T18:00:00Z'),
  upcoming: [],
};

const groupFinals = buildIemEventDailyArticle({
  ...base,
  groupsComplete: true,
  matches: [
    match(1, Constants.BracketIdentifier.UPPER, 3, {
      roundLabel: 'Upper final',
    }),
    match(2, Constants.BracketIdentifier.LOWER, 3, {
      groupLabel: 'Group B',
    }),
  ],
});
assert.equal(groupFinals.headline, 'IEM Cologne 2026 group stage concludes; playoff field set');
assert.match(groupFinals.body, /advance directly to the playoff semifinals/);
assert.match(groupFinals.body, /claim the group’s final playoff berth/);
assert.match(groupFinals.body, /eliminated in 7th–8th place/);
assert.match(groupFinals.body, /## Group A/);
assert.match(groupFinals.body, /## Group B/);
assert.equal(groupFinals.body.match(/::article-divider/g)?.length, 1);

const groupOpening = buildIemEventDailyArticle({
  ...base,
  groupsComplete: false,
  matches: [
    match(10, Constants.BracketIdentifier.UPPER, 1, {
      roundLabel: 'Opening round',
    }),
    match(11, Constants.BracketIdentifier.UPPER, 1, {
      roundLabel: 'Opening round',
    }),
  ],
});
assert.match(groupOpening.headline, /(gets under way|groups get under way|day one recap)/i);
assert.match(groupOpening.summary, /got under way/);
assert.match(groupOpening.body, /group stage .* got under way/);
assert.doesNotMatch(groupOpening.body, /group stage .* continued/);
assert.doesNotMatch(groupOpening.body, /series saw .* (secured|emerged)/i);

const earlyElimination = buildIemEventDailyArticle({
  ...base,
  groupsComplete: false,
  matches: [match(3, Constants.BracketIdentifier.LOWER, 1)],
});
assert.match(earlyElimination.body, /exit 13th–16th/);

const final = buildIemEventDailyArticle({
  ...base,
  groupsComplete: true,
  matches: [
    match(4, Constants.BracketIdentifier.UPPER, 3, {
      stage: 'playoffs',
      groupLabel: undefined,
      roundLabel: 'Grand final',
      winnerScore: 3,
    }),
  ],
});
assert.equal(final.headline, 'Alpha win IEM Cologne 2026');
assert.match(final.body, /crowned champions/);
assert.match(final.body, /finishing as runners-up/);

const quarterfinals = buildIemEventDailyArticle({
  ...base,
  groupsComplete: true,
  matches: [
    match(20, Constants.BracketIdentifier.UPPER, 1, {
      stage: 'playoffs',
      groupLabel: undefined,
      roundLabel: 'Quarter-finals',
    }),
  ],
});
assert.match(quarterfinals.headline, /playoffs get under way/);
assert.match(quarterfinals.body, /playoffs .* got under way/);
assert.doesNotMatch(quarterfinals.body, /playoffs .* continued/);

console.log('IEM daily news tests passed');

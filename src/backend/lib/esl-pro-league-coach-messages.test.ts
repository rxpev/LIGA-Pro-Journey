import assert from 'node:assert/strict';
import { FederationSlug } from '@liga/shared';
import {
  EslProLeagueCoachOutcome,
  getEslProLeagueCoachMessage,
  getEslProLeagueGroupOutcome,
  getEslProLeagueOpeningRankFromConversation,
  getEslProLeagueRankingBand,
  getEslProLeagueRegion,
  getEslProLeagueRegionalRetentionRank,
} from './esl-pro-league-coach-messages';

const outcomes = [
  'start',
  'playoff_qualified',
  'missed_playoffs_retained',
  'missed_playoffs_relegated',
  'round_of_16_loss',
  'quarterfinal_loss',
  'semifinal_loss',
  'final_loss',
  'playoff_relegated',
  'champion',
] satisfies EslProLeagueCoachOutcome[];

for (const region of ['Europe', 'Americas', 'Asia', 'Oceania'] as const) {
  for (const rank of [1, 5, 6, 10, 11, 20, 21, 50]) {
    for (const outcome of outcomes) {
      assert.ok(getEslProLeagueCoachMessage({ openingWorldRank: rank, region, outcome }));
    }
  }
}

assert.equal(
  getEslProLeagueCoachMessage({
    openingWorldRank: 21,
    region: 'Oceania',
    outcome: 'playoff_relegated',
    regionalPosition: '2nd',
  })?.includes('finished **2nd** among teams from **Oceania**'),
  true,
);

assert.equal(getEslProLeagueRankingBand(1), '1-5');
assert.equal(getEslProLeagueRankingBand(6), '6-10');
assert.equal(getEslProLeagueRankingBand(11), '11-20');
assert.equal(getEslProLeagueRankingBand(21), '21+');
assert.equal(getEslProLeagueRegion(FederationSlug.ESPORTS_OCE), 'Oceania');

const start = getEslProLeagueCoachMessage({
  openingWorldRank: 21,
  region: 'Asia',
  outcome: 'start',
});
assert.equal(
  getEslProLeagueOpeningRankFromConversation({
    dialogueContents: start ? [start] : [],
    region: 'Asia',
  }),
  21,
);

assert.equal(
  getEslProLeagueGroupOutcome({
    groupPosition: 4,
    regionalRetentionRank: 20,
    region: 'Europe',
  }),
  'playoff_qualified',
);
assert.equal(
  getEslProLeagueGroupOutcome({
    groupPosition: 6,
    regionalRetentionRank: 9,
    region: 'Europe',
  }),
  'missed_playoffs_retained',
);
assert.equal(
  getEslProLeagueGroupOutcome({
    groupPosition: 6,
    regionalRetentionRank: 10,
    region: 'Europe',
  }),
  'missed_playoffs_relegated',
);

const target = { groupPosition: 5, overallPosition: 17, region: 'Europe' as const };
const entries = [
  { groupPosition: 1, overallPosition: 1, region: 'Europe' as const },
  { groupPosition: 3, overallPosition: 9, region: 'Europe' as const },
  { groupPosition: 5, overallPosition: 16, region: 'Europe' as const },
  target,
];
assert.equal(getEslProLeagueRegionalRetentionRank({ entries, region: 'Europe', target }), 4);

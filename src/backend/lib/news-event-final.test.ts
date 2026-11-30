import assert from 'node:assert/strict';
import { Constants, Util } from '@liga/shared';
import { buildEventFinalArticle } from './news-event-final';

const alpha = { id: 1, name: 'Alpha' };
const bravo = { id: 2, name: 'Bravo' };

const article = buildEventFinalArticle({
  competition: { id: 50, name: 'CCT Global Finals 2026', city: 'London' },
  match: {
    id: 100,
    winner: alpha,
    loser: bravo,
    winnerScore: 2,
    loserScore: 1,
    maps: [
      { name: 'de_nuke', winner: alpha, loser: bravo, winnerScore: 13, loserScore: 8 },
      { name: 'de_mirage', winner: bravo, loser: alpha, winnerScore: 13, loserScore: 11 },
      { name: 'de_ancient', winner: alpha, loser: bravo, winnerScore: 13, loserScore: 9 },
    ],
  },
  winnerPrize: 75_000,
  runnerUpPrize: 35_000,
});

assert.equal(article.headline, 'Alpha win CCT Global Finals 2026');
assert.match(article.summary, /grand final/);
assert.match(article.body, /take home \$75,000/);
assert.match(article.body, /runners-up with \$35,000/);
assert.match(article.body, /::match-panel\{matchId=100\}/);
assert.equal(
  Util.getCompetitionThumbnail({
    tierSlug: Constants.TierSlug.CCT_GLOBAL_FINALS,
    federationSlug: Constants.FederationSlug.ESPORTS_WORLD,
  }),
  'resources://competitions/thumbnail/cct-global-finals.png',
);
assert.equal(
  Util.getCompetitionThumbnail({
    tierSlug: Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
    federationSlug: Constants.FederationSlug.ESPORTS_WORLD,
  }),
  'resources://competitions/thumbnail/esl-challenger.svg',
);

console.log('event final news tests passed');

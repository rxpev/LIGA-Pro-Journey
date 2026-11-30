import assert from 'node:assert/strict';
import {
  expectedMatchPoints,
  getUserPerformanceBenchEligibility,
  reviewUserPerformance,
  scoreUserPerformance,
} from './user-performance';

assert.equal(expectedMatchPoints(1500, 1500), 0.5);
assert.ok(expectedMatchPoints(1700, 1500) > 0.75);

const stableRifler = scoreUserPerformance({
  role: 'RIFLER',
  ratings: Array(15).fill(1.05),
  actualPoints: 5,
  expectedPoints: 5,
  matches: 10,
});
assert.ok(stableRifler.performanceScore >= 0.8);
assert.equal(reviewUserPerformance(stableRifler, 2).poorStreak, 0);

const poorRifler = scoreUserPerformance({
  role: 'RIFLER',
  ratings: Array(15).fill(0.82),
  actualPoints: 2,
  expectedPoints: 5,
  matches: 10,
});
assert.ok(poorRifler.performanceScore < 0.3);
assert.equal(reviewUserPerformance(poorRifler, 0).benchEligible, false);
assert.equal(reviewUserPerformance(poorRifler, 1).benchEligible, true);

const concerningRifler = scoreUserPerformance({
  role: 'RIFLER',
  ratings: Array(15).fill(0.86),
  actualPoints: 4,
  expectedPoints: 5,
  matches: 10,
});
assert.ok(concerningRifler.performanceScore >= 0.3);
assert.ok(concerningRifler.performanceScore < 0.5);
assert.equal(reviewUserPerformance(concerningRifler, 1).benchEligible, false);
assert.equal(reviewUserPerformance(concerningRifler, 2).benchEligible, true);
assert.equal(getUserPerformanceBenchEligibility(concerningRifler, 2).benchEligible, false);
assert.equal(getUserPerformanceBenchEligibility(concerningRifler, 3).benchEligible, true);

const advancedConcern = scoreUserPerformance({
  role: 'RIFLER',
  tierSlug: 'league:advanced',
  ratings: Array(15).fill(0.9),
  actualPoints: 5,
  expectedPoints: 5,
  matches: 10,
});
assert.equal(advancedConcern.poorReviewsRequired, 2);
assert.equal(reviewUserPerformance(advancedConcern, 1).benchEligible, true);

const proSevere = scoreUserPerformance({
  role: 'AWPER',
  tierSlug: 'league:pro',
  ratings: Array(15).fill(0.78),
  actualPoints: 2,
  expectedPoints: 6,
  matches: 10,
});
assert.equal(proSevere.severeReviewsRequired, 1);
assert.equal(reviewUserPerformance(proSevere, 0).benchEligible, true);

const underdogIgl = scoreUserPerformance({
  role: 'IGL',
  ratings: Array(15).fill(0.85),
  actualPoints: 4,
  expectedPoints: 3,
  matches: 10,
});
assert.ok(underdogIgl.performanceScore >= 0.55);

const insufficient = scoreUserPerformance({
  role: 'RIFLER',
  ratings: Array(7).fill(0.5),
  actualPoints: 0,
  expectedPoints: 3,
  matches: 4,
});
assert.equal(insufficient.hasEnoughEvidence, false);
assert.equal(reviewUserPerformance(insufficient, 0).poorStreak, 0);

console.log('user-performance tests passed');

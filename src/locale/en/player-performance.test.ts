import assert from 'node:assert/strict';
import {
  getPlayerPerformanceCoachMessage,
  PlayerPerformanceMessageValues,
} from './player-performance';

const values: PlayerPerformanceMessageValues = {
  playerName: 'Player',
  teamName: 'Team',
  coachName: 'Coach',
  role: 'AWPer',
  tierName: 'Advanced',
  rating: '0.91',
  maps: '15',
  matches: '8',
  recentFiveRating: '0.87',
  previousTenRating: '0.94',
  ratingTrend: '-0.07',
  actualWinRate: '38%',
  expectedWinRate: '61%',
  resultsDelta: '-23 percentage points',
  performanceScore: '34/100',
  poorReviewCount: '2',
  requiredReviewCount: '2',
  replacementName: 'Replacement',
  replacementRole: 'AWPer',
};

for (const context of [
  'initial-warning',
  'final-warning',
  'performance-benching',
  'replacement-benching',
] as const) {
  for (const role of ['RIFLER', 'IGL']) {
    for (let variation = 0; variation < 3; variation += 1) {
      const message = getPlayerPerformanceCoachMessage({ context, role, variation, values });
      assert.equal(message.variation, variation);
      assert.doesNotMatch(message.subject, /\{\{/);
      assert.doesNotMatch(message.content, /\{\{/);
      assert.match(message.content, /Player/);
    }
  }
}

console.log('player-performance message tests passed');

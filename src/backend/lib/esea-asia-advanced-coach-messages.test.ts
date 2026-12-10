import assert from 'node:assert/strict';
import {
  EseaAsiaAdvancedCoachOutcome,
  getEseaAsiaAdvancedCoachMessage,
  getEseaAsiaAdvancedCoachSubject,
  getEseaAsiaAdvancedRegularSeasonOutcome,
} from './esea-asia-advanced-coach-messages';

for (const outcome of [
  'start',
  'missed_playoffs',
  'relegated',
  'playoff_qualified',
  'lower_round_1_loss',
  'lower_round_2_loss',
  'lower_semifinal_loss',
  'lower_final_loss',
  'final_loss',
  'champion',
] satisfies EseaAsiaAdvancedCoachOutcome[]) {
  assert.ok(getEseaAsiaAdvancedCoachMessage({ outcome, city: 'Test City' }));
}

assert.match(
  getEseaAsiaAdvancedCoachMessage({ outcome: 'champion', city: 'Test City' }),
  /Test City/,
);
assert.equal(
  getEseaAsiaAdvancedRegularSeasonOutcome({ groupPosition: 4, playoffQualified: true }),
  'playoff_qualified',
);
assert.equal(
  getEseaAsiaAdvancedRegularSeasonOutcome({ groupPosition: 5, playoffQualified: false }),
  'missed_playoffs',
);
assert.equal(
  getEseaAsiaAdvancedRegularSeasonOutcome({ groupPosition: 10, playoffQualified: false }),
  'relegated',
);
assert.equal(getEseaAsiaAdvancedCoachSubject(2), 'Asia ESEA Advanced — Season 2');

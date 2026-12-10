import assert from 'node:assert/strict';
import { FederationSlug } from '@liga/shared';
import {
  EseaEuAmericasAdvancedCoachOutcome,
  getEseaEuAmericasAdvancedCoachMessage,
  getEseaEuAmericasAdvancedCoachSubject,
  getEseaEuAmericasAdvancedRegion,
  getEseaEuAmericasAdvancedRegularSeasonOutcome,
} from './esea-eu-americas-advanced-coach-messages';

for (const region of ['Europe', 'Americas'] as const) {
  for (const outcome of [
    'start',
    'relegated',
    'playoff_qualified',
    'round_of_16_loss',
    'quarterfinal_loss',
    'semifinal_loss',
    'final_loss',
    'champion',
  ] satisfies EseaEuAmericasAdvancedCoachOutcome[]) {
    assert.ok(getEseaEuAmericasAdvancedCoachMessage({ region, outcome, city: 'Test City' }));
  }
}

assert.equal(getEseaEuAmericasAdvancedRegion(FederationSlug.ESPORTS_EUROPA), 'Europe');
assert.equal(getEseaEuAmericasAdvancedRegion(FederationSlug.ESPORTS_AMERICAS), 'Americas');
assert.equal(getEseaEuAmericasAdvancedRegularSeasonOutcome(true), 'playoff_qualified');
assert.equal(getEseaEuAmericasAdvancedRegularSeasonOutcome(false), 'relegated');
assert.match(
  getEseaEuAmericasAdvancedCoachMessage({
    region: 'Americas',
    outcome: 'champion',
    city: 'Test City',
  }),
  /Test City/,
);
assert.equal(
  getEseaEuAmericasAdvancedCoachSubject({ region: 'Europe', season: 2 }),
  'Europe ESEA Advanced — Season 2',
);

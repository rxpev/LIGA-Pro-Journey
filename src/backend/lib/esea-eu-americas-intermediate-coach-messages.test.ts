import assert from 'node:assert/strict';
import { FederationSlug } from '@liga/shared';
import {
  EseaEuAmericasIntermediateCoachOutcome,
  getEseaEuAmericasIntermediateCoachMessage,
  getEseaEuAmericasIntermediateCoachSubject,
  getEseaEuAmericasIntermediateRegion,
  getEseaEuAmericasIntermediateRegularSeasonOutcome,
} from './esea-eu-americas-intermediate-coach-messages';

for (const outcome of [
  'start',
  'missed_playoffs',
  'relegated',
  'playoff_qualified',
  'quarterfinal_loss',
  'semifinal_loss',
  'final_loss',
  'champion',
] satisfies EseaEuAmericasIntermediateCoachOutcome[]) {
  assert.ok(getEseaEuAmericasIntermediateCoachMessage(outcome));
}

assert.equal(getEseaEuAmericasIntermediateRegion(FederationSlug.ESPORTS_EUROPA), 'Europe');
assert.equal(getEseaEuAmericasIntermediateRegion(FederationSlug.ESPORTS_AMERICAS), 'Americas');
assert.equal(
  getEseaEuAmericasIntermediateRegularSeasonOutcome({ groupPosition: 3, playoffQualified: true }),
  'playoff_qualified',
);
assert.equal(
  getEseaEuAmericasIntermediateRegularSeasonOutcome({ groupPosition: 9, playoffQualified: false }),
  'missed_playoffs',
);
assert.equal(
  getEseaEuAmericasIntermediateRegularSeasonOutcome({ groupPosition: 10, playoffQualified: false }),
  'relegated',
);
assert.equal(
  getEseaEuAmericasIntermediateCoachSubject({ region: 'Americas', season: 3 }),
  'Americas ESEA Intermediate — Season 3',
);

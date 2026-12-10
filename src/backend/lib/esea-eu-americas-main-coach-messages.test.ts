import assert from 'node:assert/strict';
import { FederationSlug } from '@liga/shared';
import {
  EseaEuAmericasMainCoachOutcome,
  getEseaEuAmericasMainCoachMessage,
  getEseaEuAmericasMainCoachSubject,
  getEseaEuAmericasMainRegion,
  getEseaEuAmericasMainRegularSeasonOutcome,
} from './esea-eu-americas-main-coach-messages';

const outcomes = [
  'start',
  'missed_playoffs',
  'relegated',
  'playoff_qualified',
  'quarterfinal_loss',
  'semifinal_loss',
  'final_loss',
  'champion',
] satisfies EseaEuAmericasMainCoachOutcome[];

for (const region of ['Europe', 'Americas'] as const) {
  for (const outcome of outcomes) {
    assert.ok(getEseaEuAmericasMainCoachMessage({ region, outcome, city: 'Cologne' }));
  }
}

assert.equal(getEseaEuAmericasMainRegion(FederationSlug.ESPORTS_EUROPA), 'Europe');
assert.equal(getEseaEuAmericasMainRegion(FederationSlug.ESPORTS_AMERICAS), 'Americas');
assert.equal(
  getEseaEuAmericasMainRegularSeasonOutcome({ groupPosition: 4, playoffQualified: true }),
  'playoff_qualified',
);
assert.equal(
  getEseaEuAmericasMainRegularSeasonOutcome({ groupPosition: 8, playoffQualified: false }),
  'missed_playoffs',
);
assert.equal(
  getEseaEuAmericasMainRegularSeasonOutcome({ groupPosition: 9, playoffQualified: false }),
  'relegated',
);
assert.equal(
  getEseaEuAmericasMainRegularSeasonOutcome({ groupPosition: 10, playoffQualified: false }),
  'relegated',
);
assert.equal(
  getEseaEuAmericasMainCoachMessage({
    region: 'Europe',
    outcome: 'champion',
    city: 'Cologne',
  }).includes('Cologne'),
  true,
);
assert.equal(
  getEseaEuAmericasMainCoachMessage({
    region: 'Americas',
    outcome: 'champion',
    city: 'Cologne',
  }).includes('ESL Challenger'),
  false,
);
assert.equal(
  getEseaEuAmericasMainCoachSubject({ region: 'Europe', season: 4 }),
  'Europe ESEA Main — Season 4',
);

import assert from 'node:assert/strict';
import { TierSlug } from '@liga/shared';
import { getTrialSuccessResponseTier } from '@liga/locale/en/trial';
import {
  getTrialContractChatMessage,
  getTrialContractDecisionMessage,
  getTrialContractOpening,
  getDirectContractChatMessage,
  getDirectContractOpening,
  rollContractClauses,
  rollDirectContractMonths,
  rollTrialContractTerms,
} from './trial-contract-offer';

function sequence(...values: number[]) {
  let index = 0;
  return () => values[index++] ?? 0;
}

assert.deepEqual(rollTrialContractTerms(TierSlug.LEAGUE_OPEN, 1, 'RIFLER', sequence(0, 0, 0, 0)), {
  contractMonths: 3,
  postBenchTerminationClause: true,
  postBenchTerminationMonths: 0.5,
  rosterStabilityClause: true,
  rosterStabilityRequiredDepartures: 2,
});
assert.equal(
  rollTrialContractTerms(TierSlug.LEAGUE_ADVANCED, 3, 'AWPER', () => 0).contractMonths,
  12,
);
assert.equal(
  rollTrialContractTerms(TierSlug.LEAGUE_OPEN, 3, 'RIFLER', sequence(0.9, 0.999, 0.9))
    .contractMonths,
  12,
);
assert.equal(
  rollTrialContractTerms(TierSlug.LEAGUE_MAIN, 2, 'IGL', sequence(0.9, 0.149, 0.9, 0))
    .rosterStabilityClause,
  true,
);
assert.equal(
  rollTrialContractTerms(TierSlug.LEAGUE_MAIN, 2, 'IGL', sequence(0.9, 0.15, 0.9))
    .rosterStabilityClause,
  false,
);

assert.equal(getTrialSuccessResponseTier('RIFLER', 100, 1.4), 1);
assert.equal(getTrialSuccessResponseTier('AWPER', 125, 1.4), 2);
assert.equal(getTrialSuccessResponseTier('RIFLER', 150, 1.4), 3);
assert.equal(getTrialSuccessResponseTier('IGL', 200, 0.99), 1);
assert.equal(getTrialSuccessResponseTier('IGL', 100, 1.5), 2);
assert.equal(getTrialSuccessResponseTier('IGL', 100, 1.51), 3);

assert.match(getTrialContractChatMessage(1, 'USER X', 'COACH X', 'ALGO'), /previously discussed/);
assert.match(
  getTrialContractChatMessage(2, 'USER X', 'COACH X', 'ALGO'),
  /Following your discussions/,
);
assert.match(getTrialContractChatMessage(3, 'USER X', 'COACH X', 'ALGO'), /successful conclusion/);
assert.match(getTrialContractOpening(3, 'RIFLER', 'COACH X', 'ALGO'), /outstanding trial/);
assert.match(getTrialContractOpening(3, 'IGL', 'COACH X', 'ALGO'), /leadership and impact/);
assert.match(getTrialContractDecisionMessage(2, 'RIFLER', true), /strong trial/);
assert.match(getTrialContractDecisionMessage(2, 'IGL', true), /your leadership/);
assert.match(getTrialContractDecisionMessage(1, 'RIFLER', false), /decided not to accept/);
assert.match(getTrialContractDecisionMessage(1, 'IGL', false), /through your leadership/);

assert.match(
  getDirectContractOpening({
    response: 2,
    source: 'FACEIT',
    teamName: 'ALGO',
    variant: 0,
  }),
  /FACEIT performances.*first permanent team contract/,
);
assert.notEqual(
  getDirectContractOpening({
    response: 3,
    source: 'LEAGUE',
    teamName: 'ALGO',
    previousTierName: 'Main',
    variant: 0,
  }),
  getDirectContractOpening({
    response: 3,
    source: 'LEAGUE',
    teamName: 'ALGO',
    previousTierName: 'Main',
    variant: 1,
  }),
);
const leagueOfferCopy = getDirectContractOpening({
    response: 3,
    source: 'LEAGUE',
    teamName: 'ALGO',
    previousTierName: 'Main',
    variant: 1,
  });
assert.match(leagueOfferCopy, /shown recently/);
assert.doesNotMatch(leagueOfferCopy, /Main/);
assert.match(
  getDirectContractChatMessage('USER X', 'COACH X', 'ALGO'),
  /recruitment staff and Head Coach \*\*COACH X\*\*/,
);
assert.deepEqual(rollContractClauses(1, 'RIFLER', sequence(0, 0, 0)), {
  postBenchTerminationClause: true,
  postBenchTerminationMonths: 0.5,
  rosterStabilityClause: true,
  rosterStabilityRequiredDepartures: 2,
});
assert.equal(
  rollContractClauses(1, 'RIFLER', sequence(0.99, 0, 0.5)).rosterStabilityRequiredDepartures,
  3,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_OPEN, 1, () => 0),
  6,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_OPEN, 3, () => 0.999),
  12,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_MAIN, 2, () => 0),
  10,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_MAIN, 3, () => 0.999),
  18,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_ADVANCED, 1, () => 0),
  6,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_PRO, 2, () => 0),
  12,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_PRO, 2, () => 0.999),
  24,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_PRO, 3, () => 0),
  24,
);
assert.equal(
  rollDirectContractMonths(TierSlug.LEAGUE_PRO, 3, () => 0.999),
  36,
);

console.log('trial contract offer tests passed');

import assert from 'node:assert/strict';
import { Constants, TierSlug } from '@liga/shared';
import {
  getPassiveCareerLevel,
  getPassivePermanentOfferChance,
  getPassiveTierWeights,
  getOfficialScoutingPlan,
  getOfficialScoutingQuality,
  getOfficialScoutingTierMultiplier,
  getOfficialScoutingCompetitionPrestige,
  filterOfficialScoutingMapsForTier,
  summarizeOfficialScoutingMaps,
  hasMinimumOfficialScoutingEvidence,
  hasOfficialScoutingCapacity,
  resolveOfficialScoutingMarket,
  OfficialScoutingEvidence,
} from './passive-scouting';

const zeroEvidence: OfficialScoutingEvidence = {
  maps: 0,
  matches: 0,
  rating: null,
  daysSinceLastMatch: null,
  lanMapShare: 0,
  eventPrestige: 0,
};
const oneMatchEvidence: OfficialScoutingEvidence = {
  maps: 2,
  matches: 1,
  rating: 0.95,
  daysSinceLastMatch: 3,
  lanMapShare: 0,
  eventPrestige: 0.6,
};
assert.equal(
  getOfficialScoutingTierMultiplier(TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS),
  0.8,
);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.IEM_COLOGNE_GROUP_A, ''),
  1.3,
);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.IEM_KRAKOW_GROUP_A, ''),
  1.3,
);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.MAJOR_CHAMPIONS_STAGE, ''),
  1.5,
);
assert.equal(getOfficialScoutingCompetitionPrestige(TierSlug.BLAST_FINALS, ''), 1.3);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.IEM_COLOGNE_OPEN_QUALIFIER, ''),
  0.9,
);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.IEM_KRAKOW_OPEN_QUALIFIER, ''),
  0.9,
);
assert.equal(getOfficialScoutingTierMultiplier(TierSlug.MAJOR_EUROPE_RMR_A), 1.2);
assert.equal(
  getOfficialScoutingCompetitionPrestige(TierSlug.MAJOR_EUROPE_RMR_A, ''),
  1.2,
);
assert.equal(
  getOfficialScoutingTierMultiplier(TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1),
  0.8,
);
const rmrEvidence = {
  matchId: 110,
  date: '2026-04-05T00:00:00.000Z',
  rating: 1.25,
  tierPrestige: 1.2,
  competitionPrestige: 1.2,
  eventPrestige: 1.44,
  lan: true,
};
assert.equal(
  filterOfficialScoutingMapsForTier(
    [rmrEvidence],
    Constants.Prestige.indexOf(TierSlug.LEAGUE_ADVANCED),
  ).length,
  1,
  'RMR evidence should qualify at the Advanced tier',
);
assert.equal(
  filterOfficialScoutingMapsForTier(
    [rmrEvidence],
    Constants.Prestige.indexOf(TierSlug.LEAGUE_PRO),
  ).length,
  0,
  'RMR LAN evidence should not be upgraded to Pro evidence',
);
const recentOfficialMaps = [
  {
    matchId: 103,
    date: '2026-04-09T00:00:00.000Z',
    rating: 1.16,
    tierPrestige: 1,
    competitionPrestige: 1.5,
    eventPrestige: 1.8,
    lan: true,
  },
  {
    matchId: 102,
    date: '2026-04-08T00:00:00.000Z',
    rating: 1.2,
    tierPrestige: 1.4,
    competitionPrestige: 1.15,
    eventPrestige: 1.61,
    lan: false,
  },
  {
    matchId: 101,
    date: '2026-04-07T00:00:00.000Z',
    rating: 1.43,
    tierPrestige: 0.8,
    competitionPrestige: 1,
    eventPrestige: 0.8,
    lan: false,
  },
  {
    matchId: 104,
    date: '2026-04-06T00:00:00.000Z',
    rating: 1.35,
    tierPrestige: 1.2,
    competitionPrestige: 1,
    eventPrestige: 1.44,
    lan: true,
  },
];
const proEvidenceMaps = filterOfficialScoutingMapsForTier(
  recentOfficialMaps,
  Constants.Prestige.indexOf(TierSlug.LEAGUE_PRO),
);
assert.deepEqual(
  proEvidenceMaps.map((row) => row.matchId),
  [103, 102],
  'Pro scouting must use Pro or elite-event evidence, not lower-tier or LAN-inflated stats',
);
const proEvidence = summarizeOfficialScoutingMaps(
  proEvidenceMaps,
  new Date('2026-04-10T00:00:00.000Z'),
);
assert.ok(proEvidence.rating != null && proEvidence.rating < 1.25);
assert.equal(hasMinimumOfficialScoutingEvidence(proEvidence), false);
assert.equal(
  hasMinimumOfficialScoutingEvidence(
    summarizeOfficialScoutingMaps(
      [
        ...proEvidenceMaps,
        {
          matchId: 102,
          date: '2026-04-08T00:00:00.000Z',
          rating: 1.18,
          tierPrestige: 1.4,
          competitionPrestige: 1.15,
          eventPrestige: 1.61,
          lan: false,
        },
        {
          matchId: 104,
          date: '2026-04-07T00:00:00.000Z',
          rating: 1.22,
          tierPrestige: 1.4,
          competitionPrestige: 1.15,
          eventPrestige: 1.61,
          lan: false,
        },
        {
          matchId: 104,
          date: '2026-04-07T00:00:00.000Z',
          rating: 1.19,
          tierPrestige: 1.4,
          competitionPrestige: 1.15,
          eventPrestige: 1.61,
          lan: false,
        },
      ],
      new Date('2026-04-10T00:00:00.000Z'),
    ),
  ),
  true,
  'Comparable evidence needs at least five maps across two matches',
);
assert.deepEqual(
  getOfficialScoutingPlan({ evidence: zeroEvidence, quality: 0, transferListed: false }),
  { band: 'inactive', weeklyChance: 0, seasonMin: 0, seasonMax: 0 },
);
const lowPlan = getOfficialScoutingPlan({
  evidence: oneMatchEvidence,
  quality: 0.2,
  transferListed: false,
});
assert.equal(lowPlan.band, 'low');
assert.equal(lowPlan.seasonMax, 1);
assert.ok(lowPlan.weeklyChance >= 0.5 && lowPlan.weeklyChance <= 2);
const strongLanQuality = getOfficialScoutingQuality({
  evidence: {
    maps: 20,
    matches: 8,
    rating: 1.3,
    daysSinceLastMatch: 3,
    lanMapShare: 0.8,
    eventPrestige: 1.5,
  },
  promotionCount: 1,
  titleReputation: 1.5,
  majorWinner: false,
});
const staleQuality = getOfficialScoutingQuality({
  evidence: {
    maps: 20,
    matches: 8,
    rating: 1.3,
    daysSinceLastMatch: 120,
    lanMapShare: 0.8,
    eventPrestige: 1.5,
  },
  promotionCount: 1,
  titleReputation: 1.5,
  majorWinner: false,
});
assert.ok(strongLanQuality > 0.75);
assert.ok(staleQuality < strongLanQuality);
const exceptionalPlan = getOfficialScoutingPlan({
  evidence: {
    maps: 20,
    matches: 8,
    rating: 1.3,
    daysSinceLastMatch: 3,
    lanMapShare: 0.8,
    eventPrestige: 1.5,
  },
  quality: strongLanQuality,
  transferListed: false,
});
assert.equal(exceptionalPlan.band, 'exceptional');
assert.equal(exceptionalPlan.seasonMin, 4);
assert.equal(exceptionalPlan.seasonMax, 6);
assert.ok(exceptionalPlan.weeklyChance >= 9 && exceptionalPlan.weeklyChance <= 13);
assert.equal(hasOfficialScoutingCapacity(exceptionalPlan, 5), true);
assert.equal(hasOfficialScoutingCapacity(exceptionalPlan, 6), false);
const listedPlan = getOfficialScoutingPlan({
  evidence: oneMatchEvidence,
  quality: 0.2,
  transferListed: true,
});
assert.equal(listedPlan.band, 'strong');
assert.equal(listedPlan.seasonMax, 4);
assert.equal(hasOfficialScoutingCapacity(listedPlan, 4), false);
const stalePlan = getOfficialScoutingPlan({
  evidence: {
    maps: 20,
    matches: 8,
    rating: 1.3,
    daysSinceLastMatch: 120,
    lanMapShare: 0.8,
    eventPrestige: 1.5,
  },
  quality: staleQuality,
  transferListed: false,
});
assert.equal(stalePlan.band, 'low');
assert.equal(stalePlan.seasonMax, 1);
assert.equal(
  getPassiveCareerLevel({
    permanentStints: 0,
    peakTier: null,
    majorWinner: false,
    prestige: Constants.Prestige,
  }),
  'BEGINNER',
);
assert.equal(
  getPassiveCareerLevel({
    permanentStints: 1,
    peakTier: Constants.Prestige.indexOf(TierSlug.LEAGUE_MAIN),
    majorWinner: false,
    prestige: Constants.Prestige,
  }),
  TierSlug.LEAGUE_MAIN,
);
assert.equal(
  getPassiveCareerLevel({
    permanentStints: 1,
    peakTier: Constants.Prestige.indexOf(TierSlug.LEAGUE_OPEN),
    majorWinner: true,
    prestige: Constants.Prestige,
  }),
  TierSlug.LEAGUE_PRO,
);
assert.deepEqual(getPassiveTierWeights({ level: 'BEGINNER', attention: 1 }), {
  [TierSlug.LEAGUE_OPEN]: 100,
});
assert.deepEqual(getPassiveTierWeights({ level: TierSlug.LEAGUE_MAIN, attention: 0.8 }), {
  [TierSlug.LEAGUE_INTERMEDIATE]: 1,
  [TierSlug.LEAGUE_MAIN]: 65,
  [TierSlug.LEAGUE_ADVANCED]: 34,
});
assert.ok(
  getPassivePermanentOfferChance({
    level: TierSlug.LEAGUE_ADVANCED,
    attention: 0.8,
    permanentStints: 3,
  }) >
    getPassivePermanentOfferChance({
      level: 'BEGINNER',
      attention: 0.5,
      permanentStints: 0,
    }),
);

// --- Which divisions can scout the player ---------------------------------
const [OPEN, INTERMEDIATE, MAIN, ADVANCED, PRO] = Constants.Prestige.map((_, index) => index);
const marketNow = new Date('2026-06-01T00:00:00.000Z');
const noMainRegion = Constants.LeagueTierDisabledByFederation[Constants.FederationSlug.ESPORTS_ASIA];
let nextMatchId = 1000;
function createMaps(tierSlug: TierSlug, count: number, rating = 1.1) {
  const tierPrestige = getOfficialScoutingTierMultiplier(tierSlug);
  const competitionPrestige = getOfficialScoutingCompetitionPrestige(tierSlug, '');
  return Array.from({ length: count }, (_, index) => ({
    matchId: nextMatchId++,
    date: new Date(marketNow.getTime() - (index + 1) * 3 * 86_400_000),
    rating,
    tierPrestige,
    competitionPrestige,
    eventPrestige: tierPrestige * competitionPrestige,
    lan: false,
  }));
}
function resolveMarket(
  peakTier: number | null,
  rows: ReturnType<typeof createMaps>,
  options: { disabledTiers?: TierSlug[]; majorWinner?: boolean } = {},
) {
  const majorWinner = options.majorWinner ?? false;
  return resolveOfficialScoutingMarket({
    rows,
    level: getPassiveCareerLevel({
      permanentStints: peakTier == null ? 0 : 1,
      peakTier,
      majorWinner,
      prestige: Constants.Prestige,
    }),
    disabledTiers: options.disabledTiers ?? [],
    now: marketNow,
    promotionCount: 0,
    titleReputation: 0,
    majorWinner,
  });
}
function assertMarket(
  market: ReturnType<typeof resolveMarket>,
  expectedTiers: number[],
  message: string,
) {
  assert.deepEqual(Object.keys(market.tierWeights).map(Number), expectedTiers, message);
  const { weeklyChance } = getOfficialScoutingPlan({
    evidence: market.evidence,
    quality: market.quality,
    transferListed: false,
  });
  assert.ok(weeklyChance > 0, `${message}: chance must be above zero`);
  expectedTiers.forEach((tier) => assert.ok(market.evidenceByTier[tier], message));
}

// League play alone reaches the next division, judged on a reduced rating.
const openMarket = resolveMarket(OPEN, createMaps(TierSlug.LEAGUE_OPEN, 14));
assertMarket(openMarket, [OPEN, INTERMEDIATE], 'Open league play');
assert.equal(openMarket.evidenceTierIdx, OPEN, 'Own-level maps set the weekly chance');
assert.ok(Math.abs(openMarket.evidenceByTier[OPEN].rating! - 1.1) < 1e-9);
assert.ok(Math.abs(openMarket.evidenceByTier[INTERMEDIATE].rating! - 0.99) < 1e-9);
assertMarket(
  resolveMarket(MAIN, createMaps(TierSlug.LEAGUE_MAIN, 14)),
  [INTERMEDIATE, MAIN, ADVANCED],
  'Main league play',
);
assertMarket(
  resolveMarket(ADVANCED, createMaps(TierSlug.LEAGUE_ADVANCED, 14)),
  [MAIN, ADVANCED, PRO],
  'Advanced league play',
);

// Career drops that previously blocked every offer.
assertMarket(
  resolveMarket(MAIN, createMaps(TierSlug.LEAGUE_OPEN, 14)),
  [INTERMEDIATE],
  'Peak Main, now in Open',
);
assertMarket(
  resolveMarket(ADVANCED, createMaps(TierSlug.LEAGUE_INTERMEDIATE, 14)),
  [MAIN],
  'Peak Advanced, now in Intermediate',
);
assertMarket(
  resolveMarket(PRO, createMaps(TierSlug.LEAGUE_MAIN, 14)),
  [ADVANCED],
  'Peak Pro, now in Main',
);
assertMarket(
  resolveMarket(OPEN, createMaps(TierSlug.LEAGUE_MAIN, 14), { majorWinner: true }),
  [ADVANCED],
  'Major winner, now in Main',
);
assertMarket(
  resolveMarket(PRO, createMaps(TierSlug.LEAGUE_OPEN, 14)),
  [OPEN],
  'Peak Pro, now in Open: fall back to the supported tier, never Pro',
);
assertMarket(
  resolveMarket(PRO, createMaps(TierSlug.LEAGUE_INTERMEDIATE, 14)),
  [INTERMEDIATE],
  'Peak Pro, now in Intermediate',
);

// Asia and Oceania have no Intermediate or Main: Open sits below Advanced.
const regionalMarket = resolveMarket(ADVANCED, createMaps(TierSlug.LEAGUE_OPEN, 14), {
  disabledTiers: noMainRegion,
});
assertMarket(regionalMarket, [ADVANCED], 'Asia: Advanced peak with Open maps');
assert.ok(
  Math.abs(regionalMarket.evidenceByTier[ADVANCED].rating! - 1.1 * 0.9 ** 3) < 1e-9,
  'The rating reduction covers every division skipped by the region',
);

// Enough own-level maps must not be diluted or inflated by lower-tier maps.
const proWithFarmedMaps = resolveMarket(PRO, [
  ...createMaps(TierSlug.LEAGUE_PRO, 6, 0.8),
  ...createMaps(TierSlug.LEAGUE_ADVANCED, 14, 1.6),
]);
assert.equal(proWithFarmedMaps.evidenceTierIdx, PRO);
assert.ok(Math.abs(proWithFarmedMaps.evidenceByTier[PRO].rating! - 0.8) < 1e-9);

// The minimum sample of five maps across two matches still applies.
assert.deepEqual(resolveMarket(null, createMaps(TierSlug.LEAGUE_OPEN, 4)).tierWeights, {});
assert.deepEqual(resolveMarket(PRO, []).tierWeights, {});
assertMarket(
  resolveMarket(null, createMaps(TierSlug.LEAGUE_OPEN, 5)),
  [OPEN],
  'Beginner with five trial maps',
);

console.log('passive scouting tests passed');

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

console.log('passive scouting tests passed');

import assert from 'node:assert/strict';
import {
  getAcademyIntegrityFieldSize,
  getAcademyMeritCoachMessage,
  getAcademyMeritPromotion,
  getAcademyVacancyDecisionScore,
  getAcademyRecruitmentAgeScore,
  getAcademyUserClause,
  isAcademyAgeMoveAllowed,
  shouldPromoteAcademyPlayer,
} from './academy-system';

assert.equal(getAcademyIntegrityFieldSize(32, 0), 0);
assert.equal(getAcademyIntegrityFieldSize(32, 16), 16);
assert.equal(getAcademyIntegrityFieldSize(32, 40), 32);

assert.equal(
  shouldPromoteAcademyPlayer({
    academy: { id: 1, age: 19, role: 'RIFLER', rating: 1.26, maps: 20 },
    incumbent: { id: 2, age: 27, role: 'RIFLER', rating: 0.86, maps: 20 },
    academyTier: 1,
    parentTier: 3,
  }),
  true,
);

assert.equal(
  shouldPromoteAcademyPlayer({
    academy: { id: 1, age: 19, role: 'RIFLER', rating: 1.3, maps: 8 },
    incumbent: { id: 2, age: 30, role: 'RIFLER', rating: 0.82, maps: 24 },
    academyTier: 1,
    parentTier: 3,
  }),
  false,
);

assert.equal(
  shouldPromoteAcademyPlayer({
    academy: { id: 1, age: 20, role: 'RIFLER', rating: 1.4, maps: 20 },
    incumbent: { id: 2, age: 29, role: 'RIFLER', rating: 1.06, maps: 20 },
    academyTier: 1,
    parentTier: 3,
  }),
  true,
);

assert.equal(isAcademyAgeMoveAllowed(27, [{ age: 29 }]), false);
assert.ok(
  getAcademyRecruitmentAgeScore({ age: 18, isRegen: true, currentRoster: [] }) >
    getAcademyRecruitmentAgeScore({ age: 23, currentRoster: [] }),
);
assert.equal(getAcademyUserClause({ role: 'AWPER', clubConfidence: 'guarantee' }).target, 1.45);
const iglTarget = getAcademyUserClause({
  role: 'IGL',
  incumbentRating: 1.06,
  clubConfidence: 'guarantee',
}).target!;
assert.ok(iglTarget >= 0.85 && iglTarget <= 1);

const academyVacancyScore = getAcademyVacancyDecisionScore({
  xp: 70,
  rating: 1.15,
  maps: 20,
  compatibilityScore: 5,
  academyPlayer: true,
});
assert.ok(
  getAcademyVacancyDecisionScore({
    xp: 84,
    rating: 1.22,
    maps: 20,
    compatibilityScore: 5,
  }) > academyVacancyScore,
  'a clearly stronger outside replacement should beat the academy option',
);
assert.ok(
  academyVacancyScore >
    getAcademyVacancyDecisionScore({
      xp: 72,
      rating: 1.08,
      maps: 20,
      compatibilityScore: 5,
    }),
  'a good academy fit should beat a merely comparable outside replacement',
);

const merit = (
  rating: number,
  incumbents: Parameters<typeof getAcademyMeritPromotion>[0]['incumbents'],
  overrides: Partial<Parameters<typeof getAcademyMeritPromotion>[0]['academy']> = {},
  academyTier = 1,
) =>
  getAcademyMeritPromotion({
    academy: { id: 1, age: 22, role: 'RIFLER', rating, maps: 20, ...overrides },
    incumbents,
    academyTier,
    parentTier: 3,
  });
const solidRifler = { id: 2, age: 25, role: 'RIFLER', rating: 1.05, maps: 20 };
const weakRifler = { id: 3, age: 25, role: 'RIFLER', rating: 0.92, maps: 20 };
const starSniper = { id: 4, age: 25, role: 'SNIPER', rating: 1.4, maps: 20 };

assert.equal(merit(1.3, [solidRifler, weakRifler, starSniper])?.incumbentId, weakRifler.id);
assert.equal(merit(1.24, [weakRifler]), null, 'below the merit floor');
assert.equal(merit(1.5, [weakRifler], { maps: 19 }), null, 'too few maps');
assert.equal(merit(1.26, [solidRifler]), null, 'weaker opposition is discounted');
assert.ok(merit(1.26, [solidRifler], {}, 2), 'a smaller division gap is discounted less');
assert.ok(merit(1.5, [starSniper], { role: 'AWPER' }), 'a senior star can still be displaced');
assert.equal(merit(1.5, [solidRifler], { role: 'AWPER' })?.incumbentId, null, 'open AWP spot');
assert.ok(merit(1.3, [{ ...solidRifler, rating: null, maps: 0 }]), 'missing senior stats');
assert.equal(merit(1.1, [weakRifler], { role: 'IGL', winRate: 0.5 }), null);
assert.ok(merit(1.1, [weakRifler], { role: 'IGL', winRate: 0.8 }), 'IGLs earn it by winning');
assert.notEqual(
  getAcademyMeritCoachMessage({ playerName: 'a', parentName: 'b', hasGuarantee: true }),
  getAcademyMeritCoachMessage({ playerName: 'a', parentName: 'b', hasGuarantee: false }),
);

console.log('academy-system tests passed');

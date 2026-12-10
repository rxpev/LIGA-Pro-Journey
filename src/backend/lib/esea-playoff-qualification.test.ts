import assert from 'node:assert/strict';
import { EseaPlayoffStanding, selectEseaPlayoffQualifiers } from './esea-playoff-qualification';

function makeGroupStandings(groupCount: number, teamsPerGroup: number): EseaPlayoffStanding[] {
  return Array.from({ length: teamsPerGroup }, (_, rank) =>
    Array.from({ length: groupCount }, (_, groupIndex) => ({
      teamId: groupIndex * teamsPerGroup + rank + 1,
      group: groupIndex + 1,
      groupPosition: rank + 1,
    })),
  ).flat();
}

function groupCounts(standings: EseaPlayoffStanding[]) {
  return standings.reduce<Record<number, number>>((counts, standing) => {
    counts[standing.group] = (counts[standing.group] || 0) + 1;
    return counts;
  }, {});
}

assert.deepEqual(
  groupCounts(selectEseaPlayoffQualifiers(makeGroupStandings(4, 10), 16)),
  { 1: 4, 2: 4, 3: 4, 4: 4 },
  'Europe and Americas Open qualify four teams from each of four groups',
);
assert.deepEqual(
  groupCounts(selectEseaPlayoffQualifiers(makeGroupStandings(2, 10), 8)),
  { 1: 4, 2: 4 },
  'two-group Open, Main, and Advanced formats qualify four per group',
);
assert.deepEqual(
  groupCounts(selectEseaPlayoffQualifiers(makeGroupStandings(2, 10), 16)),
  { 1: 8, 2: 8 },
  'Europe and Americas Advanced qualify eight teams from each group',
);

const allThreeGroupStandings = makeGroupStandings(3, 10);
const thirdPlaceTeams = allThreeGroupStandings.filter((standing) => standing.groupPosition === 3);
const orderedThirdPlaceTeams = [thirdPlaceTeams[2], thirdPlaceTeams[0], thirdPlaceTeams[1]];
const threeGroupStandings = [
  ...allThreeGroupStandings.filter((standing) => standing.groupPosition < 3),
  ...orderedThirdPlaceTeams,
  ...allThreeGroupStandings.filter((standing) => standing.groupPosition > 3),
];
const bestThirdPlaceTeamIds = orderedThirdPlaceTeams.slice(0, 2).map((standing) => standing.teamId);
const eightTeamField = selectEseaPlayoffQualifiers(threeGroupStandings, 8);
assert.equal(eightTeamField.length, 8);
assert.deepEqual(
  eightTeamField
    .filter((standing) => standing.groupPosition === 3)
    .map((standing) => standing.teamId),
  bestThirdPlaceTeamIds,
  'three-group eight-team formats use overall results to choose the two best third-place finishers',
);

const tiedFourthPlaceStandings = [
  { teamId: 1, group: 1, groupPosition: 1 },
  { teamId: 2, group: 2, groupPosition: 1 },
  { teamId: 3, group: 1, groupPosition: 2 },
  { teamId: 4, group: 2, groupPosition: 2 },
  { teamId: 5, group: 1, groupPosition: 3 },
  { teamId: 6, group: 2, groupPosition: 3 },
  { teamId: 7, group: 1, groupPosition: 4 },
  { teamId: 8, group: 1, groupPosition: 4 },
  { teamId: 9, group: 2, groupPosition: 4 },
];
assert.deepEqual(
  selectEseaPlayoffQualifiers(tiedFourthPlaceStandings, 8).map((standing) => standing.teamId),
  [1, 2, 3, 4, 5, 6, 7, 9],
  'a tied group cutoff is resolved in GroupStage result order without changing the per-group quota',
);

const oceAdvancedStandings = makeGroupStandings(2, 8).filter((standing) => standing.teamId <= 15);
assert.deepEqual(
  groupCounts(selectEseaPlayoffQualifiers(oceAdvancedStandings, 8)),
  { 1: 4, 2: 4 },
  'Oceania Advanced keeps four qualifiers per group with an uneven group size',
);

assert.deepEqual(selectEseaPlayoffQualifiers([], 8), []);
assert.deepEqual(selectEseaPlayoffQualifiers(makeGroupStandings(2, 10), 0), []);

import assert from 'node:assert/strict';
import {
  indexTopPlayerEditions,
  buildTopPlayersOfYearAnalysis,
  isTopPlayersOfYearMeaningfulPeak,
  isTopPlayersOfYearMeaningfulWeakness,
} from './news';
import { Constants } from '@liga/shared';
import { analyseTopPlayers, getRankingComponents } from './news-top-players';
import { getRegionalSeasons } from './news-top-players-regions';

type TopPlayerFixture = Parameters<typeof buildTopPlayersOfYearAnalysis>[0];
type TopPlayerEventFixture = NonNullable<Parameters<typeof isTopPlayersOfYearMeaningfulPeak>[0]>;

const basePlayer: TopPlayerFixture = {
  playerId: 1,
  playerName: 'testPlayer',
  playerAvatar: null,
  playerCountryCode: 'dk',
  playerAge: 22,
  playerRole: 'RIFLER',
  teamId: 10,
  teamName: 'Test Team',
  teamBlazon: null,
  maps: 45,
  actualMaps: 45,
  actualRating: 1.2,
  notableRating: 1.2,
  score: 100,
  mvpCount: 0,
  eliteMaps: 24,
  bigEventMaps: 30,
  bigEventRating: 1.19,
  pressureRating: 1.18,
  strongEventCount: 3,
  weakEventCount: 2,
  bestEvent: null,
  weakEvent: null,
  teams: [{ id: 10, name: 'Test Team', blazon: null, maps: 45 }],
  mvpTournaments: [],
  trophies: [],
};

const belowBaselineMajor: TopPlayerEventFixture = {
  competitionId: 100,
  name: 'the Major',
  maps: 7,
  placement: 9,
  rating: 1.05,
};

assert.equal(
  isTopPlayersOfYearMeaningfulPeak(belowBaselineMajor, basePlayer),
  false,
  'a below-baseline Major should not be selected as a defining peak',
);

assert.equal(
  isTopPlayersOfYearMeaningfulWeakness(belowBaselineMajor, basePlayer),
  true,
  'a below-baseline prestige event can be selected as an important weakness',
);

const firstSeasonArticle = buildTopPlayersOfYearAnalysis(
  {
    ...basePlayer,
    weakEventCount: 3,
  },
  14,
  2026,
);

assert.doesNotMatch(
  firstSeasonArticle,
  /first LIGA Top 20 appearance|fresh name|reaches the year-end list for the first time/i,
  'first save year should not emit first-appearance boilerplate',
);

assert.doesNotMatch(
  firstSeasonArticle,
  /3 weaker|3 dips|3 strong|usual threshold|notable-event/i,
  'weakness counts should not leak directly into prose',
);

const weakEventArticle = buildTopPlayersOfYearAnalysis(
  {
    ...basePlayer,
    weakEvent: belowBaselineMajor,
  },
  14,
  2027,
  {
    appearances: 1,
    bestRank: 16,
    firstYear: 2026,
    lastAppearance: { rank: 16, year: 2026 },
    previousYearRank: 16,
    years: [2026],
  },
);

assert.match(
  weakEventArticle,
  /the Major|1\.05/,
  'important weaknesses should be grounded in concrete event evidence',
);

function scoredPlayer(overrides: Partial<TopPlayerFixture> = {}) {
  const p = { ...basePlayer, ...overrides };
  const components = getRankingComponents({
    ...p,
    mvpPoints: p.mvpTournaments.reduce((sum, m) => sum + m.weight, 0),
    consistentEvents: p.consistentEvents || 0,
    oppositionFactor: 0,
    weightedMaps: 80,
  });
  return {
    ...p,
    components,
    score: Object.values(components).reduce((sum, v) => sum + v, 0),
  };
}

const longSeason = scoredPlayer({
  bigEventMaps: 73,
  eliteMaps: 73,
  maps: 80,
  actualMaps: 80,
  bigEventRating: 1.2,
});
const shortSeason = scoredPlayer({
  playerId: 2,
  playerName: 'Challenger',
  bigEventMaps: 16,
  eliteMaps: 16,
  bigEventRating: 1.23,
});
assert.ok(longSeason.score > shortSeason.score);
const compare = (p: TopPlayerFixture, below: TopPlayerFixture) =>
  buildTopPlayersOfYearAnalysis(p, 1, 2029, undefined, { below });
assert.match(compare(longSeason, shortSeason), /16 maps there.*73/);
assert.equal(longSeason.components.bigMaps, 28);
assert.equal(longSeason.components.eliteMaps, 16);
const capped = scoredPlayer({
  ...shortSeason,
  bigEventMaps: 30,
  eliteMaps: 30,
  bigEventRating: 1.19,
});
assert.doesNotMatch(compare(longSeason, capped), /larger sample|extra credit|experience/);
const tied = { ...shortSeason, score: longSeason.score };
assert.doesNotMatch(compare(longSeason, tied), /Challenger/);

const award = { competitionId: 5, name: 'Grand Cup', weight: 30 };
const mvp = scoredPlayer({ mvpCount: 1, mvpTournaments: [award] });
const rival = scoredPlayer({
  playerId: 2,
  playerName: 'Runner-up',
  bigEventRating: 1.28,
});
assert.ok(mvp.score > rival.score && mvp.score - 30 < rival.score);
assert.match(compare(mvp, rival), /Without the MVP award/);
assert.doesNotMatch(compare({ ...mvp, components: undefined }, rival), /would have finished/);

const event = (id: number, value: number, maps: number): TopPlayerEventFixture => ({
  competitionId: id,
  name: 'Cup ' + id,
  rating: value,
  maps,
  placement: null,
  date: new Date(2029, id, 1),
});
const regionalStage = (
  playerId: number,
  maps: number,
  rating: number,
  slug = 'league:advanced',
) => ({
  playerId,
  maps,
  ratingSum: maps * rating,
  primaryTierSlug: slug,
  federationSlug: 'asia',
  firstDate: new Date(2029, 2, 1),
  latestDate: new Date(2029, 3, 1),
});
const circuits = getRegionalSeasons([
  regionalStage(1, 12, 1.2),
  regionalStage(1, 4, 1.4, 'league:advanced:playoffs'),
  regionalStage(2, 9, 1.41),
  regionalStage(3, 8, 1.252),
  regionalStage(4, 7, 1.99),
  regionalStage(5, 15, 1.8, 'league:open'),
  { ...regionalStage(6, 20, 1.8), federationSlug: 'europa' },
  regionalStage(7, 12, 2.0, 'iem:cologne:open-qualifier'),
  ...Array.from({ length: 14 }, (_, i) => regionalStage(10 + i, 8, 1.0)),
]);
const regionalSeason = circuits.get(1);
assert.equal(regionalSeason.maps, 16);
assert.equal(regionalSeason.rating, 1.25);
assert.equal(regionalSeason.betterRated, 1);
assert.equal(regionalSeason.fieldSize, 17);
assert.ok(!circuits.has(4) && !circuits.has(7));
const internationalStop = { ...event(8, 1.36, 15), firstDate: new Date(2029, 8, 1) };
const regionalPlayer = {
  ...basePlayer,
  bigEventMaps: 15,
  bigEventRating: 1.36,
  regionalSeason,
  bigEvents: [internationalStop],
};
const regionalStory = buildTopPlayersOfYearAnalysis(regionalPlayer, 10, 2029);
assert.match(
  regionalStory,
  /ESEA Advanced Asia.*1\.25.*16 maps.*only one of the 17.*When his chance came.*Cup 8.*1\.36/s,
);
assert.doesNotMatch(
  buildTopPlayersOfYearAnalysis(
    { ...regionalPlayer, regionalSeason: { ...regionalSeason, maps: 4 } },
    10,
    2029,
  ),
  /ESEA Advanced Asia/,
);
const lateRegionalSeason = {
  ...regionalSeason,
  firstDate: new Date(2029, 10, 1),
  latestDate: new Date(2029, 11, 1),
};
assert.match(
  buildTopPlayersOfYearAnalysis(
    { ...regionalPlayer, regionalSeason: lateRegionalSeason },
    10,
    2029,
  ),
  /Cup 8.*Later in the season.*ESEA Advanced Asia/s,
);
assert.doesNotMatch(
  buildTopPlayersOfYearAnalysis(
    { ...regionalPlayer, bigEvents: [{ ...internationalStop, firstDate: null }] },
    10,
    2029,
  ),
  /When his chance came|Later in the season/,
);
const highFloor = {
  ...basePlayer,
  actualRating: 1.42,
  bigEventRating: 1.42,
  bigEvents: [event(1, 1.28, 10), event(2, 1.45, 10), event(3, 1.53, 10)],
};
assert.equal(isTopPlayersOfYearMeaningfulWeakness(highFloor.bigEvents[0], highFloor), false);
assert.match(buildTopPlayersOfYearAnalysis(highFloor, 1, 2029), /never fell below 1.28/);
assert.doesNotMatch(
  buildTopPlayersOfYearAnalysis({ ...highFloor, bigEventMaps: 50 }, 1, 2029),
  /never fell below/,
);
assert.equal(isTopPlayersOfYearMeaningfulPeak(event(9, 1.65, 1), basePlayer), false);
const sparse = buildTopPlayersOfYearAnalysis(
  {
    ...basePlayer,
    pressureMaps: 0,
    pressureRating: 1.55,
    rmrEvent: event(3, 1.17, 6),
  },
  20,
  2029,
);
assert.doesNotMatch(sparse, /Cup 3|playoffs|MVP|appearance|trophy|undefined/);
assert.match(
  buildTopPlayersOfYearAnalysis({ ...basePlayer, rmrEvent: event(3, 1.55, 6) }, 20, 2029),
  /Cup 3/,
);

const transferred: TopPlayerFixture = {
  ...basePlayer,
  teams: [
    { id: 10, name: 'Team A', maps: 25, blazon: null },
    { id: 11, name: 'Team B', maps: 20, blazon: null },
  ],
};
assert.match(
  buildTopPlayersOfYearAnalysis(transferred, 14, 2029),
  /25 maps.*Team A.*20 for.*Team B/,
);
const badScore = {
  ...basePlayer,
  signatureMatch: {
    ...event(3, 1.65, 3),
    stage: 'semi-final',
    opponentTeamId: 20,
    opponentTeamName: 'Opponents',
    round: 2,
    totalRounds: 3,
    teamScore: 2,
    opponentScore: 1,
    won: false,
  },
};
const series = buildTopPlayersOfYearAnalysis(badScore, 3, 2029);
assert.match(series, /semi-final.*series against/);
assert.doesNotMatch(series, /2-1|win over|loss to/);

const stage = (id: number, tierSlug: string, month: number) => ({
  competitionId: id,
  competitionSeason: 4,
  competitionLocation: 'Berlin, DE',
  competitionOrganizer: 'LIGA',
  federationSlug: 'world',
  tierSlug,
  matchDate: new Date(2029, month, 1),
  competitionStatus: Constants.CompetitionStatus.COMPLETED,
});
const group = stage(10, Constants.TierSlug.IEM_COLOGNE_GROUP_A, 5);
const finals = stage(12, Constants.TierSlug.IEM_COLOGNE_PLAYOFFS, 5);
const firstEdition = indexTopPlayerEditions([group, finals]);
assert.equal(firstEdition.editionById.get(10), firstEdition.editionById.get(12));
const repeated = indexTopPlayerEditions([
  group,
  finals,
  { ...finals, competitionId: 13, matchDate: new Date(2029, 10, 1) },
]);
assert.equal(new Set(repeated.editionById.values()).size, 3);
assert.notEqual(repeated.eventNameById.get(12), repeated.eventNameById.get(13));
const standalone = indexTopPlayerEditions([
  stage(21, Constants.TierSlug.BLAST_FINALS, 2),
  stage(22, Constants.TierSlug.BLAST_FINALS, 9),
]);
assert.notEqual(standalone.editionById.get(21), standalone.editionById.get(22));

// A season with many available facts still gets one developed story. Only a
// series from the defining tournament can illustrate that tournament.
const cup = { ...event(5, 1.43, 12), name: 'Summer Masters', teamId: 10 };
const otherCup = { ...event(6, 1.08, 18), name: 'Winter Open', teamId: 10 };
const titlePlayer: TopPlayerFixture = {
  ...basePlayer,
  bestEvent: cup,
  weakEvent: otherCup,
  rmrEvent: { ...event(7, 1.64, 8), name: 'Routine RMR' },
  mvpCount: 1,
  mvpTournaments: [{ ...award, name: cup.name }],
  trophies: [{ competitionId: 5, name: cup.name, teamId: 10, teamName: 'Test Team', weight: 1.9 }],
  bigEvents: [cup, otherCup],
  signatureMatch: badScore.signatureMatch,
};
const focused = buildTopPlayersOfYearAnalysis(titlePlayer, 1, 2029);
assert.match(focused, /Summer Masters.*MVP/s);
assert.doesNotMatch(focused, /Winter Open|Routine RMR|Opponents/);
const ownFinal = {
  ...badScore.signatureMatch,
  competitionId: 5,
  name: cup.name,
  stage: 'grand final',
  rating: 1.62,
  won: true,
};
const related = buildTopPlayersOfYearAnalysis(
  { ...titlePlayer, bigEvents: [{ ...cup, playoffSeries: ownFinal }, otherCup] },
  1,
  2029,
);
assert.match(related, /grand final.*1\.62.*2-1 win/s);
const unrelated = buildTopPlayersOfYearAnalysis(
  {
    ...titlePlayer,
    bigEvents: [{ ...cup, playoffSeries: { ...ownFinal, competitionId: 77 } }, otherCup],
  },
  1,
  2029,
);
assert.doesNotMatch(unrelated, /grand final|Opponents/);

const field = Array.from({ length: 20 }, (_, i) =>
  scoredPlayer({
    playerId: i + 1,
    playerName: 'Player ' + (i + 1),
    bigEventRating: 1.4 - i / 100,
  }),
);
const article = analyseTopPlayers(field, 2029, new Map());
assert.equal(article.summary, 'Test Team take all three places on the podium.');
const separateTeams = field.map((p, i) => ({ ...p, teamId: i + 1, teamName: 'Team ' + (i + 1) }));
const fourFromR2 = separateTeams.map((p, i) =>
  i >= 5 && i < 9 ? { ...p, teamId: 99, teamName: 'R2' } : p,
);
assert.equal(
  analyseTopPlayers(fourFromR2, 2029, new Map()).summary,
  "Four R2 players make this year's Top 20.",
);
assert.equal(
  analyseTopPlayers(separateTeams, 2029, new Map()).summary,
  'Player 1 takes first place ahead of Player 2.',
);
assert.equal(
  analyseTopPlayers(
    separateTeams.map((p, i) => ({ ...p, mvpCount: i < 3 ? 1 : 0 })),
    2029,
    new Map(),
  ).summary,
  'All three players on the podium won a tournament MVP this season.',
);
assert.equal(article?.profiles.length, 20);
const firstOutside = scoredPlayer({ playerId: 21, playerName: 'cmtry', consistentEvents: 2 });
const lastIn = scoredPlayer({ playerId: 20, playerName: 'z4kr', consistentEvents: 3 });
const cutoff = buildTopPlayersOfYearAnalysis(lastIn, 20, 2029, undefined, { below: firstOutside });
assert.match(cutoff, /three big events\. \[cmtry\]\(\/players\?playerId=21\) did so at two and missed the Top 20 by one place/);
const tiedOutside = { ...field[19], playerId: 21, playerName: 'cmtry' };
const tiedEdition = analyseTopPlayers(field, 2029, new Map(), tiedOutside);
assert.match(tiedEdition.profiles[19], /\[cmtry\].*finished 21st/);
assert.doesNotMatch(article.profiles[19], /finished 21st|missed the Top 20/);
assert.deepEqual(analyseTopPlayers(field, 2029, new Map()), article);
assert.match(article.profiles[0], /highest rating/);
assert.equal(analyseTopPlayers(field.slice(1), 2029, new Map()), null);
assert.equal(analyseTopPlayers([field[1], ...field.slice(1)], 2029, new Map()), null);
assert.equal(analyseTopPlayers([...field].reverse(), 2029, new Map()), null);
assert.equal(
  analyseTopPlayers([{ ...field[0], score: NaN }, ...field.slice(1)], 2029, new Map()),
  null,
);
assert.equal(
  analyseTopPlayers([{ ...field[0], bigEventMaps: 7 }, ...field.slice(1)], 2029, new Map()),
  null,
);
assert.equal(
  analyseTopPlayers(
    [{ ...field[0], score: field[0].score + 1 }, ...field.slice(1)],
    2029,
    new Map(),
  ),
  null,
);

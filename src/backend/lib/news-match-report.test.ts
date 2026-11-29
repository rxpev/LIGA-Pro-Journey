import assert from 'node:assert/strict';
import { Constants } from '@liga/shared';
import { buildBlastFinalsDailyArticle } from './news-blast-finals';
import {
  buildMatchReport,
  classifyMap,
  classifySeries,
  MatchReportInput,
  MatchReportTeam,
  MatchReportTemplateSession,
} from './news-match-report';
import { getNationalTeamReference } from './news-team-nationality';

const alpha = {
  id: 1,
  name: 'Alpha',
  nationality: { code: 'br', labels: ['the Brazilians', 'the Brazilian side'] },
};
const bravo = {
  id: 2,
  name: 'Bravo',
  nationality: { code: 'ru', labels: ['the Russians', 'the Russian side'] },
};

function series(scores: Array<[number, number]>, mapWinners?: number[]): MatchReportInput {
  const winners = mapWinners || scores.map(() => alpha.id);
  const alphaWins = winners.filter((id) => id === alpha.id).length;
  return {
    id: scores.reduce((seed, score) => seed * 31 + score[0] * 2 + score[1], 17),
    winner: alpha,
    loser: bravo,
    winnerScore: alphaWins,
    loserScore: scores.length - alphaWins,
    maps: scores.map(([winnerScore, loserScore], index) => ({
      name: `de_map_${index + 1}`,
      winner: winners[index] === alpha.id ? alpha : bravo,
      loser: winners[index] === alpha.id ? bravo : alpha,
      winnerScore,
      loserScore,
    })),
  };
}

assert.equal(
  classifySeries(
    series([
      [13, 11],
      [16, 14],
    ]),
  ),
  'close',
);
assert.equal(
  classifySeries(
    series([
      [13, 10],
      [13, 11],
    ]),
  ),
  'close',
);
assert.equal(
  classifySeries(
    series([
      [13, 8],
      [13, 9],
    ]),
  ),
  'normal',
);
assert.equal(
  classifySeries(
    series([
      [13, 3],
      [13, 5],
    ]),
  ),
  'dominant',
);
assert.equal(
  classifySeries(
    series(
      [
        [13, 2],
        [13, 2],
        [13, 2],
      ],
      [1, 2, 1],
    ),
  ),
  'normal',
);
assert.equal(classifyMap(series([[16, 14]]).maps[0]), 'overtime');

const session = new MatchReportTemplateSession();
const introductions = Array.from(
  { length: 4 },
  (_, index) =>
    buildMatchReport(
      {
        ...series([
          [13, 8],
          [13, 9],
        ]),
        id: index + 1,
      },
      session,
    ).paragraphs[0],
);
assert.equal(new Set(introductions).size, 4, 'series prose should be selected without replacement');

const consecutiveSeries = series([
  [13, 9],
  [13, 6],
]);
const plainAlpha: MatchReportTeam = { id: alpha.id, name: alpha.name, nationality: null };
const plainBravo: MatchReportTeam = { id: bravo.id, name: bravo.name, nationality: null };
const consecutiveMapReport = buildMatchReport({
  ...consecutiveSeries,
  winner: plainAlpha,
  loser: plainBravo,
  maps: consecutiveSeries.maps.map((map) => ({
    ...map,
    winner: map.winner.id === alpha.id ? plainAlpha : plainBravo,
    loser: map.loser.id === alpha.id ? plainAlpha : plainBravo,
  })),
});
assert.match(
  consecutiveMapReport.paragraphs[1],
  /They then|They followed|also went their way|where they prevailed|completed the series|finishing touch/,
);
assert.equal(
  (consecutiveMapReport.paragraphs[1].match(/\[Alpha\]\(\/teams\?teamId=1\)/g) || []).length,
  1,
  'consecutive map prose should name the winner once before using a continuation',
);

const compactThreeMapSeries = buildMatchReport({
  ...series(
    [
      [13, 8],
      [13, 6],
      [16, 12],
    ],
    [alpha.id, bravo.id, alpha.id],
  ),
  detail: 'compact',
});
assert.match(compactThreeMapSeries.paragraphs[1], /Map 1/);
assert.match(compactThreeMapSeries.paragraphs[1], /Map 2/);
assert.match(compactThreeMapSeries.paragraphs[1], /Map 3/);
assert.match(compactThreeMapSeries.paragraphs[1], /13-6/);

const nationalityVariant = buildMatchReport(
  series(
    [
      [13, 8],
      [13, 9],
      [13, 7],
    ],
    [alpha.id, bravo.id, alpha.id],
  ),
).paragraphs.join(' ');
assert.match(nationalityVariant, /the Brazilians|The Brazilians/);
assert.match(nationalityVariant, /the Brazilian side|The Brazilian side/);
assert.doesNotMatch(nationalityVariant, /\[(?:the|The) Brazilian/);
const internationalOpponent: MatchReportTeam = { ...bravo, nationality: null };
const internationalSeries = series(
  [
    [13, 8],
    [13, 9],
    [13, 7],
  ],
  [alpha.id, bravo.id, alpha.id],
);
const versusInternational = buildMatchReport({
  ...internationalSeries,
  loser: internationalOpponent,
  maps: internationalSeries.maps.map((map) => ({
    ...map,
    winner: map.winner.id === bravo.id ? internationalOpponent : map.winner,
    loser: map.loser.id === bravo.id ? internationalOpponent : map.loser,
  })),
}).paragraphs.join(' ');
assert.match(versusInternational, /the Brazilians|The Brazilians/);
assert.match(versusInternational, /the Brazilian side|The Brazilian side/);
for (let id = 1; id <= 40; id += 1) {
  const paragraphs = buildMatchReport({
    ...series([
      [13, 3],
      [13, 5],
    ]),
    id,
  }).paragraphs;
  assert.equal(
    paragraphs.some((paragraph) => /(^|[.!?]\s+)the\s/.test(paragraph.trim())),
    false,
    `nationality reference must be capitalized at sentence start (match ${id})`,
  );
}
const sameNationOpponent = {
  ...bravo,
  nationality: { code: 'br', labels: ['the Brazilians', 'the Brazilian side'] },
};
assert.doesNotMatch(
  buildMatchReport({
    ...series([
      [13, 8],
      [13, 9],
    ]),
    loser: sameNationOpponent,
    maps: series([
      [13, 8],
      [13, 9],
    ]).maps.map((map) => ({
      ...map,
      loser: sameNationOpponent,
    })),
  }).paragraphs.join(' '),
  /the Brazilians/,
);
assert.equal(getNationalTeamReference({ code: 'eu', name: 'Europe' }), null);
assert.deepEqual(getNationalTeamReference({ code: 'BR', name: 'Brazil' }), {
  code: 'br',
  labels: ['the Brazilians', 'the Brazilian side'],
});
assert.deepEqual(getNationalTeamReference({ code: 'SA', name: 'Saudi Arabia' }), {
  code: 'sa',
  labels: ['the Saudis', 'the Saudi side'],
});

const upperFinal = {
  ...series([
    [13, 8],
    [13, 10],
  ]),
  id: 10,
  date: new Date('2026-03-11T12:00:00.000Z'),
  payload: JSON.stringify({ s: Constants.BracketIdentifier.UPPER, r: 3, m: 1 }),
  roundLabel: 'Upper final',
};
const lowerMatch = {
  ...series(
    [
      [13, 11],
      [13, 9],
      [13, 7],
    ],
    [1, 2, 1],
  ),
  id: 11,
  date: new Date('2026-03-11T15:00:00.000Z'),
  payload: JSON.stringify({ s: Constants.BracketIdentifier.LOWER, r: 2, m: 1 }),
  roundLabel: 'Lower round 2',
};
const article = buildBlastFinalsDailyArticle({
  competition: { id: 7, name: 'BLAST Finals Berlin 2026', city: 'Berlin' },
  publishedAt: new Date('2026-03-11T20:00:00.000Z'),
  matches: [upperFinal, lowerMatch],
  upcoming: [
    {
      id: 12,
      date: new Date('2026-03-12T12:00:00.000Z'),
      roundLabel: 'Lower semi-finals',
      teams: [alpha, null],
    },
    {
      id: 13,
      date: new Date('2026-03-12T15:00:00.000Z'),
      roundLabel: 'Lower semi-finals',
      teams: [
        { ...alpha, flagCode: 'br' },
        { ...bravo, flagCode: 'ru' },
      ],
    },
  ],
});

assert.match(article.headline, /Alpha reach grand final/);
assert.match(article.headline, /Bravo eliminated/);
assert.match(article.body, /5-6th place/);
assert.match(article.body, /\$41,250/);
assert.doesNotMatch(article.body, /TBD/);
assert.match(article.body, /:flag_br: \[Alpha\].+vs\. :flag_ru: \[Bravo\]/);
assert.equal((article.body.match(/::match-panel\{matchId=\d+\}/g) || []).length, 2);
assert.match(article.body, /\/teams\?teamId=1/);
assert.match(article.body, /\/competitions\?competitionId=7/);
assert.doesNotMatch(article.body, /\[[A-Z_]+\]|undefined|null/);

const grandFinal = {
  ...series([
    [13, 9],
    [13, 7],
  ]),
  id: 20,
  date: new Date('2026-03-14T15:00:00.000Z'),
  payload: JSON.stringify({ s: Constants.BracketIdentifier.LOWER, r: 5, m: 1 }),
  roundLabel: 'Grand final',
};
const finalArticle = buildBlastFinalsDailyArticle({
  competition: { id: 7, name: 'BLAST Finals Berlin 2026', city: 'Berlin' },
  publishedAt: grandFinal.date,
  matches: [grandFinal],
  upcoming: [],
});
assert.equal(finalArticle.headline, 'Alpha win BLAST Finals Berlin 2026');
assert.match(
  finalArticle.body,
  /crowned champions|secure the title|with the trophy|emerge as champions/,
);
assert.match(finalArticle.body, /\$300,000/);
assert.match(finalArticle.body, /\$135,000/);

console.log('news match report tests passed');

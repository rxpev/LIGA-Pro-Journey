import assert from 'node:assert/strict';
import {
  buildEslProLeagueGroupArticle,
  buildEslProLeaguePlayoffArticle,
  EslProLeagueMatch,
  EslProLeagueStanding,
} from './news-esl-pro-league';

function team(id: number, name: string, elo: number, code = 'br', adjective = 'Brazilian') {
  return {
    id,
    name,
    elo,
    nationality: { code, labels: [`the ${adjective} side`] },
  };
}

function match(
  id: number,
  winner: ReturnType<typeof team>,
  loser: ReturnType<typeof team>,
  group?: number,
  roundLabel = 'Round of 16',
  round = 1,
): EslProLeagueMatch {
  return {
    id,
    date: new Date(`2026-08-${String(10 + Math.min(id, 18)).padStart(2, '0')}T12:00:00Z`),
    group,
    round,
    roundLabel,
    winner,
    loser,
    winnerScore: 2,
    loserScore: 0,
    maps: [
      { name: 'de_mirage', winner, loser, winnerScore: 13, loserScore: 8 },
      { name: 'de_inferno', winner, loser, winnerScore: 13, loserScore: 6 },
    ],
  };
}

const standings: EslProLeagueStanding[] = [];
const groupMatches: EslProLeagueMatch[] = [];
for (let group = 1; group <= 8; group += 1) {
  const nationality = group === 8 ? (['cn', 'Chinese'] as const) : (['br', 'Brazilian'] as const);
  const teams = [
    team(group * 10 + 1, `Winner ${group}`, 1700 + group, ...nationality),
    team(group * 10 + 2, `Runner-up ${group}`, 1650 + group, ...nationality),
    team(group * 10 + 3, `Third ${group}`, 1600 + group, ...nationality),
    team(group * 10 + 4, `Fourth ${group}`, 1550 + group, ...nationality),
  ];
  standings.push(
    ...teams.map((entry, index) => ({
      group,
      position: index + 1,
      wins: index < 2 ? 2 : index === 2 ? 1 : 0,
      losses: index < 2 ? index : 2,
      team: entry,
    })),
  );
  groupMatches.push(
    match(group, teams[0], teams[3], group),
    match(group + 20, teams[1], teams[2], group),
  );
  if (group === 1) {
    groupMatches.push(
      match(101, teams[0], teams[1], group, 'Qualification match', 2),
      match(102, teams[2], teams[3], group, 'Elimination match', 2),
      match(103, teams[1], teams[2], group, 'Decider match', 3),
    );
  }
}

const groups = buildEslProLeagueGroupArticle({
  competition: { id: 7, name: 'ESL Pro League 2026', city: 'Malta' },
  matches: groupMatches,
  standings,
});

assert.match(groups.headline, /ESL Pro League 2026/);
assert.match(groups.summary, /16 teams advanced/);
assert.match(groups.body, /## Group A/);
assert.match(groups.body, /## Group H/);
assert.match(groups.body, /playoff field/i);
assert.match(groups.body, /Brazilian derby|fellow Brazilian side|all-Brazilian encounter/);
assert.match(groups.body, /Chinese derby|fellow Chinese side|all-Chinese encounter/);
assert.equal(groups.body.match(/::article-divider/g)?.length, 8);
assert.equal(groups.body.match(/::match-panel/g)?.length, 3);
assert.doesNotMatch(groups.body, /::match-panel\{matchId=1\}/);

const underdog = team(100, 'Underdogs', 1500, 'cn', 'Chinese');
const favorite = team(101, 'Favorites', 1800, 'us', 'American');
const playoffs = buildEslProLeaguePlayoffArticle({
  competition: { id: 8, name: 'ESL Pro League 2026', city: 'Malta' },
  matches: [match(50, underdog, favorite, undefined, 'Grand final')],
});

assert.match(playoffs.headline, /Underdogs/);
assert.match(playoffs.body, /upset|underdogs|pre-match pecking order|overturned expectations/i);
assert.match(playoffs.body, /champions|trophy belongs|lift the ESL Pro League trophy/);

const semifinals = buildEslProLeaguePlayoffArticle({
  competition: { id: 8, name: 'ESL Pro League 2026', city: 'Malta' },
  matches: [
    match(51, team(110, 'Vitality', 1900), team(111, 'FaZe', 1800), undefined, 'Semifinal'),
    match(52, team(112, 'Spirit', 1880), team(113, 'TYLOO', 1700), undefined, 'Semifinal'),
  ],
});

assert.equal(
  semifinals.summary,
  'Vitality and Spirit advanced as FaZe and TYLOO were eliminated from the title race.',
);
assert.doesNotMatch(semifinals.summary, /\[[^\]]+\]\(/);

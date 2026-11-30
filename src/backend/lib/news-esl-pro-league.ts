import { Constants } from '@liga/shared';
import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTeam,
  MatchReportTemplateSession,
} from './news-match-report';

export type EslProLeagueMatch = MatchReportInput & {
  date: Date;
  group?: number;
  round: number;
  roundLabel: string;
};

export type EslProLeagueStanding = {
  group: number;
  position: number;
  wins: number;
  losses: number;
  team: MatchReportTeam;
};

export type EslProLeagueGroupArticleInput = {
  competition: { id: number; name: string; city: string };
  matches: EslProLeagueMatch[];
  standings: EslProLeagueStanding[];
};

export type EslProLeaguePlayoffArticleInput = {
  competition: { id: number; name: string; city: string };
  matches: EslProLeagueMatch[];
};

const GROUP_TRANSITIONS = [
  ['In the first advancement series,', 'With an early playoff place available,'],
  ['In the elimination match,', 'With tournament survival at stake,'],
  ['With the final playoff place on the line,', 'The group concluded as'],
];

const PLAYOFF_TRANSITIONS = [
  'Meanwhile,',
  'Elsewhere,',
  'Later in the day,',
  'In the other series,',
];

function teamLink(team: { id: number; name: string }) {
  return `[${team.name}](/teams?teamId=${team.id})`;
}

function competitionLink(input: { competition: { id: number; name: string } }) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function joinNames(teams: Array<{ id: number; name: string }>) {
  const names = teams.map(teamLink);
  if (names.length < 2) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function groupLabel(group: number) {
  return `Group ${String.fromCharCode(64 + group)}`;
}

function nationalityAdjective(team: MatchReportTeam) {
  return (
    team.nationality?.labels
      .find((label) => label.endsWith(' side'))
      ?.replace(/^the\s+/i, '')
      .replace(/\s+side$/i, '') || null
  );
}

function openingRoundSummary(matches: EslProLeagueMatch[]) {
  const results = matches.map((match) => {
    const winner = teamLink(match.winner);
    const loser = teamLink(match.loser);
    const score = `${match.winnerScore}-${match.loserScore}`;
    const sameNation =
      match.winner.nationality?.code &&
      match.winner.nationality.code === match.loser.nationality?.code;
    const nationality = sameNation ? nationalityAdjective(match.winner) : null;
    return nationality
      ? `${winner} won the ${nationality} derby against ${loser}, ${score}`
      : `${winner} defeated ${loser} ${score}`;
  });
  if (!results.length) return '';
  const joined =
    results.length === 1
      ? results[0]
      : `${results.slice(0, -1).join('; ')}, while ${results.at(-1)}`;
  return `${joined}. The winners moved into the qualification match and the defeated sides dropped into the elimination series.`;
}

function groupNarrative(
  standings: EslProLeagueStanding[],
  session: MatchReportTemplateSession,
  seed: string,
) {
  const [winner, runnerUp, third, fourth] = standings;
  if (!winner || !runnerUp) return '';
  const templates = [
    `[WINNER] topped the section with a [WINNER_RECORD] record, while [RUNNER_UP] recovered to claim the second playoff berth. [ELIMINATED] were eliminated from the tournament.`,
    `[WINNER] emerged as the group winner after going [WINNER_RECORD]. [RUNNER_UP] joined them in the playoffs, leaving [ELIMINATED] on the outside.`,
    `The two playoff tickets went to [WINNER] and [RUNNER_UP]. The former completed a [WINNER_RECORD] run through the group, while [ELIMINATED] saw their campaigns end.`,
    `[WINNER] navigated the group without a series defeat at [WINNER_RECORD], and [RUNNER_UP] secured the remaining place in the knockout stage. [ELIMINATED] bowed out.`,
  ];
  const template = session.pick('epl:group-summary', templates, seed);
  return template
    .replace('[WINNER]', teamLink(winner.team))
    .replace('[RUNNER_UP]', teamLink(runnerUp.team))
    .replace('[WINNER_RECORD]', `${winner.wins}-${winner.losses}`)
    .replace('[ELIMINATED]', joinNames([third, fourth].filter(Boolean).map((entry) => entry.team)));
}

function upsetSummary(matches: EslProLeagueMatch[]) {
  return matches
    .filter(
      (match) =>
        match.loser.elo != null &&
        match.winner.elo != null &&
        Number(match.loser.elo) - Number(match.winner.elo) >= 100,
    )
    .sort(
      (left, right) =>
        Number(right.loser.elo) -
        Number(right.winner.elo) -
        (Number(left.loser.elo) - Number(left.winner.elo)),
    )[0];
}

function joinPlainNames(teams: Array<{ name: string }>) {
  const names = teams.map((team) => team.name);
  if (names.length < 2) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export function buildEslProLeagueGroupArticle(input: EslProLeagueGroupArticleInput) {
  const session = new MatchReportTemplateSession();
  const qualifiers = input.standings.filter((standing) => standing.position <= 2);
  const eliminated = input.standings.filter((standing) => standing.position > 2);
  const surprise = upsetSummary(input.matches);
  const headlineVariants = [
    `${input.competition.name} playoff field set after group stage`,
    `${input.competition.name} groups conclude as 16 teams advance`,
    `Sixteen remain as ${input.competition.name} group stage ends`,
  ];
  const headline = session.pick(
    'epl:groups-headline',
    headlineVariants,
    String(input.competition.id),
  );
  const summary = surprise
    ? `${qualifiers.length} teams advanced from eight groups, with ${surprise.winner.name}'s victory over ${surprise.loser.name} among the stage's standout upsets.`
    : `${qualifiers.length} teams advanced from eight groups as the field was cut in half ahead of the playoffs.`;
  const chapters: string[] = [];
  let hasGroupChapter = false;

  for (let group = 1; group <= 8; group += 1) {
    const standings = input.standings
      .filter((entry) => entry.group === group)
      .sort((left, right) => left.position - right.position);
    const matches = input.matches
      .filter((match) => match.group === group)
      .sort(
        (left, right) => left.round - right.round || left.date.getTime() - right.date.getTime(),
      );
    if (!standings.length && !matches.length) continue;

    if (hasGroupChapter) chapters.push('::article-divider');
    chapters.push(`## ${groupLabel(group)}`);
    hasGroupChapter = true;
    chapters.push(groupNarrative(standings, session, `${input.competition.id}:${group}`));
    const openingMatches = matches.filter((match) => match.round <= 1);
    const decidingMatches = matches.filter((match) => match.round > 1);
    chapters.push(openingRoundSummary(openingMatches));
    decidingMatches.forEach((match, index) => {
      const winnerPosition = standings.find((entry) => entry.team.id === match.winner.id)?.position;
      const loserPosition = standings.find((entry) => entry.team.id === match.loser.id)?.position;
      const transitionIndex =
        match.round >= 3 ? 2 : winnerPosition === 1 ? 0 : loserPosition === 4 ? 1 : index;
      const report = buildMatchReport(
        {
          ...match,
          transition: session.pick(
            `epl:group-transition:${transitionIndex}`,
            GROUP_TRANSITIONS[Math.min(transitionIndex, GROUP_TRANSITIONS.length - 1)],
            `${match.id}:${group}:${index}`,
          ),
          detail: 'compact',
          internationalEvent: true,
        },
        session,
      );
      chapters.push(...report.paragraphs, `::match-panel{matchId=${match.id}}`);
    });
    const groupQualifiers = standings.slice(0, 2).map((entry) => entry.team);
    if (groupQualifiers.length === 2) {
      chapters.push(
        `${joinNames(groupQualifiers)} therefore move on to the single-elimination playoffs, while the other two teams turn their attention to the remainder of the season.`,
      );
    }
  }

  const conclusion = `${joinNames(qualifiers.map((entry) => entry.team))} make up the 16-team playoff field. ${eliminated.length} teams have been eliminated after the opening phase.`;
  return {
    headline,
    summary,
    body: [
      `# ${headline}`,
      `The group stage of ${competitionLink(input)} has concluded${input.competition.city ? ` in ${input.competition.city}` : ''}, reducing the 32-team field to 16. Each of the eight four-team groups produced two playoff sides after a compact double-elimination-style Swiss phase.`,
      ...chapters,
      '::article-divider',
      '## Playoff field confirmed',
      conclusion,
    ].join('\n\n'),
  };
}

function playoffRound(match: EslProLeagueMatch) {
  const label = match.roundLabel.toLowerCase();
  if (label.includes('grand final') || label === 'final') return 'final';
  if (label.includes('semi')) return 'semifinal';
  if (label.includes('quarter')) return 'quarterfinal';
  return 'round-of-16';
}

function playoffOutcome(
  input: EslProLeaguePlayoffArticleInput,
  match: EslProLeagueMatch,
  session: MatchReportTemplateSession,
) {
  const winner = session.referenceTeam(match.winner, match.loser, { capitalize: true });
  const loser = session.referenceTeam(match.loser, match.winner);
  const round = playoffRound(match);
  const templates = {
    final: [
      `${winner} are crowned champions of ${competitionLink(input)}, with ${loser} finishing as runners-up.`,
      `${winner} lift the ESL Pro League trophy after the victory, while ${loser} settle for second place.`,
      `${winner} complete their ESL Pro League run with the title; ${loser} finish one victory short.`,
      `The trophy belongs to ${winner}, who bring ${loser}'s title bid to an end in the grand final.`,
    ],
    semifinal: [
      `${winner} book a place in the ESL Pro League grand final. ${loser} bow out in 3rd–4th place.`,
      `${winner} advance to the title decider, bringing ${loser}'s run to an end in the semifinals.`,
      `${winner} are one series from the EPL title after eliminating ${loser} in the final four.`,
      `The result sends ${winner} into the grand final and leaves ${loser} with a 3rd–4th-place finish.`,
    ],
    quarterfinal: [
      `${winner} move into the semifinals, while ${loser} exit ESL Pro League in 5th–8th place.`,
      `${winner} remain in the title race and reach the final four; ${loser} are eliminated in the quarterfinals.`,
      `${winner} secure a semifinal berth, ending ${loser}'s EPL campaign in the last eight.`,
      `The victory keeps ${winner}'s trophy challenge alive and sends ${loser} home in 5th–8th place.`,
    ],
    'round-of-16': [
      `${winner} reach the quarterfinals, while ${loser} are eliminated in 9th–16th place.`,
      `${winner} survive the opening playoff round to make the last eight, ending ${loser}'s campaign.`,
      `${winner} pass their first knockout test and advance to the quarterfinals; ${loser} bow out in the round of 16.`,
      `The last-eight place goes to ${winner}, with ${loser}'s EPL run ending at the first playoff hurdle.`,
    ],
  } as const;
  return session.pick(`epl:playoff-outcome:${round}`, [...templates[round]], String(match.id));
}

export function buildEslProLeaguePlayoffArticle(input: EslProLeaguePlayoffArticleInput) {
  const session = new MatchReportTemplateSession();
  const ordered = [...input.matches].sort((left, right) => left.id - right.id);
  const round = playoffRound(ordered[0]);
  const winners = ordered.map((match) => match.winner);
  const losers = ordered.map((match) => match.loser);
  const final = round === 'final' ? ordered[0] : null;
  const headline = final
    ? session.pick(
        'epl:final-headline',
        [
          `${final.winner.name} win ${input.competition.name}`,
          `${final.winner.name} crowned ESL Pro League champions`,
          `${final.winner.name} lift ESL Pro League trophy in ${input.competition.city}`,
        ],
        String(final.id),
      )
    : round === 'semifinal'
      ? session.pick(
          'epl:semifinal-headline',
          [
            `${joinPlainNames(winners)} set up ESL Pro League grand final`,
            `${joinPlainNames(winners)} reach EPL title decider`,
            `ESL Pro League grand final set as ${joinPlainNames(winners)} advance`,
          ],
          ordered.map((match) => match.id).join(':'),
        )
      : session.pick(
          `epl:${round}-headline`,
          [
            `${joinPlainNames(winners)} advance in ESL Pro League playoffs`,
            `${joinPlainNames(winners)} survive ${round.replace(/-/g, ' ')} stage at EPL`,
            `ESL Pro League field narrows as ${joinPlainNames(winners)} move on`,
          ],
          ordered.map((match) => match.id).join(':'),
        );
  const summary = final
    ? `${final.winner.name} defeated ${final.loser.name} ${final.winnerScore}-${final.loserScore} in the grand final to lift the trophy.`
    : `${joinPlainNames(winners)} advanced as ${joinPlainNames(losers)} were eliminated from the title race.`;
  const introduction = final
    ? `${competitionLink(input)} reached its conclusion with the final two teams contesting the title${input.competition.city ? ` in ${input.competition.city}` : ''}.`
    : `The ${round.replace(/-/g, ' ')} stage of ${competitionLink(input)} ${round === 'round-of-16' ? 'got under way' : 'continued'}, with every series now carrying immediate elimination.`;
  const paragraphs = ordered.flatMap((match, index) => {
    const report = buildMatchReport(
      {
        ...match,
        transition:
          index === 0
            ? ''
            : session.pick('epl:playoff-transition', PLAYOFF_TRANSITIONS, `${match.id}:${index}`),
        detail: ordered.length > 2 ? 'compact' : 'expanded',
        internationalEvent: true,
      },
      session,
    );
    return [
      ...report.paragraphs,
      playoffOutcome(input, match, session),
      `::match-panel{matchId=${match.id}}`,
    ];
  });
  const prizePool = Constants.PrizePool[Constants.TierSlug.LEAGUE_PRO_PLAYOFFS];
  const championPrize = Math.round((prizePool.total * (prizePool.distribution[0] || 0)) / 100);
  const conclusion = final
    ? `${teamLink(final.winner)} finish the event as champions and take home $${new Intl.NumberFormat('en-US').format(championPrize)}.`
    : '';
  return {
    headline,
    summary,
    body: [`# ${headline}`, introduction, ...paragraphs, conclusion].filter(Boolean).join('\n\n'),
  };
}

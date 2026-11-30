import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTemplateSession,
} from './news-match-report';

export type EventFinalArticleInput = {
  competition: { id: number; name: string; city?: string | null };
  match: MatchReportInput;
  winnerPrize: number;
  runnerUpPrize: number;
};

function teamLink(team: { id: number; name: string }) {
  return `[${team.name}](/teams?teamId=${team.id})`;
}

function competitionLink(input: EventFinalArticleInput) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function money(value: number) {
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)}`;
}

export function buildEventFinalArticle(input: EventFinalArticleInput) {
  const session = new MatchReportTemplateSession();
  const report = buildMatchReport({ ...input.match, detail: 'expanded' }, session);
  const headline = `${input.match.winner.name} win ${input.competition.name}`;
  const summary = `${input.match.winner.name} defeated ${input.match.loser.name} ${input.match.winnerScore}-${input.match.loserScore} in the grand final to claim the title.`;
  const conclusion = `${teamLink(input.match.winner)} are crowned champions and take home ${money(input.winnerPrize)}, while ${teamLink(input.match.loser)} finish as runners-up with ${money(input.runnerUpPrize)}.`;

  return {
    headline,
    summary,
    body: [
      `# ${headline}`,
      `${competitionLink(input)} concluded with ${teamLink(input.match.winner)} and ${teamLink(input.match.loser)} contesting the title in the grand final${input.competition.city ? ` in ${input.competition.city}` : ''}.`,
      ...report.paragraphs,
      conclusion,
      `::match-panel{matchId=${input.match.id}}`,
    ].join('\n\n'),
  };
}

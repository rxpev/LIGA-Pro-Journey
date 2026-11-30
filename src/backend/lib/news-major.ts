import { Constants } from '@liga/shared';
import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTemplateSession,
} from './news-match-report';

export type MajorStage = 'challengers' | 'legends' | 'champions';

export type MajorDailyMatch = MatchReportInput & {
  payload: string;
  round: number;
  roundLabel: string;
  winnerRecord?: { wins: number; losses: number };
  loserRecord?: { wins: number; losses: number };
};

export type MajorArticleInput = {
  competition: { id: number; name: string; city: string };
  stage: MajorStage;
  stageComplete: boolean;
  matches: MajorDailyMatch[];
};

const TRANSITIONS = ['Meanwhile,', 'Elsewhere,', 'In another series,', 'Later in the round,'];

function teamLink(team: { id: number; name: string }) {
  return `[${team.name}](/teams?teamId=${team.id})`;
}

function competitionLink(input: MajorArticleInput) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function stageLabel(stage: MajorStage) {
  if (stage === 'challengers') return 'Challengers Stage';
  if (stage === 'legends') return 'Legends Stage';
  return 'Champions Stage';
}

function destination(stage: MajorStage) {
  return stage === 'challengers' ? 'Legends Stage' : 'Major playoffs';
}

function reference(
  session: MatchReportTemplateSession,
  team: MajorDailyMatch['winner'],
  opponent: MajorDailyMatch['loser'],
  capitalize = false,
) {
  return session.referenceTeam(team, opponent, { capitalize });
}

function swissOutcome(
  match: MajorDailyMatch,
  stage: MajorStage,
  session: MatchReportTemplateSession,
) {
  const winnerRecord = match.winnerRecord || { wins: 0, losses: 0 };
  const loserRecord = match.loserRecord || { wins: 0, losses: 0 };
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);

  if (winnerRecord.wins >= 3) {
    const route = `${winnerRecord.wins}-${winnerRecord.losses}`;
    const verb =
      stage === 'challengers'
        ? 'advance to the Legends Stage'
        : 'secure a place in the Major playoffs';
    if (loserRecord.losses >= 3) {
      return `${winner()} complete a ${route} run to ${verb}. ${reference(session, match.loser, match.winner, true)} are eliminated at ${loserRecord.wins}-${loserRecord.losses}.`;
    }
    return `${winner()} complete a ${route} run to ${verb}, while ${loser()} move into the ${loserRecord.wins}-${loserRecord.losses} pool.`;
  }
  if (loserRecord.losses >= 3) {
    return `${winner()} stay in contention at ${winnerRecord.wins}-${winnerRecord.losses}, while ${loser()} are eliminated after falling to ${loserRecord.wins}-${loserRecord.losses}.`;
  }
  return `${winner()} move into the ${winnerRecord.wins}-${winnerRecord.losses} pool, with ${loser()} dropping to ${loserRecord.wins}-${loserRecord.losses}.`;
}

function prize(position: number) {
  const pool = Constants.PrizePool[Constants.TierSlug.MAJOR_CHAMPIONS_STAGE];
  return Math.round((pool.total * (pool.distribution[position - 1] || 0)) / 100);
}

function money(value: number) {
  return `$${new Intl.NumberFormat('en-US').format(value)}`;
}

function playoffRound(match: MajorDailyMatch) {
  const label = match.roundLabel.toLowerCase();
  if (label.includes('grand final') || label === 'final') return 'final';
  if (label.includes('semi')) return 'semifinal';
  return 'quarterfinal';
}

function swissPool(match: MajorDailyMatch) {
  const winnerRecord = match.winnerRecord || { wins: 1, losses: 0 };
  const loserRecord = match.loserRecord || { wins: 0, losses: 1 };
  const winnerBefore = {
    wins: Math.max(0, winnerRecord.wins - 1),
    losses: winnerRecord.losses,
  };
  const loserBefore = {
    wins: loserRecord.wins,
    losses: Math.max(0, loserRecord.losses - 1),
  };
  const winnerLabel = `${winnerBefore.wins}-${winnerBefore.losses}`;
  const loserLabel = `${loserBefore.wins}-${loserBefore.losses}`;
  return {
    key: winnerLabel === loserLabel ? winnerLabel : `${winnerLabel} vs. ${loserLabel}`,
    wins: Math.max(winnerBefore.wins, loserBefore.wins),
    losses: Math.min(winnerBefore.losses, loserBefore.losses),
  };
}

function playoffOutcome(match: MajorDailyMatch, session: MatchReportTemplateSession) {
  const round = playoffRound(match);
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);
  if (round === 'final') {
    return `${winner()} are crowned Major champions and take home ${money(prize(1))}, while ${loser()} finish as runners-up with ${money(prize(2))}.`;
  }
  if (round === 'semifinal') {
    return `${winner()} book a place in the Major grand final. ${reference(session, match.loser, match.winner, true)} bow out in 3rd–4th place, earning ${money(prize(3))}.`;
  }
  return `${winner()} advance to the Major semifinals, while ${loser()} exit in 5th–8th place with ${money(prize(5))}.`;
}

function articleState(input: MajorArticleInput) {
  const qualified =
    input.stage === 'champions'
      ? []
      : input.matches.filter((match) => (match.winnerRecord?.wins || 0) >= 3);
  const eliminated =
    input.stage === 'champions'
      ? []
      : input.matches.filter((match) => (match.loserRecord?.losses || 0) >= 3);
  const round = Math.max(...input.matches.map((match) => match.round), 0);
  const playoffRoundName =
    input.stage === 'champions' && input.matches.length
      ? playoffRound(input.matches[0])
      : undefined;
  return { qualified, eliminated, round, playoffRoundName };
}

function headlineAndSummary(input: MajorArticleInput) {
  const state = articleState(input);
  const qualifiedNames = state.qualified.map((match) => match.winner.name);
  const eliminatedNames = state.eliminated.map((match) => match.loser.name);
  if (input.stage === 'champions') {
    if (state.playoffRoundName === 'final') {
      const final = input.matches[0];
      return {
        headline: `${final.winner.name} win ${input.competition.name}`,
        summary: `${final.winner.name} defeated ${final.loser.name} ${final.winnerScore}-${final.loserScore} in the grand final to become Major champions.`,
      };
    }
    const winners = input.matches.map((match) => match.winner.name);
    if (state.playoffRoundName === 'semifinal') {
      return {
        headline: `${joinNames(winners)} set up ${input.competition.name} grand final`,
        summary: `${joinNames(input.matches.map((match) => match.loser.name))} fell one series short of the Major title match.`,
      };
    }
    return {
      headline: `${joinNames(winners)} book ${input.competition.name} semifinal spots`,
      summary: `The Champions Stage got under way as the Major field was cut from eight teams to four.`,
    };
  }
  if (input.stageComplete) {
    return input.stage === 'challengers'
      ? {
          headline: `${input.competition.name} Challengers Stage concludes; Legends field set`,
          summary: `The final ${destination(input.stage)} places were decided as the opening Swiss stage reached its conclusion.`,
        }
      : {
          headline: `${input.competition.name} playoff bracket set as Legends Stage concludes`,
          summary: `Eight teams remain in the race for the Major title after the second Swiss stage came to an end.`,
        };
  }
  if (state.round === 1) {
    return {
      headline:
        input.stage === 'challengers'
          ? `${input.competition.name} gets under way`
          : `${input.competition.name} Legends Stage gets under way`,
      summary: `${stageLabel(input.stage)} opened with ${input.matches.length} matches as the first teams moved into the 1-0 pool.`,
    };
  }
  if (qualifiedNames.length) {
    return {
      headline: `${joinNames(qualifiedNames)} book ${destination(input.stage)} spots`,
      summary: eliminatedNames.length
        ? `${joinNames(eliminatedNames)} saw their Major campaigns come to an end in the same round.`
        : `${joinNames(qualifiedNames)} reached three wins to advance from the Swiss stage.`,
    };
  }
  if (eliminatedNames.length) {
    return {
      headline: `${joinNames(eliminatedNames)} eliminated from ${input.competition.name}`,
      summary: `The ${stageLabel(input.stage)} continued with survival on the line in the elimination pool.`,
    };
  }
  return {
    headline: `${input.competition.name} ${stageLabel(input.stage)} round ${state.round} recap`,
    summary: `The Swiss standings took shape as teams moved between the qualification and elimination pools.`,
  };
}

function introduction(input: MajorArticleInput) {
  const state = articleState(input);
  const event = competitionLink(input);
  if (input.stage === 'champions') {
    if (state.playoffRoundName === 'final') {
      return `${event} concluded with the two remaining teams contesting Counter-Strike’s biggest prize in the grand final.`;
    }
    if (state.playoffRoundName === 'semifinal') {
      return `The Champions Stage at ${event} reached the semifinals, with four teams competing for the two places in the Major grand final.`;
    }
    return `The Champions Stage at ${event} got under way with the quarterfinals as the eight surviving teams began the single-elimination title race.`;
  }
  if (input.stageComplete) {
    return `The ${stageLabel(input.stage)} at ${event} concluded with the last qualification and elimination series deciding the final shape of the ${destination(input.stage)} field.`;
  }
  if (state.round === 1) {
    return `The ${stageLabel(input.stage)} at ${event} got under way with the opening round of Swiss play.`;
  }
  return `The ${stageLabel(input.stage)} at ${event} continued with Swiss round ${state.round}, as teams moved closer to advancement or elimination.`;
}

export function buildMajorDailyArticle(input: MajorArticleInput) {
  const session = new MatchReportTemplateSession();
  const ordered = [...input.matches].sort((left, right) => {
    if (input.stage !== 'champions') {
      const leftPool = swissPool(left);
      const rightPool = swissPool(right);
      const poolOrder = rightPool.wins - leftPool.wins || leftPool.losses - rightPool.losses;
      if (poolOrder) return poolOrder;
    }
    const leftDecider =
      (left.winnerRecord?.wins || 0) >= 3 || (left.loserRecord?.losses || 0) >= 3 ? 0 : 1;
    const rightDecider =
      (right.winnerRecord?.wins || 0) >= 3 || (right.loserRecord?.losses || 0) >= 3 ? 0 : 1;
    return leftDecider - rightDecider || left.id - right.id;
  });
  let previousPool: string | undefined;
  let hasPoolSection = false;
  const paragraphs = ordered.flatMap((match, index) => {
    const pool = input.stage === 'champions' ? undefined : swissPool(match).key;
    const poolHeader =
      pool && pool !== previousPool
        ? `## ${pool === '0-0' ? 'Opening Matches' : `${pool} Matches`}`
        : null;
    const poolDivider = poolHeader && hasPoolSection ? '::article-divider' : null;
    if (poolHeader) hasPoolSection = true;
    previousPool = pool;
    const report = buildMatchReport(
      {
        ...match,
        transition:
          index === 0 || poolHeader
            ? ''
            : session.pick('major-transition', TRANSITIONS, `${match.id}:${index}`),
        detail: input.matches.length >= 3 ? 'compact' : 'expanded',
        internationalEvent: true,
      },
      session,
    );
    return [
      poolDivider,
      poolHeader,
      ...report.paragraphs,
      input.stage === 'champions'
        ? playoffOutcome(match, session)
        : swissOutcome(match, input.stage, session),
      `::match-panel{matchId=${match.id}}`,
    ].filter(Boolean) as string[];
  });
  const { headline, summary } = headlineAndSummary(input);
  return {
    headline,
    summary,
    body: [`# ${headline}`, introduction(input), ...paragraphs].join('\n\n'),
  };
}

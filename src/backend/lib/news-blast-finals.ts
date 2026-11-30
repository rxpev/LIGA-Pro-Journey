import { format } from 'date-fns';
import { Constants, Util } from '@liga/shared';
import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTemplateSession,
} from './news-match-report';

type BracketMatchId = { s?: number; r?: number; m?: number };

export type BlastFinalsDailyMatch = MatchReportInput & {
  date: Date;
  payload: string;
  roundLabel: string;
};

export type BlastFinalsFixture = {
  id: number;
  date: Date;
  roundLabel: string;
  teams: Array<{ id: number; name: string; flagCode?: string | null } | null>;
};

export type BlastFinalsArticleInput = {
  competition: {
    id: number;
    name: string;
    city: string;
    image?: string | null;
  };
  publishedAt: Date;
  matches: BlastFinalsDailyMatch[];
  upcoming: BlastFinalsFixture[];
};

const IMPLICATION_TEMPLATES = {
  upper: [
    '[WINNER] advance to the [NEXT_ROUND], while [LOSER] drop to the lower bracket.',
    'The result sees [WINNER] progress to the [NEXT_ROUND], with [LOSER] moving into the lower bracket.',
    '[WINNER] remain on the upper-bracket path to the title; [LOSER] will continue their campaign in the lower bracket.',
    '[WINNER] move on to the [NEXT_ROUND], while [LOSER] now face the prospect of elimination in the lower bracket.',
  ],
  eliminated: [
    'The defeat brings [LOSER]’s campaign in [LOCATION] to an end in [PLACEMENT] place[PRIZE].',
    '[LOSER] have been eliminated from the competition, departing in [PLACEMENT] place[PRIZE].',
    'The result sees [LOSER] leave the tournament in [PLACEMENT] place[PRIZE].',
    '[LOSER]’s tournament run comes to a close, with the side finishing in [PLACEMENT] place[PRIZE].',
  ],
  grandFinal: [
    '[WINNER] have secured their place in the grand final, while [LOSER] drop to the lower bracket final.',
    'The victory sees [WINNER] book the first spot in the title decider; [LOSER] will have another opportunity in the lower final.',
    '[WINNER] are through to the grand final of [TOURNAMENT], with [LOSER] moving into the lower bracket final.',
    '[WINNER] will compete for the title after the victory, while [LOSER] must take the lower-bracket route.',
  ],
  secondFinalist: [
    '[WINNER] have completed the grand final lineup and will face [OPPONENT] for the title.',
    'The victory sees [WINNER] book the remaining place in the title decider against [OPPONENT].',
    '[WINNER] are through to the grand final, where [OPPONENT] await.',
    '[WINNER] will compete for the title against [OPPONENT] following the victory.',
  ],
  champion: [
    '[WINNER] have been crowned champions of [TOURNAMENT].',
    'The victory sees [WINNER] secure the title in [LOCATION].',
    '[WINNER] conclude their campaign in [LOCATION] with the trophy.',
    '[WINNER] emerge as champions following their grand final victory.',
  ],
};

const TRANSITIONS = [
  '',
  'Elsewhere,',
  'Meanwhile,',
  'Attention then turned to the lower bracket, where',
  'In the day’s remaining encounter,',
];

function parseId(payload: string): BracketMatchId {
  try {
    return JSON.parse(payload) as BracketMatchId;
  } catch {
    return {};
  }
}

function teamLink(team: { id: number; name: string }) {
  return `[${team.name}](/teams?teamId=${team.id})`;
}

function competitionLink(input: BlastFinalsArticleInput) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.split(`[${key}]`).join(String(value)),
    template,
  );
}

function placementFor(id: BracketMatchId) {
  if (id.s !== Constants.BracketIdentifier.LOWER) return null;
  return ({ 1: '7-8th', 2: '5-6th', 3: '4th', 4: '3rd', 5: '2nd' } as Record<number, string>)[
    id.r || 0
  ];
}

function prizeFor(placement?: string | null) {
  if (!placement) return null;
  const index = Number.parseInt(placement, 10) - 1;
  const pool = Constants.PrizePool[Constants.TierSlug.BLAST_FINALS];
  const percent = pool?.distribution[index];
  if (!percent) return null;
  return Math.round((pool.total * percent) / 100);
}

function money(value: number) {
  return `$${new Intl.NumberFormat('en-US').format(value)}`;
}

function nextUpperRound(round: number) {
  return (
    ({ 1: 'upper bracket semi-finals', 2: 'upper final' } as Record<number, string>)[round] ||
    'next round'
  );
}

function implication(
  input: BlastFinalsArticleInput,
  match: BlastFinalsDailyMatch,
  session: MatchReportTemplateSession,
  knownFirstFinalist?: { id: number; name: string },
) {
  const id = parseId(match.payload);
  const render = (category: keyof typeof IMPLICATION_TEMPLATES) => {
    const template = session.pick(
      `implication:${category}`,
      IMPLICATION_TEMPLATES[category],
      String(match.id),
    );
    return fill(template, {
      WINNER: template.includes('[WINNER]')
        ? session.referenceTeam(match.winner, match.loser, {
            capitalize: template.startsWith('[WINNER]'),
          })
        : '',
      LOSER: template.includes('[LOSER]')
        ? session.referenceTeam(match.loser, match.winner, {
            capitalize: template.startsWith('[LOSER]'),
          })
        : '',
      LOCATION: input.competition.city || 'the host city',
      TOURNAMENT: competitionLink(input),
      NEXT_ROUND: nextUpperRound(id.r || 0),
      OPPONENT: knownFirstFinalist ? teamLink(knownFirstFinalist) : 'the upper bracket winner',
      PLACEMENT: placementFor(id) || '',
      PRIZE: '',
    });
  };

  if (id.s === Constants.BracketIdentifier.LOWER && id.r === 5) {
    return render('champion');
  }
  if (id.s === Constants.BracketIdentifier.LOWER && id.r === 4) {
    return [render('secondFinalist'), eliminationSentence(match, id, input, session)].join(' ');
  }
  if (id.s === Constants.BracketIdentifier.UPPER && id.r === 3) {
    return render('grandFinal');
  }
  if (id.s === Constants.BracketIdentifier.LOWER) {
    return eliminationSentence(match, id, input, session);
  }
  return render('upper');
}

function eliminationSentence(
  match: BlastFinalsDailyMatch,
  id: BracketMatchId,
  input: BlastFinalsArticleInput,
  session: MatchReportTemplateSession,
) {
  const placement = placementFor(id) || 'a confirmed';
  const prize = prizeFor(placement);
  const template = session.pick(
    'implication:eliminated',
    IMPLICATION_TEMPLATES.eliminated,
    String(match.id),
  );
  return fill(template, {
    LOSER: session.referenceTeam(match.loser, match.winner, {
      capitalize: template.startsWith('[LOSER]'),
    }),
    LOCATION: input.competition.city || 'the host city',
    PLACEMENT: placement,
    PRIZE: prize ? `, taking home ${money(prize)}` : '',
  });
}

function articleState(input: BlastFinalsArticleInput) {
  const grandFinal = input.matches.find((match) => {
    const id = parseId(match.payload);
    return id.s === Constants.BracketIdentifier.LOWER && id.r === 5;
  });
  const lowerFinal = input.matches.find((match) => {
    const id = parseId(match.payload);
    return id.s === Constants.BracketIdentifier.LOWER && id.r === 4;
  });
  const upperFinal = input.matches.find((match) => {
    const id = parseId(match.payload);
    return id.s === Constants.BracketIdentifier.UPPER && id.r === 3;
  });
  const eliminated = input.matches.filter(
    (match) => parseId(match.payload).s === Constants.BracketIdentifier.LOWER,
  );
  return { grandFinal, lowerFinal, upperFinal, eliminated };
}

function headlineAndSummary(input: BlastFinalsArticleInput) {
  const state = articleState(input);
  const location = input.competition.city;
  if (state.grandFinal) {
    return {
      headline: `${state.grandFinal.winner.name} win ${input.competition.name}`,
      summary: `${state.grandFinal.winner.name} defeated ${state.grandFinal.loser.name} ${state.grandFinal.winnerScore}-${state.grandFinal.loserScore} to claim the title${location ? ` in ${location}` : ''}.`,
    };
  }
  if (state.lowerFinal) {
    const opponent = input.upcoming
      .find((fixture) => fixture.roundLabel === 'Grand final')
      ?.teams.find((team) => team && team.id !== state.lowerFinal?.winner.id);
    return {
      headline: opponent
        ? `${state.lowerFinal.winner.name} set up grand final clash with ${opponent.name}`
        : `${state.lowerFinal.winner.name} complete ${input.competition.name} grand final lineup`,
      summary: `${state.lowerFinal.winner.name} overcame ${state.lowerFinal.loser.name} to claim the final place in the title decider.`,
    };
  }
  if (state.upperFinal) {
    const names = state.eliminated.map((match) => match.loser.name);
    return {
      headline: names.length
        ? `${state.upperFinal.winner.name} reach grand final; ${names.join(' and ')} eliminated`
        : `${state.upperFinal.winner.name} reach ${input.competition.name} grand final`,
      summary: `${state.upperFinal.loser.name} remain in contention through the lower bracket${names.length ? ` after ${names.join(' and ')} bowed out` : ''}.`,
    };
  }
  if (state.eliminated.length) {
    const eliminated = state.eliminated.map((match) => match.loser.name);
    const survivors = state.eliminated.map((match) => match.winner.name);
    return {
      headline: `${eliminated.join(' and ')} eliminated from ${input.competition.name}`,
      summary: `${survivors.join(' and ')} kept their campaigns alive${location ? ` in ${location}` : ''}.`,
    };
  }
  const winners = input.matches.map((match) => match.winner.name);
  return {
    headline: `${winners.slice(0, 2).join(' and ')} advance${location ? ` in ${location}` : ''}`,
    summary: `The opening round concluded with ${winners.length} teams moving through the upper bracket.`,
  };
}

function introduction(input: BlastFinalsArticleInput) {
  const state = articleState(input);
  const rounds = [...new Set(input.matches.map((match) => match.roundLabel.toLowerCase()))];
  const tournament = competitionLink(input);
  if (state.grandFinal) {
    return `${tournament} has come to a close, with ${teamLink(state.grandFinal.winner)} securing the title following their grand final victory over ${teamLink(state.grandFinal.loser)}.`;
  }
  if (state.lowerFinal) {
    return `The final remaining spot in the grand final of ${tournament} was decided as ${teamLink(state.lowerFinal.winner)} and ${teamLink(state.lowerFinal.loser)} met in the lower bracket final.`;
  }
  if (state.upperFinal) {
    return `The latest day of competition at ${tournament} saw the first grand finalist determined, while ${state.eliminated.length || 'the remaining'} lower-bracket ${state.eliminated.length === 1 ? 'match brought another campaign' : 'matches brought further campaigns'} to an end.`;
  }
  if (state.eliminated.length) {
    return `Competition resumed${input.competition.city ? ` in ${input.competition.city}` : ''} with ${rounds.join(' and ')} taking place. The upper-bracket sides competed for advancement while the lower bracket carried the threat of elimination.`;
  }
  return `The opening round of ${tournament} has come to a close, with ${input.matches.length} teams advancing through the upper bracket and the remaining sides dropping to the lower bracket.`;
}

function upcomingSection(input: BlastFinalsArticleInput) {
  const knownFixtures = input.upcoming.filter(
    (fixture) => fixture.teams.length >= 2 && fixture.teams.every(Boolean),
  );
  if (!knownFixtures.length) return '';
  const groups = new Map<string, BlastFinalsFixture[]>();
  for (const fixture of knownFixtures) {
    const key = `${format(fixture.date, 'MMMM d')} — ${fixture.roundLabel}`;
    groups.set(key, [...(groups.get(key) || []), fixture]);
  }
  const lines = [
    `The upcoming matches${input.competition.city ? ` in ${input.competition.city}` : ''} are as follows:`,
  ];
  for (const [label, fixtures] of groups) {
    lines.push(`**${label}**`);
    for (const fixture of fixtures) {
      lines.push(
        `- :flag_${fixture.teams[0]!.flagCode || 'other'}: ${teamLink(fixture.teams[0]!)} vs. :flag_${fixture.teams[1]!.flagCode || 'other'}: ${teamLink(fixture.teams[1]!)}`,
      );
    }
  }
  return lines.join('\n\n');
}

export function buildBlastFinalsDailyArticle(input: BlastFinalsArticleInput) {
  const session = new MatchReportTemplateSession();
  const state = articleState(input);
  const ordered = [...input.matches].sort((a, b) => {
    const aId = parseId(a.payload);
    const bId = parseId(b.payload);
    return (aId.s || 0) - (bId.s || 0) || (aId.m || 0) - (bId.m || 0);
  });
  const firstFinalist =
    state.upperFinal?.winner ||
    input.upcoming
      .find((fixture) => fixture.roundLabel === 'Grand final')
      ?.teams.find((team) => team && team.id !== state.lowerFinal?.winner.id) ||
    undefined;
  const matchParagraphs = ordered.flatMap((match, index) => {
    const report = buildMatchReport(
      {
        ...match,
        transition:
          index === 0
            ? ''
            : session.pick('transition', TRANSITIONS.slice(1), `${match.id}:${index}`),
        detail: input.matches.length >= 3 ? 'compact' : 'expanded',
        internationalEvent: true,
      },
      session,
    );
    return [
      ...report.paragraphs,
      implication(input, match, session, firstFinalist),
      `::match-panel{matchId=${match.id}}`,
    ];
  });
  const { headline, summary } = headlineAndSummary(input);
  const conclusion = state.grandFinal
    ? `${teamLink(state.grandFinal.winner)} finish as champions and take home ${money(prizeFor('1st') || 0)}, with ${teamLink(state.grandFinal.loser)} earning ${money(prizeFor('2nd') || 0)} in second place after the ${state.grandFinal.winnerScore}-${state.grandFinal.loserScore} grand final.`
    : upcomingSection(input);

  return {
    headline,
    summary,
    body: [`# ${headline}`, introduction(input), ...matchParagraphs, conclusion]
      .filter(Boolean)
      .join('\n\n'),
  };
}

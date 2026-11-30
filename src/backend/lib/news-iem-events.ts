import { format } from 'date-fns';
import { Constants } from '@liga/shared';
import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTemplateSession,
} from './news-match-report';

type BracketMatchId = { s?: number; r?: number; m?: number };

export type IemEventDailyMatch = MatchReportInput & {
  date: Date;
  payload: string;
  roundLabel: string;
  stage: 'groups' | 'playoffs';
  groupLabel?: 'Group A' | 'Group B';
};

export type IemEventFixture = {
  id: number;
  date: Date;
  roundLabel: string;
  groupLabel?: 'Group A' | 'Group B';
  teams: Array<{ id: number; name: string; flagCode?: string | null } | null>;
};

export type IemEventArticleInput = {
  competition: { id: number; name: string; city: string };
  publishedAt: Date;
  matches: IemEventDailyMatch[];
  upcoming: IemEventFixture[];
  groupsComplete: boolean;
};

// These are adverbial prefixes to complete past-tense sentences. Avoid prefixes
// such as "the next series saw": "saw" would require a bare infinitive
// ("saw NAVI secure"), while the reusable report templates use simple past.
const TRANSITIONS = ['Meanwhile,', 'Elsewhere,', 'In the next series,', 'Later in the day,'];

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

function competitionLink(input: IemEventArticleInput) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function reference(
  session: MatchReportTemplateSession,
  team: IemEventDailyMatch['winner'],
  opponent: IemEventDailyMatch['loser'],
  capitalize = false,
) {
  return session.referenceTeam(team, opponent, { capitalize });
}

function groupImplication(match: IemEventDailyMatch, session: MatchReportTemplateSession) {
  const id = parseId(match.payload);
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);

  if (id.s === Constants.BracketIdentifier.UPPER && id.r === 3) {
    return `${winner()} advance directly to the playoff semifinals, while ${loser()} qualify for the quarterfinals.`;
  }
  if (id.s === Constants.BracketIdentifier.LOWER && id.r === 3) {
    return `${winner()} claim the group’s final playoff berth and enter the quarterfinals. ${reference(session, match.loser, match.winner, true)} are eliminated in 7th–8th place.`;
  }
  if (id.s === Constants.BracketIdentifier.LOWER) {
    const placement = id.r === 1 ? '13th–16th' : '9th–12th';
    const nextRound = id.r === 1 ? 'lower semifinals' : 'lower final';
    return `${winner()} stay alive and move into the ${nextRound}, while ${loser()} exit ${placement}.`;
  }
  const nextRound = id.r === 1 ? 'upper semifinals' : 'upper final';
  return `${winner()} progress to the ${nextRound}, with ${loser()} dropping into the lower bracket.`;
}

function playoffImplication(
  input: IemEventArticleInput,
  match: IemEventDailyMatch,
  session: MatchReportTemplateSession,
) {
  const label = match.roundLabel.toLowerCase();
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);
  if (label.includes('grand final') || label === 'final') {
    return `${winner()} are crowned champions of ${competitionLink(input)}, with ${loser()} finishing as runners-up.`;
  }
  if (label.includes('semi')) {
    return `${winner()} book a place in the grand final, while ${loser()} bow out in 3rd–4th place.`;
  }
  return `${winner()} advance to the semifinals, while ${loser()} are eliminated in 5th–6th place.`;
}

function articleState(input: IemEventArticleInput) {
  const playoffMatches = input.matches.filter((match) => match.stage === 'playoffs');
  const final = playoffMatches.find((match) => {
    const label = match.roundLabel.toLowerCase();
    return label.includes('grand final') || label === 'final';
  });
  const semifinals = playoffMatches.filter((match) =>
    match.roundLabel.toLowerCase().includes('semi'),
  );
  const groupQualifiers = input.matches.filter((match) => {
    const id = parseId(match.payload);
    return match.stage === 'groups' && id.r === 3;
  });
  const groupMatches = input.matches.filter((match) => match.stage === 'groups');
  const groupOpeningDay =
    groupMatches.length > 0 &&
    groupMatches.length === input.matches.length &&
    groupMatches.every((match) => {
      const id = parseId(match.payload);
      return id.s === Constants.BracketIdentifier.UPPER && id.r === 1;
    });
  const playoffOpeningDay =
    playoffMatches.length > 0 &&
    playoffMatches.length === input.matches.length &&
    playoffMatches.every((match) => match.roundLabel.toLowerCase().includes('quarter'));
  return {
    final,
    semifinals,
    playoffMatches,
    groupQualifiers,
    groupOpeningDay,
    playoffOpeningDay,
  };
}

function openingGroupHeadline(input: IemEventArticleInput) {
  const variants = [
    `${input.competition.name} group stage gets under way`,
    `${input.competition.name} groups get under way`,
    `${input.competition.name} group stage day one recap`,
  ];
  const seed = input.matches.reduce((sum, match) => sum + match.id, input.publishedAt.getDate());
  return variants[seed % variants.length];
}

function headlineAndSummary(input: IemEventArticleInput) {
  const state = articleState(input);
  if (state.final) {
    return {
      headline: `${state.final.winner.name} win ${input.competition.name}`,
      summary: `${state.final.winner.name} defeated ${state.final.loser.name} ${state.final.winnerScore}-${state.final.loserScore} to lift the trophy in ${input.competition.city}.`,
    };
  }
  if (state.semifinals.length) {
    const finalists = state.semifinals.map((match) => match.winner.name);
    return {
      headline:
        finalists.length > 1
          ? `${finalists[0]} and ${finalists[1]} reach ${input.competition.name} grand final`
          : `${finalists[0]} reach ${input.competition.name} grand final`,
      summary: `${state.semifinals.map((match) => match.loser.name).join(' and ')} saw their title challenges end in the semifinals.`,
    };
  }
  if (state.playoffMatches.length) {
    const winners = state.playoffMatches.map((match) => match.winner.name);
    return {
      headline: state.playoffOpeningDay
        ? `${input.competition.name} playoffs get under way; ${winners.join(' and ')} reach semifinals`
        : `${winners.join(' and ')} reach ${input.competition.name} semifinals`,
      summary: state.playoffOpeningDay
        ? `The playoffs began with the quarterfinals as the field was reduced to four teams in ${input.competition.city}.`
        : `The playoff field was reduced to four teams as the quarterfinals concluded in ${input.competition.city}.`,
    };
  }
  if (input.groupsComplete) {
    return {
      headline: `${input.competition.name} group stage concludes; playoff field set`,
      summary: `Six teams remain in contention after Groups A and B reached their conclusion in ${input.competition.city}.`,
    };
  }
  if (state.groupOpeningDay) {
    return {
      headline: openingGroupHeadline(input),
      summary: `Groups A and B got under way with the opening upper-bracket matches in ${input.competition.city}.`,
    };
  }
  const eliminated = input.matches
    .filter((match) => parseId(match.payload).s === Constants.BracketIdentifier.LOWER)
    .map((match) => match.loser.name);
  if (eliminated.length) {
    return {
      headline: `${eliminated.slice(0, 2).join(' and ')} eliminated from ${input.competition.name}`,
      summary: `The group stage continued with playoff places and tournament survival at stake.`,
    };
  }
  const winners = input.matches.map((match) => match.winner.name);
  return {
    headline: `${winners.slice(0, 2).join(' and ')} advance in ${input.competition.name} groups`,
    summary: `Groups A and B continued as the upper-bracket field narrowed in ${input.competition.city}.`,
  };
}

function introduction(input: IemEventArticleInput) {
  const state = articleState(input);
  const tournament = competitionLink(input);
  if (state.final) {
    return `${tournament} concluded with ${teamLink(state.final.winner)} defeating ${teamLink(state.final.loser)} in the grand final.`;
  }
  if (state.playoffMatches.length) {
    return state.playoffOpeningDay
      ? `The playoffs at ${tournament} got under way in ${input.competition.city} with the quarterfinals, as four teams competed for places in the semifinals.`
      : `The playoffs at ${tournament} continued in ${input.competition.city}, with every series carrying direct title implications.`;
  }
  if (input.groupsComplete) {
    return `The group stage at ${tournament} has concluded. The winners of Groups A and B advance directly to the semifinals, while each group’s second- and third-placed teams enter the quarterfinals.`;
  }
  if (state.groupOpeningDay) {
    return `The group stage at ${tournament} got under way across Groups A and B, with the opening-round winners moving through the upper bracket and the defeated sides dropping to the lower bracket.`;
  }
  return `The group stage at ${tournament} continued across Groups A and B, with teams competing for advancement and lower-bracket sides fighting to avoid elimination.`;
}

function upcomingSection(input: IemEventArticleInput) {
  const known = input.upcoming.filter(
    (fixture) => fixture.teams.length >= 2 && fixture.teams.every(Boolean),
  );
  if (!known.length) return '';
  const groups = new Map<string, IemEventFixture[]>();
  for (const fixture of known) {
    const stage = fixture.groupLabel ? `${fixture.groupLabel} — ` : '';
    const key = `${format(fixture.date, 'MMMM d')} — ${stage}${fixture.roundLabel}`;
    groups.set(key, [...(groups.get(key) || []), fixture]);
  }
  const lines = [`The confirmed upcoming matches in ${input.competition.city} are:`];
  for (const [label, fixtures] of groups) {
    lines.push(`**${label}**`);
    for (const fixture of fixtures) {
      const [left, right] = fixture.teams;
      lines.push(
        `- :flag_${left!.flagCode || 'other'}: ${teamLink(left!)} vs. :flag_${right!.flagCode || 'other'}: ${teamLink(right!)}`,
      );
    }
  }
  return lines.join('\n\n');
}

export function buildIemEventDailyArticle(input: IemEventArticleInput) {
  const session = new MatchReportTemplateSession();
  const ordered = [...input.matches].sort((left, right) => {
    const leftId = parseId(left.payload);
    const rightId = parseId(right.payload);
    return (
      (left.groupLabel || '').localeCompare(right.groupLabel || '') ||
      (leftId.r || 0) - (rightId.r || 0) ||
      (leftId.s || 0) - (rightId.s || 0) ||
      (leftId.m || 0) - (rightId.m || 0)
    );
  });
  const multipleGroups = new Set(ordered.map((match) => match.groupLabel).filter(Boolean)).size > 1;
  let previousGroup: string | undefined;
  const paragraphs: string[] = [];
  ordered.forEach((match, index) => {
    if (multipleGroups && match.groupLabel !== previousGroup) {
      if (previousGroup) paragraphs.push('::article-divider');
      paragraphs.push(`## ${match.groupLabel}`);
      previousGroup = match.groupLabel;
    }
    const report = buildMatchReport(
      {
        ...match,
        transition:
          index === 0 || (multipleGroups && paragraphs.at(-1) === `## ${match.groupLabel}`)
            ? ''
            : session.pick('iem-transition', TRANSITIONS, `${match.id}:${index}`),
        detail: input.matches.length >= 3 ? 'compact' : 'expanded',
        internationalEvent: true,
      },
      session,
    );
    paragraphs.push(
      ...report.paragraphs,
      match.stage === 'groups'
        ? groupImplication(match, session)
        : playoffImplication(input, match, session),
      `::match-panel{matchId=${match.id}}`,
    );
  });
  const { headline, summary } = headlineAndSummary(input);
  return {
    headline,
    summary,
    body: [`# ${headline}`, introduction(input), ...paragraphs, upcomingSection(input)]
      .filter(Boolean)
      .join('\n\n'),
  };
}

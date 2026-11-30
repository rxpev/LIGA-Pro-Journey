import {
  buildMatchReport,
  MatchReportInput,
  MatchReportTemplateSession,
} from './news-match-report';

export type RmrKind = 'europe-a' | 'europe-b' | 'americas' | 'asia';
export type RmrMajorStage = 'challengers' | 'legends';

export type RmrDailyMatch = MatchReportInput & {
  payload: string;
  round: number;
  roundLabel: string;
  winnerRecord?: { wins: number; losses: number };
  loserRecord?: { wins: number; losses: number };
};

export type RmrArticleInput = {
  competition: { id: number; name: string; city: string };
  kind: RmrKind;
  majorStageByTeamId?: Partial<Record<number, RmrMajorStage>>;
  stageComplete: boolean;
  matches: RmrDailyMatch[];
};

const TRANSITIONS = ['Meanwhile,', 'Elsewhere,', 'In the other series,', 'Later in the day,'];

const FORMAT_BY_KIND: Record<
  RmrKind,
  { format: 'swiss' | 'bracket'; maxLosses: number; maxWins: number; spots: number }
> = {
  'europe-a': { format: 'swiss', maxLosses: 3, maxWins: 3, spots: 8 },
  'europe-b': { format: 'swiss', maxLosses: 3, maxWins: 3, spots: 8 },
  americas: { format: 'swiss', maxLosses: 2, maxWins: 3, spots: 5 },
  asia: { format: 'bracket', maxLosses: 2, maxWins: 2, spots: 3 },
};

function competitionLink(input: RmrArticleInput) {
  return `[${input.competition.name}](/competitions?competitionId=${input.competition.id})`;
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function reference(
  session: MatchReportTemplateSession,
  team: RmrDailyMatch['winner'],
  opponent: RmrDailyMatch['loser'],
  capitalize = false,
) {
  return session.referenceTeam(team, opponent, { capitalize });
}

function majorStageLabel(stage: RmrMajorStage) {
  return stage === 'legends' ? 'Legends Stage' : 'Challengers Stage';
}

function knownMajorStage(input: RmrArticleInput, teamId: number) {
  return input.majorStageByTeamId?.[teamId];
}

function qualificationDestination(input: RmrArticleInput, teamId: number) {
  const stage = knownMajorStage(input, teamId);
  return stage ? `the Major's ${majorStageLabel(stage)}` : 'the Major';
}

function swissPool(match: RmrDailyMatch) {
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

function swissOutcome(
  match: RmrDailyMatch,
  input: RmrArticleInput,
  session: MatchReportTemplateSession,
) {
  const format = FORMAT_BY_KIND[input.kind];
  const winnerRecord = match.winnerRecord || { wins: 0, losses: 0 };
  const loserRecord = match.loserRecord || { wins: 0, losses: 0 };
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);

  if (winnerRecord.wins >= format.maxWins) {
    const route = `${winnerRecord.wins}-${winnerRecord.losses}`;
    const destination = qualificationDestination(input, match.winner.id);
    if (loserRecord.losses >= format.maxLosses) {
      return `${winner()} seal a place in ${destination} with a ${route} record. ${reference(session, match.loser, match.winner, true)} are knocked out of the RMR at ${loserRecord.wins}-${loserRecord.losses}.`;
    }
    return `${winner()} punch their ticket to ${destination} with a ${route} campaign, while ${loser()} fall into the ${loserRecord.wins}-${loserRecord.losses} pool.`;
  }
  if (loserRecord.losses >= format.maxLosses) {
    return `${winner()} keep their Major hopes alive at ${winnerRecord.wins}-${winnerRecord.losses}, sending ${loser()} out of the RMR at ${loserRecord.wins}-${loserRecord.losses}.`;
  }
  return `${winner()} move to ${winnerRecord.wins}-${winnerRecord.losses}, with ${loser()} slipping to ${loserRecord.wins}-${loserRecord.losses}.`;
}

function asiaOutcome(match: RmrDailyMatch, session: MatchReportTemplateSession) {
  const label = match.roundLabel.toLowerCase();
  const winner = () => reference(session, match.winner, match.loser, true);
  const loser = () => reference(session, match.loser, match.winner);

  if (label.includes('upper semi')) {
    return `${winner()} lock in one of the three Major berths and advance to the Challengers Stage, while ${loser()} drop to the lower bracket for one last chance.`;
  }
  if (label.includes('lower final')) {
    return `${winner()} claim the last available Major spot and advance to the Challengers Stage. ${reference(session, match.loser, match.winner, true)} finish one victory short of qualification.`;
  }
  if (label.includes('lower semi')) {
    return `${winner()} advance to the lower final and move within one series of the Major, eliminating ${loser()} from contention.`;
  }
  if (label.includes('lower round')) {
    return `${winner()} survive the first elimination series, bringing ${loser()}'s Major qualification run to an end.`;
  }
  return `${winner()} progress to the upper semi-finals, while ${loser()} are sent to the lower bracket.`;
}

function asiaState(match: RmrDailyMatch) {
  const label = match.roundLabel.toLowerCase();
  return {
    qualified: label.includes('upper semi') || label.includes('lower final'),
    eliminated:
      label.includes('lower round') ||
      label.includes('lower semi') ||
      label.includes('lower final'),
  };
}

function articleState(input: RmrArticleInput) {
  const format = FORMAT_BY_KIND[input.kind];
  const qualified = input.matches.filter((match) =>
    format.format === 'swiss'
      ? (match.winnerRecord?.wins || 0) >= format.maxWins
      : asiaState(match).qualified,
  );
  const eliminated = input.matches.filter((match) =>
    format.format === 'swiss'
      ? (match.loserRecord?.losses || 0) >= format.maxLosses
      : asiaState(match).eliminated,
  );
  return {
    eliminated,
    qualified,
    round: Math.max(...input.matches.map((match) => match.round), 0),
  };
}

function headlineAndSummary(input: RmrArticleInput) {
  const state = articleState(input);
  const qualified = state.qualified.map((match) => match.winner.name);
  const eliminated = state.eliminated.map((match) => match.loser.name);
  const isEuropeA = input.kind === 'europe-a';
  const isEuropeB = input.kind === 'europe-b';

  if (input.stageComplete) {
    if (isEuropeA) {
      return {
        headline: `${input.competition.name} wraps up as eight teams earn Major places`,
        summary: `The first European RMR delivered eight Major-bound teams after five rounds of Swiss play.`,
      };
    }
    if (isEuropeB) {
      return {
        headline: `Major lineup finalized following ${input.competition.name}`,
        summary: `Europe's second RMR awarded its final berths and brought the regional qualification campaign to a close.`,
      };
    }
    return {
      headline: `${input.competition.name} concludes with Major field locked in`,
      summary: `The last of the event's ${FORMAT_BY_KIND[input.kind].spots} Major berths were awarded as the RMR reached its conclusion.`,
    };
  }
  if (qualified.length) {
    const qualifiedStages = state.qualified
      .map((match) => knownMajorStage(input, match.winner.id))
      .filter(Boolean) as RmrMajorStage[];
    const sharedStage =
      qualifiedStages.length === state.qualified.length && new Set(qualifiedStages).size === 1
        ? majorStageLabel(qualifiedStages[0])
        : null;
    if (isEuropeA) {
      return {
        headline: sharedStage
          ? `${joinNames(qualified)} book ${sharedStage} spots through ${input.competition.name}`
          : `${joinNames(qualified)} book Major spots through ${input.competition.name}`,
        summary: eliminated.length
          ? `${joinNames(eliminated)} exited the first European RMR in the same round.`
          : `The first tickets from Europe's A tournament have been claimed.`,
      };
    }
    if (isEuropeB) {
      return {
        headline: sharedStage
          ? `${joinNames(qualified)} bound for ${sharedStage} after ${input.competition.name} victories`
          : `${joinNames(qualified)} Major-bound after ${input.competition.name} victories`,
        summary: eliminated.length
          ? `${joinNames(eliminated)} saw their qualification bids end at the second European event.`
          : `The qualification picture at Europe's B tournament began to take shape.`,
      };
    }
    return {
      headline: sharedStage
        ? `${joinNames(qualified)} qualify for the Major's ${sharedStage} from ${input.competition.name}`
        : `${joinNames(qualified)} qualify for the Major from ${input.competition.name}`,
      summary: eliminated.length
        ? `${joinNames(eliminated)} were eliminated as the qualification race continued.`
        : `${joinNames(qualified)} became the first teams to secure passage from the regional qualifier.`,
    };
  }
  if (eliminated.length) {
    if (isEuropeA) {
      return {
        headline: `${joinNames(eliminated)} sent packing from ${input.competition.name}`,
        summary: `The first European RMR narrowed its field as the elimination pool got underway.`,
      };
    }
    if (isEuropeB) {
      return {
        headline: `${input.competition.name} campaign ends for ${joinNames(eliminated)}`,
        summary: `Europe's second set of Major hopefuls was reduced further in the survival matches.`,
      };
    }
    return {
      headline: `${joinNames(eliminated)} bow out of ${input.competition.name}`,
      summary: `The Major qualification race narrowed after the day's elimination matches.`,
    };
  }
  if (state.round === 1) {
    if (isEuropeA) {
      return {
        headline: `${input.competition.name} kicks off with opening Swiss round`,
        summary: `The first European RMR began with 16 teams contesting eight places at the Major.`,
      };
    }
    if (isEuropeB) {
      return {
        headline: `Opening day of ${input.competition.name} sends eight teams to 1-0`,
        summary: `Europe's second group of Major hopefuls played through the first round of the Swiss stage.`,
      };
    }
    return {
      headline: `${input.competition.name} gets underway`,
      summary:
        FORMAT_BY_KIND[input.kind].format === 'swiss'
          ? `The regional qualifier opened with eight best-of-one matches and the first moves into the 1-0 and 0-1 pools.`
          : `The eight-team regional qualifier began with four opening matches and three Major places on offer.`,
    };
  }
  if (isEuropeA) {
    return {
      headline: `${input.competition.name}: qualification picture begins to clear`,
      summary: `The A tournament's Swiss standings took shape as teams moved toward advancement and elimination games.`,
    };
  }
  if (isEuropeB) {
    return {
      headline: `Swiss standings tighten at ${input.competition.name}`,
      summary: `The second European RMR moved into its pressure rounds with Major places still up for grabs.`,
    };
  }
  return {
    headline: `${input.competition.name}: Major qualification race takes shape`,
    summary:
      FORMAT_BY_KIND[input.kind].format === 'swiss'
        ? `Teams moved closer to qualification and elimination in the event's Swiss stage.`
        : `The upper and lower brackets continued to narrow the field in the race for three Major berths.`,
  };
}

function introduction(input: RmrArticleInput) {
  const event = competitionLink(input);
  const format = FORMAT_BY_KIND[input.kind];
  const location = input.competition.city ? ` in ${input.competition.city}` : '';
  const state = articleState(input);

  if (input.stageComplete) {
    const knownStages = Object.values(input.majorStageByTeamId || {});
    const legends = knownStages.filter((stage) => stage === 'legends').length;
    const challengers = knownStages.filter((stage) => stage === 'challengers').length;
    const destinationBreakdown =
      knownStages.length === format.spots
        ? legends && challengers
          ? `, with ${legends} advancing directly to the Legends Stage and ${challengers} entering the Challengers Stage`
          : legends
            ? `, all advancing directly to the Legends Stage`
            : `, all entering the Challengers Stage`
        : '';
    return `${event}${location} has concluded, completing the region's ${format.spots}-team contingent for the upcoming Major${destinationBreakdown}.`;
  }
  if (state.round === 1) {
    return format.format === 'swiss'
      ? `${event}${location} got underway with the opening round of Swiss play as 16 teams began their pursuit of ${format.spots} Major spots.`
      : `${event}${location} got underway with eight teams entering a double-elimination bracket for three places at the Major.`;
  }
  return format.format === 'swiss'
    ? `${event}${location} continued with Swiss round ${state.round}, with every result carrying teams closer to the Major or the end of their campaign.`
    : `${event}${location} continued as the double-elimination bracket moved closer to deciding the region's three Major representatives.`;
}

function sectionForAsia(match: RmrDailyMatch) {
  const label = match.roundLabel.toLowerCase();
  if (label.includes('upper semi')) return { order: 0, title: 'Major Qualification Matches' };
  if (label.includes('lower final')) return { order: 1, title: 'Last-Chance Match' };
  if (label.includes('lower')) return { order: 2, title: 'Elimination Matches' };
  return { order: 3, title: 'Opening Matches' };
}

export function buildRmrDailyArticle(input: RmrArticleInput) {
  const session = new MatchReportTemplateSession();
  const swiss = FORMAT_BY_KIND[input.kind].format === 'swiss';
  const ordered = [...input.matches].sort((left, right) => {
    if (swiss) {
      const leftPool = swissPool(left);
      const rightPool = swissPool(right);
      return (
        rightPool.wins - leftPool.wins || leftPool.losses - rightPool.losses || left.id - right.id
      );
    }
    return sectionForAsia(left).order - sectionForAsia(right).order || left.id - right.id;
  });
  let previousSection: string | undefined;
  let hasSection = false;
  const paragraphs = ordered.flatMap((match, index) => {
    const section = swiss
      ? (() => {
          const pool = swissPool(match).key;
          return pool === '0-0' ? 'Opening Matches' : `${pool} Matches`;
        })()
      : sectionForAsia(match).title;
    const sectionHeader = section !== previousSection ? `## ${section}` : null;
    const divider = sectionHeader && hasSection ? '::article-divider' : null;
    if (sectionHeader) hasSection = true;
    previousSection = section;
    const report = buildMatchReport(
      {
        ...match,
        transition:
          index === 0 || sectionHeader
            ? ''
            : session.pick('rmr-transition', TRANSITIONS, `${input.kind}:${match.id}:${index}`),
        detail: input.matches.length >= 3 ? 'compact' : 'expanded',
        internationalEvent: true,
      },
      session,
    );
    return [
      divider,
      sectionHeader,
      ...report.paragraphs,
      swiss ? swissOutcome(match, input, session) : asiaOutcome(match, session),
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

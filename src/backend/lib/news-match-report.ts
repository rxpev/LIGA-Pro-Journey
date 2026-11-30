export type SeriesClassification = 'close' | 'normal' | 'dominant';
export type MapClassification = 'dominant' | 'comfortable' | 'competitive' | 'close' | 'overtime';
export type MapRole = 'opening' | 'second' | 'equalizer' | 'clincher' | 'decider';

export type MatchReportTeam = {
  id: number;
  name: string;
  elo?: number | null;
  nationality?: { code: string; labels: string[] } | null;
};
export type MatchReportMap = {
  name: string;
  winner: MatchReportTeam;
  loser: MatchReportTeam;
  winnerScore: number;
  loserScore: number;
};
export type MatchReportPlayer = {
  id: number;
  name: string;
  team: MatchReportTeam;
  kills: number;
  deaths: number;
  assists: number;
  rating: number;
  mapName?: string;
};
export type MatchReportInput = {
  id: number;
  winner: MatchReportTeam;
  loser: MatchReportTeam;
  winnerScore: number;
  loserScore: number;
  maps: MatchReportMap[];
  players?: MatchReportPlayer[];
  transition?: string;
  implication?: string;
  detail?: 'compact' | 'standard' | 'expanded';
  internationalEvent?: boolean;
};

export const MATCH_REPORT_THRESHOLDS = {
  map: { dominantLoserMax: 4, comfortableLoserMax: 7, competitiveLoserMax: 9 },
  series: { closeAverageMarginMax: 3, dominantAverageMarginMin: 7 },
  rating: { solid: 1.2, strong: 1.35, outstanding: 1.5, exceptional: 1.75, extraordinary: 2 },
} as const;

const SERIES_TEMPLATES: Record<SeriesClassification, string[]> = {
  close: [
    '[WINNER] narrowly edged out [LOSER] in a closely contested series, securing a [SERIES_SCORE] victory.',
    'A hard-fought encounter between [WINNER] and [LOSER] ultimately went the way of the former, [SERIES_SCORE].',
    'Little separated [WINNER] and [LOSER] throughout their encounter, with [WINNER] eventually prevailing [SERIES_SCORE].',
    '[LOSER] pushed [WINNER] to their limits, but ultimately fell short as the series ended [SERIES_SCORE].',
  ],
  normal: [
    '[WINNER] secured a [SERIES_SCORE] victory over [LOSER].',
    '[WINNER] got the better of [LOSER], recording a [SERIES_SCORE] win.',
    'The encounter between [WINNER] and [LOSER] ended in favor of the former, who took the series [SERIES_SCORE].',
    '[WINNER] emerged victorious from their encounter with [LOSER], prevailing [SERIES_SCORE].',
  ],
  dominant: [
    '[WINNER] made short work of [LOSER], securing a commanding [SERIES_SCORE] victory.',
    '[WINNER] cruised past [LOSER] in a largely one-sided [SERIES_SCORE] encounter.',
    '[LOSER] struggled to find their footing against a dominant [WINNER] side, who won [SERIES_SCORE].',
    '[WINNER] left little room for resistance as they comfortably dispatched [LOSER] [SERIES_SCORE].',
  ],
};

const MAP_TEMPLATES: Record<MapClassification, string[]> = {
  dominant: [
    '[TEAM] were in firm control on [MAP], conceding just [LOSER_ROUNDS] rounds.',
    '[MAP] proved one-sided, with [TEAM] recording a [MAP_SCORE] victory.',
    '[TEAM] dominated proceedings on [MAP], taking the map [MAP_SCORE].',
    'Little went the way of [OPPONENT] on [MAP], where they fell to a [MAP_SCORE] defeat.',
  ],
  comfortable: [
    '[TEAM] controlled [MAP] on the way to a [MAP_SCORE] victory.',
    '[MAP] went comfortably to [TEAM], who closed it out [MAP_SCORE].',
    '[TEAM] built their advantage on [MAP] with a [MAP_SCORE] win.',
    '[OPPONENT] could not halt [TEAM] on [MAP], losing the map [MAP_SCORE].',
  ],
  competitive: [
    '[TEAM] took [MAP] with a [MAP_SCORE] scoreline.',
    '[MAP] went the way of [TEAM], who prevailed [MAP_SCORE].',
    '[TEAM] established the advantage with a [MAP_SCORE] victory on [MAP].',
    '[MAP] ended in favor of [TEAM], who secured a [MAP_SCORE] win.',
  ],
  close: [
    'Little separated the two sides on [MAP], where [TEAM] eventually prevailed [MAP_SCORE].',
    '[TEAM] narrowly edged out [OPPONENT] on [MAP], taking it [MAP_SCORE].',
    'A closely contested [MAP] ultimately went the way of [TEAM], [MAP_SCORE].',
    '[OPPONENT] came close to taking [MAP], but [TEAM] held on for a [MAP_SCORE] victory.',
  ],
  overtime: [
    'Overtime was required on [MAP], with [TEAM] emerging victorious [MAP_SCORE].',
    '[TEAM] prevailed in overtime on [MAP], taking the map [MAP_SCORE].',
    'A tightly contested [MAP] extended into overtime before [TEAM] secured the victory [MAP_SCORE].',
    'The sides could not be separated in regulation on [MAP], with [TEAM] ultimately winning [MAP_SCORE].',
  ],
};

const ROLE_TEMPLATES: Partial<Record<MapRole, string[]>> = {
  equalizer: [
    '[TEAM] responded on [MAP], recording a [MAP_SCORE] victory to level the series.',
    'The series was brought level on [MAP] following a [MAP_SCORE] win for [TEAM].',
    '[TEAM] forced a deciding map after overcoming [OPPONENT] on [MAP], [MAP_SCORE].',
    '[MAP] went the way of [TEAM], ensuring the series would require a decider.',
  ],
  decider: [
    'The series was ultimately decided on [MAP], where [TEAM] prevailed [MAP_SCORE].',
    '[TEAM] secured the series following their [MAP_SCORE] victory on [MAP].',
    'The deciding map of [MAP] went to [TEAM], who closed out the encounter [MAP_SCORE].',
    '[TEAM] emerged victorious on [MAP], bringing the series to a close [MAP_SCORE].',
  ],
  clincher: [
    '[TEAM] completed the series on [MAP] with a [MAP_SCORE] win.',
    '[MAP] proved to be the final stop as [TEAM] prevailed [MAP_SCORE].',
    '[TEAM] closed out the encounter on [MAP], taking it [MAP_SCORE].',
    'The series ended on [MAP], where [TEAM] recorded a [MAP_SCORE] victory.',
  ],
};

const MAP_CONTINUATION_TEMPLATES = {
  standard: [
    'They then took [MAP] with a [MAP_SCORE] scoreline.',
    'They followed up with a [MAP_SCORE] victory on [MAP].',
    '[MAP] also went their way, [MAP_SCORE].',
    'The advantage grew on [MAP], where they prevailed [MAP_SCORE].',
  ],
  clincher: [
    'They then closed out the encounter on [MAP], taking it [MAP_SCORE].',
    'A [MAP_SCORE] victory on [MAP] completed the series.',
    'They followed up by sealing the series on [MAP], [MAP_SCORE].',
    '[MAP] provided the finishing touch as they prevailed [MAP_SCORE].',
  ],
};

const PLAYER_TEMPLATES = {
  series: [
    '[PLAYER] was the standout performer of the series, recording a [RATING] rating across [MAP_COUNT] maps.',
    '[TEAM] were led by [PLAYER], who finished the encounter with a [RATING] rating.',
    'A strong series from [PLAYER] saw him average a [RATING] rating.',
    '[PLAYER] topped the series scoreboard with [KILLS] kills and a [RATING] rating.',
  ],
  map: [
    '[PLAYER] led the way for [TEAM] on [MAP], recording a [RATING] rating.',
    'A strong showing from [PLAYER] saw him finish [MAP] with a [RATING] rating.',
    '[PLAYER] was the standout performer on [MAP], posting a [RATING] rating.',
    '[TEAM] were spearheaded by [PLAYER] on [MAP], where he recorded [KILLS] kills.',
  ],
  defeat: [
    'Despite a [RATING] rating from [PLAYER], [TEAM] were unable to turn the series in their favor.',
    '[PLAYER] impressed in defeat, recording a [RATING] rating.',
    'A strong individual showing from [PLAYER] proved insufficient as [TEAM] fell to defeat.',
    '[PLAYER] stood out for the losing side, finishing the encounter with [KILLS] kills.',
  ],
  duo: [
    '[PLAYER] and [PLAYER_2] were instrumental in the victory, recording ratings of [RATING] and [RATING_2], respectively.',
    '[TEAM] were led by [PLAYER] and [PLAYER_2], who both impressed throughout the series.',
    'Strong performances from [PLAYER] and [PLAYER_2] helped [TEAM] secure the victory.',
    '[PLAYER] and [PLAYER_2] topped the scoreboard for [TEAM].',
  ],
};

const NATIONAL_DERBY_TEMPLATES = [
  '[WINNER] came out on top in the [NATIONALITY] derby against [LOSER].',
  'The [NATIONALITY] derby went the way of [WINNER], who sent [LOSER] to defeat.',
  '[WINNER] claimed domestic bragging rights by beating [LOSER] in the [NATIONALITY] derby.',
  '[WINNER] prevailed over fellow [NATIONALITY] side [LOSER] in an all-[NATIONALITY] encounter.',
];

const UPSET_TEMPLATES = [
  'The result ranked among the day’s notable upsets, with [WINNER] taking down the higher-rated [LOSER].',
  '[WINNER] defied the pre-match pecking order to overcome [LOSER].',
  'It was a statement victory for [WINNER] against a considerably higher-rated [LOSER] side.',
  '[WINNER] entered as the underdogs but overturned expectations against [LOSER].',
];

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  }
  return result >>> 0;
}

function linkTeam(team: MatchReportTeam) {
  return `[${team.name}](/teams?teamId=${team.id})`;
}

function nationalityReference(label: string, capitalize: boolean) {
  const displayed = capitalize ? `${label.charAt(0).toLocaleUpperCase()}${label.slice(1)}` : label;
  return displayed;
}

function linkPlayer(player: MatchReportPlayer) {
  return `[${player.name}](/players?playerId=${player.id})`;
}

function formatMapName(map: string) {
  return map
    .replace(/^de_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.split(`[${key}]`).join(String(value)),
    template,
  );
}

function nationalityAdjective(team: MatchReportTeam) {
  const label = team.nationality?.labels.find((entry) => entry.endsWith(' side'));
  return label?.replace(/^the\s+/i, '').replace(/\s+side$/i, '') || null;
}

function renderInternationalContext(input: MatchReportInput, session: MatchReportTemplateSession) {
  if (!input.internationalEvent) return null;

  const sameNation =
    input.winner.nationality?.code &&
    input.winner.nationality.code === input.loser.nationality?.code;
  if (sameNation) {
    const nationality = nationalityAdjective(input.winner);
    if (nationality) {
      const template = session.pick(
        'international:derby',
        NATIONAL_DERBY_TEMPLATES,
        String(input.id),
      );
      return fill(template, {
        WINNER: linkTeam(input.winner),
        LOSER: linkTeam(input.loser),
        NATIONALITY: nationality,
      });
    }
  }

  const winnerElo = input.winner.elo == null ? Number.NaN : Number(input.winner.elo);
  const loserElo = input.loser.elo == null ? Number.NaN : Number(input.loser.elo);
  if (Number.isFinite(winnerElo) && Number.isFinite(loserElo) && loserElo - winnerElo >= 100) {
    const template = session.pick('international:upset', UPSET_TEMPLATES, String(input.id));
    return fill(template, {
      WINNER: linkTeam(input.winner),
      LOSER: linkTeam(input.loser),
    });
  }
  return null;
}

export class MatchReportTemplateSession {
  private used = new Map<string, Set<number>>();
  private teamMentions = new Map<number, number>();

  referenceTeam(
    team: MatchReportTeam,
    opponent: MatchReportTeam,
    options?: { capitalize?: boolean; forceName?: boolean },
  ) {
    const mention = this.teamMentions.get(team.id) || 0;
    this.teamMentions.set(team.id, mention + 1);
    const sameNation =
      team.nationality &&
      opponent.nationality &&
      team.nationality.code === opponent.nationality.code;
    const labels = sameNation ? [] : team.nationality?.labels || [];
    if (options?.forceName || !labels.length) return linkTeam(team);

    const variant = mention % (labels.length + 1);
    return variant === 0
      ? linkTeam(team)
      : nationalityReference(labels[variant - 1], Boolean(options?.capitalize));
  }

  pick(category: string, templates: string[], seed: string) {
    const used = this.used.get(category) || new Set<number>();
    let candidates = templates.map((_, index) => index).filter((index) => !used.has(index));
    if (!candidates.length) {
      used.clear();
      candidates = templates.map((_, index) => index);
    }
    const previous = [...used].at(-1);
    if (candidates.length > 1 && previous !== undefined) {
      candidates = candidates.filter((index) => index !== previous);
    }
    const selected = candidates[hash(`${seed}:${category}`) % candidates.length];
    used.add(selected);
    this.used.set(category, used);
    return templates[selected];
  }
}

export function classifyMap(map: MatchReportMap): MapClassification {
  if (map.winnerScore > 13 || map.loserScore >= 12) return 'overtime';
  if (map.loserScore <= MATCH_REPORT_THRESHOLDS.map.dominantLoserMax) return 'dominant';
  if (map.loserScore <= MATCH_REPORT_THRESHOLDS.map.comfortableLoserMax) return 'comfortable';
  if (map.loserScore <= MATCH_REPORT_THRESHOLDS.map.competitiveLoserMax) return 'competitive';
  return 'close';
}

export function classifySeries(
  input: Pick<MatchReportInput, 'winner' | 'maps'>,
): SeriesClassification {
  const winnerMaps = input.maps.filter((map) => map.winner.id === input.winner.id);
  const margins = input.maps.map((map) => Math.abs(map.winnerScore - map.loserScore));
  const closeMaps = input.maps.filter((map) =>
    ['close', 'overtime'].includes(classifyMap(map)),
  ).length;
  const averageMargin =
    margins.reduce((sum, margin) => sum + margin, 0) / Math.max(1, margins.length);
  const tradedBlowouts = input.maps.some((map) => map.winner.id !== input.winner.id);

  if (
    closeMaps >= Math.min(2, input.maps.length) ||
    averageMargin <= MATCH_REPORT_THRESHOLDS.series.closeAverageMarginMax
  ) {
    return 'close';
  }
  if (
    !tradedBlowouts &&
    winnerMaps.length === input.maps.length &&
    averageMargin >= MATCH_REPORT_THRESHOLDS.series.dominantAverageMarginMin
  ) {
    return 'dominant';
  }
  return 'normal';
}

export function getMapRole(input: MatchReportInput, index: number): MapRole {
  if (index === input.maps.length - 1 && input.maps.length > 2) return 'decider';
  let winnerWins = 0;
  let loserWins = 0;
  for (let mapIndex = 0; mapIndex <= index; mapIndex += 1) {
    if (input.maps[mapIndex].winner.id === input.winner.id) winnerWins += 1;
    else loserWins += 1;
  }
  if (index > 0 && winnerWins === loserWins) return 'equalizer';
  if (index === input.maps.length - 1) return 'clincher';
  return index === 0 ? 'opening' : 'second';
}

function renderMap(
  input: MatchReportInput,
  map: MatchReportMap,
  index: number,
  session: MatchReportTemplateSession,
  continuation = false,
) {
  const role = getMapRole(input, index);
  const classification = classifyMap(map);
  const roleTemplates = ROLE_TEMPLATES[role];
  const continuationCategory = role === 'clincher' ? 'clincher' : 'standard';
  const templates = continuation
    ? MAP_CONTINUATION_TEMPLATES[continuationCategory]
    : roleTemplates || MAP_TEMPLATES[classification];
  const template = session.pick(
    `map:${continuation ? `continuation:${continuationCategory}` : roleTemplates ? role : classification}`,
    templates,
    `${input.id}:${index}`,
  );
  return fill(template, {
    TEAM: template.includes('[TEAM]')
      ? session.referenceTeam(map.winner, map.loser, {
          capitalize: template.startsWith('[TEAM]'),
        })
      : '',
    OPPONENT: template.includes('[OPPONENT]')
      ? session.referenceTeam(map.loser, map.winner, {
          capitalize: template.startsWith('[OPPONENT]'),
        })
      : '',
    MAP: formatMapName(map.name),
    MAP_SCORE: `${map.winnerScore}-${map.loserScore}`,
    LOSER_ROUNDS: map.loserScore,
  });
}

function renderPerformance(input: MatchReportInput, session: MatchReportTemplateSession) {
  const players = (input.players || []).filter((player) => Number.isFinite(player.rating));
  if (!players.length) return null;
  const seriesPlayers = players
    .filter((player) => !player.mapName)
    .sort((a, b) => b.rating - a.rating);
  const mapPlayers = players.filter((player) => player.mapName).sort((a, b) => b.rating - a.rating);
  const winnerStandouts = seriesPlayers.filter(
    (player) =>
      player.team.id === input.winner.id && player.rating >= MATCH_REPORT_THRESHOLDS.rating.solid,
  );
  const loserStandout = seriesPlayers.find(
    (player) =>
      player.team.id === input.loser.id && player.rating >= MATCH_REPORT_THRESHOLDS.rating.strong,
  );
  const exceptionalMap = mapPlayers.find(
    (player) => player.rating >= MATCH_REPORT_THRESHOLDS.rating.outstanding,
  );
  let category: keyof typeof PLAYER_TEMPLATES;
  let player: MatchReportPlayer;
  let second: MatchReportPlayer | undefined;

  if (
    winnerStandouts.length > 1 &&
    winnerStandouts[1].rating >= MATCH_REPORT_THRESHOLDS.rating.strong
  ) {
    category = 'duo';
    [player, second] = winnerStandouts;
  } else if (exceptionalMap) {
    category = 'map';
    player = exceptionalMap;
  } else if (winnerStandouts[0]) {
    category = 'series';
    player = winnerStandouts[0];
  } else if (loserStandout) {
    category = 'defeat';
    player = loserStandout;
  } else {
    return null;
  }

  const template = session.pick(`player:${category}`, PLAYER_TEMPLATES[category], `${input.id}`);
  return fill(template, {
    PLAYER: linkPlayer(player),
    PLAYER_2: second ? linkPlayer(second) : '',
    TEAM: template.includes('[TEAM]')
      ? session.referenceTeam(
          player.team,
          player.team.id === input.winner.id ? input.loser : input.winner,
          { capitalize: template.startsWith('[TEAM]') },
        )
      : '',
    RATING: player.rating.toFixed(2),
    RATING_2: second?.rating.toFixed(2) || '',
    KILLS: player.kills,
    MAP: player.mapName ? formatMapName(player.mapName) : '',
    MAP_COUNT: input.maps.length,
  });
}

export function buildMatchReport(
  input: MatchReportInput,
  session = new MatchReportTemplateSession(),
) {
  const classification = classifySeries(input);
  const introduction = fill(
    session.pick(`series:${classification}`, SERIES_TEMPLATES[classification], String(input.id)),
    {
      WINNER: session.referenceTeam(input.winner, input.loser, { forceName: true }),
      LOSER: session.referenceTeam(input.loser, input.winner, { forceName: true }),
      SERIES_SCORE: `${input.winnerScore}-${input.loserScore}`,
    },
  );
  const selectedMaps =
    input.detail === 'compact' && input.maps.length > 2
      ? input.maps
          .map((map, index) => ({ map, index }))
          .filter(
            ({ map, index }) =>
              index === 0 || index === input.maps.length - 1 || map.winner.id !== input.winner.id,
          )
      : input.maps.map((map, index) => ({ map, index }));
  const maps = selectedMaps.map(({ map, index }, selectedIndex) => {
    const previous = selectedMaps[selectedIndex - 1];
    const continuation = Boolean(
      previous && previous.index + 1 === index && previous.map.winner.id === map.winner.id,
    );
    return renderMap(input, map, index, session, continuation);
  });
  const performance = renderPerformance(input, session);
  const internationalContext = renderInternationalContext(input, session);
  const first = input.transition
    ? `${input.transition} ${introduction.charAt(0).toLowerCase()}${introduction.slice(1)}`
    : introduction;
  return {
    classification,
    paragraphs: [
      first,
      internationalContext,
      maps.join(' '),
      performance,
      input.implication,
    ].filter(Boolean) as string[],
  };
}

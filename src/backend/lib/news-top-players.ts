import { REGIONAL_FIELD_MIN_MAPS, type RegionalSeason } from './news-top-players-regions';

export const TOP_PLAYERS_OF_YEAR_SIZE = 20;
export const TOP_PLAYERS_OF_YEAR_MIN_MAPS = 12;
export const TOP_PLAYERS_OF_YEAR_MIN_BIG_EVENT_MAPS = 8;

export type SeasonEvent = {
  competitionId: number;
  name: string;
  prestige?: number;
  playoffSeries?: TopPlayerOfYearCandidate['signatureMatch'];
  teamId?: number | null;
  stageOnly?: boolean;
  maps: number;
  placement: number | null;
  rating: number;
  date?: Date | null;
  firstDate?: Date | null;
};

export type TopPlayerOfYearCandidate = {
  playerId: number;
  playerName: string;
  playerAvatar: string | null;
  playerCountryCode: string | null;
  playerAge: number | null;
  playerRole: string | null;
  teamId: number | null;
  teamName: string | null;
  teamBlazon: string | null;
  maps: number;
  actualMaps: number;
  actualRating: number;
  notableRating: number;
  score: number;
  mvpCount: number;
  eliteMaps: number;
  bigEventMaps: number;
  bigEventRating: number;
  pressureRating: number;
  strongEventCount: number;
  weakEventCount: number;
  bestEvent?: SeasonEvent | null;
  weakEvent?: SeasonEvent | null;
  rmrEvent?: SeasonEvent | null;
  bigEvents?: SeasonEvent[];
  regionalSeason?: RegionalSeason;
  bigEventQualifierMaps?: number;
  components?: ReturnType<typeof getRankingComponents>;
  consistentEvents?: number;
  pressureMaps?: number;
  signatureMatch?: {
    competitionId: number;
    name: string;
    stage?: string;
    opponentTeamId: number | null;
    opponentTeamName: string | null;
    round: number | null;
    totalRounds: number | null;
    maps: number;
    rating: number;
    teamScore: number | null;
    opponentScore: number | null;
    won: boolean | null;
    date?: Date | null;
  } | null;
  teams: Array<{
    id: number;
    name: string;
    blazon: string | null;
    maps: number;
  }>;
  mvpTournaments: Array<{
    competitionId: number;
    name: string;
    weight: number;
  }>;
  trophies: Array<{
    competitionId: number;
    name: string;
    teamId: number | null;
    teamName: string | null;
    weight: number;
  }>;
};
export type TopPlayerOfYearHistory = {
  appearances: number;
  bestRank: number;
  firstYear: number;
  lastAppearance?: {
    rank: number;
    year: number;
  };
  previousYearRank?: number | null;
  years: number[];
};

type Player = TopPlayerOfYearCandidate;
type ScoreInputs = Pick<
  Player,
  'maps' | 'bigEventMaps' | 'eliteMaps' | 'bigEventRating' | 'notableRating' | 'pressureRating'
> & {
  mvpPoints: number;
  consistentEvents: number;
  oppositionFactor: number;
  weightedMaps: number;
};

// Keep these in summation order. The very same contributions determine both
// the published order and any explanation of a difference between two players.
export function getRankingComponents(p: ScoreInputs) {
  return {
    awards: p.mvpPoints,
    bigRating: (p.bigEventRating - 1) * 185,
    weightedRating: (p.notableRating - 1) * 45,
    pressure: (p.pressureRating - 1) * 35,
    maps: Math.min(1, p.maps / 45) * 6,
    bigMaps: Math.min(1, p.bigEventMaps / 28) * 28,
    eliteMaps: Math.min(1, p.eliteMaps / 24) * 16,
    consistency: Math.min(1, p.consistentEvents / 6) * 16,
    opposition: p.oppositionFactor,
    weightedMaps: Math.min(6, p.weightedMaps / 22),
  };
}

function validEvent(e?: SeasonEvent | null): e is SeasonEvent {
  return Boolean(
    e &&
      Number.isInteger(e.competitionId) &&
      e.competitionId > 0 &&
      e.name &&
      Number.isInteger(e.maps) &&
      e.maps > 0 &&
      Number.isFinite(e.rating),
  );
}

export function isTopPlayersOfYearMeaningfulPeak(e: SeasonEvent | null, p: Player) {
  return (
    validEvent(e) &&
    e.maps >= 3 &&
    e.rating >= 1.15 &&
    (e.rating >= p.actualRating + 0.04 ||
      p.mvpTournaments.some((m) => m.competitionId === e.competitionId))
  );
}

export function isTopPlayersOfYearMeaningfulWeakness(e: SeasonEvent | null, p: Player) {
  return validEvent(e) && e.maps >= 3 && e.rating < 1.07 && e.rating <= p.bigEventRating - 0.07;
}

const count = (n: number) =>
  ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ??
  String(n);
const rating = (value: number) => value.toFixed(2);
const linkText = (name: string) => name.replace(/\\/g, '\\\\').replace(/([\[\]*_])/g, '\\$1');
const eventLink = (e: { name: string; competitionId: number }) =>
  `[${linkText(e.name)}](/competitions?competitionId=${e.competitionId})`;
const playerLink = (p: Player) => `[${linkText(p.playerName)}](/players?playerId=${p.playerId})`;
const teamLink = (id: number, name: string) => `[${linkText(name)}](/teams?teamId=${id})`;

type EditorialContext = { field?: Player[]; below?: Player | null; above?: Player | null };
type RankingCase = ReturnType<typeof rankingDifference>;

function playoffDetail(match: Player['signatureMatch'], baseline: number) {
  if (
    !match?.opponentTeamId ||
    !match.opponentTeamName ||
    !match.name ||
    match.maps < 2 ||
    !Number.isFinite(match.rating) ||
    match.rating < Math.max(1.25, baseline + (match.stage === 'grand final' ? 0.02 : 0.16))
  )
    return '';
  const opponent = teamLink(match.opponentTeamId, match.opponentTeamName);
  const scored =
    typeof match.won === 'boolean' &&
    Number.isInteger(match.teamScore) &&
    Number.isInteger(match.opponentScore) &&
    Math.min(match.teamScore, match.opponentScore) >= 0 &&
    match.teamScore + match.opponentScore === match.maps &&
    match.teamScore !== match.opponentScore &&
    match.teamScore > match.opponentScore === match.won;
  const result = scored
    ? `${match.teamScore}-${match.opponentScore} ${match.won ? 'win over' : 'loss to'} ${opponent}`
    : `series against ${opponent}`;
  return `In the ${match.stage || 'playoffs'}, he averaged ${rating(match.rating)} across ${count(match.maps)} maps in the ${result}.`;
}

function completeBigEvents(p: Player) {
  const events = p.bigEvents || [];
  if (
    !events.every(validEvent) ||
    new Set(events.map((e) => e.competitionId)).size !== events.length ||
    events.reduce((n, e) => n + e.maps, 0) !== p.bigEventMaps
  )
    return [];
  return events;
}

function byDate(a: SeasonEvent, b: SeasonEvent) {
  return Number(new Date(a.date)) - Number(new Date(b.date)) || a.competitionId - b.competitionId;
}

function averageOf(events: SeasonEvent[]) {
  const maps = events.reduce((n, e) => n + e.maps, 0);
  return { maps, rating: events.reduce((n, e) => n + e.rating * e.maps, 0) / maps };
}

function regionalProfile(p: Player, events: SeasonEvent[], field: Player[]) {
  const region = p.regionalSeason;
  if (
    !region ||
    !events.length ||
    events.some((e) => e.stageOnly) ||
    region.maps < 12 ||
    region.maps > p.actualMaps - p.bigEventMaps ||
    region.maps < p.actualMaps / 4 ||
    p.bigEventMaps > p.actualMaps / 2
  )
    return '';

  const award = p.mvpTournaments.find(
    (m) => m.weight > 0 && events.some((e) => e.competitionId === m.competitionId),
  );
  const title = p.trophies.find(
    (t) =>
      t.teamId &&
      t.teamName &&
      events.some((e) => e.competitionId === t.competitionId && e.teamId === t.teamId),
  );
  const anchor =
    events.find((e) => e.competitionId === award?.competitionId) ||
    events.find((e) => e.competitionId === title?.competitionId) ||
    events.find((e) => e.competitionId === p.bestEvent?.competitionId) ||
    [...events].sort((a, b) => b.maps - a.maps || b.rating - a.rating)[0];
  const name = playerLink(p),
    event = eventLink(anchor);
  const wonTitle = title && anchor.competitionId === title.competitionId;
  const wonMvp = award && anchor.competitionId === award.competitionId;
  const first = region.latestDate && anchor.firstDate && region.latestDate < anchor.firstDate;
  const later = region.firstDate && anchor.date && region.firstDate > anchor.date;
  const standout = region.fieldSize >= 15 && region.rating >= 1.15 && region.betterRated <= 2;
  const line = `a ${rating(region.rating)} rating over ${region.maps} maps in ${region.circuit}`;
  let local = standout
    ? `${name} was one of the standouts in ${region.circuit}. He averaged ${rating(region.rating)} across ${region.maps} maps, a mark ${region.betterRated ? 'bettered by only ' + count(region.betterRated) + ' of the ' + region.fieldSize + ' players who played at least ' + count(REGIONAL_FIELD_MIN_MAPS) + ' maps' : 'nobody else with at least ' + count(REGIONAL_FIELD_MIN_MAPS) + ' maps surpassed'}.`
    : `${name} averaged ${rating(region.rating)} across ${region.maps} maps in ${region.circuit}${region.maps > p.actualMaps / 2 ? ', more than half his maps for the year' : ''}.`;
  const index = field.findIndex((other) => other.playerId === p.playerId);
  const neighbour = index > 0 && field[index - 1];
  if (
    !standout &&
    neighbour &&
    neighbour.regionalSeason?.circuit === region.circuit &&
    neighbour.regionalSeason.maps === region.maps &&
    Math.abs(neighbour.regionalSeason.rating - region.rating) <= 0.06
  ) {
    local = `${name} and ${playerLink(neighbour)}, one place apart here, were closely matched in ${region.circuit} too. Over ${region.maps} maps apiece they averaged ${rating(region.rating)} and ${rating(neighbour.regionalSeason.rating)} respectively.`;
  }
  const team = p.teams.find((t) => t.id === anchor.teamId);
  const result = wonTitle
    ? ` as ${teamLink(title.teamId, title.teamName)} won the title`
    : team && anchor.placement === 2
      ? ` on the run to the final with ${teamLink(team.id, team.name)}`
      : team
        ? ` for ${teamLink(team.id, team.name)}`
        : '';
  const performance =
    anchor.rating >= region.rating + 0.06
      ? `went one better with a ${rating(anchor.rating)} rating`
      : `posted a ${rating(anchor.rating)} rating`;
  const international = `he ${performance} across ${anchor.maps} maps${result}.${wonMvp ? ' He took home the MVP award.' : ''}`;
  if (later) {
    return `At ${event}, ${name} averaged ${rating(anchor.rating)} across ${anchor.maps} maps${result}${wonMvp ? ' and earned the MVP' : ''}. Later in the season he recorded ${line}.`;
  }
  const bridge = first ? `When his chance came at ${event},` : `At ${event},`;
  const best =
    events.length === 1 &&
    field.length === TOP_PLAYERS_OF_YEAR_SIZE &&
    field.every(
      (other) => Number(rating(other.bigEventRating)) <= Number(rating(p.bigEventRating)),
    );
  const scope = best
    ? ` It was his only big event, yet nobody in this year's Top 20 finished with a higher rating at that level.`
    : events.length === 1
      ? ' That run accounted for his entire big-event season.'
      : events.length === 2 && !wonMvp
        ? ` Across his two big events he finished on ${rating(p.bigEventRating)} over ${p.bigEventMaps} maps.`
        : '';
  return `${local} ${bridge} ${international}${scope}`;
}

// Put a defining tournament back into the calendar. Only use "before" or
// "after" when the recorded playing dates of the two stretches don't overlap.
function seasonAroundEvent(anchor: SeasonEvent, events: SeasonEvent[]) {
  const others = events.filter((e) => e.competitionId !== anchor.competitionId);
  if (!others.length) return '';
  const rest = averageOf(others);
  if (rest.maps < 8) return '';
  const early = others.filter((e) => anchor.firstDate && e.date && e.date < anchor.firstDate);
  const late = others.filter((e) => anchor.date && e.firstDate && e.firstDate > anchor.date);
  if (early.length && late.length && early.length + late.length === others.length) {
    const before = averageOf(early),
      after = averageOf(late);
    if (before.maps >= 5 && after.maps >= 5 && Math.abs(before.rating - after.rating) >= 0.08)
      return `He came into the tournament averaging ${rating(before.rating)} over ${before.maps} big-event maps and finished the year at ${rating(after.rating)} across the ${after.maps} that followed.`;
  }
  const stretch =
    anchor.firstDate && others.every((e) => e.date && e.date < anchor.firstDate)
      ? 'before that tournament'
      : anchor.date && others.every((e) => e.firstDate && e.firstDate > anchor.date)
        ? 'after that tournament'
        : 'elsewhere on the big-event circuit';
  return `Across ${rest.maps} maps ${stretch}, he averaged ${rating(rest.rating)}.`;
}

// Each path develops one argument. A series belongs to the event being
// described. A second event needs a relationship (a repeat, contrast or trend).
function seasonProfile(
  p: Player,
  rank: number,
  year: number,
  history: TopPlayerOfYearHistory | undefined,
  field: Player[],
  comparison: RankingCase,
) {
  const name = playerLink(p),
    big = rating(p.bigEventRating);
  const events = completeBigEvents(p);
  const regional = regionalProfile(p, events, field);
  if (regional) return regional;
  const fullEditions = events.every((e) => !e.stageOnly);
  const ordered = [...events].sort(byDate);
  const byRating = [...events].sort(
    (a, b) => a.rating - b.rating || a.competitionId - b.competitionId,
  );
  const floor = byRating[0],
    ceiling = byRating[byRating.length - 1];
  const teamAt = (e: SeasonEvent) => p.teams.find((t) => t.id === e.teamId);
  const stageDetail = (e: SeasonEvent) =>
    e.playoffSeries?.competitionId === e.competitionId
      ? playoffDetail(e.playoffSeries, e.rating)
      : '';
  const previous = history?.previousYearRank;
  const rise =
    previous > rank && previous <= 20 && previous - rank >= 4
      ? `Up from No. ${previous} in ${year - 1}, `
      : '';
  const subject = rise + name;
  const award = p.mvpTournaments.find((a) => a.weight > 0 && a.competitionId && a.name);
  if (award) {
    const title = p.trophies.find(
      (t) => t.competitionId === award.competitionId && t.teamName && t.teamId,
    );
    const event = events.find(
      (e) => e.competitionId === award.competitionId && (!title || e.teamId === title.teamId),
    );
    const team = title && teamLink(title.teamId, title.teamName);
    if (!event || !team)
      return `${subject} earned the MVP at ${eventLink(award)}${team ? ' as ' + team + ' won the title' : ''}. Across the big-event season he averaged ${big} over ${p.bigEventMaps} maps.`;
    const run = `He averaged ${rating(event.rating)} across the ${event.maps} maps it took ${team} to win the title, earning the MVP along the way.`;
    const detail = stageDetail(event);
    const other = events.length === 2 && fullEditions && events.find((e) => e !== event);
    if (
      other &&
      other.date &&
      event.date &&
      byDate(other, event) < 0 &&
      other.rating + 0.12 < event.rating
    )
      return p.bigEventQualifierMaps > p.bigEventMaps
        ? `${name} played ${p.bigEventQualifierMaps} maps in big-event qualifiers for just ${p.bigEventMaps} at the main tournaments. The first opportunity, at ${eventLink(other)}, yielded a ${rating(other.rating)} rating over ${other.maps} maps. At ${eventLink(award)}, though, he averaged ${rating(event.rating)} over ${event.maps} maps to claim the MVP as ${team} won the title.`
        : `${subject} had averaged just ${rating(other.rating)} at ${eventLink(other)} when he arrived at ${eventLink(award)} for his second big event. This time ${team} went all the way, and his ${rating(event.rating)} rating over ${event.maps} maps earned him the MVP. ${detail || 'Those two runs accounted for his entire big-event season.'}`;
    if (rank === 1) {
      const first = `${subject} takes first place on the strength of his ${eventLink(award)} campaign. ${run}`;
      return [first, detail, seasonAroundEvent(event, events)].filter(Boolean).join(' ');
    }
    const secondTitle = p.trophies.find(
      (t) =>
        t.competitionId !== title.competitionId && t.teamId === title.teamId && t.weight >= 1.2,
    );
    if (secondTitle)
      return `${subject} won both ${eventLink(secondTitle)} and ${eventLink(award)} with ${team}. In the latter title run he averaged ${rating(event.rating)} across ${event.maps} maps and earned the MVP.${detail ? ' ' + detail : ''}`;
    const rest = events.filter((e) => e !== event);
    const elsewhere = rest.length && averageOf(rest);
    if (
      elsewhere &&
      elsewhere.maps >= 8 &&
      elsewhere.rating < 1.05 &&
      event.rating >= elsewhere.rating + 0.15
    )
      return `Take ${eventLink(award)} out of ${name}'s season and his big-event rating falls to ${rating(elsewhere.rating)} over ${elsewhere.maps} maps. At that tournament, though, he averaged ${rating(event.rating)} over ${event.maps} maps as ${team} won the title. ${detail || 'That run brought him his MVP award.'}${detail ? ' He left with the MVP.' : ''}`;
    if (p.pressureMaps >= 8 && p.pressureRating >= p.bigEventRating + 0.08)
      return `${subject} was at his best late in tournaments, averaging ${rating(p.pressureRating)} over ${p.pressureMaps} playoff and finals maps against ${big} at big events overall. That form brought its biggest reward at ${eventLink(award)}, where he averaged ${rating(event.rating)} across ${event.maps} maps and earned the MVP as ${team} won the title.`;
    const medal = `${eventLink(award)} was the high point of ${rise ? name + "'s climb from No. " + previous : name + "'s season"}. He averaged ${rating(event.rating)} across ${event.maps} maps for ${team}, collecting the MVP as well as the trophy.`;
    return [medal, detail, seasonAroundEvent(event, events)].filter(Boolean).join(' ');
  }

  const only = fullEditions && events.length === 1 && events[0];
  const ahead = field.filter((other) => Number(rating(other.bigEventRating)) > Number(big));
  const unique =
    field.length === TOP_PLAYERS_OF_YEAR_SIZE &&
    field.filter((other) => rating(other.bigEventRating) === big).length === 1;
  if (only) {
    const team = teamAt(only);
    const detail = stageDetail(only);
    if (unique && ahead.length === 0)
      return `On big-event rating alone, ${name} led this year's Top 20. He averaged ${big} over ${only.maps} maps at ${eventLink(only)}${team ? ' for ' + teamLink(team.id, team.name) : ''}. For all its quality, that run was his entire big-event season.`;
    const teammate =
      team &&
      field.slice(0, rank - 1).find((other) => {
        const theirEvents = completeBigEvents(other);
        return (
          theirEvents.length === 1 &&
          theirEvents[0].competitionId === only.competitionId &&
          theirEvents[0].teamId === only.teamId &&
          theirEvents[0].maps === only.maps
        );
      });
    if (teammate)
      return `${name} shared his only big-event campaign with ${teamLink(team.id, team.name)} teammate ${playerLink(teammate)}. At ${eventLink(only)} the pair averaged ${big} and ${rating(teammate.bigEventRating)} respectively across ${only.maps} maps.${detail ? ' ' + detail.replace('he averaged', name + ' averaged') : ''}`;
    if (only.placement === 2 && team)
      return `${name} made his only big event of ${year} count. ${teamLink(team.id, team.name)} went all the way to the final of ${eventLink(only)}, giving him ${only.maps} maps on which to build his ${big} rating.${detail && !comparison ? ' ' + detail : ''}`;
    return `${subject} earned his place largely on one tournament. At ${eventLink(only)} he put up a ${big} rating across ${only.maps} maps${team ? ' for ' + teamLink(team.id, team.name) : ''}.${detail ? ' ' + detail : ' He never played another big event that season.'}`;
  }

  const trophy = p.trophies.find((t) => t.weight >= 1.2 && t.teamId && t.teamName);
  if (trophy) {
    const e = events.find(
      (e) => e.competitionId === trophy.competitionId && e.teamId === trophy.teamId,
    );
    const team = teamLink(trophy.teamId, trophy.teamName);
    if (!e)
      return `${subject} finished the year with a title at ${eventLink(trophy)} for ${team}. His big-event record over the full season stood at ${big} across ${p.bigEventMaps} maps.`;
    const mvp = field.find(
      (other) =>
        other.mvpTournaments.some((m) => m.competitionId === trophy.competitionId) &&
        other.trophies.some(
          (t) => t.competitionId === trophy.competitionId && t.teamId === trophy.teamId,
        ),
    );
    const teammate =
      mvp &&
      completeBigEvents(mvp).find(
        (other) =>
          other.competitionId === e.competitionId &&
          other.teamId === e.teamId &&
          other.maps === e.maps,
      );
    const detail = stageDetail(e);
    const rest = events.filter((other) => other !== e);
    const other = fullEditions && rest.length === 1 && rest[0];
    if (other && Math.abs(other.rating - e.rating) < 0.05)
      return `${subject} gave ${team} much the same individual return from two very different campaigns. He averaged ${rating(other.rating)} across ${other.maps} maps at ${eventLink(other)}${byDate(other, e) < 0 ? ', then' : ' and'} ${rating(e.rating)} across ${e.maps} as ${team} won ${eventLink(trophy)}.`;
    if (teammate && e.rating <= teammate.rating && teammate.rating - e.rating < 0.05) {
      const pairing = `${playerLink(mvp)} won the MVP at ${eventLink(trophy)}, but ${name} was scarcely a step behind his teammate. Over the same ${e.maps} maps for champions ${team}, their ratings were ${rating(teammate.rating)} and ${rating(e.rating)} respectively.`;
      if (other && other.rating + 0.15 < e.rating)
        return (
          pairing +
          ` ${byDate(other, e) < 0 ? 'It was quite a turnaround from' : 'That was well above his return at'} ${eventLink(other)}, where ${name} averaged ${rating(other.rating)} over ${other.maps} maps.`
        );
      return detail
        ? pairing + ' ' + detail.replace('he averaged', name + ' averaged')
        : pairing + ` Across all ${p.bigEventMaps} big-event maps, ${name} finished on ${big}.`;
    }
    if (other && other.rating + 0.15 < e.rating)
      return `${eventLink(trophy)} made all the difference to ${name}'s season. His ${rating(e.rating)} rating over ${e.maps} maps helped ${team} to the trophy, well above the ${rating(other.rating)} he averaged at his only other big event, ${eventLink(other)}. Between the two he finished on ${big} across ${p.bigEventMaps} maps.`;
    const lead = `${subject} was a central figure in ${team}'s victory at ${eventLink(trophy)}, averaging ${rating(e.rating)} across the ${e.maps}-map campaign.`;
    if (detail) return [lead, detail, seasonAroundEvent(e, events)].filter(Boolean).join(' ');
    if (rest.length) {
      const remaining = averageOf(rest);
      if (remaining.maps >= 8 && e.rating - remaining.rating >= 0.15)
        return `${subject} found another level at ${eventLink(trophy)}. His ${rating(e.rating)} rating over ${e.maps} maps helped ${team} win the title. To put that run in perspective, he averaged ${rating(remaining.rating)} over his other ${remaining.maps} big-event maps.`;
      if (remaining.maps >= 8)
        return (
          lead +
          ` Away from that run, he averaged ${rating(remaining.rating)} over another ${remaining.maps} big-event maps, bringing his season mark to ${big}.`
        );
    }
    return lead;
  }

  if (p.teams.length > 1 && p.teams[1].maps >= 8) {
    const [a, b] = p.teams;
    const lead = `${subject} played ${a.maps} maps for ${teamLink(a.id, a.name)} and another ${b.maps} for ${teamLink(b.id, b.name)} during the season.`;
    const split = [a, b].map((t) => events.filter((e) => e.teamId === t.id));
    if (split.every((group) => group.length)) {
      const [x, y] = split.map(averageOf);
      if (rating(x.rating) === rating(y.rating))
        return (
          lead +
          ` The change of shirt barely registered in his big-event numbers. He averaged ${rating(x.rating)} over ${x.maps} maps for ${teamLink(a.id, a.name)} and matched it across ${y.maps} in ${teamLink(b.id, b.name)} colours.`
        );
      return (
        lead +
        ` His big-event form ${Math.abs(x.rating - y.rating) <= 0.06 ? 'travelled with him' : 'was stronger with ' + teamLink(x.rating > y.rating ? a.id : b.id, x.rating > y.rating ? a.name : b.name)}. He averaged ${rating(x.rating)} over ${x.maps} maps for ${teamLink(a.id, a.name)} and ${rating(y.rating)} over ${y.maps} for ${teamLink(b.id, b.name)}.`
      );
    }
    return (
      lead +
      ` Across those spells, his big-event rating stood at ${big} over ${p.bigEventMaps} maps.`
    );
  }
  if (unique && ahead.length <= 2) {
    const reference = ahead.length
      ? `Only ${ahead.map(playerLink).join(' and ')} averaged more at big events among this year's Top 20.`
      : 'That was the highest rating among the Top 20 at those tournaments.';
    if (ahead.length === 1 && ahead[0].bigEventMaps * 2 <= p.bigEventMaps) {
      const other = ahead[0];
      const support =
        floor &&
        events.length >= 3 &&
        events.every((e) => e.maps >= 3 && !e.stageOnly) &&
        floor.rating >= 1.15;
      const t = support && teamAt(floor);
      return `Only ${playerLink(other)} bettered ${name}'s ${big} big-event rating, and he did it over ${other.bigEventMaps} maps. ${name} sustained that level across ${p.bigEventMaps}.${support ? ' Even at ' + eventLink(floor) + ', his lowest-rated big event of the year, he averaged ' + rating(floor.rating) + ' over ' + floor.maps + ' maps' + (t && floor.placement === 2 ? ' as ' + teamLink(t.id, t.name) + ' reached the final' : '') + '.' : ''}`;
    }
    const lead = `${subject} sustained a ${big} rating over ${p.bigEventMaps} big-event maps. ${reference}`;
    if (
      floor &&
      floor.rating >= 1.1 &&
      events.length >= 3 &&
      fullEditions &&
      events.every((e) => e.maps >= 3)
    ) {
      const t = teamAt(floor);
      return (
        lead +
        ` Even his least productive stop, ${eventLink(floor)}, yielded a ${rating(floor.rating)} rating over ${floor.maps} maps${floor.placement === 2 && t ? ' as ' + teamLink(t.id, t.name) + ' reached the final' : ''}.`
      );
    }
    return lead;
  }
  if (
    fullEditions &&
    events.length >= 3 &&
    floor.rating >= 1.1 &&
    events.every((e) => e.maps >= 3)
  ) {
    if (ceiling.rating - floor.rating <= 0.115) {
      if (comparison?.basis === 'schedule')
        return `${subject} held much the same level over ${p.bigEventMaps} big-event maps, averaging ${big}. His best tournament, ${eventLink(ceiling)} (${rating(ceiling.rating)}), and his quietest, ${eventLink(floor)} (${rating(floor.rating)}), were just ${rating(Number(rating(ceiling.rating)) - Number(rating(floor.rating)))} apart.`;
      return `${subject} gave ${floor.teamId && teamAt(floor) && events.every((e) => e.teamId === floor.teamId) ? teamLink(floor.teamId, teamAt(floor).name) : 'his side'} a reliable return across ${count(events.length)} big events. From ${rating(floor.rating)} at ${eventLink(floor)} to ${rating(ceiling.rating)} at ${eventLink(ceiling)}, his tournament ratings barely moved, leaving him on ${big} across ${p.bigEventMaps} maps.`;
    }
    if (floor.rating >= 1.15)
      return `${subject} never fell below ${rating(floor.rating)} in ${count(events.length)} big-event appearances. That low came over ${floor.maps} maps at ${eventLink(floor)}. At the other end of the range, ${eventLink(ceiling)} drew a ${rating(ceiling.rating)} rating from him over ${ceiling.maps} maps, lifting his average for the season's big events to ${big}.`;
  }
  if (ordered.length >= 4 && fullEditions && ordered.every((e) => e.date && e.maps >= 3)) {
    const half = Math.floor(ordered.length / 2);
    const early = averageOf(ordered.slice(0, half)),
      late = averageOf(ordered.slice(-half));
    if (Math.min(early.maps, late.maps) >= 10 && Math.abs(early.rating - late.rating) >= 0.15) {
      const better = late.rating > early.rating;
      const stretch = better ? ordered.slice(-half) : ordered.slice(0, half);
      const high = [...stretch].sort((a, b) => b.rating - a.rating)[0];
      return `${subject}'s big-event season was strongest ${better ? 'towards the end of the year' : 'in its opening months'}. He averaged ${rating(early.rating)} over ${early.maps} maps at his first ${count(half)} tournaments and ${rating(late.rating)} over ${late.maps} at his last ${count(half)}. The highlight of that ${better ? 'late run' : 'early stretch'} came at ${eventLink(high)}, where he averaged ${rating(high.rating)} across ${high.maps} maps.`;
    }
  }
  const peak = p.bestEvent;
  if (isTopPlayersOfYearMeaningfulPeak(peak, p)) {
    const t = teamAt(peak);
    const detail = stageDetail(peak);
    let lead = `${subject} saved one of his best performances for ${eventLink(peak)}, averaging ${rating(peak.rating)} over ${peak.maps} maps.`;
    if (previous > 0 && rank - previous >= 4) {
      lead = `${name} slipped from No. ${previous} in ${year - 1} to No. ${rank}, but he still stood out at ${eventLink(peak)}. He averaged ${rating(peak.rating)} over ${peak.maps} maps${t && peak.placement >= 2 && peak.placement <= 4 ? ' as ' + teamLink(t.id, t.name) + ' reached the last four' : ''}.`;
    } else if (t && peak.placement >= 2 && peak.placement <= 4) {
      lead = `${teamLink(t.id, t.name)} reached ${peak.placement === 2 ? 'the final' : 'the last four'} of ${eventLink(peak)} with ${name} averaging ${rating(peak.rating)} across ${peak.maps} maps.`;
    }
    if (detail) return lead + ' ' + detail;
    const weak = p.weakEvent;
    if (
      isTopPlayersOfYearMeaningfulWeakness(weak, p) &&
      weak.competitionId !== peak.competitionId &&
      weak.rating + 0.2 < peak.rating
    )
      return (
        lead +
        ` That sort of form eluded him at ${eventLink(weak)}, where he averaged ${rating(weak.rating)} across ${weak.maps} maps. Between the highs and lows he finished on ${big} at big events overall.`
      );
    if (comparison?.basis === 'consistency')
      return (
        lead +
        ` Across a much longer stretch of ${p.bigEventMaps} big-event maps, his rating held at ${big}.`
      );
    return (
      lead + ` For comparison, his average across all ${p.bigEventMaps} big-event maps was ${big}.`
    );
  }
  const rmr = p.rmrEvent;
  if (validEvent(rmr) && rmr.maps >= 5 && rmr.rating >= Math.max(1.45, p.bigEventRating + 0.2))
    return `${name} produced a ${rating(rmr.rating)} rating over ${rmr.maps} maps at ${eventLink(rmr)}. His place among the Top 20 rested on his work at big events, where he averaged ${big} across ${p.bigEventMaps} maps.`;
  const weak = p.weakEvent;
  if (isTopPlayersOfYearMeaningfulWeakness(weak, p))
    return `${subject} averaged ${big} over ${p.bigEventMaps} big-event maps, although ${eventLink(weak)} exposed a dip in that form. His ${rating(weak.rating)} across ${weak.maps} maps there was ${rating(Number(big) - Number(rating(weak.rating)))} below his average at that level.`;
  const match = p.signatureMatch;
  const detail = playoffDetail(match, p.bigEventRating);
  if (detail)
    return `${name}'s ${big} average over ${p.bigEventMaps} big-event maps hid just how high he could peak at ${eventLink(match)}. ${detail}`;
  const limit =
    p.bigEventRating <= p.actualRating - 0.05
      ? `His overall rating of ${rating(p.actualRating)} came down to ${big} over ${p.bigEventMaps} maps against the big-event fields.`
      : `He averaged ${big} over ${p.bigEventMaps} big-event maps out of ${p.actualMaps} maps played that year.`;
  return `${subject} finishes ${year} at No. ${rank}. ${limit}`;
}

// Explain only measured differences. Two players above a sample cap have
// identical points for that term even if one played many more maps.
function rankingDifference(p: Player, rival: Player | undefined, rank: number) {
  const a = p.components,
    b = rival?.components;
  if (!a || !b || p.score <= rival.score) return null;
  const gap = p.score - rival.score;
  const inversion = Number(rating(p.bigEventRating)) < Number(rating(rival.bigEventRating));
  if (rank !== 1 && rank !== 20 && !inversion) return null;
  const advantages = {
    awards: a.awards - b.awards,
    rating: a.bigRating - b.bigRating,
    schedule: a.bigMaps + a.eliteMaps - b.bigMaps - b.eliteMaps,
    consistency: a.consistency - b.consistency,
    pressure: a.pressure - b.pressure,
    weighted: a.weightedRating - b.weightedRating,
    other: Math.max(a.opposition - b.opposition, a.maps - b.maps, a.weightedMaps - b.weightedMaps),
  };
  const [basis, largest] = Object.entries(advantages).sort((a, b) => b[1] - a[1])[0];
  if (largest < 1 || (rank !== 1 && rank !== 20 && largest < gap)) return null;
  const reason = (text: string) => ({ text, basis });
  const other = playerLink(rival);
  const own = playerLink(p);
  const place =
    rank === 1 ? 'first place' : rank === 20 ? 'the last place in the Top 20' : `No. ${rank}`;
  if (advantages.awards === largest && p.mvpTournaments.length) {
    const award = p.mvpTournaments[0],
      theirs = rival.mvpTournaments[0];
    if (p.mvpTournaments.length >= 2 && p.mvpCount > rival.mvpCount) {
      const honours = p.mvpTournaments
        .filter((m) => m.weight > 0)
        .slice(0, 2)
        .map(eventLink);
      if (honours.length === 2)
        return reason(
          `MVP honours at both ${honours.join(' and ')} gave ${own} an advantage over ${other}, who finished with ${count(rival.mvpCount)} ${rival.mvpCount === 1 ? 'award' : 'awards'}.`,
        );
    }
    if (theirs && p.mvpCount === 1 && rival.mvpCount === 1)
      return reason(
        `That gave him an edge over ${other}, whose own MVP came at ${eventLink(theirs)}. Of the two awards, the one at ${eventLink(award)} carried more weight in the race for ${place}.`,
      );
    const edge = inversion
      ? `${other} had the higher big-event rating (${rating(rival.bigEventRating)} over ${rival.bigEventMaps} maps to ${rating(p.bigEventRating)} over ${p.bigEventMaps}). `
      : '';
    const without = !rival.mvpCount && largest > gap;
    if (without && rank === 1 && inversion)
      return reason(
        `Over the full season, ${other} had the higher big-event rating, averaging ${rating(rival.bigEventRating)} across ${rival.bigEventMaps} maps to ${own}'s ${rating(p.bigEventRating)} across ${p.bigEventMaps}. Without the MVP award, ${own} would have ranked behind him.`,
      );
    if (without && p.bigEventRating < 1.15 && inversion)
      return reason(
        `That distinction put ${own} ahead of ${other} for ${place}. ${other} averaged ${rating(rival.bigEventRating)} at big events and would have finished higher without ${own}'s award.`,
      );
    if (without)
      return reason(
        `${edge}Without the ${p.mvpCount === 1 ? 'MVP award' : 'MVP awards'}, ${own} would have finished behind ${other}.`,
      );
    return reason(
      `${edge}${own} earned more points from MVP awards than ${other}, which helped him secure ${place}.`,
    );
  }
  if (
    advantages.schedule === largest &&
    p.bigEventMaps > rival.bigEventMaps &&
    p.eliteMaps >= rival.eliteMaps
  ) {
    if (rank === 20)
      return reason(
        `At the cut-off, those ${p.bigEventMaps} maps gave ${own} more credit for big-event experience than ${other}, who played ${rival.bigEventMaps}.${inversion ? ' That helped settle the last spot even though ' + other + ' had the higher rating, ' + rating(rival.bigEventRating) + ' to ' + rating(p.bigEventRating) + '.' : ''}`,
      );
    if (
      p.bigEvents?.length === 1 &&
      rival.bigEvents?.length === 1 &&
      p.bigEvents[0].competitionId === rival.bigEvents[0].competitionId &&
      rank >= 2 &&
      rank < 19
    )
      return reason(
        `The tournament also explains why ${other} stopped one place short of ${own}. Both built their big-event records there, but ${own} sustained a ${rating(p.bigEventRating)} rating over ${p.bigEventMaps} maps to ${rival.bigEventMaps} for ${other}. The extra maps counted in his favour.`,
      );
    if (rival.bigEvents?.some((e) => e.maps === rival.bigEventMaps) && rank >= 2 && rank < 19)
      return reason(
        `By comparison, ${own} maintained a ${rating(p.bigEventRating)} rating over ${p.bigEventMaps} big-event maps. Credit for that longer campaign helped him finish one place ahead of ${other}.`,
      );
    if (inversion)
      return reason(
        `${other} averaged more at big events (${rating(rival.bigEventRating)} to ${rating(p.bigEventRating)}), but played ${rival.bigEventMaps} maps there to ${own}'s ${p.bigEventMaps}. The larger sample helped ${own} finish ahead.`,
      );
    return reason(
      `${own} played ${p.bigEventMaps} big-event maps to ${rival.bigEventMaps} for ${other}. That advantage in big-event experience counted towards ${place}.`,
    );
  }
  if (advantages.rating === largest && rating(p.bigEventRating) !== rating(rival.bigEventRating)) {
    return reason(
      `The edge over ${other} for ${place} came chiefly at big events, where ${own} averaged ${rating(p.bigEventRating)} across ${p.bigEventMaps} maps to his rival's ${rating(rival.bigEventRating)} across ${rival.bigEventMaps}.`,
    );
  }
  if (basis === 'consistency' && p.consistentEvents > rival.consistentEvents) {
    if (rank === TOP_PLAYERS_OF_YEAR_SIZE)
      return reason(
        `${own} posted a rating of at least 1.05 over two or more maps at ${count(p.consistentEvents)} big ${p.consistentEvents === 1 ? 'event' : 'events'}. ${other} ${rival.consistentEvents ? 'did so at ' + count(rival.consistentEvents) : 'never reached that mark'} and missed the Top 20 by one place.`,
      );
    const teammates =
      p.teamId && p.teamId === rival.teamId && p.teams.length === 1 && rival.teams.length === 1;
    if (teammates && p.consistentEvents === 2 && rival.consistentEvents === 1)
      return reason(
        `Being able to deliver twice helped ${own} edge his teammate ${other}. He reached a 1.05 rating at two big events to his teammate's one.`,
      );
    return reason(
      `It was the repeat performances that separated ${own} from ${other}. Across big events where they played at least two maps, ${own} finished on 1.05 or better at ${count(p.consistentEvents)}, compared with ${count(rival.consistentEvents)} for ${other}.`,
    );
  }
  if (advantages.pressure === largest && p.pressureMaps >= 4 && rival.pressureMaps >= 4) {
    return reason(
      `The playoff and finals maps favoured ${own} over ${other}. He averaged ${rating(p.pressureRating)} across ${p.pressureMaps} of them to his rival's ${rating(rival.pressureRating)} across ${rival.pressureMaps}.`,
    );
  }
  if (advantages.weighted === largest && rating(p.notableRating) !== rating(rival.notableRating)) {
    return reason(
      `Weighting the maps by event, stage and opposition gave ${own} a ${rating(p.notableRating)} rating to ${rating(rival.notableRating)} for ${other}, an advantage in the race for ${place}.`,
    );
  }
  return null;
}

export function buildTopPlayersOfYearAnalysis(
  p: Player,
  rank: number,
  year: number,
  history?: TopPlayerOfYearHistory,
  context: EditorialContext = {},
) {
  const focusedOnOneEvent = (candidate?: Player) =>
    candidate?.bigEvents?.some((e) => e.maps === candidate.bigEventMaps);
  const ownRace = rankingDifference(p, context.below, rank);
  // A single-event standout is the natural place to explain a higher rating
  // on a smaller sample. Cover that pair once across the whole article.
  const inheritedRace =
    focusedOnOneEvent(p) && context.above && rank > 2 && rank < 20
      ? rankingDifference(context.above, p, rank - 1)
      : null;
  const passToNext =
    ownRace?.basis === 'schedule' && focusedOnOneEvent(context.below) && rank > 1 && rank < 19;
  const comparison =
    inheritedRace?.basis === 'schedule' ? inheritedRace : passToNext ? null : ownRace;
  const profile = seasonProfile(p, rank, year, history, context.field || [], comparison);
  if (rank === TOP_PLAYERS_OF_YEAR_SIZE && context.below && comparison?.basis !== 'consistency') {
    const finish = `${playerLink(context.below)} finished 21st, one place short of the Top 20.`;
    return [profile, [comparison?.text, finish].filter(Boolean).join(' ')].join('\n\n');
  }
  return [profile, comparison?.text].filter(Boolean).join('\n\n');
}

function topPlayersSubtitle(ranking: Player[], history: Map<number, TopPlayerOfYearHistory>) {
  const [winner, runnerUp, third] = ranking;
  const previous = history.get(winner.playerId)?.previousYearRank;
  if (previous === 1) return `${winner.playerName} holds on to No. 1 for another year.`;
  if (previous >= 10 && previous <= TOP_PLAYERS_OF_YEAR_SIZE)
    return `${winner.playerName} climbs from No. ${previous} last year to No. 1 this season.`;

  if (
    winner.teamId &&
    winner.teamName &&
    [runnerUp, third].every((p) => p.teamId === winner.teamId)
  )
    return `${winner.teamName} take all three places on the podium.`;

  // Count each player once, under the same season team shown on their ranking card.
  const teams = new Map<number, { name: string; players: number }>();
  for (const p of ranking) {
    if (!p.teamId || !p.teamName) continue;
    const team = teams.get(p.teamId) || { name: p.teamName, players: 0 };
    team.players++;
    teams.set(p.teamId, team);
  }
  const most = Math.max(0, ...[...teams.values()].map((team) => team.players));
  const leaders = [...teams.values()].filter((team) => team.players === most);
  if (most >= 4 && leaders.length === 1) {
    const number = count(most);
    return `${number[0].toUpperCase() + number.slice(1)} ${leaders[0].name} players make this year's Top 20.`;
  }
  if (most >= 4 && leaders.length === 2)
    return `${leaders[0].name} and ${leaders[1].name} each place ${count(most)} players in the Top 20.`;

  if (ranking.slice(0, 3).every((p) => p.mvpCount > 0))
    return 'All three players on the podium won a tournament MVP this season.';
  return `${winner.playerName} takes first place ahead of ${runnerUp.playerName}.`;
}

export function analyseTopPlayers(
  ranking: Player[],
  year: number,
  history: Map<number, TopPlayerOfYearHistory>,
  firstOutside?: Player,
) {
  if (
    ranking.length !== TOP_PLAYERS_OF_YEAR_SIZE ||
    new Set(ranking.map((p) => p.playerId)).size !== ranking.length ||
    ranking.some(
      (p, i) =>
        !p.playerName ||
        !(p.playerId > 0) ||
        ![p.score, p.actualRating, p.bigEventRating, p.notableRating, p.pressureRating].every(
          Number.isFinite,
        ) ||
        ![p.actualMaps, p.maps, p.bigEventMaps].every(Number.isInteger) ||
        p.bigEventMaps < TOP_PLAYERS_OF_YEAR_MIN_BIG_EVENT_MAPS ||
        p.maps < TOP_PLAYERS_OF_YEAR_MIN_MAPS ||
        (p.components &&
          (!Object.values(p.components).every(Number.isFinite) ||
            Math.abs(Object.values(p.components).reduce((sum, v) => sum + v, 0) - p.score) >
              1e-8)) ||
        p.actualMaps < p.maps ||
        p.maps < p.bigEventMaps ||
        (i > 0 && ranking[i - 1].score < p.score),
    )
  )
    return null;

  const profiles = ranking.map((p, i) =>
    buildTopPlayersOfYearAnalysis(p, i + 1, year, history.get(p.playerId), {
      field: ranking,
      above: ranking[i - 1],
      below: ranking[i + 1] || firstOutside,
    }),
  );
  return { summary: topPlayersSubtitle(ranking, history), profiles };
}

import { FederationSlug } from '@liga/shared';
import { ESL_PRO_LEAGUE_COACH_MESSAGES } from './esl-pro-league-coach-message-data';

export type EslProLeagueRegion = 'Europe' | 'Americas' | 'Asia' | 'Oceania';
export type EslProLeagueCoachOutcome =
  | 'start'
  | 'playoff_qualified'
  | 'missed_playoffs_retained'
  | 'missed_playoffs_relegated'
  | 'round_of_16_loss'
  | 'quarterfinal_loss'
  | 'semifinal_loss'
  | 'final_loss'
  | 'playoff_relegated'
  | 'champion';
export type EslProLeagueRankingBand = '1-5' | '6-10' | '11-20' | '21+';

export const EPL_RETENTION_SLOTS: Readonly<Record<EslProLeagueRegion, number>> = {
  Europe: 9,
  Americas: 4,
  Asia: 2,
  Oceania: 1,
};

export function getEslProLeagueRegion(
  federationSlug: string | null | undefined,
): EslProLeagueRegion | null {
  if (federationSlug === FederationSlug.ESPORTS_EUROPA) return 'Europe';
  if (federationSlug === FederationSlug.ESPORTS_AMERICAS) return 'Americas';
  if (federationSlug === FederationSlug.ESPORTS_ASIA) return 'Asia';
  if (federationSlug === FederationSlug.ESPORTS_OCE) return 'Oceania';
  return null;
}

export function getEslProLeagueRankingBand(
  rank: number | null | undefined,
): EslProLeagueRankingBand | null {
  if (!Number.isInteger(rank) || rank == null || rank < 1) return null;
  if (rank <= 5) return '1-5';
  if (rank <= 10) return '6-10';
  if (rank <= 20) return '11-20';
  return '21+';
}

export function getEslProLeagueCoachMessage(params: {
  openingWorldRank: number | null | undefined;
  region: EslProLeagueRegion;
  outcome: EslProLeagueCoachOutcome;
  regionalPosition?: string | number | null;
}) {
  const band = getEslProLeagueRankingBand(params.openingWorldRank);
  if (!band) return null;
  const messages = ESL_PRO_LEAGUE_COACH_MESSAGES[params.outcome];
  const message = band === '21+' ? messages['21+'][params.region] : messages[band];
  return message
    .split('REGIONAL_POSITION')
    .join(String(params.regionalPosition ?? ''))
    .split('REGION')
    .join(params.region)
    .split('RETENTION_SLOTS')
    .join(String(EPL_RETENTION_SLOTS[params.region]));
}

export function getEslProLeagueOpeningRankFromConversation(params: {
  dialogueContents: readonly string[];
  region: EslProLeagueRegion;
}) {
  for (const rank of [1, 6, 11, 21]) {
    const message = getEslProLeagueCoachMessage({
      openingWorldRank: rank,
      region: params.region,
      outcome: 'start',
    });
    if (message && params.dialogueContents.includes(message)) return rank;
  }
  return null;
}

export function getEslProLeagueGroupOutcome(params: {
  groupPosition: number | null | undefined;
  regionalRetentionRank: number | null | undefined;
  region: EslProLeagueRegion;
}) {
  if (params.groupPosition != null && params.groupPosition <= 4) {
    return 'playoff_qualified' as const;
  }
  if (
    params.regionalRetentionRank != null &&
    params.regionalRetentionRank <= EPL_RETENTION_SLOTS[params.region]
  ) {
    return 'missed_playoffs_retained' as const;
  }
  return 'missed_playoffs_relegated' as const;
}

export function getEslProLeagueRegionalRetentionRank<
  T extends {
    groupPosition: number;
    overallPosition: number;
    region: EslProLeagueRegion;
  },
>(params: { entries: readonly T[]; region: EslProLeagueRegion; target: T }) {
  const ranked = params.entries
    .filter((entry) => entry.region === params.region)
    .sort((a, b) => {
      const aPlayoff = a.groupPosition <= 4;
      const bPlayoff = b.groupPosition <= 4;
      if (aPlayoff !== bPlayoff) return aPlayoff ? -1 : 1;
      return a.overallPosition - b.overallPosition;
    });
  const index = ranked.indexOf(params.target);
  return index < 0 ? null : index + 1;
}

export function getEslProLeagueCoachSubject(season: number) {
  return `ESL Pro League — Season ${season}`;
}

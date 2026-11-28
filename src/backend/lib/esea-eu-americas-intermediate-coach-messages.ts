import { FederationSlug } from '@liga/shared';

export type EseaEuAmericasIntermediateRegion = 'Europe' | 'Americas';
export type EseaEuAmericasIntermediateCoachOutcome =
  | 'start'
  | 'missed_playoffs'
  | 'relegated'
  | 'playoff_qualified'
  | 'quarterfinal_loss'
  | 'semifinal_loss'
  | 'final_loss'
  | 'champion';

const MESSAGES: Record<EseaEuAmericasIntermediateCoachOutcome, string> = {
  start:
    "Our ESEA Intermediate campaign gets underway tomorrow! I'd like us to aim for a playoff spot and give ourselves a chance of earning promotion to Main. Qualifying for the CCT Series would also be a nice reward for a good regular season. Let's stay focused, take things one match at a time and see how far we can go this season. Good luck!",
  missed_playoffs:
    "It's disappointing that we couldn't make it to the playoffs this season, but at least we've managed to retain our place in Intermediate. We've still got plenty of room for improvement, so let's work on our weaknesses and aim to challenge for promotion next season.",
  relegated:
    "It's been a difficult season for us, and I'm disappointed that we've been relegated to Open. We haven't performed consistently enough to maintain our place in Intermediate, and that's something we need to address together. Let's use this setback as motivation to improve and earn our way back next season.",
  playoff_qualified:
    "Well done on securing a playoff spot and qualifying for the CCT Series! We're now just one win away from earning promotion to Main. I'm pleased with how we've performed so far, so let's carry that confidence into the playoffs and make the most of this opportunity.",
  quarterfinal_loss:
    "It's frustrating to fall just one match short of promotion to Main. I felt we had a good chance of getting there this season, but unfortunately, it wasn't to be. The silver lining is that we've secured our place in the CCT Series at the end of May, so we've still got something to look forward to.",
  semifinal_loss:
    "It's a shame our playoff run has come to an end, but I'm really pleased that we've managed to earn promotion to Main. We've made good progress this season and still have the CCT Series ahead of us. Let's build on what we've achieved and prepare ourselves for the next level of competition.",
  final_loss:
    "I would have loved to see us finish the season with a trophy, but there's still plenty to be proud of. We've earned promotion to Main and qualified for the CCT Series. Despite today's disappointment, it's been a successful season for us overall. Well done on earning promotion!",
  champion:
    "Congratulations, champion! What a fantastic way to finish our season. We've earned promotion to Main, secured our place in the CCT Series at the end of May and picked up a trophy along the way. I'm really pleased with how we've developed as a team, and I'm looking forward to seeing what we can achieve at the next level. Enjoy the victory - you've earned it!",
};

export function getEseaEuAmericasIntermediateRegion(
  federationSlug: string | null | undefined,
): EseaEuAmericasIntermediateRegion | null {
  if (federationSlug === FederationSlug.ESPORTS_EUROPA) return 'Europe';
  if (federationSlug === FederationSlug.ESPORTS_AMERICAS) return 'Americas';
  return null;
}

export function getEseaEuAmericasIntermediateCoachMessage(
  outcome: EseaEuAmericasIntermediateCoachOutcome,
) {
  return MESSAGES[outcome];
}

export function getEseaEuAmericasIntermediateRegularSeasonOutcome(params: {
  groupPosition: number | null | undefined;
  overallPosition: number | null | undefined;
}) {
  if (params.overallPosition != null && params.overallPosition <= 8) {
    return 'playoff_qualified' as const;
  }
  if (params.groupPosition === 10) return 'relegated' as const;
  return 'missed_playoffs' as const;
}

export function getEseaEuAmericasIntermediateCoachSubject(params: {
  region: EseaEuAmericasIntermediateRegion;
  season: number;
}) {
  return `${params.region} ESEA Intermediate — Season ${params.season}`;
}


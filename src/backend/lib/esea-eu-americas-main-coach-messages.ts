import { FederationSlug } from '@liga/shared';

export type EseaEuAmericasMainRegion = 'Europe' | 'Americas';
export type EseaEuAmericasMainCoachOutcome =
  | 'start'
  | 'missed_playoffs'
  | 'relegated'
  | 'playoff_qualified'
  | 'quarterfinal_loss'
  | 'semifinal_loss'
  | 'final_loss'
  | 'champion';

const SHARED_MESSAGES: Partial<Record<EseaEuAmericasMainCoachOutcome, string>> = {
  start:
    "Our ESEA Main campaign gets underway tomorrow! I'd like to see us challenge for a playoff spot and put ourselves in contention for promotion to Advanced. It's going to be a competitive season, but I'm confident in our abilities. Let's get off to a strong start and build from there. Good luck!",
  missed_playoffs:
    "It's disappointing that we couldn't make it to the playoffs this season. I felt we were capable of achieving a little more, but at least we've secured our place in Main for next season. Let's build on the experience we've gained and come back better prepared to challenge for promotion.",
  relegated:
    "Unfortunately, we haven't been good enough this season and will be dropping back to Intermediate. It's a disappointing setback, but we need to learn from our mistakes and work on becoming a more consistent team. Our priority now is to earn promotion back to Main next season.",
  quarterfinal_loss:
    "I'm gutted that we've fallen just one match short of promotion to Advanced. I really felt we had what it takes to make that next step this season. The positive is that we've qualified for the CCT Series at the end of May, which gives us another opportunity to prove ourselves. Let's make sure we're ready for it.",
};

const REGIONAL_MESSAGES: Record<
  EseaEuAmericasMainRegion,
  Record<
    Extract<
      EseaEuAmericasMainCoachOutcome,
      'playoff_qualified' | 'semifinal_loss' | 'final_loss' | 'champion'
    >,
    string
  >
> = {
  Europe: {
    playoff_qualified:
      "Great work securing a playoff spot! Reaching the semi-finals would not only earn us promotion to Advanced but also secure an invitation to ESL Challenger later this year. We've got a great opportunity ahead of us, so let's give it everything we've got!",
    semifinal_loss:
      "It's a shame we couldn't make it to the grand final, but we've achieved two fantastic things this season - promotion to Advanced and qualification for ESL Challenger! I'm really looking forward to competing at the LAN in CITY at the end of June. We can be proud of how far we've come this season. Well done!",
    final_loss:
      "It's disappointing to come so close to winning the title, but we've still had a very successful season. We've earned promotion to Advanced and secured our invitation to ESL Challenger in CITY at the end of June. I'm proud of what we've achieved together, and I'm excited to see what comes next for us.",
    champion:
      "WE'RE CHAMPIONS! What a fantastic way to end our ESEA Main campaign. We've earned promotion to Advanced and secured ourselves a spot at ESL Challenger in CITY at the end of June. I'm really proud of what we've accomplished together, and I can't wait to see how we perform at the upcoming LAN. Congratulations on a brilliant season!",
  },
  Americas: {
    playoff_qualified:
      "Congratulations on making it to the playoffs! I'm really pleased with how we've performed during the regular season. We're now just one win away from earning promotion to Advanced, so let's keep up the good work and make it count!",
    semifinal_loss:
      "Although it's disappointing to see our playoff run come to an end, I'm really pleased that we've secured promotion to Advanced. We've made some great progress this season, and I'm looking forward to seeing how we handle the step up in competition. Well done on earning promotion!",
    final_loss:
      "Losing the grand final is a tough one to take, especially after such a promising season. Nevertheless, we've achieved our main objective of earning promotion to Advanced. I'm really pleased with how we've developed as a team, and we should take plenty of confidence from this campaign into next season.",
    champion:
      "Congratulations, champions! Winning ESEA Main and earning promotion to Advanced is a fantastic achievement for this team. I'm delighted with how we've developed throughout the season, and I'm excited to see what we can achieve at the next level. Enjoy this victory - you've worked hard for it!",
  },
};

export function getEseaEuAmericasMainRegion(
  federationSlug: string | null | undefined,
): EseaEuAmericasMainRegion | null {
  if (federationSlug === FederationSlug.ESPORTS_EUROPA) return 'Europe';
  if (federationSlug === FederationSlug.ESPORTS_AMERICAS) return 'Americas';
  return null;
}

export function getEseaEuAmericasMainCoachMessage(params: {
  region: EseaEuAmericasMainRegion;
  outcome: EseaEuAmericasMainCoachOutcome;
  city?: string | null;
}) {
  const sharedMessage = SHARED_MESSAGES[params.outcome];
  const message =
    sharedMessage ??
    REGIONAL_MESSAGES[params.region][
      params.outcome as keyof (typeof REGIONAL_MESSAGES)[EseaEuAmericasMainRegion]
    ];
  return message.split('CITY').join(params.city || 'the ESL Challenger host city');
}

export function getEseaEuAmericasMainRegularSeasonOutcome(params: {
  groupPosition: number | null | undefined;
  overallPosition: number | null | undefined;
}) {
  if (params.overallPosition != null && params.overallPosition <= 8) {
    return 'playoff_qualified' as const;
  }
  if (params.groupPosition != null && params.groupPosition >= 9) return 'relegated' as const;
  return 'missed_playoffs' as const;
}

export function getEseaEuAmericasMainCoachSubject(params: {
  region: EseaEuAmericasMainRegion;
  season: number;
}) {
  return `${params.region} ESEA Main — Season ${params.season}`;
}

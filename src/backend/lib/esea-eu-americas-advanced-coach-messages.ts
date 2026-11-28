import { FederationSlug } from '@liga/shared';

export type EseaEuAmericasAdvancedRegion = 'Europe' | 'Americas';
export type EseaEuAmericasAdvancedCoachOutcome =
  | 'start'
  | 'relegated'
  | 'playoff_qualified'
  | 'round_of_16_loss'
  | 'quarterfinal_loss'
  | 'semifinal_loss'
  | 'final_loss'
  | 'champion';

const MESSAGES: Record<
  EseaEuAmericasAdvancedRegion,
  Record<EseaEuAmericasAdvancedCoachOutcome, string>
> = {
  Europe: {
    start:
      "Our ESEA Advanced campaign gets underway tomorrow! With eight spots at ESL Pro League up for grabs, we've got a great opportunity to take a big step forward as a team. Let's focus on putting together a strong regular season and getting ourselves into the playoffs. I'm excited to see what we can achieve!",
    relegated:
      "I'm really disappointed that we've been relegated to Main, especially with so much to play for this season. We simply haven't performed at the level required, and we'll need to address that together. Let's focus on rebuilding our confidence and earning promotion back to Advanced next season.",
    playoff_qualified:
      "Great work making it to the playoffs! We're now just one win away from qualifying for ESL Pro League. It's an exciting position to be in, but the job isn't done yet. Let's prepare thoroughly for our next match and make the most of this opportunity!",
    round_of_16_loss:
      "I'm gutted that we've fallen just one win short of qualifying for ESL Pro League. We had a great opportunity in front of us, which makes this defeat particularly difficult to take. At least we've retained our place in Advanced, and hopefully we can make the most of our next opportunity.",
    quarterfinal_loss:
      "It's a shame we couldn't progress further in the playoffs, but we've achieved something fantastic this season - we're going to ESL Pro League! I'm really pleased with what we've accomplished together, and I'm excited to see how we measure up against some of the best teams in the world in August. Congratulations on earning promotion!",
    semifinal_loss:
      "It's disappointing that we couldn't make it to the grand final, but securing promotion to ESL Pro League is a fantastic achievement. We've had a really strong season, and I'm excited to see how we perform on the international stage in August. We can be proud of what we've achieved together!",
    final_loss:
      "It's a tough feeling to come so close to lifting the trophy, but we shouldn't let today's defeat overshadow an excellent season. We've secured promotion to ESL Pro League, and I'm incredibly proud of the progress we've made together. I'm really looking forward to seeing what we can achieve in August!",
    champion:
      "WE'RE ESEA ADVANCED CHAMPIONS! What a fantastic achievement for this team. Winning the division and earning promotion to ESL Pro League is a brilliant reward for all the hard work we've put in this season. We'll be competing against some of the best teams in the world in August, and I couldn't be more excited. Enjoy this moment – you've earned it!",
  },
  Americas: {
    start:
      "Our ESEA Advanced season starts tomorrow! I'd love to see us make a deep playoff run and challenge for one of the four available spots at ESL Pro League. It won't be easy, but I believe we're capable of getting there. Let's start the season with confidence and take things one match at a time.",
    relegated:
      "Unfortunately, our performances this season haven't been good enough to keep us in Advanced. It's a frustrating setback, particularly when we were hoping to challenge for a spot at ESL Pro League. We've got some work to do, and our priority now is to get ourselves back into Advanced next season.",
    playoff_qualified:
      "Well done on reaching the playoffs and securing our place in Advanced for next season! However, we've still got our sights set on qualifying for ESL Pro League. It'll take two more wins to get there, so let's stay focused and keep up the good work.",
    round_of_16_loss:
      "It's disappointing to see our playoff run end this early. I was hoping we'd put up a stronger challenge for promotion to ESL Pro League, but at least we've secured our place in Advanced for next season. Let's work on our shortcomings and aim for a deeper playoff run next time.",
    quarterfinal_loss:
      "I'm gutted that we've fallen just one match short of qualifying for ESL Pro League. I genuinely believed we could make it this season, which makes today's defeat even more frustrating. We've shown that we're capable of challenging for promotion, though, so let's build on that and go a step further next season.",
    semifinal_loss:
      "WE'RE GOING TO ESL PRO LEAGUE! What a fantastic achievement for this team! Of course, reaching the grand final and qualifying for ESL Challenger would have been a nice bonus, but we've accomplished something far more important this season. I'm incredibly proud of our performances and can't wait to see us competing against some of the best teams in the world in August. Congratulations on earning promotion!",
    final_loss:
      "Of course, it would have been lovely to finish our campaign with a trophy, but what a season it's been for us! We've earned promotion to ESL Pro League and secured an invitation to ESL Challenger in CITY at the end of June. We've got some exciting opportunities ahead of us, and I'm incredibly proud of what we've accomplished together.",
    champion:
      "WE'VE DONE IT! We're ESEA Advanced champions, and what a season it's been! We've got an exciting summer ahead of us, starting with ESL Challenger in CITY at the end of June, followed by ESL Pro League in August.\n\nI'm incredibly proud of how far we've come as a team, and I can't wait to see what we can achieve on the international stage. For now, enjoy the celebrations. Congratulations, champions!",
  },
};

export function getEseaEuAmericasAdvancedRegion(
  federationSlug: string | null | undefined,
): EseaEuAmericasAdvancedRegion | null {
  if (federationSlug === FederationSlug.ESPORTS_EUROPA) return 'Europe';
  if (federationSlug === FederationSlug.ESPORTS_AMERICAS) return 'Americas';
  return null;
}

export function getEseaEuAmericasAdvancedCoachMessage(params: {
  region: EseaEuAmericasAdvancedRegion;
  outcome: EseaEuAmericasAdvancedCoachOutcome;
  city?: string | null;
}) {
  return MESSAGES[params.region][params.outcome]
    .split('CITY')
    .join(params.city || 'the ESL Challenger host city');
}

export function getEseaEuAmericasAdvancedRegularSeasonOutcome(
  groupPosition: number | null | undefined,
) {
  return groupPosition != null && groupPosition <= 8
    ? ('playoff_qualified' as const)
    : ('relegated' as const);
}

export function getEseaEuAmericasAdvancedCoachSubject(params: {
  region: EseaEuAmericasAdvancedRegion;
  season: number;
}) {
  return `${params.region} ESEA Advanced — Season ${params.season}`;
}


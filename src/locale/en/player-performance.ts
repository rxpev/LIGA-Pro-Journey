export type PlayerPerformanceMessageContext =
  | 'initial-warning'
  | 'final-warning'
  | 'performance-benching'
  | 'replacement-benching';

export type PlayerPerformanceMessageValues = {
  playerName: string;
  teamName: string;
  coachName: string;
  role: string;
  tierName: string;
  rating: string;
  maps: string;
  matches: string;
  recentFiveRating: string;
  previousTenRating: string;
  ratingTrend: string;
  actualWinRate: string;
  expectedWinRate: string;
  resultsDelta: string;
  performanceScore: string;
  poorReviewCount: string;
  requiredReviewCount: string;
  replacementName: string;
  replacementRole: string;
};

type RoleGroup = 'fragging' | 'igl';

const messages: Record<
  PlayerPerformanceMessageContext,
  Record<RoleGroup, readonly [string, string, string]>
> = {
  'initial-warning': {
    fragging: [
      `Hey {{playerName}},

I wanted to have a word with you about your recent performances. Your average rating of {{rating}} across {{maps}} maps is below what I'd like to see from you in your role as {{role}}.

I believe you're capable of playing at a higher level, and I want to help you get there. For now, let's focus on finding some consistency and getting your confidence back. I'm not considering a lineup change at this stage, but I do need to see an improvement.`,
      `Hey {{playerName}},

I've been reviewing your recent performances, and there are a few things that concern me. You've averaged a {{recentFiveRating}} rating over your last five maps, compared to {{previousTenRating}} over the previous ten.

Considering the level we're competing at with {{teamName}}, we need more consistent contributions from you. Let's work together on turning things around before this develops into a bigger issue.`,
      `Hey {{playerName}},

I wanted to be upfront with you. Your performances lately haven't been at the level we need from you, and it's something we can't afford to ignore.

I know you've got the ability to contribute more to this team, which is why I want to give you the opportunity to put things right. Let's make the upcoming matches count.`,
    ],
    igl: [
      `Hey {{playerName}},

I've been looking at our recent results, and I think we need to address a few things. Our actual win rate of {{actualWinRate}} is falling short of the expected {{expectedWinRate}}.

As our IGL, you play an important role in getting the most out of this lineup. I'm not placing all the responsibility on you, but I'd like us to review our tactical approach and see where we can improve.`,
      `Hey {{playerName}},

I haven't been entirely satisfied with how we've been performing as a team lately. We're not getting the results I believe this lineup is capable of achieving.

I'd like us to spend some time reviewing our approach together, particularly our decision-making and adaptations during matches. I still have confidence in you as our IGL, but we need to start seeing some progress.`,
      `Hey {{playerName}},

Competing at the {{tierName}} level comes with certain expectations, and unfortunately, our recent results haven't quite met them.

I appreciate that leading a team isn't an easy responsibility, and I'm not expecting you to solve everything on your own. However, I do need to see improvements in how we're performing under your leadership. Let's work on that together.`,
    ],
  },
  'final-warning': {
    fragging: [
      `Hey {{playerName}},

We've spoken previously about your individual performances, but unfortunately, I haven't seen enough improvement since then. You've now accumulated {{poorReviewCount}} unsatisfactory performance reviews, with {{requiredReviewCount}} being the threshold for a lineup change.

I need you to understand that your place in the starting five is under serious consideration. I want to give you the opportunity to turn things around, but we're running out of time.`,
      `Hey {{playerName}},

I've reviewed your performances again, and your current rating of {{rating}} and overall performance score of {{performanceScore}} remain concerning.

We've given you time to improve, but the situation hasn't developed the way I'd hoped. If we don't see a meaningful improvement in your upcoming performances, we'll have to consider moving you to the bench.

I hope you can give us a reason not to make that decision.`,
      `Hey {{playerName}},

I don't particularly enjoy having these conversations, but I need to be clear about where things stand. Your recent performances have put your position in the lineup at risk, and our previous conversations haven't led to the improvement we needed.

I still believe you're capable of turning this around, but I can't keep overlooking the situation. Consider this your final warning regarding your place in the starting five.`,
    ],
    igl: [
      `Hey {{playerName}},

Unfortunately, our results haven't improved sufficiently since our previous conversation. We're currently recording a win rate of {{actualWinRate}} against an expected {{expectedWinRate}}, with a results differential of {{resultsDelta}}.

I understand that you're not solely responsible for these results, but we have to consider whether our current leadership structure is working. If things don't improve soon, we may need to make a change in the IGL position.`,
      `Hey {{playerName}},

We've now recorded {{poorReviewCount}} unsatisfactory performance reviews, and we're approaching the point at which a lineup change may become necessary.

I've given you time to address our tactical and competitive shortcomings, but we're still not seeing the progress we need. Your position as our IGL is now at risk, and the upcoming matches will be important in determining how we move forward.`,
      `Hey {{playerName}},

We've had several conversations about the direction this team is heading in, and unfortunately, our performances still aren't where they need to be.

I respect the work you've put into leading this lineup, but we can't continue indefinitely without seeing better results. This is your final opportunity to demonstrate that our current approach can work before we consider changing our leadership.`,
    ],
  },
  'performance-benching': {
    fragging: [
      `Hey {{playerName}},

Following our recent conversations and performance reviews, I've made the difficult decision to move you to the bench.

Your individual performances haven't improved to the level we need, and I believe a change in the starting lineup is necessary for the team to move forward.

I know this isn't the news you wanted to receive, and I appreciate the effort you've put into {{teamName}}. I hope you understand that this decision has been made with the team's best interests in mind.`,
      `Hey {{playerName}},

We've completed another review of your performances. Across {{matches}} matches and {{maps}} maps, you've recorded an average rating of {{rating}}, with your recent rating trend assessed as {{ratingTrend}}.

Unfortunately, you've reached the required threshold of unsatisfactory performance reviews. As a result, we've decided to remove you from the active lineup and move you to the bench.

We've given you opportunities to address these concerns, but we now feel a change is necessary. I'm sorry it has come to this.`,
      `Hey {{playerName}},

I've been in discussions with management regarding your recent performances and your future in the starting lineup.

Unfortunately, management has decided that a change needs to be made, and you've been moved to the bench with immediate effect.

I know how difficult this news must be to receive. Regardless of the decision, I appreciate the work you've put in during your time in the active lineup and want to thank you for your contributions.`,
    ],
    igl: [
      `Hey {{playerName}},

Following our recent conversations about the team's performances, I've made the difficult decision to move you to the bench and pursue a different approach to our in-game leadership.

I appreciate the responsibility you've taken on as our IGL, and I certainly don't hold you solely accountable for our recent results. However, I believe a change is necessary for the team to move forward.

Thank you for the time and effort you've invested in leading this lineup.`,
      `Hey {{playerName}},

We've completed another review of the team's performances under your leadership. Our actual win rate of {{actualWinRate}} remains below the expected {{expectedWinRate}}, and unfortunately, we haven't seen enough improvement despite our previous conversations.

We've therefore decided to make a change in the IGL position and move you to the bench.

I know you've put a lot of work into trying to make this lineup successful, and I'm sorry we couldn't achieve the results we were hoping for together.`,
      `Hey {{playerName}},

Management has been reviewing the team's recent results and has decided that a change in our in-game leadership is necessary. Unfortunately, this means you'll be moving to the bench.

I understand how frustrating this must be for you, particularly given the amount of responsibility you've carried during your time as IGL.

I want you to know that I appreciate everything you've done for the team, regardless of how things have turned out.`,
    ],
  },
  'replacement-benching': {
    fragging: [
      `Hey {{playerName}},

I wanted to inform you personally that we've decided to bring {{replacementName}} into the starting lineup as our new {{replacementRole}}. Unfortunately, this means you'll be moving to the bench.

This decision isn't necessarily a reflection of your individual performances. We believe the incoming player offers something that could benefit the team moving forward.

I know this will be disappointing news, and I genuinely appreciate everything you've contributed during your time in the starting five.`,
      `Hey {{playerName}},

An opportunity has come up for us to sign {{replacementName}}, and after discussing it internally, we've decided to move forward with the transfer.

Unfortunately, with {{replacementName}} joining the team, we'll be moving you out of the active lineup. These decisions are never easy, especially when they affect someone who's worked hard for the team.

I hope you understand that this is a decision we've made based on the direction we want to take {{teamName}} in.`,
      `Hey {{playerName}},

I've just been informed that management has finalised the signing of {{replacementName}} as our new {{replacementRole}}. As part of the lineup changes, management has decided to move you to the bench.

I appreciate that this news may come as a surprise, and I understand if you're frustrated with the decision. Unfortunately, the final decision was made by management.

I want to personally thank you for your professionalism and everything you've contributed to the team.`,
    ],
    igl: [
      `Hey {{playerName}},

After discussing the future direction of the team, we've decided to bring in {{replacementName}} to take over our in-game leadership. Unfortunately, this means you'll be moving to the bench.

We believe a different tactical approach could benefit the lineup moving forward. That doesn't diminish the work you've put into leading this team or the contributions you've made during your time here.

I appreciate everything you've done for us, and I'm sorry to be delivering this news.`,
      `Hey {{playerName}},

We've had the opportunity to bring {{replacementName}} into the team, and we've decided to make a change in our leadership structure. As a result, you'll be stepping down from your position as IGL and moving to the bench.

I know how much time and effort goes into leading a team, both inside and outside the server. This wasn't an easy decision, and I have a great deal of respect for the work you've done with {{teamName}}.

I hope you can understand the reasoning behind the change, even if you don't necessarily agree with it.`,
      `Hey {{playerName}},

Management has decided to take the team in a different direction and has secured the signing of {{replacementName}} as our new IGL. Unfortunately, I've been informed that you'll be moving to the bench as part of this decision.

I understand how difficult this must be to accept after investing so much into leading this lineup. While the final decision was made by management, I wanted to communicate it to you personally.

Thank you for everything you've done for the team during your time as our IGL.`,
    ],
  },
};

const subjects: Record<PlayerPerformanceMessageContext, string> = {
  'initial-warning': 'Performance review at {{teamName}}',
  'final-warning': 'Final lineup warning from {{teamName}}',
  'performance-benching': 'Squad update from {{teamName}}',
  'replacement-benching': 'Lineup change at {{teamName}}',
};

function render(template: string, values: PlayerPerformanceMessageValues) {
  return template.replace(/\{\{([a-zA-Z]+)\}\}/g, (_, key: keyof PlayerPerformanceMessageValues) =>
    String(values[key] ?? ''),
  );
}

export function getPlayerPerformanceCoachMessage(params: {
  context: PlayerPerformanceMessageContext;
  role: unknown;
  variation: number;
  values: PlayerPerformanceMessageValues;
}) {
  const roleGroup: RoleGroup =
    String(params.role ?? '').toUpperCase() === 'IGL' ? 'igl' : 'fragging';
  const pool = messages[params.context][roleGroup];
  const variation = Math.abs(Math.trunc(params.variation)) % pool.length;
  return {
    subject: render(subjects[params.context], params.values),
    content: render(pool[variation], params.values),
    variation,
  };
}

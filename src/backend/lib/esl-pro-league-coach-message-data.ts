import type { EslProLeagueCoachOutcome, EslProLeagueRegion } from './esl-pro-league-coach-messages';

type RankedMessages = {
  '1-5': string;
  '6-10': string;
  '11-20': string;
  '21+': Record<EslProLeagueRegion, string>;
};

export const ESL_PRO_LEAGUE_COACH_MESSAGES: Record<EslProLeagueCoachOutcome, RankedMessages> = {
  start: {
    '1-5':
      "Our ESL Pro League campaign gets underway tomorrow, and we're coming here with the ambition of lifting the trophy. We know we're capable of beating anyone at this tournament, but we'll need to perform consistently from the very first match. Let's set the tone early and show why we're considered one of the best teams in the world.",
    '6-10':
      "I'm really looking forward to our ESL Pro League campaign! I believe we've got the quality to make a deep playoff run and potentially challenge for the title. Getting through the group stage should be our first priority, and from there, anything is possible. Let's make this a tournament to remember!",
    '11-20':
      "ESL Pro League is a great opportunity for us to establish ourselves among the world's best teams. I'd like us to aim for a playoff spot and see how far we can go from there. We're capable of causing a few upsets if we play to our strengths, so let's approach this tournament with confidence.",
    '21+': {
      Europe:
        "We've worked hard to earn our place at ESL Pro League, and now we've got the opportunity to test ourselves against some of the strongest teams in the world. Making it through the group stage would be a fantastic achievement for us. Let's play without fear and show that we deserve to be here.",
      Americas:
        "It's exciting to be competing at ESL Pro League! This is a great opportunity to see how we measure up against international opposition and demonstrate what our region has to offer. We'll be facing some tough opponents, but I'd love to see us put up a genuine fight for a playoff spot.",
      Asia: "Competing at ESL Pro League is a fantastic opportunity for us as a team. We don't often get the chance to face opposition of this calibre, so let's make the most of every match. Reaching the playoffs would be a brilliant result, but above all, I want us to play with confidence and show what we're capable of.",
      Oceania:
        "It's brilliant to be representing Oceania at ESL Pro League! We know we're coming into this tournament as underdogs, but that doesn't mean we can't surprise a few people. Let's embrace the experience, give every opponent a proper challenge and see how far we can go.",
    },
  },
  playoff_qualified: {
    '1-5':
      "Good work getting through the group stage. We've accomplished what was expected of us so far, but the real challenge starts now. We're here to win the trophy, and we'll need to be at our best throughout the playoffs to make that happen. Let's stay focused.",
    '6-10':
      "Well done on securing our playoff spot! We've put ourselves in a good position to challenge for the title, and I'm encouraged by what I've seen from us so far. Let's carry that momentum into the playoffs and show that we're capable of going all the way.",
    '11-20':
      "Great work making it to the playoffs! We've achieved our initial objective for this tournament, and I'm really pleased with our performances. There's no reason why we can't go even further, so let's approach our next match with confidence and keep pushing.",
    '21+': {
      Europe:
        "Fantastic work reaching the playoffs! Getting through the group stage against opposition of this quality is a brilliant achievement for us. We've already exceeded expectations, but I'd love to see us take things even further. Let's enjoy the occasion and keep playing our game!",
      Americas:
        "What a fantastic achievement! We've shown that we can hold our own against some of the best teams in the world, and we thoroughly deserve our place in the playoffs. I'm incredibly pleased with how we've performed. Let's keep this run going and see how far we can take it!",
      Asia: "WE'RE IN THE PLAYOFFS! This is a brilliant result for our team and something we can all be proud of. We've shown that we belong on this stage, and I hope that gives everyone a huge boost in confidence. Let's embrace the opportunity and keep surprising people!",
      Oceania:
        "What an incredible result for us! Making it to the ESL Pro League playoffs is a huge achievement, and I'm delighted to see us representing Oceania so well. We've already proven a few people wrong, so let's enjoy our playoff appearance and see if we've got another surprise in us!",
    },
  },
  missed_playoffs_retained: {
    '1-5':
      "This has been an unacceptable tournament from us. Coming here with ambitions of winning the trophy and failing to even reach the playoffs is hugely disappointing. We've been fortunate that results elsewhere have allowed us to retain our place in ESL Pro League, but that offers little consolation. We need to seriously reflect on our performances.",
    '6-10':
      "I'm extremely disappointed with how our tournament has turned out. We should have been challenging for a deep playoff run, yet we've fallen at the first hurdle. Fortunately, results from the other teams in our region mean we'll retain our place in ESL Pro League. We need to make considerably more of that opportunity next time.",
    '11-20':
      "I genuinely believed we had what it takes to reach the playoffs, so it's frustrating to be going home this early. The silver lining is that results elsewhere have worked in our favour, allowing us to retain our ESL Pro League spot. Let's learn from this experience and make a stronger impression next time.",
    '21+': {
      Europe:
        "It's a shame we couldn't make it through our group, but we've received some good news. Results elsewhere mean we've managed to retain our place in ESL Pro League! We've been given another opportunity to compete at this level, and I'm determined to see us make the most of it.",
      Americas:
        "Although our tournament has come to an end, I'm delighted that we've managed to retain our ESL Pro League spot thanks to results elsewhere in our region. We've gained valuable experience against international opposition, and having another opportunity to compete at this level is fantastic news for us.",
      Asia: "We couldn't quite make it to the playoffs, but thankfully, the other results in our region have gone in our favour. We'll be competing at ESL Pro League again next season! That's a massive positive for us, and I'm excited to see how much we can improve before then.",
      Oceania:
        "Our tournament may be over, but we've got some brilliant news to take home with us. Despite missing the playoffs, we've managed to retain our place in ESL Pro League! We've been fortunate with results elsewhere, so let's make sure we come back better prepared and make the most of this second chance.",
    },
  },
  missed_playoffs_relegated: {
    '1-5':
      "This is a disastrous result for us. We came here expecting to challenge for the trophy, and instead, we're leaving without even reaching the playoffs and with relegation to Advanced. That's nowhere near the standard expected of this team. We need to take responsibility for our performances, address what's gone wrong and earn our place back.",
    '6-10':
      "I'm incredibly disappointed with this outcome. Missing the playoffs would have been frustrating enough, but losing our place in ESL Pro League makes this tournament an even bigger failure. We're capable of performing at a much higher level than we've shown here. Getting back to ESL Pro League must be our priority next season.",
    '11-20':
      "It's a difficult result to accept. I felt we were capable of reaching the playoffs, but unfortunately, we've fallen short and will now be dropping back to Advanced. We need to look closely at where things went wrong and work towards earning promotion again. I believe we're capable of bouncing back.",
    '21+': {
      Europe:
        "It's disappointing that we couldn't do enough to retain our place in ESL Pro League. We've seen first-hand how demanding this level of competition can be, and there's plenty we can learn from our performances. Let's take that experience back into Advanced and work towards qualifying again.",
      Americas:
        "I'm disappointed that our ESL Pro League journey has come to an end with relegation to Advanced. Nevertheless, competing against international opposition has given us a much clearer understanding of where we need to improve. Let's put what we've learned into practice and fight for another opportunity at this level.",
      Asia: "Unfortunately, we couldn't do enough to stay in ESL Pro League. It's a tough outcome, but competing against some of the world's strongest teams has been an invaluable experience for us. We should take plenty away from this tournament and focus on earning our place back through Advanced next season.",
      Oceania:
        "It's a shame we couldn't extend our stay in ESL Pro League, but I'm glad we had the opportunity to compete on this stage. We've seen the level we need to reach, and that gives us something to work towards. Let's head back home, build on this experience and do everything we can to qualify again.",
    },
  },
  round_of_16_loss: {
    '1-5':
      'This is a hugely disappointing result for us. We came here to challenge for the trophy, and being eliminated in the first round of the playoffs is well below our expectations. We need to take a serious look at what went wrong.',
    '6-10':
      "I'm really disappointed that our playoff run has ended so early. I felt we had the quality to go considerably further in this tournament, but we haven't delivered when it mattered. We'll need to learn from this.",
    '11-20':
      "It's a shame we couldn't progress beyond the first round of the playoffs. Nevertheless, reaching this stage was one of our objectives coming into the tournament. There are some encouraging signs to build on, and hopefully we can go further next time.",
    '21+': {
      Europe:
        "Although it's disappointing to be eliminated, reaching the playoffs at ESL Pro League is a great result for us. We've shown that we can compete at this level, and we should take plenty of confidence from that.",
      Americas:
        "I'm really pleased with what we've achieved at this tournament. Of course, I would have loved to see us go further, but reaching the playoffs against such strong international opposition is something we can be proud of.",
      Asia: "What an encouraging tournament it's been for us! Despite today's defeat, making it to the playoffs is a fantastic achievement. We've gained some valuable experience and shown that we're capable of competing against top-level opposition.",
      Oceania:
        "Our playoff run may be over, but I'm incredibly proud of what we've achieved here. Reaching this stage of ESL Pro League is a brilliant result for us, and we've represented Oceania well. Let's take plenty of confidence from this experience.",
    },
  },
  quarterfinal_loss: {
    '1-5':
      "A quarterfinal finish isn't what we came here for. We had ambitions of lifting the trophy, and I believe we were capable of going much further. It's a frustrating outcome, and we'll need to address where we fell short.",
    '6-10':
      "It's disappointing to see our tournament end in the quarterfinals. We put ourselves in a decent position to challenge for the title, but unfortunately, we couldn't take that next step. There's plenty for us to reflect on.",
    '11-20':
      "Although I'm disappointed we couldn't reach the semi-finals, a quarterfinal finish is a really encouraging result for us. We've shown that we're capable of competing with some of the stronger teams at this tournament. Let's build on that.",
    '21+': {
      Europe:
        "Reaching the quarterfinals of ESL Pro League is a fantastic achievement for this team. It's a shame our run ends here, but we've exceeded expectations and shown just how competitive we can be. I'm really pleased with our progress.",
      Americas:
        "What a great tournament it's been for us! Making it all the way to the quarterfinals is something we should be incredibly proud of. Despite today's defeat, we're leaving with plenty of positives and a lot of confidence.",
      Asia: "I'm incredibly proud of our run here at ESL Pro League. Reaching the quarterfinals against opposition of this calibre is a brilliant achievement, and we've shown that we can compete internationally. Well done on a fantastic tournament!",
      Oceania:
        "Who would have thought we'd make it this far? Reaching the quarterfinals of ESL Pro League is an incredible result for us. It's been a pleasure watching this team compete here, and I'm immensely proud of how we've represented our region.",
    },
  },
  semifinal_loss: {
    '1-5':
      "It's frustrating to fall just short of the grand final. We came here to win the tournament, and while reaching the semi-finals is a respectable result, it's not what we were aiming for. We'll need to be better in these decisive matches.",
    '6-10':
      "It's a tough one to take after coming so close to the grand final. Nevertheless, we've put together a strong tournament and demonstrated that we're capable of challenging for major trophies. Let's take confidence from that and keep pushing.",
    '11-20':
      "What a fantastic run we've had here! Of course, it's disappointing to miss out on the grand final, but reaching the semi-finals of ESL Pro League is a brilliant achievement for us. I'm really proud of the level we've shown throughout this tournament.",
    '21+': {
      Europe:
        "Making it to the semi-finals of ESL Pro League is an outstanding achievement for this team. We've exceeded expectations and shown that we can challenge some of the very best teams in the world. Despite today's defeat, there's so much to be proud of.",
      Americas:
        "What an incredible run! I would have loved to see us reach the grand final, but making it this far is already a fantastic achievement. We've made a real impression on the international stage, and I'm incredibly proud of everyone involved.",
      Asia: "It's difficult to put into words how proud I am of what we've achieved here. Reaching the semi-finals of ESL Pro League is a remarkable result for us and a fantastic achievement for Asian Counter-Strike. I hope everyone appreciates just how special this run has been.",
      Oceania:
        "What an unbelievable tournament it's been! Reaching the semi-finals of ESL Pro League is something we can all be immensely proud of. We've taken on some of the world's strongest teams and shown what Oceania is capable of. Thank you for making this such a memorable experience.",
    },
  },
  final_loss: {
    '1-5':
      "I'm gutted that we couldn't finish the job today. We came here to lift the trophy, and falling at the final hurdle is incredibly frustrating. We've played some excellent Counter-Strike throughout this tournament, but ultimately, we fell short of our objective.",
    '6-10':
      "Coming so close to lifting the trophy makes today's defeat particularly difficult to take. Nevertheless, reaching the grand final is a testament to the quality we've shown throughout this tournament. We've proven that we're capable of challenging for major titles, and I'm proud of that.",
    '11-20':
      "It's heartbreaking to come this close to winning ESL Pro League, but what a tournament it's been for us! Reaching the grand final is a fantastic achievement and a real indication of what this team is capable of. I'm incredibly proud of our run, despite the disappointment today.",
    '21+': {
      Europe:
        "What an extraordinary tournament we've had! Nobody can take away what we've achieved here, even if we couldn't quite lift the trophy. Reaching the grand final of ESL Pro League is an incredible accomplishment for this team. Every one of you should be proud.",
      Americas:
        "I'm gutted we couldn't complete the run with a trophy, but what an unbelievable journey it's been. We've reached an ESL Pro League grand final and competed with the very best in the world. I'm immensely proud of this team and everything we've accomplished here.",
      Asia: "We may not have lifted the trophy today, but reaching the grand final of ESL Pro League is an extraordinary achievement for us and our region. We've shown the world what we're capable of, and I couldn't be prouder of this team. What a memorable tournament it's been!",
      Oceania:
        "What an incredible journey. Coming so close to winning ESL Pro League is heartbreaking, but reaching the grand final is an absolutely remarkable achievement for us. We've represented Oceania on one of the biggest stages in Counter-Strike and given our region something to celebrate. I'm incredibly proud of every single one of you.",
    },
  },
  playoff_relegated: {
    '1-5':
      "With ESL Pro League now concluded, the final regional standings have been confirmed. We've finished **REGIONAL_POSITION** among teams from **REGION**, with only the top **RETENTION_SLOTS** retaining their places. Unfortunately, we'll be returning to Advanced.\n\nFor a team with our ambitions, this is an incredibly disappointing outcome. Reaching the playoffs simply wasn't enough, and we shouldn't have put ourselves in a position where our EPL status depended on results elsewhere. We need to address our shortcomings and make an immediate return to ESL Pro League.",
    '6-10':
      "The final ESL Pro League standings have been confirmed, and unfortunately, we've finished **REGIONAL_POSITION** among teams from **REGION**. With only the top **RETENTION_SLOTS** retaining their places, we'll be dropping back to Advanced.\n\nI'm extremely disappointed with this outcome, particularly after making it through the group stage. We're capable of achieving much more than this, and losing our place at this level is a significant setback. Our priority next season must be to earn promotion back to ESL Pro League.",
    '11-20':
      "Now that ESL Pro League has concluded, we've received confirmation of our final regional standing. We finished **REGIONAL_POSITION** among teams from **REGION**, falling outside the top **RETENTION_SLOTS** required to retain our place.\n\nIt's particularly frustrating to be relegated after reaching the playoffs. I felt we'd shown some encouraging signs throughout the tournament, but ultimately, we needed to go further. Let's build on those performances and focus on getting ourselves back to ESL Pro League next season.",
    '21+': {
      Europe:
        "Unfortunately, the final regional standings haven't gone in our favour. Despite reaching the playoffs, we've finished **REGIONAL_POSITION** among teams from **REGION**, with only the top **RETENTION_SLOTS** retaining their ESL Pro League spots.\n\nIt's a difficult outcome to accept after such an encouraging tournament. Nevertheless, we've shown that we're capable of competing at this level, and I don't want relegation to take away from that achievement. Let's carry that confidence into Advanced and work towards qualifying again.",
      Americas:
        "We've now received confirmation of the final ESL Pro League standings. Despite our playoff appearance, we've finished **REGIONAL_POSITION** among teams from **REGION**, with only the top **RETENTION_SLOTS** keeping their places for next season.\n\nI'm gutted that our performances weren't quite enough to keep us in ESL Pro League. We've made some fantastic progress as a team and gained valuable international experience. Let's put everything we've learned into practice and give ourselves another opportunity to compete at this level.",
      Asia: "Unfortunately, now that ESL Pro League has concluded, it's been confirmed that we'll be returning to Advanced. We finished **REGIONAL_POSITION** among teams from **REGION**, just outside the qualifying threshold, with only the top **RETENTION_SLOTS** retaining their places.\n\nIt's a real shame, especially considering what we achieved by reaching the playoffs. I'm still incredibly pleased with how we performed at this tournament, and I believe we've taken an important step forward as a team. Let's make it our goal to return next season.",
      Oceania:
        "We've received some unfortunate news following the conclusion of ESL Pro League. Despite our playoff run, we've finished **REGIONAL_POSITION** among teams from **REGION**, with only the top **RETENTION_SLOTS** retaining their spots. That means we'll be heading back to Advanced.\n\nIt's a disappointing end to what was otherwise a fantastic experience for us. Reaching the playoffs was something we should all remain proud of, regardless of our relegation. We've shown what we're capable of on the international stage, and I'd love nothing more than to see us back there next season.",
    },
  },
  champion: {
    '1-5':
      "WE'RE ESL PRO LEAGUE CHAMPIONS! We came here with one objective, and we've delivered. I'm incredibly proud of the quality, consistency and composure we've shown throughout this tournament. Winning a trophy against opposition of this calibre is never easy, no matter how good we are. Enjoy this moment, everyone. This is the standard we want to maintain!",
    '6-10':
      "WE'VE DONE IT! We're ESL Pro League champions! I knew we had the quality to challenge for the trophy, and we've proven exactly that. We've shown that we deserve to be considered among the very best teams in the world. I'm incredibly proud of what we've accomplished together. Congratulations, champions!",
    '11-20':
      "WHAT A TOURNAMENT! We're ESL Pro League champions! I came here hoping we'd make a strong impression, but to walk away with the trophy is absolutely incredible. We've taken on some of the world's best teams and come out on top. This could be a turning point for us as a team, and I couldn't be prouder. Enjoy every second of this celebration!",
    '21+': {
      Europe:
        "WE'VE WON ESL PRO LEAGUE! What an unbelievable achievement! Coming into this tournament, simply reaching the playoffs would have been a fantastic result, and now we're leaving as champions. We've surpassed every expectation and shown the entire Counter-Strike scene what we're capable of. This is a moment we'll remember for a very long time. Congratulations, everyone!",
      Americas:
        "WE'RE ESL PRO LEAGUE CHAMPIONS! I can hardly believe what we've accomplished here. We arrived as underdogs and are leaving with one of the most prestigious trophies in Counter-Strike. We've given our region something truly special to celebrate and shown that we can compete with anyone in the world. I'm immensely proud of every single one of you!",
      Asia: "WE'VE MADE HISTORY! We're ESL Pro League champions! To come into this tournament as underdogs and walk away with the trophy is simply extraordinary. What we've achieved here is not only special for our team but also a remarkable moment for Asian Counter-Strike. I hope you all realise just how incredible this achievement is. Enjoy it, champions!",
      Oceania:
        "WE ACTUALLY DID IT! ESL PRO LEAGUE CHAMPIONS! Who could have imagined this when we arrived at the tournament? We've gone up against the very best in the world and come out on top. This is an extraordinary achievement for our team and a moment of immense pride for Oceania. I couldn't have asked for anything more from you. Enjoy every moment of this - you've earned it!",
    },
  },
};

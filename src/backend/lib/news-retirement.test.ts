import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Constants } from '@liga/shared';

process.env.NODE_ENV = 'cli';

async function main() {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'liga-retirement-news-'));
  const save = path.join(temporaryRoot, 'LIGA Pro Journey', 'saves', 'save_0.db');
  await fs.mkdir(path.dirname(save), { recursive: true });
  await fs.copyFile(path.resolve('src/backend/prisma/saves/save_0.db'), save);
  process.env.APPDATA = temporaryRoot;

  const { default: DatabaseClient } =
    require('./database-client') as typeof import('./database-client');

  try {
    await DatabaseClient.connect(0);
    const prisma = DatabaseClient.prisma;
    const news = require('./news') as typeof import('./news');
    const teams = await prisma.team.findMany({
      orderBy: [{ elo: 'desc' }, { id: 'asc' }],
      take: 2,
    });
    assert.equal(teams.length, 2);
    const [firstTeam, finalTeam] = teams;
    const player = await prisma.player.findFirstOrThrow({
      where: { userControlled: false, matches: { none: {} } },
      orderBy: { id: 'asc' },
    });
    const publishedAt = new Date('2032-07-12T12:00:00.000Z');

    await prisma.newsItem.deleteMany({
      where: { eventKey: `auto-news:retirement:${player.id}` },
    });
    await prisma.careerStint.deleteMany({ where: { playerId: player.id } });
    await prisma.player.update({
      where: { id: player.id },
      data: { starter: true, teamId: finalTeam.id },
    });
    await prisma.careerStint.create({
      data: {
        playerId: player.id,
        teamId: firstTeam.id,
        starter: true,
        startedAt: new Date('2028-01-01T00:00:00.000Z'),
        endedAt: new Date('2030-01-01T00:00:00.000Z'),
      },
    });
    await prisma.careerStint.create({
      data: {
        playerId: player.id,
        teamId: finalTeam.id,
        starter: true,
        startedAt: new Date('2030-01-02T00:00:00.000Z'),
      },
    });

    const majorTiers = await prisma.tier.findMany({
      where: {
        slug: {
          in: [
            Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
            Constants.TierSlug.MAJOR_LEGENDS_STAGE,
            Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
          ],
        },
      },
      orderBy: { id: 'asc' },
    });
    assert.equal(majorTiers.length, 3);
    const federation = await prisma.federation.findFirstOrThrow();
    for (const [index, tier] of majorTiers.entries()) {
      const competition = await prisma.competition.create({
        data: {
          federationId: federation.id,
          location: `Fixture City ${index}`,
          organizer: `Fixture Organizer ${index}`,
          season: 7,
          status: Constants.CompetitionStatus.COMPLETED,
          tierId: tier.id,
          competitors: { create: [{ teamId: firstTeam.id, position: 2 }] },
        },
      });
      const match = await prisma.match.create({
        data: {
          competitionId: competition.id,
          date: new Date(`2029-06-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`),
          payload: '{}',
          players: { connect: [{ id: player.id }] },
          status: Constants.MatchStatus.COMPLETED,
          competitors: { create: [{ teamId: firstTeam.id, seed: 0, score: 10 }] },
        },
      });
      await prisma.matchPlayerGameStat.create({
        data: {
          assists: 5,
          deaths: 10,
          gameKey: 1,
          kills: 15,
          matchId: match.id,
          playerId: player.id,
        },
      });
    }

    // A roster-linked match without a game-stat row must not count as an
    // appearance. This is how bench registrations previously inflated the
    // retirement copy beyond the events shown in Statistics.
    const phantomCompetition = await prisma.competition.create({
      data: {
        federationId: federation.id,
        location: 'Phantom City',
        organizer: 'Phantom Organizer',
        season: 8,
        status: Constants.CompetitionStatus.COMPLETED,
        tierId: majorTiers[0].id,
      },
    });
    await prisma.match.create({
      data: {
        competitionId: phantomCompetition.id,
        date: new Date('2030-06-01T12:00:00.000Z'),
        payload: '{}',
        players: { connect: [{ id: player.id }] },
        status: Constants.MatchStatus.COMPLETED,
      },
    });

    // RMRs and open qualifiers live under the broad "major" league, but they
    // are qualification events rather than Major appearances. Even with real
    // map stats, they must not increase the article's Major count.
    const rmrTier = await prisma.tier.findFirstOrThrow({
      where: { slug: Constants.TierSlug.MAJOR_EUROPE_RMR_A },
    });
    const rmrCompetition = await prisma.competition.create({
      data: {
        federationId: federation.id,
        season: 9,
        status: Constants.CompetitionStatus.COMPLETED,
        tierId: rmrTier.id,
      },
    });
    const rmrMatch = await prisma.match.create({
      data: {
        competitionId: rmrCompetition.id,
        date: new Date('2031-06-01T12:00:00.000Z'),
        payload: '{}',
        players: { connect: [{ id: player.id }] },
        status: Constants.MatchStatus.COMPLETED,
      },
    });
    await prisma.matchPlayerGameStat.create({
      data: {
        assists: 4,
        deaths: 10,
        gameKey: 1,
        kills: 12,
        matchId: rmrMatch.id,
        playerId: player.id,
      },
    });

    const item = await news.createNpcRetirementItem({ playerId: player.id, publishedAt });
    assert.ok(item, 'expected retirement article to be created');
    assert.equal(item.type, 'ARTICLE');
    assert.ok(item.headline.includes(player.name));
    assert.ok(item.summary.includes(player.name));
    assert.ok(item.body.includes('interview') || item.body.includes('spoke'));
    assert.ok(item.body.includes(firstTeam.name));
    assert.ok(item.body.includes(finalTeam.name));
    assert.match(item.body, /\b1 Major\b/);
    assert.doesNotMatch(item.body, /\b3 Majors?\b/);

    const payload = JSON.parse(item.payload || '{}') as Record<string, unknown>;
    const history = payload.retirementCareerHistory;
    assert.ok(Array.isArray(history));
    assert.equal(history.length, 2);
    assert.equal((history[0] as { team?: { id?: number } }).team?.id, firstTeam.id);
    assert.equal((history[1] as { team?: { id?: number } }).team?.id, finalTeam.id);

    const rankedTeams = await prisma.team.findMany({
      orderBy: [{ elo: 'desc' }, { id: 'asc' }],
      take: 31,
    });
    const shortTeam = rankedTeams[30];
    assert.ok(shortTeam, 'expected a team outside the article-ranking cutoff');
    const europe = await prisma.federation.findUniqueOrThrow({
      where: { slug: Constants.FederationSlug.ESPORTS_EUROPA },
    });
    await prisma.team.update({
      where: { id: shortTeam.id },
      data: {
        competitionFederationId: europe.id,
        tier: Constants.Prestige.indexOf(Constants.TierSlug.LEAGUE_ADVANCED),
      },
    });
    await prisma.newsItem.delete({ where: { id: item.id } });
    await prisma.careerStint.updateMany({
      where: { playerId: player.id, endedAt: null },
      data: { endedAt: new Date('2031-01-01T00:00:00.000Z') },
    });
    await prisma.careerStint.create({
      data: {
        playerId: player.id,
        teamId: shortTeam.id,
        starter: true,
        startedAt: new Date('2031-01-02T00:00:00.000Z'),
      },
    });
    await prisma.player.update({
      where: { id: player.id },
      data: { teamId: shortTeam.id },
    });

    const short = await news.createNpcRetirementItem({ playerId: player.id, publishedAt });
    assert.ok(short, 'expected retirement short to be created');
    assert.equal(short.type, 'SHORT');
    assert.ok(short.body.includes(shortTeam.name));
    assert.match(short.body, /\b1 Major\b/);
    assert.match(short.body, /\b3 maps\b/);
    assert.ok(!short.body.includes('>'));
    assert.ok(short.body.length < item.body.length);
    const shortPayload = JSON.parse(short.payload || '{}') as Record<string, unknown>;
    assert.equal(shortPayload.retirementCareerHistory, undefined);
  } finally {
    await DatabaseClient.disconnect();
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}

void main();

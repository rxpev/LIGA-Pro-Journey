-- Index the parent keys used whenever matches, maps and standings are loaded
-- with their children (every simulated matchday, result recording, news and
-- the calendar/match screens). Without them each lookup scans the whole
-- table, which grows with every simulated season.
-- These indexes only change query access paths; simulation ordering and
-- results remain unchanged.
CREATE INDEX IF NOT EXISTS "Game_matchId_idx" ON "Game"("matchId");

CREATE INDEX IF NOT EXISTS "GameToTeam_gameId_idx" ON "GameToTeam"("gameId");

CREATE INDEX IF NOT EXISTS "CompetitionToTeam_competitionId_idx" ON "CompetitionToTeam"("competitionId");

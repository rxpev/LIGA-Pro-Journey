/**
 * News route showing generated LIGA newsroom items.
 *
 * @module
 */
import React from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { Link, useLocation } from 'react-router-dom';
import { Constants, Eagers, Util } from '@liga/shared';
import { cx } from '@liga/frontend/lib';
import { useFormatAppDate } from '@liga/frontend/hooks/use-FormatAppDate';
import { Pagination } from '@liga/frontend/components';
import { getTop20Year, Top20Medal } from '@liga/frontend/components/top20-medal';
import {
  getHiddenTop20PlayerIds,
  getNewsSummary,
  isRedactedHref,
  isTop20RankHidden,
  RedactedPlayer,
  redactHiddenPlayers,
  Top20Reveal,
} from '@liga/frontend/components/top20-reveal';
import { FaBolt, FaClock, FaNewspaper, FaStar } from 'react-icons/fa';
import Postgame from '../modal/postgame';
import {
  useChangeEffect,
  useIsRestoredView,
  usePushView,
  useViewState,
} from '@liga/frontend/hooks/view-history';

type NewsItem = Awaited<ReturnType<typeof api.news.all>>[number];
type NewsTopic = NewsItem['topic'] | 'ALL' | 'SHORTS';
type NewsRouteState = {
  articleId?: number;
  relatedPlayerId?: number;
  relatedPlayerName?: string;
};
type RelatedTeam = {
  id: number;
  name?: string | null;
  blazon?: string | null;
};
type RelatedPlayer = {
  id: number;
  name?: string | null;
  avatar?: string | null;
  flagCode?: string | null;
};
type MapUsageDatum = {
  color?: string | null;
  map?: string | null;
  name?: string | null;
  plays?: number | null;
};
type TopPlayerRankingEntry = {
  analysis?: string | null;
  bigEventMaps?: number | null;
  flagCode?: string | null;
  maps?: number | null;
  playerAvatar?: string | null;
  playerId?: number | null;
  playerName?: string | null;
  rank?: number | null;
  rating?: number | null;
  teamId?: number | null;
  teamName?: string | null;
};
type RetirementCareerHistoryRow = {
  endedAt?: string | null;
  maps?: number | null;
  rating?: number | null;
  startedAt?: string | null;
  team?: RelatedTeam | null;
};

const mapIconImagesContext = (require as any).context(
  '../../assets/faceit',
  false,
  /^\.\/[a-z0-9]+\.png$/,
);
const mapIconImages = (mapIconImagesContext.keys() as string[]).reduce(
  (acc: Record<string, string>, key: string) => {
    const iconName = key.replace('./', '').replace(/\.png$/, '');
    const loadedIcon = mapIconImagesContext(key);
    acc[iconName] = typeof loadedIcon === 'string' ? loadedIcon : loadedIcon?.default || '';
    return acc;
  },
  {},
);

type WelcomeGraphic = {
  aspectRatio?: string | null;
  avatar?: string | null;
  avatarLayout?: {
    bottom?: string | null;
    height?: string | null;
    left?: string | null;
    maxWidth?: string | null;
  } | null;
  fontFamily?: string | null;
  fontSize?: string | null;
  fontStyle?: string | null;
  letterSpacing?: string | null;
  nameLayout?: {
    left?: string | null;
    top?: string | null;
    width?: string | null;
  } | null;
  playerName?: string | null;
  rotate?: string | null;
  skewX?: string | null;
  teamSlug?: string | null;
  template?: string | null;
  textColor?: string | null;
  textGradient?: string | null;
  textShadow?: boolean | null;
  textStroke?: string | null;
};
type MvpGraphic = {
  medal?: string | null;
  playerImage?: string | null;
  tournamentLogo?: string | null;
};
type NewsPayload = Record<string, unknown> & {
  centeredArticleContent?: boolean;
  competitionId?: number | null;
  competitionLogo?: string | null;
  flagCode?: string | null;
  goldenTransfer?: boolean;
  goldenArticle?: boolean;
  hideArticleImage?: boolean;
  mapUsage?: MapUsageDatum[];
  matchId?: number | null;
  matchIds?: number[];
  qualifiedTeams?: RelatedTeam[] & Array<{ flagCode?: string | null }>;
  ranking?: TopPlayerRankingEntry[];
  rmrTeamLists?: boolean;
  relatedPlayers?: RelatedPlayer[];
  relatedTeams?: RelatedTeam[];
  retirementCareerHistory?: RetirementCareerHistoryRow[];
  showMatchPanel?: boolean;
  mvpGraphic?: MvpGraphic | null;
  welcomeGraphic?: WelcomeGraphic | null;
};
type PlayerHoverStats = Awaited<ReturnType<typeof api.matches.playerAllTimeStats>>;
type HoverPlayer = {
  age?: number | null;
  avatar?: string | null;
  country?: { code?: string | null; name?: string | null } | null;
  id: number;
  name: string;
  starter?: boolean | null;
  team?: { blazon?: string | null; id: number; name: string } | null;
};
type HoverTeam = {
  blazon?: string | null;
  country?: { code?: string | null; name?: string | null } | null;
  id: number;
  name: string;
  players?: Array<{
    country?: { code?: string | null; name?: string | null } | null;
    id: number;
    name: string;
    starter?: boolean | null;
  }>;
};
type HoverCompetition = {
  federation?: { slug?: string | null } | null;
  id: number;
  location?: string | null;
  organizer?: string | null;
  season: number;
  tier: {
    lan?: boolean | null;
    league?: { name?: string | null } | null;
    name?: string | null;
    slug?: string | null;
  };
  matches?: Array<{ date: Date | string }>;
};
type PlayerHoverCacheEntry = {
  loaded: boolean;
  player: HoverPlayer | null;
  stats: PlayerHoverStats;
};
type TeamHoverCacheEntry = {
  loaded: boolean;
  rank: number | null;
  team: HoverTeam | null;
};
type CompetitionHoverCacheEntry = {
  competition: HoverCompetition | null;
  loaded: boolean;
};

const FILTERS: Array<{ icon?: React.ReactNode; label: string; value: NewsTopic }> = [
  { icon: <FaStar aria-hidden="true" />, label: 'Top Stories', value: 'ALL' },
  { label: 'Transfers', value: 'TRANSFERS' },
  { label: 'Competitions', value: 'COMPETITIONS' },
  { label: 'Shorts', value: 'SHORTS' },
];
const NEWS_ITEMS_PER_PAGE = 7;
const LOW_RATING = 0.95;
const HIGH_RATING = 1.05;
const playerHoverCache = new Map<number, PlayerHoverCacheEntry>();
const playerHoverRequests = new Map<number, Promise<PlayerHoverCacheEntry>>();
const teamHoverCache = new Map<number, TeamHoverCacheEntry>();
const teamHoverRequests = new Map<number, Promise<TeamHoverCacheEntry>>();
const competitionHoverCache = new Map<number, CompetitionHoverCacheEntry>();
const competitionHoverRequests = new Map<number, Promise<CompetitionHoverCacheEntry>>();

function getRatingColorClass(rating: number) {
  if (rating <= LOW_RATING) return 'text-error';
  if (rating >= HIGH_RATING) return 'text-success';
  return 'text-inherit';
}

function toDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function parsePayload(item: NewsItem): NewsPayload {
  if (!item.payload) {
    return {};
  }

  try {
    const payload = JSON.parse(item.payload) as NewsPayload;
    if (item.eventKey?.includes(':top-players:') && payload.ranking?.length === 20) {
      restoreLegacyTop20NearMiss(payload);
    }
    return payload;
  } catch (_) {
    return {};
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

// Earlier editions named the first player outside the list only in No. 20's comparison.
function restoreLegacyTop20NearMiss(payload: NewsPayload) {
  const last = payload.ranking.find((entry) => entry?.rank === 20);
  const comparison = last?.analysis?.split('\n\n')[1];
  if (!comparison || !Array.isArray(payload.relatedPlayers)) return;

  const rankedIds = new Set(payload.ranking.map((entry) => entry?.playerId));
  const mentions = comparison.matchAll(/\[((?:\\.|[^\]\\])+)\]\(\/players\?playerId=(\d+)\)/g);
  const outside = new Map<number, RegExpMatchArray>();
  for (const mention of mentions) {
    const id = Number(mention[2]);
    if (!rankedIds.has(id)) outside.set(id, mention);
  }
  if (outside.size !== 1) return;
  const [[id, mention]] = outside;
  if (payload.relatedPlayers.some((player) => player?.id === id)) return;

  payload.relatedPlayers.push({ id, name: mention[1].replace(/\\(.)/g, '$1') });
  last.analysis += ` ${mention[0]} finished 21st, one place short of the Top 20.`;
}

function asRelatedTeams(value: unknown): RelatedTeam[] {
  const teams = Array.isArray(value)
    ? value
        .filter(isRecord)
        .map((item) => ({
          id: Number(item.id),
          name: typeof item.name === 'string' ? item.name : null,
          blazon: typeof item.blazon === 'string' ? item.blazon : null,
        }))
        .filter((item) => Number.isFinite(item.id))
    : [];

  return [...new Map(teams.map((team) => [team.id, team])).values()];
}

function asRelatedPlayers(value: unknown): RelatedPlayer[] {
  const players = Array.isArray(value)
    ? value
        .filter(isRecord)
        .map((item) => ({
          id: Number(item.id),
          name: typeof item.name === 'string' ? item.name : null,
          avatar: typeof item.avatar === 'string' ? item.avatar : null,
          flagCode: typeof item.flagCode === 'string' ? item.flagCode : null,
        }))
        .filter((item) => Number.isFinite(item.id))
    : [];

  return [...new Map(players.map((player) => [player.id, player])).values()];
}

function isRelatedPlayerNews(item: NewsItem, playerId: number) {
  return asRelatedPlayers(parsePayload(item).relatedPlayers).some(
    (player) => player.id === playerId,
  );
}

function asTopPlayerRanking(value: unknown): TopPlayerRankingEntry[] {
  return Array.isArray(value)
    ? value
        .filter(isRecord)
        .map((item) => ({
          analysis: typeof item.analysis === 'string' ? item.analysis : null,
          bigEventMaps: Number.isFinite(Number(item.bigEventMaps))
            ? Number(item.bigEventMaps)
            : null,
          flagCode: typeof item.flagCode === 'string' ? item.flagCode : null,
          maps: Number.isFinite(Number(item.maps)) ? Number(item.maps) : null,
          playerAvatar: typeof item.playerAvatar === 'string' ? item.playerAvatar : null,
          playerId: Number.isFinite(Number(item.playerId)) ? Number(item.playerId) : null,
          playerName: typeof item.playerName === 'string' ? item.playerName : null,
          rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : null,
          rating: Number.isFinite(Number(item.rating)) ? Number(item.rating) : null,
          teamId: item.teamId == null ? null : Number(item.teamId),
          teamName: typeof item.teamName === 'string' ? item.teamName : null,
        }))
        .filter((item) => item.rank && item.playerId)
    : [];
}

function getFlagCode(item: NewsItem) {
  const payload = parsePayload(item);
  return typeof payload.flagCode === 'string' ? payload.flagCode : null;
}

function Flag(props: { code?: string | null; className?: string }) {
  if (!props.code) {
    return null;
  }

  const normalized = props.code.toLocaleLowerCase();
  const aliases: Record<string, string> = {
    america: 'americas',
    asia: 'as',
    europe: 'eu',
    'north-america': 'na',
    northamerica: 'na',
    north_america: 'na',
    'south-america': 'xsa',
    southamerica: 'xsa',
    south_america: 'xsa',
    world: 'other',
  };

  return <span className={cx('fp shrink-0', aliases[normalized] || normalized, props.className)} />;
}

function formatHoverStat(value?: number | null) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '-';
}

function getCompetitionHoverName(competition?: HoverCompetition | null, fallback = 'Tournament') {
  if (!competition) {
    return fallback;
  }

  const hostedName = Util.getHostedEventDisplayName(competition.tier.slug, competition.location);
  const rawName =
    hostedName ||
    (Util.isMajorStageTier(competition.tier.slug)
      ? Util.getMajorEventDisplayName(competition.location, competition.organizer)
      : Util.getCompetitionDisplayName(competition.tier.league?.name, competition.tier.slug) ||
        competition.tier.name ||
        competition.tier.league?.name ||
        fallback);

  return rawName.replace(/\s+Playoffs\b/gi, '').trim();
}

function formatHoverDate(value?: Date | string | null) {
  if (!value) {
    return '-';
  }

  const date = toDate(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString();
}

function getNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(getNodeText).join('');
  }

  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getNodeText(node.props.children);
  }

  return '';
}

function preserveMarkdownUri(uri: string) {
  return uri;
}

function getCompetitionIdFromHref(href?: string | null) {
  if (!href) {
    return null;
  }

  if (href.startsWith('liga-competition:')) {
    const competitionId = Number(href.replace('liga-competition:', ''));
    return Number.isFinite(competitionId) ? competitionId : null;
  }

  const pathId = href.match(/^\/competitions\/(\d+)$/)?.[1];
  if (pathId) {
    return Number(pathId);
  }

  const [, query = ''] = href.split('?');
  const competitionId = Number(new URLSearchParams(query).get('competitionId'));
  return Number.isFinite(competitionId) ? competitionId : null;
}

function isCompetitionHref(href?: string | null) {
  if (!href) {
    return false;
  }

  return (
    href.startsWith('liga-competition:') ||
    href.split('?')[0] === '/competitions' ||
    /^\/competitions\/\d+$/.test(href)
  );
}

function normalizeStrongMarkdownLinks(value: string) {
  return value.replace(/\*\*\[([^\]]+)\]\(([^)]+)\)\*\*/g, '[**$1**]($2)');
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getHeadlineTournamentName(headline: string) {
  const match =
    headline.match(/\b(?:at|of)\s+(.+?)$/i) ||
    headline.match(
      /\b(?:named|wins|claims|earns|crowned|takes home|secures|voted|lands|awarded|collects|picks up|walks away with|takes)\s+(.+?)\s+MVP\b/i,
    );

  return match?.[1]?.trim() || null;
}

function linkPlainTournamentMentions(
  value: string,
  tournamentName: string | null,
  competitionId: number | null,
) {
  if (!tournamentName || !competitionId) {
    return value;
  }

  const linked = `[**${tournamentName}**](/competitions?competitionId=${competitionId})`;
  const placeholder = `__LIGA_TOURNAMENT_LINK_${competitionId}__`;
  const linkPlaceholders: string[] = [];
  const boldPattern = new RegExp(`\\*\\*${escapeRegExp(tournamentName)}\\*\\*`, 'g');
  const plainPattern = new RegExp(`\\b${escapeRegExp(tournamentName)}\\b`, 'g');

  return value
    .replace(/\[[^\]]+\]\([^)]+\)/g, (match) => {
      const index = linkPlaceholders.push(match) - 1;
      return `__LIGA_EXISTING_LINK_${index}__`;
    })
    .replace(boldPattern, placeholder)
    .replace(plainPattern, placeholder)
    .replace(new RegExp(escapeRegExp(placeholder), 'g'), linked)
    .replace(/__LIGA_EXISTING_LINK_(\d+)__/g, (_, index) => linkPlaceholders[Number(index)] || '');
}

function PlayerHoverCard(props: { children: React.ReactNode; playerId: number }) {
  const cached = playerHoverCache.get(props.playerId);
  const [player, setPlayer] = React.useState<HoverPlayer | null>(cached?.player ?? null);
  const [stats, setStats] = React.useState<PlayerHoverStats>(cached?.stats ?? null);
  const [loaded, setLoaded] = React.useState(Boolean(cached?.loaded));
  const label = getNodeText(props.children) || 'Player';

  React.useEffect(() => {
    const nextCached = playerHoverCache.get(props.playerId);

    setPlayer(nextCached?.player ?? null);
    setStats(nextCached?.stats ?? null);
    setLoaded(Boolean(nextCached?.loaded));
  }, [props.playerId]);

  const load = React.useCallback(() => {
    if (loaded || !Number.isFinite(props.playerId)) {
      return;
    }

    const cachedEntry = playerHoverCache.get(props.playerId);
    if (cachedEntry) {
      setPlayer(cachedEntry.player);
      setStats(cachedEntry.stats);
      setLoaded(cachedEntry.loaded);
      return;
    }

    setLoaded(true);

    const request =
      playerHoverRequests.get(props.playerId) ||
      Promise.all([
        api.players.find({
          include: {
            country: true,
            team: true,
          },
          where: { id: props.playerId },
        }) as Promise<HoverPlayer | null>,
        api.matches.playerAllTimeStats(props.playerId),
      ])
        .then(([foundPlayer, foundStats]) => {
          const entry: PlayerHoverCacheEntry = {
            loaded: true,
            player: foundPlayer || null,
            stats: foundStats,
          };

          playerHoverCache.set(props.playerId, entry);
          return entry;
        })
        .catch(() => {
          const entry: PlayerHoverCacheEntry = {
            loaded: true,
            player: null,
            stats: null,
          };

          playerHoverCache.set(props.playerId, entry);
          return entry;
        })
        .finally(() => {
          playerHoverRequests.delete(props.playerId);
        });

    playerHoverRequests.set(props.playerId, request);
    request.then((entry) => {
      setPlayer(entry.player);
      setStats(entry.stats);
      setLoaded(entry.loaded);
    });
  }, [loaded, props.playerId]);

  const teamName = player?.team?.name || (loaded ? 'No Team' : '-');
  const isBenched = player?.starter === false;

  return (
    <span className="group relative inline-block" onMouseEnter={load}>
      {props.children}
      <span className="border-base-content/15 bg-base-100 text-base-content pointer-events-none absolute top-full left-0 z-50 mt-1 hidden w-[265px] border shadow-2xl group-hover:block">
        <span className="border-base-content/15 bg-base-200 flex h-5 items-center gap-1.5 border-b px-1.5 text-[10px] font-black">
          <Flag code={player?.country?.code} className="opacity-100" />
          <span className="truncate">{player?.name || label}</span>
        </span>
        <span className="relative grid h-[142px] grid-cols-[116px_1fr] overflow-hidden">
          {player?.team?.blazon && (
            <img
              src={player.team.blazon}
              className="absolute right-2 bottom-1 size-20 object-contain opacity-15"
            />
          )}
          <span className="bg-base-200 h-full overflow-hidden">
            <img
              src={player?.avatar || 'resources://avatars/empty.png'}
              className="h-full w-full object-cover object-top"
            />
          </span>
          <span className="relative z-10 grid grid-rows-6 text-[10px]">
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b px-1.5">
              <span>Age:</span>
              <span className="text-right font-bold">{player?.age ?? '-'}</span>
            </span>
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b px-1.5">
              <span>Team:</span>
              <span className="flex min-w-0 items-center justify-end gap-1">
                <span className="truncate">{teamName}</span>
                {isBenched && (
                  <span className="shrink-0 bg-red-500 px-1 text-[9px] leading-3 font-black text-white">
                    B
                  </span>
                )}
              </span>
            </span>
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b px-1.5">
              <span>Rating:</span>
              <span className="text-right font-bold">{formatHoverStat(stats?.rating)}</span>
            </span>
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b px-1.5">
              <span>Maps:</span>
              <span className="text-right font-bold">{stats?.maps ?? '-'}</span>
            </span>
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b px-1.5">
              <span>KPR:</span>
              <span className="text-right font-bold">{formatHoverStat(stats?.kpr)}</span>
            </span>
            <span className="grid grid-cols-[58px_1fr] items-center px-1.5">
              <span>DPR:</span>
              <span className="text-right font-bold">{formatHoverStat(stats?.dpr)}</span>
            </span>
          </span>
        </span>
      </span>
    </span>
  );
}

function TeamHoverCard(props: { teamId: number; children: React.ReactNode }) {
  const cached = teamHoverCache.get(props.teamId);
  const [team, setTeam] = React.useState<HoverTeam | null>(cached?.team ?? null);
  const [rank, setRank] = React.useState<number | null>(cached?.rank ?? null);
  const [loaded, setLoaded] = React.useState(Boolean(cached?.loaded));
  const label = getNodeText(props.children) || 'Team';

  React.useEffect(() => {
    const nextCached = teamHoverCache.get(props.teamId);

    setTeam(nextCached?.team ?? null);
    setRank(nextCached?.rank ?? null);
    setLoaded(Boolean(nextCached?.loaded));
  }, [props.teamId]);

  const load = React.useCallback(() => {
    if (loaded || !Number.isFinite(props.teamId)) {
      return;
    }

    const cachedEntry = teamHoverCache.get(props.teamId);
    if (cachedEntry) {
      setTeam(cachedEntry.team);
      setRank(cachedEntry.rank);
      setLoaded(cachedEntry.loaded);
      return;
    }

    setLoaded(true);
    const request =
      teamHoverRequests.get(props.teamId) ||
      Promise.all([
        api.teams.all({
          include: {
            country: true,
            players: {
              include: {
                country: true,
              },
              orderBy: { id: 'asc' },
            },
          },
          where: { id: props.teamId },
        }) as Promise<HoverTeam[]>,
        api.team.worldRanking(props.teamId),
      ])
        .then(([teams, foundRank]) => {
          const entry: TeamHoverCacheEntry = {
            loaded: true,
            rank: foundRank,
            team: teams[0] || null,
          };

          teamHoverCache.set(props.teamId, entry);
          return entry;
        })
        .catch(() => {
          const entry: TeamHoverCacheEntry = {
            loaded: true,
            rank: null,
            team: null,
          };

          teamHoverCache.set(props.teamId, entry);
          return entry;
        })
        .finally(() => {
          teamHoverRequests.delete(props.teamId);
        });

    teamHoverRequests.set(props.teamId, request);
    request.then((entry) => {
      setTeam(entry.team);
      setRank(entry.rank);
      setLoaded(entry.loaded);
    });
  }, [loaded, props.teamId]);

  const starters = (team?.players || []).filter((player) => player.starter !== false).slice(0, 5);

  return (
    <span className="group relative inline-block" onMouseEnter={load}>
      {props.children}
      <span className="pointer-events-none absolute top-full left-0 z-50 mt-1 hidden w-[250px] border border-[#607186] bg-[#314253] text-[#b8c7d6] shadow-2xl group-hover:block">
        <span className="flex h-5 items-center justify-between gap-2 border-b border-[#607186] bg-[#34485b] px-1.5 text-[10px] font-black text-[#c6d5e4]">
          <span className="flex min-w-0 items-center gap-1.5">
            <Flag code={team?.country?.code} className="opacity-100" />
            <span className="truncate">{team?.name || label}</span>
          </span>
          {rank ? <span>#{rank}</span> : null}
        </span>
        <span className="relative grid min-h-[122px] grid-cols-[92px_1fr] overflow-hidden p-1.5">
          <span className="flex items-center justify-center">
            <img
              src={team?.blazon || 'resources://blazonry/noteam.svg'}
              className="size-20 object-contain"
            />
          </span>
          <span className="relative z-10 grid content-start">
            {starters.map((player) => (
              <span
                key={player.id}
                className="flex items-center gap-1.5 border-b border-[#607186]/70 py-0.5 text-[10px]"
              >
                <Flag code={player.country?.code} className="opacity-100" />
                <span className="truncate">{player.name}</span>
              </span>
            ))}
            {!starters.length && (
              <span className="py-2 text-[10px] text-[#91a4b8]">
                {loaded ? 'No active lineup' : 'Loading lineup...'}
              </span>
            )}
          </span>
          <img
            src={team?.blazon || 'resources://blazonry/noteam.svg'}
            className="absolute right-3 bottom-0 size-24 object-contain opacity-15"
          />
        </span>
      </span>
    </span>
  );
}

function CompetitionHoverCard(props: { children: React.ReactNode; competitionId: number }) {
  const cached = competitionHoverCache.get(props.competitionId);
  const [competition, setCompetition] = React.useState<HoverCompetition | null>(
    cached?.competition ?? null,
  );
  const [loaded, setLoaded] = React.useState(Boolean(cached?.loaded));
  const label = getNodeText(props.children) || 'Tournament';

  React.useEffect(() => {
    const nextCached = competitionHoverCache.get(props.competitionId);

    setCompetition(nextCached?.competition ?? null);
    setLoaded(Boolean(nextCached?.loaded));
  }, [props.competitionId]);

  const load = React.useCallback(() => {
    if (loaded || !Number.isFinite(props.competitionId)) {
      return;
    }

    const cachedEntry = competitionHoverCache.get(props.competitionId);
    if (cachedEntry) {
      setCompetition(cachedEntry.competition);
      setLoaded(cachedEntry.loaded);
      return;
    }

    setLoaded(true);
    const request =
      competitionHoverRequests.get(props.competitionId) ||
      (
        api.competitions.find({
          include: {
            federation: true,
            matches: {
              orderBy: [{ date: 'desc' }, { id: 'desc' }],
              select: {
                date: true,
              },
              take: 1,
            },
            tier: {
              include: {
                league: true,
              },
            },
          },
          where: { id: props.competitionId },
        }) as Promise<HoverCompetition | null>
      )
        .then((foundCompetition) => {
          const entry: CompetitionHoverCacheEntry = {
            competition: foundCompetition || null,
            loaded: true,
          };

          competitionHoverCache.set(props.competitionId, entry);
          return entry;
        })
        .catch(() => {
          const entry: CompetitionHoverCacheEntry = {
            competition: null,
            loaded: true,
          };

          competitionHoverCache.set(props.competitionId, entry);
          return entry;
        })
        .finally(() => {
          competitionHoverRequests.delete(props.competitionId);
        });

    competitionHoverRequests.set(props.competitionId, request);
    request.then((entry) => {
      setCompetition(entry.competition);
      setLoaded(entry.loaded);
    });
  }, [loaded, props.competitionId]);

  const name = getCompetitionHoverName(competition, label);
  const location = competition
    ? Util.getCompetitionDisplayLocation({
        federationSlug: competition.federation?.slug,
        lan: competition.tier.lan,
        location: competition.location,
      })
    : null;
  const flagCode = competition
    ? Util.getCompetitionDisplayLocationCountryCode({
        federationSlug: competition.federation?.slug,
        lan: competition.tier.lan,
        location: competition.location,
      })
    : null;
  const logo = competition
    ? Util.getCompetitionLogo(competition.tier.slug, competition.federation?.slug, {
        location: competition.location,
        organizer: competition.organizer,
      })
    : 'resources://competitions/league-pro-world.png';

  return (
    <span className="group relative inline-block" onMouseEnter={load}>
      {props.children}
      <span className="border-base-content/15 bg-base-100 text-base-content pointer-events-none absolute top-full left-0 z-50 mt-1 hidden w-[250px] border shadow-2xl group-hover:block">
        <span className="border-base-content/15 bg-base-200 flex h-5 items-center gap-1.5 border-b px-1.5 text-[10px] font-black">
          <Flag code={flagCode} className="opacity-100" />
          <span className="truncate">{name}</span>
        </span>
        <span className="relative grid min-h-[96px] grid-cols-[92px_1fr] overflow-hidden p-1.5">
          <span className="flex items-center justify-center">
            <img src={logo} className="size-20 object-contain" />
          </span>
          <span className="relative z-10 grid content-start text-[10px]">
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b py-1">
              <span>Season:</span>
              <span className="text-right font-bold">{competition?.season ?? '-'}</span>
            </span>
            <span className="border-base-content/15 grid grid-cols-[58px_1fr] items-center border-b py-1">
              <span>Date:</span>
              <span className="text-right font-bold">
                {formatHoverDate(competition?.matches?.[0]?.date)}
              </span>
            </span>
            <span className="grid grid-cols-[58px_1fr] items-center py-1">
              <span>Region:</span>
              <span className="truncate text-right font-bold">{location || '-'}</span>
            </span>
          </span>
          <img src={logo} className="absolute right-3 bottom-0 size-24 object-contain opacity-15" />
        </span>
      </span>
    </span>
  );
}

function getTopicLabel(item: NewsItem) {
  if (item.type === 'SHORT') {
    return 'Short';
  }

  return item.topic.charAt(0) + item.topic.slice(1).toLowerCase();
}

function isTopStoryItem(item: NewsItem) {
  return item.type === 'ARTICLE';
}

function hasGoldenNewsHue(item?: NewsItem | null) {
  if (!item) {
    return false;
  }

  const payload = parsePayload(item);

  return (
    payload.goldenArticle === true ||
    payload.goldenTransfer === true ||
    (Array.isArray(payload.mapUsage) && payload.mapUsage.length > 0) ||
    (Array.isArray(payload.ranking) && payload.ranking.length > 0)
  );
}

function NewsSidebarArticle(props: {
  fmtDate: ReturnType<typeof useFormatAppDate>;
  item: NewsItem;
  onSelect?: () => void;
  selected?: boolean;
}) {
  return (
    <article
      className={cx(
        'hover:bg-base-content/5 min-h-0 cursor-pointer overflow-hidden border border-transparent p-4',
        props.selected && 'bg-base-200',
        hasGoldenNewsHue(props.item) &&
          'border-warning/30 bg-warning/[0.075] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-warning)_14%,transparent)]',
      )}
      onClick={props.onSelect}
    >
      <header className="relative pr-4">
        {!props.item.read && <span className="badge-xxs badge badge-info absolute top-1 right-0" />}
        <div className="text-base-content/60 mb-2 flex items-center gap-2 text-xs font-bold uppercase">
          {props.item.type === 'SHORT' ? <FaBolt /> : <FaNewspaper />}
          <Flag code={getFlagCode(props.item)} />
          <span>{getTopicLabel(props.item)}</span>
          <span className="flex items-center gap-1">
            <FaClock />
            {props.fmtDate(toDate(props.item.publishedAt))}
          </span>
        </div>
        <p className="line-clamp-2 leading-tight font-bold">{props.item.headline}</p>
      </header>
      <footer>
        <p className="line-clamp-2 pt-2 text-sm opacity-70">
          {Util.stripMarkdownLinks(getNewsSummary(props.item))}
        </p>
      </footer>
    </article>
  );
}

function asWelcomeGraphic(value: unknown): WelcomeGraphic | null {
  if (!isRecord(value)) {
    return null;
  }

  const template = typeof value.template === 'string' ? value.template : null;
  const playerName = typeof value.playerName === 'string' ? value.playerName : null;

  if (!template || !playerName) {
    return null;
  }

  const avatarLayout = isRecord(value.avatarLayout) ? value.avatarLayout : null;
  const nameLayout = isRecord(value.nameLayout) ? value.nameLayout : null;

  return {
    aspectRatio: typeof value.aspectRatio === 'string' ? value.aspectRatio : null,
    avatar: typeof value.avatar === 'string' ? value.avatar : null,
    avatarLayout: avatarLayout
      ? {
          bottom: typeof avatarLayout.bottom === 'string' ? avatarLayout.bottom : null,
          height: typeof avatarLayout.height === 'string' ? avatarLayout.height : null,
          left: typeof avatarLayout.left === 'string' ? avatarLayout.left : null,
          maxWidth: typeof avatarLayout.maxWidth === 'string' ? avatarLayout.maxWidth : null,
        }
      : null,
    fontFamily: typeof value.fontFamily === 'string' ? value.fontFamily : null,
    fontSize: typeof value.fontSize === 'string' ? value.fontSize : null,
    fontStyle: typeof value.fontStyle === 'string' ? value.fontStyle : null,
    letterSpacing: typeof value.letterSpacing === 'string' ? value.letterSpacing : null,
    nameLayout: nameLayout
      ? {
          left: typeof nameLayout.left === 'string' ? nameLayout.left : null,
          top: typeof nameLayout.top === 'string' ? nameLayout.top : null,
          width: typeof nameLayout.width === 'string' ? nameLayout.width : null,
        }
      : null,
    playerName,
    rotate: typeof value.rotate === 'string' ? value.rotate : null,
    skewX: typeof value.skewX === 'string' ? value.skewX : null,
    teamSlug: typeof value.teamSlug === 'string' ? value.teamSlug : null,
    template,
    textColor: typeof value.textColor === 'string' ? value.textColor : null,
    textGradient: typeof value.textGradient === 'string' ? value.textGradient : null,
    textShadow: typeof value.textShadow === 'boolean' ? value.textShadow : null,
    textStroke: typeof value.textStroke === 'string' ? value.textStroke : null,
  };
}

function asMvpGraphic(value: unknown): MvpGraphic | null {
  if (!isRecord(value)) {
    return null;
  }

  const playerImage = typeof value.playerImage === 'string' ? value.playerImage : null;

  if (!playerImage) {
    return null;
  }

  return {
    medal: typeof value.medal === 'string' ? value.medal : 'resources://competitions/mvp.png',
    playerImage,
    tournamentLogo: typeof value.tournamentLogo === 'string' ? value.tournamentLogo : null,
  };
}

function WelcomeGraphicImage(props: { graphic: WelcomeGraphic }) {
  const fontFamily = props.graphic.fontFamily
    ? `${props.graphic.fontFamily}, Impact, Haettenschweiler, 'Arial Black', sans-serif`
    : "Impact, Haettenschweiler, 'Arial Black', sans-serif";
  const avatar = props.graphic.avatarLayout;
  const name = props.graphic.nameLayout;

  return (
    <figure
      className="border-base-content/10 bg-base-100 relative mb-6 overflow-hidden border"
      style={{ aspectRatio: props.graphic.aspectRatio || '1836 / 857' }}
    >
      <img src={props.graphic.template} className="absolute inset-0 size-full object-cover" />
      <img
        src={props.graphic.avatar || 'resources://avatars/empty.png'}
        className="absolute object-contain object-bottom drop-shadow-[0_18px_22px_rgba(0,0,0,0.65)]"
        style={{
          bottom: avatar?.bottom || '0%',
          height: avatar?.height || '90%',
          left: avatar?.left || '3%',
          maxWidth: avatar?.maxWidth || '37%',
        }}
      />
      <figcaption
        className={cx(
          'absolute overflow-visible text-center leading-[1.16] font-black tracking-normal whitespace-nowrap uppercase',
          props.graphic.textShadow !== false && 'drop-shadow-[0_8px_12px_rgba(0,0,0,0.9)]',
        )}
        style={{
          color: props.graphic.textColor || '#ffffff',
          fontFamily,
          fontSize: props.graphic.fontSize || '4.5rem',
          fontStyle: props.graphic.fontStyle || 'normal',
          letterSpacing: props.graphic.letterSpacing || '0',
          left: name?.left || '68%',
          backgroundClip: props.graphic.textGradient ? 'text' : undefined,
          backgroundImage: props.graphic.textGradient || undefined,
          top: name?.top || '84%',
          transform: `translate(-50%, -50%) rotate(${props.graphic.rotate || '0deg'}) skewX(${props.graphic.skewX || '0deg'})`,
          WebkitBackgroundClip: props.graphic.textGradient ? 'text' : undefined,
          WebkitTextFillColor: props.graphic.textGradient ? 'transparent' : undefined,
          WebkitTextStroke: props.graphic.textStroke || undefined,
          width: name?.width || '34%',
        }}
      >
        {props.graphic.playerName}
      </figcaption>
    </figure>
  );
}

function ArticlePlayerImageFrame(props: { src?: string | null }) {
  return (
    <figure className="bg-base-100 border-base-content/10 relative aspect-square w-full overflow-hidden border">
      <img
        src={props.src || 'resources://blazonry/noteam.svg'}
        alt=""
        className="absolute right-1/2 bottom-0 h-full max-w-none translate-x-1/2 object-contain object-bottom"
      />
    </figure>
  );
}

function RetirementCareerHistory(props: { item: NewsItem }) {
  const payload = parsePayload(props.item);
  const rows = Array.isArray(payload.retirementCareerHistory)
    ? payload.retirementCareerHistory.filter(
        (row): row is RetirementCareerHistoryRow => isRecord(row) && isRecord(row.team),
      )
    : [];

  if (!rows.length) return null;

  return (
    <section className="border-base-content/10 bg-base-200/35 mt-7 overflow-hidden border">
      <header className="border-base-content/10 border-b px-4 py-3">
        <h2 className="text-sm font-black">Career history</h2>
      </header>
      <div className="overflow-x-auto">
        <table className="table-sm table w-full">
          <thead>
            <tr className="border-base-content/10">
              <th>Team</th>
              <th>Period</th>
              <th className="text-right">Maps</th>
              <th className="text-right">Rating</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const team = row.team as RelatedTeam;
              const startedYear = row.startedAt ? new Date(row.startedAt).getFullYear() : null;
              const endedYear = row.endedAt ? new Date(row.endedAt).getFullYear() : null;
              const period =
                startedYear && endedYear
                  ? startedYear === endedYear
                    ? String(startedYear)
                    : `${startedYear}–${endedYear}`
                  : '—';

              return (
                <tr key={`${team.id}_${row.startedAt || index}`} className="border-base-content/10">
                  <td>
                    <Link
                      to={`/teams?teamId=${team.id}`}
                      className="link-hover flex items-center gap-2 font-semibold"
                    >
                      {team.blazon && (
                        <img src={team.blazon} alt="" className="size-5 object-contain" />
                      )}
                      <span>{team.name || `Team #${team.id}`}</span>
                    </Link>
                  </td>
                  <td>{period}</td>
                  <td className="text-right tabular-nums">{row.maps ?? '—'}</td>
                  <td
                    className={cx(
                      'text-right font-semibold tabular-nums',
                      typeof row.rating === 'number' && getRatingColorClass(row.rating),
                    )}
                  >
                    {typeof row.rating === 'number' ? row.rating.toFixed(2) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MvpArticleImage(props: { graphic: MvpGraphic; image?: string | null }) {
  return (
    <figure className="bg-base-100 border-base-content/10 relative aspect-square w-full overflow-hidden border">
      <img
        src={props.graphic.playerImage || props.image || 'resources://blazonry/noteam.svg'}
        alt=""
        className="absolute right-1/2 bottom-0 h-full max-w-none translate-x-1/2 object-contain object-bottom"
      />
      <img
        src={props.graphic.medal || 'resources://competitions/mvp.png'}
        alt=""
        className="absolute right-1 bottom-1 size-12 object-contain drop-shadow-[0_5px_8px_rgba(0,0,0,0.75)]"
        aria-hidden="true"
      />
    </figure>
  );
}

function splitOpeningBlock(body: string) {
  const blocks = body.split(/\r?\n\s*\r?\n/).filter((block) => block.trim());

  return {
    openingBlock: blocks[0] || '',
    remainingBody: blocks.slice(1).join('\n\n'),
  };
}

function MapPoolArticleImage(props: { icon: string; map: string }) {
  const icon = mapIconImages[props.icon];

  return (
    <figure className="border-base-content/10 bg-base-200/70 relative my-4 overflow-hidden border">
      <img
        src={Util.convertMapPool(props.map, Constants.Game.CSGO, true)}
        alt={Util.convertMapPool(props.map, Constants.Game.CSGO)}
        className="h-64 w-full object-cover"
      />
      {!!icon && (
        <span className="bg-base-100/90 border-base-content/10 absolute right-3 bottom-3 flex size-14 items-center justify-center border shadow-lg backdrop-blur">
          <img src={icon} alt="" className="max-h-10 max-w-10 object-contain" aria-hidden="true" />
        </span>
      )}
    </figure>
  );
}

function MapUsageChart(props: { item?: NewsItem }) {
  const payload = props.item ? parsePayload(props.item) : {};
  const getColor = (map: string, name: string) => {
    const key = map || name.toLocaleLowerCase().replace(/\s+/g, '');
    const colors: Record<string, string> = {
      ancient: '#aaa53a',
      anubis: '#d46914',
      cache: '#eea72a',
      de_ancient: '#aaa53a',
      de_anubis: '#d46914',
      de_cache: '#eea72a',
      de_dust2: '#3fac59',
      de_inferno: '#2f9097',
      de_mirage: '#2f7fbd',
      de_nuke: '#38a06a',
      de_overpass: '#85a83f',
      de_train: '#c49a2c',
      de_vertigo: '#e28c1c',
      dustii: '#3fac59',
      inferno: '#2f9097',
      mirage: '#2f7fbd',
      nuke: '#38a06a',
      overpass: '#85a83f',
      train: '#c49a2c',
      vertigo: '#e28c1c',
    };

    return colors[key] || '#8ba3b8';
  };
  const rows = Array.isArray(payload.mapUsage)
    ? payload.mapUsage
        .map((row) => ({
          color:
            typeof row?.color === 'string'
              ? row.color
              : getColor(typeof row?.map === 'string' ? row.map : '', String(row?.name || '')),
          map: typeof row?.map === 'string' ? row.map : '',
          name:
            typeof row?.name === 'string' ? row.name : typeof row?.map === 'string' ? row.map : '',
          plays: Number.isFinite(Number(row?.plays)) ? Number(row?.plays) : 0,
        }))
        .filter((row) => row.name)
        .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
    : [];
  const maxPlays = Math.max(1, ...rows.map((row) => row.plays));

  if (!rows.length) {
    return null;
  }

  return (
    <figure className="border-base-content/10 bg-base-100/70 my-4 border p-4">
      <figcaption className="text-base-content/70 mb-3 text-xs font-black uppercase">
        Last Season Map Plays
      </figcaption>
      <div className="grid h-52 grid-cols-7 items-end gap-2">
        {rows.map((row) => (
          <div key={row.name} className="flex h-full min-w-0 flex-col justify-end gap-2">
            <span className="text-center text-xs font-black">{row.plays.toLocaleString()}</span>
            <div
              className="min-h-1"
              style={{
                backgroundColor: row.color,
                height: `${(row.plays / maxPlays) * 100}%`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-7 gap-2">
        {rows.map((row) => (
          <span
            key={`${row.name}__label`}
            className="truncate text-center text-[11px] leading-tight opacity-70"
            title={row.name}
          >
            {row.name}
          </span>
        ))}
      </div>
    </figure>
  );
}

function NewsBody(props: { body: string; headline: string; item?: NewsItem }) {
  const payload = props.item ? parsePayload(props.item) : {};
  const topPlayerRanking = asTopPlayerRanking(payload.ranking);
  const rankingTeams = topPlayerRanking.length ? asRelatedTeams(payload.relatedTeams) : [];
  const hiddenPlayerIds = getHiddenTop20PlayerIds(props.item);
  const payloadCompetitionId =
    typeof payload.competitionId === 'number' ? payload.competitionId : null;
  const headlineTournamentName = getHeadlineTournamentName(props.headline);
  const normalizeBodyMarkdown = React.useCallback(
    (value: string) =>
      linkPlainTournamentMentions(
        normalizeStrongMarkdownLinks(value),
        headlineTournamentName,
        payloadCompetitionId,
      ),
    [headlineTournamentName, payloadCompetitionId],
  );
  const lines = props.body
    .split(/\r?\n/)
    .filter((line, index) => !(index === 0 && line.trim() === `# ${props.headline}`));
  // Earlier annual rankings stored a preamble before the first player card.
  const firstCard = topPlayerRanking.length
    ? lines.findIndex((line) => /^::top-player-ranking\{rank=\d+\}$/.test(line))
    : -1;
  const articleLines = firstCard > 0 ? lines.slice(firstCard) : lines;
  const blocks = articleLines.reduce<string[]>((acc, line) => {
    const isFlagLine = /^- :flag_([a-z0-9_]+):\s+(.+)$/i.test(line);
    const previous = acc[acc.length - 1] || '';
    const previousIsFlagLine = /^- :flag_([a-z0-9_]+):\s+(.+)$/i.test(
      previous.split('\n').at(-1) || '',
    );

    if (!line.trim()) {
      if (previous && !previous.endsWith('\n')) {
        acc.push('');
      }

      return acc;
    }

    if (isFlagLine && previousIsFlagLine) {
      acc[acc.length - 1] = `${previous}\n${line}`;
      return acc;
    }

    acc.push(line);
    return acc;
  }, []);
  // Count down to No. 1. Older editions are stored from 1 to 20, so reorder on display.
  const cardPattern = /^::top-player-ranking\{rank=(\d+)\}$/;
  const countdown = blocks
    .filter((block) => cardPattern.test(block))
    .sort((a, b) => Number(b.match(cardPattern)[1]) - Number(a.match(cardPattern)[1]));
  const orderedBlocks = blocks.map((block) =>
    cardPattern.test(block) ? countdown.shift() : block,
  );
  const markdownComponents: Components = {
    a: ({ href, children }) => {
      if (isRedactedHref(href)) {
        return <RedactedPlayer />;
      }

      const playerPathId = href?.match(/^\/players\/(\d+)$/)?.[1];
      const teamPathId = href?.match(/^\/teams\/(\d+)$/)?.[1];
      const isPlayerHref =
        href?.startsWith('/players?playerId=') ||
        href?.startsWith('liga-player:') ||
        Boolean(playerPathId);
      const isTeamHref =
        href?.startsWith('/teams?teamId=') || href?.startsWith('liga-team:') || Boolean(teamPathId);
      const isCompetitionLink = isCompetitionHref(href);

      if (isPlayerHref) {
        const playerId = href.startsWith('liga-player:')
          ? Number(href.replace('liga-player:', ''))
          : playerPathId
            ? Number(playerPathId)
            : Number(new URLSearchParams(href.split('?')[1]).get('playerId'));

        return (
          <PlayerHoverCard playerId={playerId}>
            <button
              type="button"
              className="link-hover text-base-content inline font-black"
              onClick={() =>
                api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                  target: '/transfer',
                  payload: playerId,
                })
              }
            >
              {children}
            </button>
          </PlayerHoverCard>
        );
      }

      if (isTeamHref) {
        const teamId = href.startsWith('liga-team:')
          ? Number(href.replace('liga-team:', ''))
          : teamPathId
            ? Number(teamPathId)
            : Number(new URLSearchParams(href.split('?')[1]).get('teamId'));
        const to = href.startsWith('liga-team:') || teamPathId ? `/teams?teamId=${teamId}` : href;

        return (
          <TeamHoverCard teamId={teamId}>
            <Link to={to} className="link-hover text-base-content font-black">
              {children}
            </Link>
          </TeamHoverCard>
        );
      }

      if (isCompetitionLink) {
        const competitionId = getCompetitionIdFromHref(href) ?? payloadCompetitionId;
        const to = href?.startsWith('liga-competition:')
          ? `/competitions?competitionId=${competitionId}`
          : /^\/competitions\/\d+$/.test(href || '')
            ? `/competitions?competitionId=${competitionId}`
            : href || '/competitions';

        if (!competitionId) {
          return (
            <Link to={to || '/competitions'} className="link-hover text-base-content font-black">
              {children}
            </Link>
          );
        }

        return (
          <CompetitionHoverCard competitionId={competitionId}>
            <Link to={to} className="link-hover text-base-content font-black">
              {children}
            </Link>
          </CompetitionHoverCard>
        );
      }

      if (href?.startsWith('/')) {
        return (
          <Link to={href} className="link-hover text-base-content font-black">
            {children}
          </Link>
        );
      }

      return (
        <a href={href} className="link-hover text-base-content font-black">
          {children}
        </a>
      );
    },
    h1: () => null,
    h2: ({ children }) => <h2 className="mb-2.5">{children}</h2>,
    strong: ({ children }) => <strong className="text-base-content font-black">{children}</strong>,
    blockquote: ({ children }) => (
      <blockquote className="border-primary/60 bg-base-200/50 my-2 border-l-4 px-4 py-3 text-base italic">
        {children}
      </blockquote>
    ),
    ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
    li: ({ children }) => <li>{children}</li>,
  };
  const inlineMarkdownComponents: Components = {
    ...markdownComponents,
    p: ({ children }) => <span>{children}</span>,
  };
  const blockMarkdownComponents: Components = {
    ...markdownComponents,
    p: ({ children }) => <p className="m-0">{children}</p>,
  };

  return (
    <div className="space-y-2.5 text-[15px] leading-6">
      {orderedBlocks
        .filter((block) => block.trim())
        .map((block, index) => {
          const blockLines = block.split('\n');
          const mapImage = block.match(/^::map-image\{map="([^"]+)" icon="([^"]+)"\}$/);
          const topPlayerRankingBlock = block.match(/^::top-player-ranking\{rank=(\d+)\}$/);

          if (topPlayerRankingBlock) {
            const rank = Number(topPlayerRankingBlock[1]);
            const entry = topPlayerRanking.find((item) => item.rank === rank);

            if (!entry || !props.item) {
              return null;
            }

            const team = rankingTeams.find((team) =>
              entry.teamId != null ? team.id === entry.teamId : team.name === entry.teamName,
            );

            // A card never redacts its own player.
            const hiddenOthers = new Set(hiddenPlayerIds);
            hiddenOthers.delete(entry.playerId);

            const card = (
              <article className="border-base-content/10 bg-base-100/40 relative grid grid-cols-[7.5rem_1fr] gap-4 border p-3">
                {team?.blazon && (
                  <img
                    src={team.blazon}
                    alt=""
                    className="pointer-events-none absolute right-2 bottom-2 size-20 object-contain opacity-20"
                  />
                )}
                <button
                  type="button"
                  className="border-base-content/10 bg-base-200 relative h-36 overflow-visible border"
                  aria-label={`Open profile for ${entry.playerName || 'player'}, ranked ${rank}`}
                  onClick={() =>
                    entry.playerId &&
                    api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                      target: '/transfer',
                      payload: entry.playerId,
                    })
                  }
                >
                  {team?.blazon && (
                    <span className="pointer-events-none absolute inset-0 overflow-hidden">
                      <img
                        src={team.blazon}
                        alt=""
                        className="h-full w-full scale-115 object-contain p-1 opacity-30"
                      />
                    </span>
                  )}
                  <img
                    src={entry.playerAvatar || 'resources://avatars/empty.png'}
                    alt=""
                    className="relative h-full w-full object-cover object-top"
                  />
                  <span className="pointer-events-none absolute -right-2.5 -bottom-1 flex">
                    <Top20Medal rank={rank} year={getTop20Year(props.item, payload)} />
                  </span>
                </button>
                <section className="relative min-w-0">
                  <header className="mb-2 flex flex-wrap items-center gap-2 leading-5">
                    <Flag code={entry.flagCode} className="opacity-100" />
                    <PlayerHoverCard playerId={entry.playerId || 0}>
                      <button
                        type="button"
                        className="link-hover text-base-content font-black"
                        onClick={() =>
                          entry.playerId &&
                          api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                            target: '/transfer',
                            payload: entry.playerId,
                          })
                        }
                      >
                        {entry.playerName || `Player #${entry.playerId}`}
                      </button>
                    </PlayerHoverCard>
                    <span className="text-base-content/60">
                      - {entry.rating?.toFixed(2) || '-'} rating
                    </span>
                    {entry.teamName && <span className="sr-only">{entry.teamName}</span>}
                  </header>
                  <div className="space-y-2 text-sm leading-6">
                    <ReactMarkdown
                      components={blockMarkdownComponents}
                      transformLinkUri={preserveMarkdownUri}
                    >
                      {redactHiddenPlayers(
                        normalizeBodyMarkdown(entry.analysis || ''),
                        hiddenOthers,
                      )}
                    </ReactMarkdown>
                  </div>
                </section>
              </article>
            );

            return (
              <Top20Reveal
                key={`${props.item.id}__top_player_ranking_${rank}`}
                rank={rank}
                hidden={isTop20RankHidden(props.item, rank)}
                onReveal={() => api.news.revealTopPlayer(props.item.id, rank)}
              >
                {card}
              </Top20Reveal>
            );
          }

          if (mapImage) {
            return (
              <MapPoolArticleImage
                key={`${index}__map_image`}
                map={mapImage[1]}
                icon={mapImage[2]}
              />
            );
          }

          if (block.trim() === '::map-usage-chart') {
            return <MapUsageChart key={`${index}__map_usage_chart`} item={props.item} />;
          }

          if (block.trim() === '::match-panel') {
            return <MatchPanel key={`${index}__match_panel`} item={props.item} embedded />;
          }

          if (block.trim() === '::article-divider') {
            return (
              <hr
                key={`${index}__article_divider`}
                className="border-base-content/15 my-5 border-0 border-t"
              />
            );
          }

          const matchPanel = block.trim().match(/^::match-panel\{matchId=(\d+)\}$/);
          if (matchPanel) {
            return (
              <MatchPanel
                key={`${index}__match_panel_${matchPanel[1]}`}
                item={props.item}
                matchId={Number(matchPanel[1])}
                embedded
              />
            );
          }

          const allFlagLines = blockLines.every((line) =>
            /^- :flag_([a-z0-9_]+):\s+(.+)$/i.test(line),
          );

          if (allFlagLines) {
            return (
              <ul
                key={`${index}__flag_list`}
                className={cx(
                  'space-y-0',
                  payload.rmrTeamLists === true && 'grid grid-cols-2 gap-x-8 gap-y-0 sm:gap-x-12',
                )}
              >
                {blockLines.map((line) => {
                  const fixtureLine = line.match(
                    /^- :flag_([a-z0-9_]+):\s+(.+?)\s+vs\.\s+:flag_([a-z0-9_]+):\s+(.+)$/i,
                  );
                  if (fixtureLine) {
                    return (
                      <li key={line} className="flex items-center gap-2 leading-5">
                        <Flag code={fixtureLine[1]} className="opacity-100" />
                        <ReactMarkdown
                          components={inlineMarkdownComponents}
                          transformLinkUri={preserveMarkdownUri}
                        >
                          {normalizeBodyMarkdown(fixtureLine[2])}
                        </ReactMarkdown>
                        <span className="text-base-content/60">vs.</span>
                        <Flag code={fixtureLine[3]} className="opacity-100" />
                        <ReactMarkdown
                          components={inlineMarkdownComponents}
                          transformLinkUri={preserveMarkdownUri}
                        >
                          {normalizeBodyMarkdown(fixtureLine[4])}
                        </ReactMarkdown>
                      </li>
                    );
                  }

                  const flagLine = line.match(/^- :flag_([a-z0-9_]+):\s+(.+)$/i);

                  if (!flagLine) {
                    return null;
                  }

                  return (
                    <li key={line} className="flex items-center gap-2 leading-5">
                      <Flag code={flagLine[1]} />
                      <ReactMarkdown
                        components={inlineMarkdownComponents}
                        transformLinkUri={preserveMarkdownUri}
                      >
                        {normalizeBodyMarkdown(flagLine[2])}
                      </ReactMarkdown>
                    </li>
                  );
                })}
              </ul>
            );
          }

          const flagLine = block.match(/^- :flag_([a-z0-9_]+):\s+(.+)$/i);
          if (flagLine) {
            return (
              <p key={`${index}__flag_line`} className="flex items-center gap-2">
                <Flag code={flagLine[1]} />
                <ReactMarkdown
                  components={inlineMarkdownComponents}
                  transformLinkUri={preserveMarkdownUri}
                >
                  {normalizeBodyMarkdown(flagLine[2])}
                </ReactMarkdown>
              </p>
            );
          }

          const placementFlagLine = block.match(
            /^([\d-]+(?:st|nd|rd|th)?\.?) :flag_([a-z0-9_]+):\s+(.+)$/i,
          );
          if (placementFlagLine) {
            return (
              <p key={`${index}__placement_flag_line`} className="flex items-center gap-2">
                <span>{placementFlagLine[1]}</span>
                <Flag code={placementFlagLine[2]} className="opacity-100" />
                <ReactMarkdown
                  components={inlineMarkdownComponents}
                  transformLinkUri={preserveMarkdownUri}
                >
                  {normalizeBodyMarkdown(placementFlagLine[3])}
                </ReactMarkdown>
              </p>
            );
          }

          const rmrClosing = block.match(/^::rmr-closing\{([\s\S]+)\}$/);
          if (rmrClosing) {
            return (
              <div key={`${index}__rmr_closing`} className="mt-7">
                <ReactMarkdown
                  components={blockMarkdownComponents}
                  transformLinkUri={preserveMarkdownUri}
                >
                  {normalizeBodyMarkdown(rmrClosing[1])}
                </ReactMarkdown>
              </div>
            );
          }

          const isRosterHeading = /^\*\*.+\*\* are now:$/i.test(block.trim());
          return (
            <div key={`${index}__markdown_block`} className={cx(isRosterHeading && 'pt-1')}>
              <ReactMarkdown
                components={blockMarkdownComponents}
                transformLinkUri={preserveMarkdownUri}
              >
                {normalizeBodyMarkdown(block)}
              </ReactMarkdown>
            </div>
          );
        })}
    </div>
  );
}

function MatchPanel(props: { embedded?: boolean; item: NewsItem; matchId?: number }) {
  const payload = parsePayload(props.item);
  const payloadMatchId = typeof payload.matchId === 'number' ? payload.matchId : null;
  const matchIds = Array.isArray(payload.matchIds)
    ? payload.matchIds.filter((id): id is number => typeof id === 'number')
    : [];
  const matchId = props.matchId ?? payloadMatchId;
  const showMatchPanel = payload.showMatchPanel === true;
  if (
    (!props.embedded && props.item.body.includes('::match-panel')) ||
    !showMatchPanel ||
    !matchId ||
    (props.matchId != null && !matchIds.includes(props.matchId))
  ) {
    return null;
  }

  return (
    <article className="border-base-content/10 bg-base-100 my-6 overflow-hidden border">
      <Postgame matchId={matchId} embedded />
    </article>
  );
}

function RelatedLinks(props: { item: NewsItem }) {
  const payload = parsePayload(props.item);
  const payloadTeams = asRelatedTeams(payload.relatedTeams);
  const payloadPlayers = asRelatedPlayers(payload.relatedPlayers);
  const teamIds = Array.isArray(payload.teamIds)
    ? payload.teamIds.filter((id): id is number => typeof id === 'number')
    : [];
  const playerId = typeof payload.playerId === 'number' ? payload.playerId : null;
  const teamId = typeof payload.teamId === 'number' ? payload.teamId : null;
  const [resolvedTeams, setResolvedTeams] = React.useState<RelatedTeam[]>([]);
  const [resolvedPlayers, setResolvedPlayers] = React.useState<RelatedPlayer[]>([]);
  const richTeamIds = new Set(payloadTeams.map((team) => team.id));
  const richPlayerIds = new Set(payloadPlayers.map((player) => player.id));
  const fallbackTeamIds = [...new Set([...teamIds, teamId].filter(Boolean) as number[])].filter(
    (id) => !richTeamIds.has(id),
  );
  const fallbackPlayerIds = [...new Set([playerId].filter(Boolean) as number[])].filter(
    (id) => !richPlayerIds.has(id),
  );

  React.useEffect(() => {
    if (!fallbackTeamIds.length) {
      setResolvedTeams([]);
      return;
    }

    api.teams
      .all({
        where: {
          id: {
            in: fallbackTeamIds,
          },
        },
      })
      .then((teams) =>
        setResolvedTeams(
          teams.map((team) => ({
            id: team.id,
            name: team.name,
            blazon: team.blazon,
          })),
        ),
      );
  }, [fallbackTeamIds.join(',')]);

  React.useEffect(() => {
    if (!fallbackPlayerIds.length) {
      setResolvedPlayers([]);
      return;
    }

    Promise.all(
      fallbackPlayerIds.map((id) =>
        api.players.find({
          where: { id },
          include: {
            country: true,
          },
        }),
      ),
    ).then((players) =>
      setResolvedPlayers(
        players.filter(Boolean).map((player) => ({
          id: player.id,
          name: player.name,
          avatar: player.avatar,
          flagCode: player.country?.code?.toLocaleLowerCase(),
        })),
      ),
    );
  }, [fallbackPlayerIds.join(',')]);

  const teams = [...payloadTeams, ...resolvedTeams];
  const hiddenPlayerIds = getHiddenTop20PlayerIds(props.item);
  const players = [...payloadPlayers, ...resolvedPlayers].filter(
    (player) => !hiddenPlayerIds.has(player.id),
  );

  if (!teams.length && !players.length) {
    return null;
  }

  return (
    <footer className="border-base-content/10 mt-6 border-t pt-4">
      <p className="text-base-content/60 mb-2 text-xs font-bold uppercase">Related</p>
      <div className="flex flex-wrap gap-2">
        {teams.map((team) => (
          <Link key={`team-${team.id}`} to={`/teams?teamId=${team.id}`} className="btn btn-sm">
            <img src={team.blazon || 'resources://blazonry/noteam.svg'} className="size-5" />
            {team.name || `Team #${team.id}`}
          </Link>
        ))}
        {players.map((player) => (
          <button
            key={`player-${player.id}`}
            className="btn btn-sm"
            onClick={() =>
              api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                target: '/transfer',
                payload: player.id,
              })
            }
          >
            <Flag code={player.flagCode} />
            {player.name || `Player #${player.id}`}
          </button>
        ))}
      </div>
    </footer>
  );
}

/**
 * Exports this module.
 *
 * @exports
 */
export default function () {
  const fmtDate = useFormatAppDate();
  const location = useLocation();
  const routeState = (location.state || {}) as NewsRouteState;
  const routeArticleId = typeof routeState.articleId === 'number' ? routeState.articleId : null;
  const routeRelatedPlayerId =
    typeof routeState.relatedPlayerId === 'number' ? routeState.relatedPlayerId : null;
  const routeRelatedPlayerName =
    typeof routeState.relatedPlayerName === 'string' ? routeState.relatedPlayerName : null;
  const [requestedArticleId, setRequestedArticleId] = useViewState<number | null>(
    'news.requestedArticleId',
    null,
  );
  // the history entry whose navigation request has already been applied
  const [handledKey, setHandledKey] = useViewState('news.handledKey', '');
  const isRestored = useIsRestoredView();
  const pushView = usePushView();
  const [relatedPlayer, setRelatedPlayer] = useViewState<{
    id: number;
    name: string | null;
  } | null>('news.relatedPlayer', null);
  const [items, setItems] = React.useState<NewsItem[]>([]);
  const [selectedId, setSelectedId] = useViewState<number | null>('news.selectedId', null);
  const [filter, setFilter] = useViewState<NewsTopic>('news.filter', 'ALL');
  const [page, setPage] = useViewState('news.page', 1);
  const loadItems = React.useCallback(() => {
    api.news.all().then((data) => {
      setItems(data);
      if (!isRestored) setSelectedId((current) => current || data[0]?.id || null);
    });
  }, []);

  React.useEffect(() => {
    loadItems();
    const removeNewsItemsUpdatedListener = api.ipc.on(
      Constants.IPCRoute.NEWS_ITEMS_UPDATED,
      loadItems,
    );

    return () => {
      removeNewsItemsUpdatedListener();
    };
  }, [loadItems]);

  React.useEffect(() => {
    if (handledKey === location.key) return;
    setHandledKey(location.key);
    if (routeArticleId === null && routeRelatedPlayerId === null) return;

    setRequestedArticleId(routeArticleId);
    setRelatedPlayer(
      routeRelatedPlayerId === null
        ? null
        : { id: routeRelatedPlayerId, name: routeRelatedPlayerName },
    );
  }, [location.key]);

  React.useEffect(() => {
    const removeWindowSendListener = api.ipc.on(
      Constants.IPCRoute.WINDOW_SEND,
      (payload: number | (ModalRequest<NewsRouteState> & { inAppModal?: boolean })) => {
        if (typeof payload !== 'number' && payload?.target === '/news') {
          const nextArticleId = payload.payload?.articleId;
          const nextRelatedPlayerId = payload.payload?.relatedPlayerId;

          setRequestedArticleId(typeof nextArticleId === 'number' ? nextArticleId : null);
          setRelatedPlayer(
            typeof nextRelatedPlayerId === 'number'
              ? {
                  id: nextRelatedPlayerId,
                  name:
                    typeof payload.payload?.relatedPlayerName === 'string'
                      ? payload.payload.relatedPlayerName
                      : null,
                }
              : null,
          );
        }
      },
    );

    return () => {
      removeWindowSendListener();
    };
  }, []);

  React.useEffect(() => {
    if (!requestedArticleId || !items.length) {
      return;
    }

    const requestedItem = items.find((item) => item.id === requestedArticleId);
    if (!requestedItem) {
      return;
    }

    setSelectedId(requestedItem.id);
    setFilter(
      requestedItem.type === 'SHORT'
        ? 'SHORTS'
        : requestedItem.topic === 'TRANSFERS'
          ? 'TRANSFERS'
          : 'ALL',
    );
    setRequestedArticleId(null);
  }, [items, requestedArticleId]);

  const relatedItems = React.useMemo(
    () =>
      relatedPlayer ? items.filter((item) => isRelatedPlayerNews(item, relatedPlayer.id)) : items,
    [items, relatedPlayer],
  );
  const filteredItems = React.useMemo(() => {
    if (filter === 'ALL') {
      return relatedItems.filter(isTopStoryItem);
    }

    if (filter === 'SHORTS') {
      return relatedItems.filter((item) => item.type === 'SHORT');
    }

    return relatedItems.filter((item) => item.topic === filter);
  }, [filter, relatedItems]);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / NEWS_ITEMS_PER_PAGE));
  const visibleItems = React.useMemo(
    () => filteredItems.slice((page - 1) * NEWS_ITEMS_PER_PAGE, page * NEWS_ITEMS_PER_PAGE),
    [filteredItems, page],
  );

  const selected = React.useMemo(
    () => filteredItems.find((item) => item.id === selectedId) || filteredItems[0] || null,
    [filteredItems, selectedId],
  );
  const selectedPayload = React.useMemo(() => (selected ? parsePayload(selected) : {}), [selected]);
  const selectedWelcomeGraphic = React.useMemo(
    () => (selected ? asWelcomeGraphic(selectedPayload.welcomeGraphic) : null),
    [selected, selectedPayload],
  );
  const selectedMvpGraphic = React.useMemo(
    () => (selected ? asMvpGraphic(selectedPayload.mvpGraphic) : null),
    [selected, selectedPayload],
  );
  const selectedCompetitionId =
    typeof selectedPayload.competitionId === 'number' ? selectedPayload.competitionId : null;
  const selectedIsBlastFinalsDaily = Boolean(
    selected?.eventKey.startsWith('auto-news:blast-finals-daily:'),
  );
  const selectedMvpLogo =
    selectedMvpGraphic?.tournamentLogo ||
    (typeof selectedPayload.competitionLogo === 'string'
      ? selectedPayload.competitionLogo
      : selectedIsBlastFinalsDaily
        ? selected?.image
        : null);
  const selectedHidesArticleImage =
    selectedPayload.hideArticleImage === true || selectedIsBlastFinalsDaily;
  const selectedHasTopPlayerRanking =
    Array.isArray(selectedPayload.ranking) && selectedPayload.ranking.length > 0;
  const selectedHasCenteredArticleContent = selectedPayload.centeredArticleContent === true;
  const selectedWelcomeBody = React.useMemo(
    () => (selectedWelcomeGraphic && selected ? splitOpeningBlock(selected.body) : null),
    [selected?.body, selectedWelcomeGraphic],
  );
  const selectedCenteredBody = React.useMemo(
    () => (selectedHasCenteredArticleContent && selected ? splitOpeningBlock(selected.body) : null),
    [selected?.body, selectedHasCenteredArticleContent],
  );

  useChangeEffect(() => {
    setPage(1);
  }, [filter, relatedPlayer?.id]);

  React.useEffect(() => {
    // while the stories are still loading there is only "one page"
    if (!items.length) return;
    setPage((current) => Math.min(Math.max(1, current), totalPages));
  }, [items.length, totalPages]);

  // show the page holding the selected story, once per selection
  const pagedSelectionRef = React.useRef(isRestored ? selectedId : null);
  React.useEffect(() => {
    if (!selectedId || pagedSelectionRef.current === selectedId) {
      return;
    }

    const selectedIndex = filteredItems.findIndex((item) => item.id === selectedId);
    if (selectedIndex < 0) {
      return;
    }

    pagedSelectionRef.current = selectedId;
    setPage(Math.floor(selectedIndex / NEWS_ITEMS_PER_PAGE) + 1);
  }, [filteredItems, selectedId]);

  React.useEffect(() => {
    if (!selected || selected.read) {
      return;
    }

    api.news
      .updateMany({
        where: { id: selected.id },
        data: { read: true },
      })
      .then(setItems);
  }, [selected?.id]);

  return (
    <div id="news" className="dashboard">
      <main>
        <section className="flex min-h-0 flex-col overflow-hidden">
          <header className="bg-base-100 shrink-0 p-3">
            <nav className="mode-tabs w-full" aria-label="News category">
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  aria-label={item.label}
                  title={item.label}
                  className={cx(
                    'min-w-0',
                    item.icon ? 'w-16 shrink-0' : 'flex-1',
                    filter === item.value && 'is-active',
                  )}
                  onClick={() => {
                    if (filter === item.value) {
                      setSelectedId(null);
                      return;
                    }

                    pushView({ 'news.filter': item.value, 'news.selectedId': null });
                  }}
                >
                  {item.icon || item.label}
                </button>
              ))}
            </nav>
            {relatedPlayer && (
              <p className="text-base-content/60 mt-2 text-center text-xs">
                Showing stories related to{' '}
                <span className="text-base-content font-semibold">
                  {relatedPlayer.name || `Player #${relatedPlayer.id}`}
                </span>
              </p>
            )}
          </header>
          <div className="border-base-content/10 mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
            <div className="divide-base-content/10 grid min-h-0 flex-1 grid-rows-7 divide-y overflow-hidden">
              {!filteredItems.length && (
                <article className="center row-span-full h-full gap-3 px-6 text-center">
                  <FaNewspaper className="text-muted size-20" />
                  <p className="text-muted">
                    {relatedPlayer
                      ? `No ${filter === 'ALL' ? 'top stories' : filter.toLowerCase()} related to ${relatedPlayer.name || `Player #${relatedPlayer.id}`}.`
                      : 'No news yet'}
                  </p>
                </article>
              )}
              {visibleItems.map((item) => (
                <NewsSidebarArticle
                  key={`${item.id}__news_item`}
                  fmtDate={fmtDate}
                  item={item}
                  onSelect={() => setSelectedId(item.id)}
                  selected={selected?.id === item.id}
                />
              ))}
            </div>
            <footer className="border-base-content/10 flex shrink-0 items-center justify-between border-t px-3 py-2">
              <Pagination
                numPage={page}
                totalPages={totalPages}
                onChange={setPage}
                onClick={setPage}
              />
              <span className="font-mono text-xs">{filteredItems.length} Stories</span>
            </footer>
          </div>
        </section>
        <section className="bg-base-100 overflow-y-auto p-6">
          {!selected && (
            <article className="center h-full gap-3">
              <FaNewspaper className="text-muted size-24" />
              <p className="text-muted">Select a story.</p>
            </article>
          )}
          {selected && (
            <article className="border-base-content/10 bg-base-200/80 mx-auto max-w-5xl border shadow-lg">
              <header className="border-base-content/10 relative border-b px-7 py-6">
                <div
                  className={cx(
                    'grid items-center gap-6',
                    selectedMvpLogo && selectedCompetitionId
                      ? 'grid-cols-[9rem_minmax(0,1fr)]'
                      : 'grid-cols-1',
                  )}
                >
                  {selectedMvpLogo && selectedCompetitionId && (
                    <CompetitionHoverCard competitionId={selectedCompetitionId}>
                      <Link
                        to={`/competitions?competitionId=${selectedCompetitionId}`}
                        className="flex w-full items-center justify-center"
                      >
                        <img
                          src={selectedMvpLogo}
                          alt=""
                          className="max-h-24 max-w-full object-contain"
                        />
                      </Link>
                    </CompetitionHoverCard>
                  )}
                  <div className="min-w-0">
                    <div className="text-base-content/60 mb-3 flex flex-wrap items-center gap-2 text-xs font-bold uppercase">
                      {selected.type === 'SHORT' ? <FaBolt /> : <FaNewspaper />}
                      <Flag code={getFlagCode(selected)} className="opacity-100" />
                      <span>{getTopicLabel(selected)}</span>
                      <span className="flex items-center gap-1">
                        <FaClock />
                        {fmtDate(toDate(selected.publishedAt))}
                      </span>
                    </div>
                    <h1 className="mb-2 text-3xl leading-tight font-black">
                      {selectedPayload.linkHeadlineToCompetition === true &&
                      selectedCompetitionId ? (
                        <CompetitionHoverCard competitionId={selectedCompetitionId}>
                          <Link
                            to={`/competitions?competitionId=${selectedCompetitionId}`}
                            className="link-hover"
                          >
                            {selected.headline}
                          </Link>
                        </CompetitionHoverCard>
                      ) : (
                        selected.headline
                      )}
                    </h1>
                    <p className="max-w-4xl text-base opacity-70">
                      {Util.stripMarkdownLinks(getNewsSummary(selected))}
                    </p>
                  </div>
                </div>
              </header>
              {selectedWelcomeGraphic ? (
                <div className="px-7 py-6">
                  <div className="mx-auto max-w-3xl">
                    {selectedWelcomeBody?.openingBlock && (
                      <div className="mb-6">
                        <NewsBody
                          body={selectedWelcomeBody.openingBlock}
                          headline={selected.headline}
                          item={selected}
                        />
                      </div>
                    )}
                    <WelcomeGraphicImage graphic={selectedWelcomeGraphic} />
                    {selectedWelcomeBody?.remainingBody && (
                      <NewsBody
                        body={selectedWelcomeBody.remainingBody}
                        headline={selected.headline}
                        item={selected}
                      />
                    )}
                    <RetirementCareerHistory item={selected} />
                    <MatchPanel item={selected} />
                  </div>
                </div>
              ) : selectedHasCenteredArticleContent ? (
                <div className="px-7 py-6">
                  <div className="mx-auto max-w-3xl">
                    {selectedCenteredBody?.openingBlock && (
                      <div className="mb-6">
                        <NewsBody
                          body={selectedCenteredBody.openingBlock}
                          headline={selected.headline}
                          item={selected}
                        />
                      </div>
                    )}
                    {!selectedHidesArticleImage && (
                      <figure className="border-base-content/10 bg-base-100 mb-6 overflow-hidden border">
                        <img
                          src={selected.image || undefined}
                          alt=""
                          className="block h-auto w-full"
                        />
                      </figure>
                    )}
                    {selectedCenteredBody?.remainingBody && (
                      <NewsBody
                        body={selectedCenteredBody.remainingBody}
                        headline={selected.headline}
                        item={selected}
                      />
                    )}
                    <RetirementCareerHistory item={selected} />
                    <MatchPanel item={selected} />
                  </div>
                </div>
              ) : (
                <div
                  className={cx(
                    'grid gap-6 px-7 py-6',
                    selectedHidesArticleImage || selectedHasTopPlayerRanking
                      ? 'grid-cols-1'
                      : 'grid-cols-[9rem_1fr]',
                  )}
                >
                  {!selectedHidesArticleImage && !selectedHasTopPlayerRanking && (
                    <aside className="pt-1">
                      {selectedMvpGraphic ? (
                        <MvpArticleImage graphic={selectedMvpGraphic} image={selected.image} />
                      ) : selectedPayload.linkImageToCompetition === true &&
                        selectedCompetitionId ? (
                        <CompetitionHoverCard competitionId={selectedCompetitionId}>
                          <Link to={`/competitions?competitionId=${selectedCompetitionId}`}>
                            <ArticlePlayerImageFrame src={selected.image} />
                          </Link>
                        </CompetitionHoverCard>
                      ) : (
                        <ArticlePlayerImageFrame src={selected.image} />
                      )}
                    </aside>
                  )}
                  <section className="min-w-0">
                    <div className="mx-auto max-w-3xl">
                      <NewsBody body={selected.body} headline={selected.headline} item={selected} />
                      <RetirementCareerHistory item={selected} />
                    </div>
                    <MatchPanel item={selected} />
                  </section>
                </div>
              )}
              <section className="px-7 pb-6">
                <div className="mx-auto max-w-3xl">
                  <RelatedLinks item={selected} />
                </div>
              </section>
            </article>
          )}
        </section>
      </main>
    </div>
  );
}

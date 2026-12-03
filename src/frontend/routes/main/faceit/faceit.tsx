import React, { useEffect, useRef, useState } from 'react';
import { MainTabEntryContext } from '@liga/frontend/hooks/main-tab-refresh';
import { createPortal } from 'react-dom';
import MatchRoom from './matchroom';
import { AppStateContext } from '@liga/frontend/redux';
import {
  faceitRoomSet,
  faceitRoomClear,
  faceitQueueSet,
  faceitQueueClear,
  faceitQueueResolving,
} from '@liga/frontend/redux/actions';
import { shuffle } from 'lodash';
import { levelFromElo } from '@liga/backend/lib/levels';

import Scoreboard from './scoreboard';

import faceitLogo from '../../../assets/faceit/faceit.png';
import level1 from '../../../assets/faceit/1.png';
import level2 from '../../../assets/faceit/2.png';
import level3 from '../../../assets/faceit/3.png';
import level4 from '../../../assets/faceit/4.png';
import level5 from '../../../assets/faceit/5.png';
import level6 from '../../../assets/faceit/6.png';
import level7 from '../../../assets/faceit/7.png';
import level8 from '../../../assets/faceit/8.png';
import level9 from '../../../assets/faceit/9.png';
import level10 from '../../../assets/faceit/10.png';
import unrankedIcon from '../../../assets/faceit/unranked.png';
import killsIcon from '../../../assets/faceit/kills.png';
import deathsIcon from '../../../assets/faceit/deaths.png';
import headshotIcon from '../../../assets/faceit/headshot.png';
import { Image } from '@liga/frontend/components';
import { Constants, Util } from '@liga/shared';
import { useAudio } from '@liga/frontend/hooks';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FaArrowRight,
  FaChartLine,
  FaChevronDown,
  FaFileContract,
  FaUserFriends,
  FaUserPlus,
  FaUsers,
} from 'react-icons/fa';

export const LEVEL_IMAGES = [
  null,
  level1,
  level2,
  level3,
  level4,
  level5,
  level6,
  level7,
  level8,
  level9,
  level10,
];

export const RANK_IMAGES = [null as string | null];

const rankImagesContext = (require as any).context(
  '../../../assets/faceit',
  false,
  /^\.\/rank\d+\.png$/,
);

for (const key of rankImagesContext.keys()) {
  const match = key.match(/rank(\d+)\.png$/);
  if (!match) continue;
  const rank = Number(match[1]);
  if (!Number.isFinite(rank) || rank < 1) continue;
  const loadedBadge = rankImagesContext(key);
  RANK_IMAGES[rank] = typeof loadedBadge === 'string' ? loadedBadge : loadedBadge?.default || null;
}

export const getFaceitRankBadge = (rank: number): string | null => {
  const normalizedRank = Math.min(100, Math.max(1, Math.floor(rank)));
  return RANK_IMAGES[normalizedRank] || null;
};

// ---------------------------------------------------------------------------
// TYPES
// ---------------------------------------------------------------------------

type RecentMatch = {
  id: number;
  map: string;
  yourTeamWon: boolean;
  eloDelta?: number | null;
  scoreA: number | null;
  scoreB: number | null;
  date?: string | Date | null;
};

type MatchPlayer = {
  id: number;
  name: string;
  elo: number;
  level?: number;
  countryId: number;
  teamId?: number | null;
  teamCountryId?: number | null;
  userControlled?: boolean;
  queueId?: string;
  queueType?: 'COUNTRY' | 'TEAM' | 'BOTH';
  role?: 'RIFLER' | 'AWPER' | 'IGL' | string;
};

type MatchRoomData = {
  matchId: string;
  fakeRoomId?: string;
  teamA: MatchPlayer[];
  teamB: MatchPlayer[];
  expectedWinA: number;
  expectedWinB: number;
  eloGain: number;
  eloLoss: number;
  selectedMap?: string;
  persistedMatchId?: number;
};

export type LeaderboardPlayer = {
  rank: number;
  playerId: number;
  nickname: string;
  countryCode?: string | null;
  faceitElo: number;
  faceitLevel: number;
};

type DailyState = {
  playedToday: number;
  maxToday: number;
  hasPendingUserMatchday: boolean;
  hasLiveUserMatchday: boolean;
  date: string;
};

type LastSuggestionMatchPerformance = {
  matchId: string;
  playerId: number;
  kdRatio: number;
  isTopFragger: boolean;
};

type MatchPlayerStat = {
  id: number;
  kills: number;
  deaths: number;
  kdRatio: number;
};

const LEVEL_RANGES: Record<number, [number, number]> = {
  1: [100, 800],
  2: [801, 950],
  3: [951, 1100],
  4: [1101, 1250],
  5: [1251, 1400],
  6: [1401, 1550],
  7: [1551, 1700],
  8: [1701, 1850],
  9: [1851, 2000],
  10: [2001, 10000],
};

const FACEIT_MIN_LOADING_MS = 1000;
const FACEIT_LOADING_EXIT_MS = 520;

const isAwperRole = (role?: string | null) => {
  if (!role) return false;
  const normalized = String(role).toUpperCase();
  return normalized === 'AWPER' || normalized === 'SNIPER';
};

const formatRecentMatchDate = (value?: string | Date | null) => {
  if (!value) return null;

  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;

  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: '2-digit',
  }).format(parsed);
};

const getMatchRoomClientId = (room?: MatchRoomData | null) =>
  room?.fakeRoomId ?? room?.matchId ?? null;

// ---------------------------------------------------------------------------
// MAIN COMPONENT
// ---------------------------------------------------------------------------

export default function Faceit(): JSX.Element {
  const entryKey = React.useContext(MainTabEntryContext);
  const { state, dispatch } = React.useContext(AppStateContext);
  const location = useLocation();
  const routeState = (location.state || {}) as {
    skipFaceitLoadingAnimation?: boolean;
    openIncomingFriendRequest?: boolean;
  };
  const skipLoadingAnimation = routeState.skipFaceitLoadingAnimation === true;

  const activeMatch = state.faceitMatchRoom;
  const matchCompleted = state.faceitMatchCompleted;

  const [showMatchRoom, setShowMatchRoom] = useState(false);
  const [daily, setDaily] = useState<DailyState | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [currentSaveId, setCurrentSaveId] = useState<number | null>(() => {
    try {
      const cached = Number(localStorage.getItem('liga-active-save-id') || 0);
      return Number.isFinite(cached) && cached > 0 ? cached : null;
    } catch {
      return null;
    }
  });
  const [saveIdResolved, setSaveIdResolved] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [welcomeSaveId, setWelcomeSaveId] = useState<number | null>(null);

  // PROFILE + STATS
  const [elo, setElo] = useState(0);
  const [level, setLevel] = useState(0);
  const [placementMatchesPlayed, setPlacementMatchesPlayed] = useState(0);
  const [recent, setRecent] = useState<RecentMatch[]>([]);
  const [lifetime, setLifetime] = useState<any | null>(null);
  const [last20, setLast20] = useState<any | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardPlayer[]>([]);

  const [loading, setLoading] = useState(!skipLoadingAnimation);
  const [loadingPhase, setLoadingPhase] = useState<'enter' | 'exit'>('enter');

  // QUEUE
  const [queueTimer, setQueueTimer] = useState(0);
  const faceitQueue = state.faceitQueue;
  const queueing = faceitQueue.status === 'QUEUEING' || faceitQueue.status === 'RESOLVING';
  const queueStartedAt = faceitQueue.startedAt;
  const queueTargetSec = faceitQueue.targetSec;
  const queueIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const finishingRef = useRef(false);
  const canQueue = React.useMemo(() => {
    if (activeMatch) return false;
    if (queueing) return false;
    if (daily?.hasLiveUserMatchday) return false;
    if (!daily) return true;
    return daily.playedToday < daily.maxToday;
  }, [activeMatch, queueing, daily]);

  const queueBlockMessage = React.useMemo(() => {
    if (!daily) return null;
    if (daily.hasLiveUserMatchday) {
      return 'League match is live. Finish your match before queueing FACEIT.';
    }

    if (daily.playedToday < daily.maxToday) return null;

    if (daily.hasPendingUserMatchday) {
      return 'Matchday scheduled today. FACEIT is limited to 2 matches to avoid skipping it.';
    }
    return 'Daily FACEIT limit reached.';
  }, [daily]);

  // SCOREBOARD OVERLAY
  const [viewMatchId, setViewMatchId] = useState<number | null>(null);
  const [scoreboardData, setScoreboardData] = useState<any | null>(null);
  const [loadingScoreboard, setLoadingScoreboard] = useState(false);

  // -------------------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------------------

  const refreshProfile = async () => {
    const [profileData, last20Stats] = await Promise.all([
      api.faceit.profile(),
      api.faceit.last20Stats?.(),
    ]);

    const enrichedRecent: RecentMatch[] = [];

    // Fetch scoreboard info for each recent match
    for (const rm of profileData.recent || []) {
      const md = await api.faceit.getMatchData(rm.id);

      let scoreA: number | null = null;
      let scoreB: number | null = null;
      if (md?.match?.competitors) {
        const comp = md.match.competitors as { teamId: number; score: number }[];
        scoreA = comp.find((c) => c.teamId === 1)?.score ?? null;
        scoreB = comp.find((c) => c.teamId === 2)?.score ?? null;
      }
      enrichedRecent.push({
        ...rm,
        scoreA,
        scoreB,
      });
    }

    setElo(profileData.faceitElo);
    setLevel(profileData.faceitLevel);
    setPlacementMatchesPlayed(profileData.placementMatchesPlayed ?? 3);
    const sortedRecent = [...enrichedRecent].sort((a, b) => {
      const aTime = a.date ? new Date(a.date).getTime() : 0;
      const bTime = b.date ? new Date(b.date).getTime() : 0;

      // Primary: newest match date first. Secondary fallback: higher id first.
      if (bTime !== aTime) return bTime - aTime;
      return b.id - a.id;
    });

    setRecent(sortedRecent);
    setLifetime(profileData.lifetime || null);
    setLeaderboard(profileData.leaderboard || []);
    if (last20Stats) setLast20(last20Stats);
    setDaily(profileData.daily ?? null);
    setQueueError(null);
    setProfileReady(true);
  };

  // Auto-remove match room ONLY if already closed
  useEffect(() => {
    if (state.faceitMatchCompleted && !showMatchRoom) {
      dispatch(faceitRoomClear());
    }
  }, [state.faceitMatchCompleted, showMatchRoom, dispatch]);

  // Refresh profile once we leave the match room
  useEffect(() => {
    if (state.faceitMatchCompleted && !showMatchRoom) {
      refreshProfile();
    }
  }, [state.faceitMatchCompleted, showMatchRoom]);

  // COUNTRY MAP
  const COUNTRY_BY_ID = React.useMemo(() => {
    const map = new Map<number, string>();
    for (const continent of state.continents as any[]) {
      for (const country of continent.countries as any[]) {
        map.set(country.id, country.code.toLowerCase());
      }
    }
    return map;
  }, [state.continents]);

  const settingsAll = React.useMemo(() => {
    if (!state.profile) return Constants.Settings;
    return Util.loadSettings(state.profile.settings);
  }, [state.profile]);

  const gameSlug = settingsAll.general.game;
  const playMatchFoundTune = useAudio(settingsAll.general.faceitMatchFoundTune);

  const leaderboardRegionTitle = React.useMemo(() => {
    const userCountryId = state.profile?.player?.countryId;
    if (!userCountryId) return 'REGIONAL RANKINGS';

    const continent = (state.continents as any[]).find((entry: any) =>
      (entry.countries || []).some((country: any) => country.id === userCountryId),
    );

    const code = String(continent?.code || '').toUpperCase();
    if (code === 'EU') return 'EU RANKINGS';
    if (code === 'AS') return 'ASIA RANKINGS';
    if (code === 'OC') return 'OCE RANKINGS';
    if (code === 'NA' || code === 'SA') return 'AMERICAS RANKINGS';

    return 'REGIONAL RANKINGS';
  }, [state.profile, state.continents]);

  useEffect(() => {
    let cancelled = false;
    const startedAt = Date.now();
    setLoading(!skipLoadingAnimation);
    setLoadingPhase('enter');

    (async () => {
      try {
        const pending = await api.faceit.pendingMatchRoom();
        if (!cancelled && pending?.room) {
          dispatch(faceitRoomSet(pending.room, pending.matchId));
          setShowMatchRoom(true);
        }
        await refreshProfile();
      } finally {
        await Util.sleep(Math.max(0, FACEIT_MIN_LOADING_MS - (Date.now() - startedAt)));

        if (!cancelled) {
          setLoadingPhase('exit');
          await Util.sleep(FACEIT_LOADING_EXIT_MS);
        }

        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dispatch, entryKey, skipLoadingAnimation]);

  useEffect(() => {
    let cancelled = false;
    setSaveIdResolved(false);
    api.database
      .current()
      .then((id) => {
        if (cancelled) return;
        const normalizedId = Number(id);
        const normalized = Number.isFinite(normalizedId) && normalizedId > 0 ? normalizedId : null;
        setCurrentSaveId(normalized);
        if (normalized) {
          localStorage.setItem('liga-active-save-id', String(normalized));
        }
        setSaveIdResolved(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Do not hydrate save-scoped state against an unverified cached ID.
        setCurrentSaveId(null);
        setSaveIdResolved(true);
      });

    return () => {
      cancelled = true;
    };
  }, [state.profile?.name, state.profile?.updatedAt]);

  useEffect(() => {
    if (!saveIdResolved || !profileReady || loading || !currentSaveId) return;
    if (level !== 0 || placementMatchesPlayed !== 0 || activeMatch) return;

    const welcomeKey = `faceit-save-${currentSaveId}:welcome-seen`;
    try {
      if (localStorage.getItem(welcomeKey)) return;
    } catch {
      // Still show the guide when storage is unavailable.
    }
    setWelcomeSaveId(currentSaveId);
  }, [
    saveIdResolved,
    profileReady,
    loading,
    currentSaveId,
    level,
    placementMatchesPlayed,
    activeMatch,
  ]);

  const dismissWelcome = () => {
    if (welcomeSaveId) {
      try {
        localStorage.setItem(`faceit-save-${welcomeSaveId}:welcome-seen`, '1');
      } catch {
        // Dismiss for this visit even if storage is unavailable.
      }
    }
    setWelcomeSaveId(null);
  };

  useEffect(() => {
    if (!viewMatchId) return;
    setLoadingScoreboard(true);

    api.faceit
      .getMatchData(viewMatchId)
      .then((res) => setScoreboardData(res))
      .finally(() => setLoadingScoreboard(false));
  }, [viewMatchId]);

  useEffect(() => {
    if (activeMatch) {
      clearQueueInterval();
      setQueueTimer(0);
      return;
    }
    if (faceitQueue.status !== 'QUEUEING' || !queueStartedAt || !queueTargetSec) {
      clearQueueInterval();
      if (!queueing) setQueueTimer(0);
      return;
    }
    const tick = () => {
      const elapsed = Math.floor((Date.now() - queueStartedAt) / 1000);
      setQueueTimer(elapsed);

      if (elapsed >= queueTargetSec) {
        clearQueueInterval();
        finishQueue();
      }
    };
    tick();
    clearQueueInterval();
    queueIntervalRef.current = setInterval(tick, 250);

    return () => clearQueueInterval();
  }, [faceitQueue.status, queueStartedAt, queueTargetSec, activeMatch]);

  // ---------------------------------------------------------------------------
  // QUEUE SYSTEM
  // ---------------------------------------------------------------------------

  function randIntInclusive(min: number, max: number) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function clearQueueInterval() {
    if (queueIntervalRef.current) {
      clearInterval(queueIntervalRef.current);
      queueIntervalRef.current = null;
    }
  }

  const startQueue = () => {
    if (!canQueue) return;

    const startedAt = Date.now();
    const targetSec = randIntInclusive(8, 12);
    dispatch(faceitQueueSet(startedAt, targetSec));
  };

  const cancelQueue = () => {
    clearQueueInterval();
    finishingRef.current = false;

    dispatch(faceitQueueClear());
    setQueueTimer(0);
  };

  const finishQueue = async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    dispatch(faceitQueueResolving());

    try {
      let res;
      const hydrateStoredPartyMembers = async (storedPartyRaw: string | null) => {
        if (!storedPartyRaw) return [] as MatchPlayer[];

        let parsedParty: any[] = [];
        try {
          const parsed = JSON.parse(storedPartyRaw);
          parsedParty = Array.isArray(parsed) ? parsed : [];
        } catch {
          parsedParty = [];
        }

        if (!parsedParty.length) return [] as MatchPlayer[];

        const partyIds = parsedParty
          .map((member: any) => Number(member?.id))
          .filter((id: number) => Number.isFinite(id) && id > 0);

        if (!partyIds.length) {
          return parsedParty.filter((member: any) => member && member.name) as MatchPlayer[];
        }

        try {
          const freshPlayers = await api.players.all({
            where: { id: { in: partyIds } },
            include: { team: true },
          } as any);

          const freshById = new Map<number, any>();
          for (const player of freshPlayers || []) {
            freshById.set(player.id, player);
          }

          return parsedParty
            .filter((member: any) => member && member.name)
            .map((member: any) => {
              const fresh = freshById.get(Number(member?.id));
              if (!fresh) return member as MatchPlayer;

              const memberElo = Number.isFinite(Number(fresh.elo)) ? Number(fresh.elo) : member.elo;
              return {
                ...member,
                elo: memberElo,
                level: levelFromElo(memberElo),
                role: fresh.role ?? member.role,
                countryId: fresh.countryId ?? member.countryId,
                teamId: fresh.teamId ?? member.teamId,
                teamCountryId: fresh.team?.countryId ?? member.teamCountryId,
              } as MatchPlayer;
            });
        } catch {
          return parsedParty.filter((member: any) => member && member.name) as MatchPlayer[];
        }
      };

      try {
        const cachedSaveId = Number(localStorage.getItem('liga-active-save-id') || 0);
        const resolvedSaveId =
          currentSaveId ??
          (Number.isFinite(cachedSaveId) && cachedSaveId > 0 ? cachedSaveId : null);
        const saveScopedKey = resolvedSaveId ? `faceit-save-${resolvedSaveId}:party-members` : null;

        const storedParty =
          (saveScopedKey ? localStorage.getItem(saveScopedKey) : null) ||
          localStorage.getItem('faceit-party-members');
        const hydratedParty = await hydrateStoredPartyMembers(storedParty);
        if (hydratedParty.length > 0) {
          const serializedParty = JSON.stringify(hydratedParty);
          if (saveScopedKey) {
            localStorage.setItem(saveScopedKey, serializedParty);
          }
          localStorage.setItem('faceit-party-members', serializedParty);
        }

        const profileQueueElo = Number(state.profile?.faceitElo);
        const baseQueueElo =
          Number.isFinite(elo) && elo > 0
            ? elo
            : Number.isFinite(profileQueueElo) && profileQueueElo > 0
              ? profileQueueElo
              : null;

        let queueElo = baseQueueElo;
        let maxPartyEloDelta = 0;
        if (hydratedParty.length > 0) {
          const partyElos = hydratedParty
            .map((member: any) => Number(member?.elo))
            .filter((memberElo: number) => Number.isFinite(memberElo) && memberElo > 0);

          if (partyElos.length > 0 && baseQueueElo) {
            const totalElo =
              baseQueueElo +
              partyElos.reduce((sum: number, memberElo: number) => sum + memberElo, 0);
            queueElo = Math.round(totalElo / (partyElos.length + 1));
            const highestPartyElo = Math.max(...partyElos);
            maxPartyEloDelta = Math.max(0, Math.round(highestPartyElo - baseQueueElo));
          }
        }

        res = await api.faceit.queue({
          queueElo: queueElo ?? undefined,
          maxPartyEloDelta,
        });
      } catch (e: any) {
        const msg = String(e?.message ?? e);
        if (msg.includes('FACEIT_BLOCKED_LIVE_MATCHDAY_USER')) {
          setQueueError('League match is live. Finish your match before queueing FACEIT.');
        } else if (msg.includes('FACEIT_BLOCKED_ACTIVE_MATCH')) {
          setQueueError('Finish your active FACEIT match before queueing again.');
        } else if (msg.includes('FACEIT_BLOCKED_MATCHDAY_USER_TODAY')) {
          setQueueError('Matchday scheduled today. You can only play 2 FACEIT matches to warm up.');
        } else if (msg.includes('FACEIT_BLOCKED_DAILY_LIMIT')) {
          setQueueError('Daily FACEIT limit reached.');
        } else if (msg.includes('FACEIT_NOT_ENOUGH_SIMILAR_SKILL_PLAYERS')) {
          setQueueError('Not enough similarly skilled players in your region right now.');
        } else {
          setQueueError('Unable to queue FACEIT match.');
        }
        refreshProfile();
        return;
      }
      const applyPartyToTeams = async (room: any) => {
        try {
          const cachedSaveId = Number(localStorage.getItem('liga-active-save-id') || 0);
          const resolvedSaveId =
            currentSaveId ??
            (Number.isFinite(cachedSaveId) && cachedSaveId > 0 ? cachedSaveId : null);
          const saveScopedKey = resolvedSaveId
            ? `faceit-save-${resolvedSaveId}:party-members`
            : null;

          const storedParty =
            (saveScopedKey ? localStorage.getItem(saveScopedKey) : null) ||
            localStorage.getItem('faceit-party-members');
          const parsed = await hydrateStoredPartyMembers(storedParty);
          if (!Array.isArray(parsed) || parsed.length === 0) return room;

          const userId = state.profile?.playerId ?? state.profile?.player?.id;

          const userOnTeamAById = userId
            ? room.teamA.findIndex((player: MatchPlayer) => player.id === userId)
            : -1;
          const userOnTeamBById = userId
            ? room.teamB.findIndex((player: MatchPlayer) => player.id === userId)
            : -1;

          const userOnTeamAByFlag = room.teamA.findIndex(
            (player: MatchPlayer) => player.userControlled,
          );
          const userOnTeamBByFlag = room.teamB.findIndex(
            (player: MatchPlayer) => player.userControlled,
          );

          const isUserTeamA = userOnTeamAById !== -1 || userOnTeamAByFlag !== -1;
          const isUserTeamB = userOnTeamBById !== -1 || userOnTeamBByFlag !== -1;

          if (!isUserTeamA && !isUserTeamB) return room;

          const teamKey = isUserTeamA ? 'teamA' : 'teamB';
          const enemyKey = isUserTeamA ? 'teamB' : 'teamA';

          const userTeam = [...room[teamKey]] as MatchPlayer[];
          const enemyTeam = [...room[enemyKey]] as MatchPlayer[];

          const userIdx = userTeam.findIndex(
            (player: MatchPlayer) => player.id === userId || player.userControlled,
          );
          if (userIdx === -1) return room;

          const normalizedParty = parsed
            .filter((member: any) => member && member.name)
            .slice(0, 4)
            .map((member: any) => {
              const existing = [...userTeam, ...enemyTeam].find(
                (player) =>
                  player.id === member.id ||
                  player.name.toLowerCase() === String(member.name).toLowerCase(),
              );
              return {
                ...member,
                ...(existing ?? {}),
              } as MatchPlayer;
            });

          if (!normalizedParty.length) return room;

          const partyIdSet = new Set(normalizedParty.map((member) => member.id));
          const partyNameSet = new Set(normalizedParty.map((member) => member.name.toLowerCase()));

          const playerInParty = (player: MatchPlayer) =>
            partyIdSet.has(player.id) || partyNameSet.has(player.name.toLowerCase());

          const basePool = [...userTeam, ...enemyTeam].filter(
            (player) => !(player.id === userId || player.userControlled) && !playerInParty(player),
          );

          const partyQueueId = `PARTY-${userTeam[userIdx].id}-${normalizedParty
            .map((member) => member.id)
            .join('-')}`;

          const lockedUser = {
            ...userTeam[userIdx],
            queueId: partyQueueId,
            queueType: 'TEAM' as const,
          };

          const maxPartyInUserTeam = Math.min(normalizedParty.length, userTeam.length - 1);
          const selectedParty = normalizedParty.slice(0, maxPartyInUserTeam).map((member) => ({
            ...member,
            queueId: partyQueueId,
            queueType: 'TEAM' as const,
          }));

          const takeFromPool = (preferAwper: boolean): MatchPlayer | null => {
            const preferredIndex = basePool.findIndex(
              (candidate) => isAwperRole(candidate.role) === preferAwper,
            );
            if (preferredIndex !== -1) {
              const [picked] = basePool.splice(preferredIndex, 1);
              return picked ?? null;
            }

            const fallback = basePool.shift();
            return fallback ?? null;
          };

          const countAwpers = (team: MatchPlayer[]) =>
            team.filter((player) => isAwperRole(player.role)).length;

          const rebuiltUserTeam: MatchPlayer[] = [lockedUser, ...selectedParty];
          while (rebuiltUserTeam.length < userTeam.length && basePool.length > 0) {
            const userNeedsAwper = countAwpers(rebuiltUserTeam) === 0;
            const next = takeFromPool(userNeedsAwper);
            if (next) rebuiltUserTeam.push(next);
          }

          const rebuiltEnemyTeam: MatchPlayer[] = [];
          while (rebuiltEnemyTeam.length < enemyTeam.length && basePool.length > 0) {
            const enemyNeedsAwper = countAwpers(rebuiltEnemyTeam) === 0;
            const next = takeFromPool(enemyNeedsAwper);
            if (next) rebuiltEnemyTeam.push(next);
          }

          if (
            rebuiltUserTeam.length !== userTeam.length ||
            rebuiltEnemyTeam.length !== enemyTeam.length
          ) {
            return room;
          }

          if (countAwpers(rebuiltUserTeam) !== 1 || countAwpers(rebuiltEnemyTeam) !== 1) {
            return room;
          }

          return { ...room, [teamKey]: rebuiltUserTeam, [enemyKey]: rebuiltEnemyTeam };
        } catch {
          return room;
        }
      };

      const queuedRoom = res.matchId ? res.room : (res.room ?? res);
      const partyAdjusted = res.matchId
        ? queuedRoom
        : await applyPartyToTeams({
            ...queuedRoom,
            teamA: shuffle(queuedRoom.teamA),
            teamB: shuffle(queuedRoom.teamB),
          });
      const persisted = res.matchId
        ? { room: partyAdjusted, matchId: res.matchId }
        : await api.faceit.persistMatchRoom(partyAdjusted);
      dispatch(faceitRoomSet(persisted.room, persisted.matchId));
      setShowMatchRoom(true);
      playMatchFoundTune();
    } finally {
      clearQueueInterval();
      dispatch(faceitQueueClear());
      setQueueTimer(0);
      finishingRef.current = false;
    }
  };

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------

  const loadingOverlay = (
    <div
      className={`faceit-page-loading pointer-events-none absolute inset-0 z-40 min-h-0 w-full overflow-hidden bg-[#0b0b0b] ${
        loadingPhase === 'exit' ? 'faceit-page-loading--exit' : ''
      }`}
    >
      <div className="faceit-page-loading__glow" />
      <div className="faceit-page-loading__sweep" />
      <img src={faceitLogo} className="faceit-page-loading__logo" />
    </div>
  );

  if (loading && loadingPhase === 'enter') {
    return (
      <div className="faceit-route relative h-full min-h-0 w-full overflow-hidden bg-[#0b0b0b]">
        {loadingOverlay}
      </div>
    );
  }

  const [low, high] = LEVEL_RANGES[level] ?? [0, 100];
  const pct = level === 0 ? 0 : level === 10 ? 100 : ((elo - low) / (high - low)) * 100;

  const currentMatch = showMatchRoom && activeMatch ? activeMatch : null;

  return (
    <div
      className={`faceit-route relative flex h-full w-full flex-col overflow-hidden bg-[#0b0b0b] text-white ${
        loading ? 'faceit-page-content--entering' : ''
      }`}
    >
      {welcomeSaveId === currentSaveId && !loading && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="faceit-welcome-title"
            className="faceit-welcome-panel max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-[#ffffff20] bg-[#0f0f0f] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.7)]"
          >
            <div className="mb-5 flex items-center gap-4">
              <img src={unrankedIcon} className="h-12 w-12 object-contain" alt="Unranked badge" />
              <div>
                <div className="text-xs font-bold tracking-[0.18em] text-[#ff7300] uppercase">
                  Your FACEIT journey
                </div>
                <h2 id="faceit-welcome-title" className="text-2xl font-bold">
                  Welcome to FACEIT
                </h2>
              </div>
            </div>

            <div
              className="mb-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)_auto_minmax(0,1fr)] items-start gap-2 rounded-lg border border-[#ffffff20] bg-[#151515] px-4 py-4"
              aria-label="Unranked, three placement matches, then your FACEIT level"
            >
              <div className="grid grid-rows-[40px_16px] justify-items-center gap-2">
                <div className="flex h-10 items-center justify-center">
                  <img src={unrankedIcon} className="h-10 w-10 object-contain" alt="" />
                </div>
                <span className="text-[10px] leading-4 font-bold tracking-wide text-neutral-400 uppercase">
                  Unranked
                </span>
              </div>
              <FaArrowRight className="mt-3 text-[#ff7300]" aria-hidden="true" />
              <div className="grid grid-rows-[40px_16px] justify-items-center gap-2">
                <div className="flex h-10 items-center justify-center gap-1.5">
                  {[1, 2, 3].map((matchNumber) => (
                    <span
                      key={matchNumber}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ff7300]/60 bg-[#ff7300]/10 text-xs font-bold text-[#ff7300]"
                    >
                      {matchNumber}
                    </span>
                  ))}
                </div>
                <span className="text-[10px] leading-4 font-bold tracking-wide text-neutral-400 uppercase">
                  Placements
                </span>
              </div>
              <FaArrowRight className="mt-3 text-[#ff7300]" aria-hidden="true" />
              <div className="grid grid-rows-[40px_16px] justify-items-center gap-2">
                <div className="flex h-10 items-center justify-center -space-x-2">
                  {[level3, level7, level10].map((badge, index) => (
                    <img
                      key={badge}
                      src={badge}
                      className="h-8 w-8 object-contain"
                      alt=""
                      style={{ zIndex: 3 - index }}
                    />
                  ))}
                </div>
                <span className="text-[10px] leading-4 font-bold tracking-wide text-neutral-400 uppercase">
                  Ranked
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-4 rounded-lg border border-[#ffffff15] bg-[#151515] p-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#ffffff08]">
                  <img src={unrankedIcon} className="h-9 w-9 object-contain" alt="" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Start unranked</div>
                  <p className="text-sm leading-5 text-neutral-400">
                    Your FACEIT ELO and level stay hidden during placements.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 rounded-lg border border-[#ffffff15] bg-[#151515] p-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#ff7300]/10 text-xl text-[#ff7300]">
                  <FaChartLine aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Play three placement matches</div>
                  <p className="text-sm leading-5 text-neutral-400">
                    Your K/D and match results shape your placement. After match three, your
                    starting ELO and FACEIT level appear.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 rounded-lg border border-[#ffffff15] bg-[#151515] p-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#ff7300]/10 text-xl text-[#ff7300]">
                  <FaFileContract aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Get noticed by teams</div>
                  <p className="text-sm leading-5 text-neutral-400">
                    Keep playing FACEIT matches so teams can notice your performances and send
                    offers.
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              autoFocus
              data-interaction-sound="confirm"
              className="mt-6 w-full rounded-md bg-orange-600 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-orange-700"
              onClick={dismissWelcome}
            >
              Got it
            </button>
          </div>
        </div>
      )}
      {/* SCOREBOARD OVERLAY */}
      {viewMatchId && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-8">
          <div className="h-full w-full overflow-y-auto rounded-lg border border-[#ffffff20] bg-[#0f0f0f] p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">Match #{viewMatchId}</h2>

              <button
                data-interaction-sound="back"
                className="rounded bg-neutral-700 px-3 py-1 hover:bg-neutral-600"
                onClick={() => setViewMatchId(null)}
              >
                Close
              </button>
            </div>

            {loadingScoreboard ? (
              <div>Loading scoreboard…</div>
            ) : scoreboardData ? (
              <Scoreboard matchId={viewMatchId} />
            ) : (
              <div>Match not found.</div>
            )}
          </div>
        </div>
      )}

      {/* MAIN */}
      {currentMatch ? (
        <MatchRoom
          room={currentMatch}
          countryMap={COUNTRY_BY_ID}
          onClose={() => setShowMatchRoom(false)}
          onEloUpdate={refreshProfile}
          elo={elo}
          level={level}
          pct={pct}
          low={low}
          high={high}
          placementMatchesPlayed={placementMatchesPlayed}
        />
      ) : (
        <>
          <FaceitHeader
            elo={elo}
            level={level}
            pct={pct}
            low={low}
            high={high}
            placementMatchesPlayed={placementMatchesPlayed}
            activeMatch={activeMatch}
            currentPlayerId={state.profile?.playerId ?? state.profile?.player?.id ?? null}
            profileTeammates={(state.profile?.team?.players ?? []).map((player: any) => ({
              id: player.id,
              name: player.name,
              countryId: player.countryId ?? player.country?.id ?? 0,
              elo: player.elo ?? 1000,
              level: player.level,
              role: player.role,
              teamId: player.teamId ?? state.profile?.teamId ?? null,
              teamCountryId: player.team?.countryId ?? state.profile?.team?.countryId ?? null,
            }))}
            currentPlayerRole={state.profile?.player?.role ?? null}
            currentSaveId={saveIdResolved ? currentSaveId : null}
            currentTeamId={state.profile?.teamId ?? null}
            currentPlayerCountryId={state.profile?.player?.countryId ?? null}
            currentTeamCountryId={state.profile?.team?.countryId ?? null}
            countryFederationById={Object.fromEntries(
              (state.continents as any[]).flatMap((continent: any) =>
                (continent.countries ?? []).map((country: any) => [
                  country.id,
                  continent.federationId,
                ]),
              ),
            )}
            currentDate={state.profile?.date ?? new Date()}
            openIncomingFriendRequest={routeState.openIncomingFriendRequest === true}
          />

          <NormalFaceitBody
            recent={recent}
            lifetime={lifetime}
            last20={last20}
            leaderboard={leaderboard}
            leaderboardRegionTitle={leaderboardRegionTitle}
            onOpenRecent={(id) => setViewMatchId(id)}
            startQueue={startQueue}
            cancelQueue={cancelQueue}
            queueing={queueing}
            queueTimer={queueTimer}
            activeMatch={activeMatch}
            reopenMatchRoom={() => setShowMatchRoom(true)}
            gameSlug={gameSlug}
            daily={daily}
            canQueue={canQueue}
            queueBlockMessage={queueBlockMessage}
            queueError={queueError}
          />
        </>
      )}
      {loading && loadingPhase === 'exit' && loadingOverlay}
    </div>
  );
}

// ---------------------------------------------------------------------------
// HEADER BAR
// ---------------------------------------------------------------------------

interface FaceitHeaderProps {
  elo: number;
  level: number;
  pct: number;
  low: number;
  high: number;
  placementMatchesPlayed?: number;
  activeMatch: MatchRoomData | null;
  currentPlayerId: number | null;
  profileTeammates: MatchPlayer[];
  currentPlayerRole: string | null;
  currentSaveId: number | null;
  currentTeamId: number | null;
  currentPlayerCountryId: number | null;
  currentTeamCountryId: number | null;
  countryFederationById: Record<number, number>;
  currentDate: Date | string | number | null;
  openIncomingFriendRequest?: boolean;
}

export function FaceitHeader({
  elo,
  level,
  pct,
  low,
  high,
  placementMatchesPlayed = 3,
  activeMatch,
  currentPlayerId,
  profileTeammates,
  currentPlayerRole,
  currentSaveId,
  currentTeamId,
  currentPlayerCountryId,
  currentTeamCountryId,
  countryFederationById,
  currentDate,
  openIncomingFriendRequest = false,
}: FaceitHeaderProps) {
  const displayPct = level === 10 ? 100 : pct;
  const [friendsDropdownOpen, setFriendsDropdownOpen] = useState(false);
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const [friends, setFriends] = useState<MatchPlayer[]>([]);
  const [pendingRequests, setPendingRequests] = useState<number[]>([]);
  const [incomingFriendRequest, setIncomingFriendRequest] = useState<MatchPlayer | null>(null);
  const [friendsTab, setFriendsTab] = useState<'suggestions'>('suggestions');
  const friendsButtonRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const [friendsHydrated, setFriendsHydrated] = useState(false);
  const openedIncomingRequestRef = useRef(false);
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 320,
  });
  const partyButtonRef = useRef<HTMLButtonElement | null>(null);
  const partyDropdownRef = useRef<HTMLDivElement | null>(null);
  const [partyPos, setPartyPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 340,
  });
  const [partyMembers, setPartyMembers] = useState<MatchPlayer[]>([]);
  const [partyHydrated, setPartyHydrated] = useState(false);
  const [dailyFriendStatus, setDailyFriendStatus] = useState<
    Record<number, { online: boolean; accepts: boolean }>
  >({});
  const [partyLeaveCountdown, setPartyLeaveCountdown] = useState<Record<number, number>>({});
  const [declinedSuggestionIds, setDeclinedSuggestionIds] = useState<number[]>([]);
  const previousActiveMatchIdRef = useRef<string | null>(null);
  const previousDayKeyRef = useRef<string | null>(null);
  const [lastPugTeammates, setLastPugTeammates] = useState<MatchPlayer[]>([]);
  const [latestTrackedPugId, setLatestTrackedPugId] = useState<string | null>(null);
  const [lastSuggestionMatchPerformance, setLastSuggestionMatchPerformance] =
    useState<LastSuggestionMatchPerformance | null>(null);
  const [dbPlayerSnapshotById, setDbPlayerSnapshotById] = useState<Map<number, MatchPlayer>>(
    new Map(),
  );
  const safeCurrentDate = React.useMemo(() => {
    const parsed = currentDate ? new Date(currentDate) : new Date();
    if (Number.isNaN(parsed.getTime())) {
      return new Date();
    }
    return parsed;
  }, [currentDate]);
  const dayKey = safeCurrentDate.toISOString().slice(0, 10);
  const partyLocked = !!activeMatch;
  const storagePrefix = React.useMemo(
    () => `faceit-save-${currentSaveId ?? 'default'}`,
    [currentSaveId],
  );
  const storageKey = React.useCallback(
    (suffix: string) => `${storagePrefix}:${suffix}`,
    [storagePrefix],
  );

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey('opening-friend-request'));
      const parsed = stored ? JSON.parse(stored) : null;
      const resolvedId = localStorage.getItem(storageKey('opening-friend-request-resolved'));
      if (parsed && resolvedId === String(parsed.id)) {
        localStorage.removeItem(storageKey('opening-friend-request'));
        setIncomingFriendRequest(null);
      } else {
        setIncomingFriendRequest(parsed);
      }
    } catch {
      setIncomingFriendRequest(null);
    }
  }, [storageKey]);

  useEffect(() => {
    let cancelled = false;
    setFriends([]);
    setFriendsHydrated(false);
    if (!currentSaveId) return () => undefined;

    const legacyKey = storageKey('friends');
    (async () => {
      try {
        let persistedFriends = await api.faceit.friends();

        // One-time migration for saves created before friends were stored in SQLite.
        // The backend only imports into an empty friend table and validates every ID.
        if (persistedFriends.length === 0) {
          let legacyIds: number[] = [];
          try {
            const stored = localStorage.getItem(legacyKey);
            const parsed = stored ? JSON.parse(stored) : [];
            if (Array.isArray(parsed)) {
              legacyIds = parsed.map((friend) => Number(friend?.id));
            }
          } catch {
            legacyIds = [];
          }

          if (legacyIds.length > 0) {
            persistedFriends = await api.faceit.importFriends(legacyIds);
          }
        }

        if (!cancelled) setFriends(persistedFriends);
        localStorage.removeItem(legacyKey);
      } catch (error) {
        console.error('Could not load FACEIT friends from this save.', error);
        if (!cancelled) setFriends([]);
      } finally {
        if (!cancelled) setFriendsHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentSaveId, storageKey]);

  useEffect(() => {
    try {
      const storedParty = localStorage.getItem(storageKey('party-members'));
      if (storedParty) {
        const parsed = JSON.parse(storedParty);
        if (Array.isArray(parsed)) {
          setPartyMembers(parsed);
        }
      }

      const storedCountdown = localStorage.getItem(storageKey('party-leave-countdown'));
      if (storedCountdown) {
        const parsedCountdown = JSON.parse(storedCountdown);
        if (parsedCountdown && typeof parsedCountdown === 'object') {
          setPartyLeaveCountdown(parsedCountdown);
        }
      }

      const storedPartyDayKey = localStorage.getItem(storageKey('party-day-key'));
      if (storedPartyDayKey && storedPartyDayKey !== dayKey) {
        setPartyMembers([]);
        setPartyLeaveCountdown({});
      }
    } catch {
      setPartyMembers([]);
      setPartyLeaveCountdown({});
    } finally {
      setPartyHydrated(true);
    }
  }, [dayKey, storageKey]);

  useEffect(() => {
    if (!partyHydrated) return;
    localStorage.setItem(storageKey('party-members'), JSON.stringify(partyMembers));
  }, [partyMembers, partyHydrated, storageKey]);

  useEffect(() => {
    if (!partyHydrated) return;
    localStorage.setItem(storageKey('party-leave-countdown'), JSON.stringify(partyLeaveCountdown));
  }, [partyLeaveCountdown, partyHydrated, storageKey]);

  useEffect(() => {
    try {
      const storedDeclined = localStorage.getItem(storageKey('declined-suggestions'));
      if (!storedDeclined) return;
      const parsed = JSON.parse(storedDeclined);
      if (Array.isArray(parsed)) {
        setDeclinedSuggestionIds(parsed);
      }
    } catch {
      setDeclinedSuggestionIds([]);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey('last-pug-teammates'));
      if (!stored) return;
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        setLastPugTeammates(parsed);
      }
    } catch {
      setLastPugTeammates([]);
    }

    try {
      const storedPugId = localStorage.getItem(storageKey('last-pug-id'));
      setLatestTrackedPugId(storedPugId || null);
    } catch {
      setLatestTrackedPugId(null);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!activeMatch || !currentPlayerId) return;

    const inTeamA = activeMatch.teamA.some((player) => player.id === currentPlayerId);
    const inTeamB = activeMatch.teamB.some((player) => player.id === currentPlayerId);
    if (!inTeamA && !inTeamB) return;

    const activeMatchId = getMatchRoomClientId(activeMatch);
    if (!activeMatchId || latestTrackedPugId === activeMatchId) return;

    const yourTeam = inTeamA ? activeMatch.teamA : activeMatch.teamB;
    const teammates = yourTeam.filter((player) => player.id !== currentPlayerId);

    setLastPugTeammates(teammates);
    setLatestTrackedPugId(activeMatchId);
    setDeclinedSuggestionIds([]);
    localStorage.setItem(storageKey('last-pug-teammates'), JSON.stringify(teammates));
    localStorage.setItem(storageKey('last-pug-id'), activeMatchId);
  }, [activeMatch, currentPlayerId, latestTrackedPugId, storageKey]);

  useEffect(() => {
    const statusKey = storageKey(`friends-status-${dayKey}`);
    let existing: Record<number, { online: boolean; accepts: boolean }> = {};

    try {
      const storedStatus = localStorage.getItem(statusKey);
      if (storedStatus) {
        existing = JSON.parse(storedStatus) || {};
      }
    } catch {
      existing = {};
    }

    const merged = { ...existing };
    for (const friend of friends) {
      if (!merged[friend.id]) {
        merged[friend.id] = {
          online: Math.random() >= 0.5,
          accepts: Math.random() >= 0.35,
        };
      }
    }

    try {
      const guaranteed = JSON.parse(
        localStorage.getItem(storageKey('opening-friend-guarantee')) || 'null',
      ) as { playerId?: number; dayKey?: string } | null;
      if (guaranteed?.dayKey === dayKey && Number.isInteger(guaranteed.playerId)) {
        merged[guaranteed.playerId!] = { online: true, accepts: true };
      }
    } catch {
      // Ignore malformed local state; regular daily friend behavior still applies.
    }

    setDailyFriendStatus(merged);
    localStorage.setItem(statusKey, JSON.stringify(merged));
  }, [dayKey, friends, storageKey]);

  useEffect(() => {
    if (!partyLocked) return;
    setPartyDropdownOpen(false);
    setFriendsDropdownOpen(false);
  }, [partyLocked]);

  useEffect(() => {
    if (
      !openIncomingFriendRequest ||
      !friendsHydrated ||
      !incomingFriendRequest ||
      partyLocked ||
      openedIncomingRequestRef.current
    ) {
      return;
    }

    openedIncomingRequestRef.current = true;
    setPartyDropdownOpen(false);
    setFriendsDropdownOpen(true);
  }, [openIncomingFriendRequest, friendsHydrated, incomingFriendRequest, partyLocked]);

  useEffect(() => {
    if (!friendsHydrated) return;
    localStorage.setItem(storageKey(`friends-status-${dayKey}`), JSON.stringify(dailyFriendStatus));
  }, [dayKey, dailyFriendStatus, friendsHydrated, storageKey]);

  useEffect(() => {
    localStorage.setItem(storageKey('declined-suggestions'), JSON.stringify(declinedSuggestionIds));
  }, [declinedSuggestionIds, storageKey]);

  useEffect(() => {
    if (!friendsDropdownOpen && !partyDropdownOpen) return;

    const syncDropdownPosition = () => {
      if (friendsDropdownOpen && friendsButtonRef.current) {
        const rect = friendsButtonRef.current.getBoundingClientRect();
        setDropdownPos({
          top: rect.bottom + 8,
          left: rect.right - 320,
          width: 320,
        });
      }

      if (partyDropdownOpen && partyButtonRef.current) {
        const rect = partyButtonRef.current.getBoundingClientRect();
        setPartyPos({
          top: rect.bottom + 8,
          left: rect.left,
          width: 340,
        });
      }
    };

    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as Node;

      const clickedFriendsButton = friendsButtonRef.current?.contains(target);
      const clickedFriendsDropdown = dropdownRef.current?.contains(target);
      if (!clickedFriendsButton && !clickedFriendsDropdown) {
        setFriendsDropdownOpen(false);
      }

      const clickedPartyButton = partyButtonRef.current?.contains(target);
      const clickedPartyDropdown = partyDropdownRef.current?.contains(target);
      if (!clickedPartyButton && !clickedPartyDropdown) {
        setPartyDropdownOpen(false);
      }
    };

    syncDropdownPosition();
    window.addEventListener('resize', syncDropdownPosition);
    window.addEventListener('scroll', syncDropdownPosition, true);
    document.addEventListener('mousedown', onDocumentClick);

    return () => {
      window.removeEventListener('resize', syncDropdownPosition);
      window.removeEventListener('scroll', syncDropdownPosition, true);
      document.removeEventListener('mousedown', onDocumentClick);
    };
  }, [friendsDropdownOpen, partyDropdownOpen]);

  const randomLeaveAfterMatches = () => 1 + Math.floor(Math.random() * 3);

  useEffect(() => {
    if (!partyHydrated) return;

    const previousDayKey = previousDayKeyRef.current;
    if (previousDayKey && previousDayKey !== dayKey) {
      setPartyMembers([]);
      setPartyLeaveCountdown({});
      setPartyDropdownOpen(false);
    }

    previousDayKeyRef.current = dayKey;
    localStorage.setItem(storageKey('party-day-key'), dayKey);
  }, [dayKey, partyHydrated, storageKey]);

  useEffect(() => {
    if (!partyHydrated) return;

    setPartyLeaveCountdown((prev) => {
      const next = { ...prev };
      let changed = false;

      for (const member of partyMembers) {
        if (!next[member.id]) {
          next[member.id] = randomLeaveAfterMatches();
          changed = true;
        }
      }

      for (const memberId of Object.keys(next)) {
        if (!partyMembers.some((member) => member.id === Number(memberId))) {
          delete next[Number(memberId)];
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, [partyMembers, partyHydrated]);

  useEffect(() => {
    const previousActiveMatchId = previousActiveMatchIdRef.current;
    const currentActiveMatchId = getMatchRoomClientId(activeMatch);

    if (previousActiveMatchId && !currentActiveMatchId && partyMembers.length > 0) {
      const leavingIds: number[] = [];
      const nextCountdown = { ...partyLeaveCountdown };

      for (const member of partyMembers) {
        const remaining = (nextCountdown[member.id] ?? randomLeaveAfterMatches()) - 1;
        if (remaining <= 0) {
          leavingIds.push(member.id);
          delete nextCountdown[member.id];
        } else {
          nextCountdown[member.id] = remaining;
        }
      }

      if (leavingIds.length > 0) {
        setPartyMembers((prev) => prev.filter((member) => !leavingIds.includes(member.id)));
        setDailyFriendStatus((prev) => {
          const next = { ...prev };
          for (const id of leavingIds) {
            next[id] = { online: false, accepts: false };
          }
          return next;
        });

        for (const id of leavingIds) {
          const member = partyMembers.find((player) => player.id === id);
          if (member) {
            toast(`${member.name} left your party and went offline for today.`);
          }
        }
      }

      setPartyLeaveCountdown(nextCountdown);
    }

    previousActiveMatchIdRef.current = currentActiveMatchId;
  }, [activeMatch, partyMembers, partyLeaveCountdown]);

  const resolvePlayerLevel = (player: Pick<MatchPlayer, 'level' | 'elo'>) => {
    if (player.level >= 1 && player.level <= 10) return player.level;

    const eloValue = Number(player.elo || 0);
    const derived = Object.entries(LEVEL_RANGES).find(([, [lowRange, highRange]]) => {
      return eloValue >= lowRange && eloValue <= highRange;
    });

    if (derived) return Number(derived[0]);
    return eloValue > LEVEL_RANGES[10][0] ? 10 : 1;
  };

  const computeLastSuggestionMatchPerformance = React.useCallback(
    async (matchId: string, playerId: number) => {
      const matchData = await api.faceit.getMatchData(matchId);
      if (!matchData?.match) return null;

      const players = Array.isArray(matchData.players) ? matchData.players : [];
      const events = Array.isArray(matchData.events) ? matchData.events : [];
      const match = matchData.match;

      let teammateIds = new Set<number>();
      let opponentIds = new Set<number>();

      try {
        if (match.faceitTeammates) {
          teammateIds = new Set(
            (JSON.parse(match.faceitTeammates) as Array<{ id: number }>).map((p) => p.id),
          );
        }
        if (match.faceitOpponents) {
          opponentIds = new Set(
            (JSON.parse(match.faceitOpponents) as Array<{ id: number }>).map((p) => p.id),
          );
        }
      } catch {
        teammateIds = new Set<number>();
        opponentIds = new Set<number>();
      }

      const stats: MatchPlayerStat[] = players.map((player: { id: number }) => {
        const kills = events.filter(
          (event: any) => event.type === 'playerkilled' && event.attackerId === player.id,
        ).length;
        const deaths = events.filter(
          (event: any) => event.type === 'playerkilled' && event.victimId === player.id,
        ).length;
        const kdRatio = deaths > 0 ? kills / deaths : kills;
        return { id: player.id, kills, deaths, kdRatio };
      });

      const userStat = stats.find((entry: MatchPlayerStat) => entry.id === playerId);
      if (!userStat) return null;

      let userTeamStats = teammateIds.has(playerId)
        ? stats.filter((entry: MatchPlayerStat) => teammateIds.has(entry.id))
        : opponentIds.has(playerId)
          ? stats.filter((entry: MatchPlayerStat) => opponentIds.has(entry.id))
          : [];

      if (!userTeamStats.length) {
        const midpoint = Math.ceil(stats.length / 2);
        const firstHalf = stats.slice(0, midpoint);
        const secondHalf = stats.slice(midpoint);
        userTeamStats = firstHalf.some((entry: MatchPlayerStat) => entry.id === playerId)
          ? firstHalf
          : secondHalf;
      }

      const topFragger = [...userTeamStats].sort((a, b) => {
        if (b.kills !== a.kills) return b.kills - a.kills;
        return b.kdRatio - a.kdRatio;
      })[0];

      return {
        matchId,
        playerId,
        kdRatio: userStat.kdRatio,
        isTopFragger: topFragger?.id === playerId,
      } satisfies LastSuggestionMatchPerformance;
    },
    [],
  );

  useEffect(() => {
    if (activeMatch || !latestTrackedPugId || !currentPlayerId) return;

    let cancelled = false;

    computeLastSuggestionMatchPerformance(latestTrackedPugId, currentPlayerId)
      .then((performance) => {
        if (cancelled || !performance) return;
        setLastSuggestionMatchPerformance((prev) => {
          if (
            prev?.matchId === performance.matchId &&
            prev.playerId === performance.playerId &&
            prev.kdRatio === performance.kdRatio &&
            prev.isTopFragger === performance.isTopFragger
          ) {
            return prev;
          }

          return performance;
        });
      })
      .catch(() => {
        if (!cancelled) setLastSuggestionMatchPerformance(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeMatch, latestTrackedPugId, currentPlayerId, computeLastSuggestionMatchPerformance]);

  const userHadGreatLastSuggestionMatch = React.useMemo(() => {
    if (
      !lastSuggestionMatchPerformance ||
      lastSuggestionMatchPerformance.playerId !== currentPlayerId
    ) {
      return false;
    }

    return (
      lastSuggestionMatchPerformance.kdRatio > 2 && lastSuggestionMatchPerformance.isTopFragger
    );
  }, [lastSuggestionMatchPerformance, currentPlayerId]);

  const suggestions = React.useMemo(() => {
    const completedPugTeammates = activeMatch ? [] : lastPugTeammates;
    const combined = [...profileTeammates, ...completedPugTeammates];
    const deduped = combined.filter(
      (teammate, index, arr) =>
        arr.findIndex((candidate) => candidate.id === teammate.id) === index,
    );

    return deduped.filter(
      (teammate) =>
        teammate.id !== currentPlayerId &&
        !friends.some((friend) => friend.id === teammate.id) &&
        !declinedSuggestionIds.includes(teammate.id),
    );
  }, [
    profileTeammates,
    activeMatch,
    lastPugTeammates,
    currentPlayerId,
    friends,
    declinedSuggestionIds,
  ]);

  const snapshotRefreshKey = React.useMemo(() => {
    const ids = new Set<number>();
    for (const player of [...friends, ...partyMembers, ...profileTeammates, ...lastPugTeammates]) {
      if (Number.isFinite(Number(player?.id)) && Number(player.id) > 0) {
        ids.add(Number(player.id));
      }
    }

    return Array.from(ids)
      .sort((a, b) => a - b)
      .join(',');
  }, [friends, partyMembers, profileTeammates, lastPugTeammates]);

  useEffect(() => {
    const ids = snapshotRefreshKey
      .split(',')
      .map((entry) => Number(entry))
      .filter((id) => Number.isFinite(id) && id > 0);

    if (!ids.length) {
      setDbPlayerSnapshotById(new Map());
      return;
    }

    let disposed = false;

    api.players
      .all({
        where: { id: { in: ids } },
        include: { team: true },
      } as any)
      .then((players: any[]) => {
        if (disposed) return;

        const next = new Map<number, MatchPlayer>();
        for (const player of players || []) {
          next.set(player.id, {
            id: player.id,
            name: player.name,
            countryId: player.countryId ?? 0,
            elo: Number(player.elo ?? 1000),
            level: levelFromElo(Number(player.elo ?? 1000)),
            role: player.role,
            teamId: player.teamId ?? null,
            teamCountryId: player.team?.countryId ?? null,
          });
        }

        setDbPlayerSnapshotById(next);
      })
      .catch(() => {
        if (disposed) return;
        setDbPlayerSnapshotById(new Map());
      });

    return () => {
      disposed = true;
    };
  }, [snapshotRefreshKey, activeMatch?.fakeRoomId, activeMatch?.matchId]);

  const knownPlayersById = React.useMemo(() => {
    const all = [
      ...profileTeammates,
      ...lastPugTeammates,
      ...(activeMatch?.teamA ?? []),
      ...(activeMatch?.teamB ?? []),
      ...friends,
      ...partyMembers,
      ...Array.from(dbPlayerSnapshotById.values()),
    ];

    const map = new Map<number, MatchPlayer>();
    for (const player of all) {
      if (!player?.id) continue;
      const existing = map.get(player.id);
      if (!existing) {
        map.set(player.id, player);
        continue;
      }

      map.set(player.id, {
        ...existing,
        ...player,
        teamId: player.teamId ?? existing.teamId,
        teamCountryId: player.teamCountryId ?? existing.teamCountryId,
      });
    }
    return map;
  }, [
    profileTeammates,
    lastPugTeammates,
    activeMatch,
    friends,
    partyMembers,
    dbPlayerSnapshotById,
  ]);

  useEffect(() => {
    setFriends((prev) => {
      let changed = false;
      const next = prev.map((friend) => {
        const enriched = knownPlayersById.get(friend.id);
        if (!enriched) return friend;

        const merged: MatchPlayer = {
          ...friend,
          ...enriched,
          teamId: enriched.teamId ?? friend.teamId,
          teamCountryId: enriched.teamCountryId ?? friend.teamCountryId,
        };

        const same =
          merged.elo === friend.elo &&
          merged.level === friend.level &&
          merged.role === friend.role &&
          merged.countryId === friend.countryId &&
          merged.teamId === friend.teamId &&
          merged.teamCountryId === friend.teamCountryId;

        if (!same) changed = true;
        return same ? friend : merged;
      });

      return changed ? next : prev;
    });
  }, [knownPlayersById]);

  useEffect(() => {
    setPartyMembers((prev) => {
      let changed = false;

      const next = prev.map((member) => {
        const enriched = knownPlayersById.get(member.id);
        if (!enriched) return member;

        const merged: MatchPlayer = {
          ...member,
          ...enriched,
          teamId: enriched.teamId ?? member.teamId,
          teamCountryId: enriched.teamCountryId ?? member.teamCountryId,
        };

        const same =
          merged.elo === member.elo &&
          merged.level === member.level &&
          merged.role === member.role &&
          merged.countryId === member.countryId &&
          merged.teamId === member.teamId &&
          merged.teamCountryId === member.teamCountryId;

        if (!same) changed = true;
        return same ? member : merged;
      });

      return changed ? next : prev;
    });
  }, [knownPlayersById]);

  const resolveFederationId = React.useCallback(
    (player: Pick<MatchPlayer, 'teamId' | 'teamCountryId' | 'countryId'>) => {
      // Team assignment takes precedence over nationality.
      if (player.teamId) {
        if (!player.teamCountryId) return null;
        return countryFederationById[player.teamCountryId] ?? null;
      }

      // For teamless players, FACEIT compatibility follows federation (not country).
      return countryFederationById[player.countryId] ?? null;
    },
    [countryFederationById],
  );

  const userFederationId = React.useMemo(() => {
    const effectiveCountryId = currentTeamCountryId ?? currentPlayerCountryId;
    if (!effectiveCountryId) return null;
    return countryFederationById[effectiveCountryId] ?? null;
  }, [currentTeamCountryId, currentPlayerCountryId, countryFederationById]);

  const userIsAwper = isAwperRole(currentPlayerRole);
  const partyHasAwper = partyMembers.some((member) => isAwperRole(member.role));
  const lobbyHasBotAwper = React.useMemo(() => {
    if (!activeMatch || !currentPlayerId) return false;

    const onTeamA = activeMatch.teamA.some((player) => player.id === currentPlayerId);
    const onTeamB = activeMatch.teamB.some((player) => player.id === currentPlayerId);
    if (!onTeamA && !onTeamB) return false;

    const yourTeam = onTeamA ? activeMatch.teamA : activeMatch.teamB;
    return yourTeam.some((player) => isAwperRole(player.role) && !player.userControlled);
  }, [activeMatch, currentPlayerId]);

  const awperSlotTaken = userIsAwper || partyHasAwper || lobbyHasBotAwper;

  const hydrateFriendRegionInfo = async (friend: MatchPlayer): Promise<MatchPlayer> => {
    try {
      const full = await api.players.find({
        where: { id: friend.id },
        include: {
          team: { include: { country: { include: { continent: true } } } },
          country: { include: { continent: true } },
        },
      } as any);

      if (!full) return friend;

      return {
        ...friend,
        teamId: full.teamId ?? friend.teamId ?? null,
        teamCountryId: full.team?.countryId ?? friend.teamCountryId ?? null,
        countryId: full.countryId ?? friend.countryId,
      };
    } catch {
      return friend;
    }
  };

  const removeFriend = async (friendId: number) => {
    if (partyLocked) return;
    try {
      const persistedFriends = await api.faceit.removeFriend(friendId);
      setFriends(persistedFriends);
      setPartyMembers((prev) => prev.filter((member) => member.id !== friendId));
      setPartyLeaveCountdown((prev) => {
        if (!prev[friendId]) return prev;
        const next = { ...prev };
        delete next[friendId];
        return next;
      });
    } catch {
      toast.error('Could not remove friend.');
    }
  };

  const inviteFriendToParty = async (friend: MatchPlayer) => {
    if (partyLocked) {
      toast.error('Party changes are locked during an active match.');
      return;
    }

    const status = dailyFriendStatus[friend.id];
    const resolvedFriend = await hydrateFriendRegionInfo(friend);

    setFriends((prev) =>
      prev.map((entry) =>
        entry.id === resolvedFriend.id ? { ...entry, ...resolvedFriend } : entry,
      ),
    );

    if (isAwperRole(resolvedFriend.role) && awperSlotTaken) {
      toast.error('AWPer slot is already taken in your party/lobby.');
      return;
    }

    const friendFederationId = resolveFederationId(resolvedFriend);
    if (userFederationId && friendFederationId && friendFederationId !== userFederationId) {
      toast.error("Cannot invite player - player isn't located in your region.");
      return;
    }

    if (!status?.online) {
      toast.error(`${resolvedFriend.name} is offline today.`);
      return;
    }

    if (!status.accepts) {
      toast.error(`${resolvedFriend.name} declined your party invite today.`);
      return;
    }

    setPartyMembers((prev) => {
      if (prev.some((member) => member.id === resolvedFriend.id)) return prev;
      if (prev.length >= 4) {
        toast.error('Party is full (you + 4 friends max).');
        return prev;
      }
      toast.success(`${resolvedFriend.name} joined your party.`);
      setPartyLeaveCountdown((counts) => {
        if (counts[resolvedFriend.id]) return counts;
        return { ...counts, [resolvedFriend.id]: randomLeaveAfterMatches() };
      });
      return [...prev, resolvedFriend];
    });
  };

  const removeFromParty = (friendId: number) => {
    if (partyLocked) return;
    setPartyMembers((prev) => prev.filter((member) => member.id !== friendId));
    setPartyLeaveCountdown((prev) => {
      if (!prev[friendId]) return prev;
      const next = { ...prev };
      delete next[friendId];
      return next;
    });
  };

  const acceptIncomingFriendRequest = async () => {
    if (!incomingFriendRequest || friends.length >= 30 || partyLocked) return;

    const acceptedFriend = incomingFriendRequest;

    try {
      setFriends(await api.faceit.addFriend(acceptedFriend.id));
    } catch {
      toast.error('Could not save friend request.');
      return;
    }
    const guaranteedStatus = { online: true, accepts: true };
    setDailyFriendStatus((current) => ({
      ...current,
      [acceptedFriend.id]: guaranteedStatus,
    }));
    localStorage.setItem(
      storageKey('opening-friend-guarantee'),
      JSON.stringify({ playerId: acceptedFriend.id, dayKey }),
    );
    localStorage.setItem(
      storageKey(`friends-status-${dayKey}`),
      JSON.stringify({ ...dailyFriendStatus, [acceptedFriend.id]: guaranteedStatus }),
    );
    localStorage.setItem(storageKey('opening-friend-request-resolved'), String(acceptedFriend.id));
    localStorage.removeItem(storageKey('opening-friend-request'));
    toast.success(`${acceptedFriend.name} is now your friend!`);
    setIncomingFriendRequest(null);
  };

  const sendFriendRequest = (teammate: MatchPlayer) => {
    if (partyLocked) return;
    if (pendingRequests.includes(teammate.id)) return;
    if (friends.length >= 30) {
      toast.error('Friend list is full (30 max).');
      return;
    }

    setPendingRequests((prev) => [...prev, teammate.id]);
    toast(`Sent friend request to ${teammate.name}`);

    window.setTimeout(
      async () => {
        setPendingRequests((prev) => prev.filter((id) => id !== teammate.id));

        const isCurrentLeagueTeammate = Boolean(currentTeamId && teammate.teamId === currentTeamId);
        const teammateIsFromLastPlayedMatch = lastPugTeammates.some(
          (player) => player.id === teammate.id,
        );
        const shouldBoostAcceptance =
          teammateIsFromLastPlayedMatch && userHadGreatLastSuggestionMatch;
        const declineThreshold = shouldBoostAcceptance ? 0.25 : 0.6;
        const declined = isCurrentLeagueTeammate ? false : Math.random() < declineThreshold;
        if (declined) {
          toast.error(`${teammate.name} declined your friend request.`);
          setDeclinedSuggestionIds((prev) =>
            prev.includes(teammate.id) ? prev : [...prev, teammate.id],
          );
          return;
        }

        if (friends.some((friend) => friend.id === teammate.id) || friends.length >= 30) return;
        try {
          setFriends(await api.faceit.addFriend(teammate.id));
          toast.success(`${teammate.name} accepted your request!`);
        } catch {
          toast.error(`Could not add ${teammate.name} as a friend.`);
        }
      },
      1500 + Math.round(Math.random() * 1500),
    );
  };

  return (
    <div className="flex w-full items-center justify-between border-b border-[#ff7300]/60 bg-[#0f0f0f] py-4 shadow-lg">
      <img src={faceitLogo} className="ml-4 h-10 select-none" />

      <div className="relative isolate mr-6 flex items-center gap-3 rounded-md border border-[#ffffff15] bg-[#0b0b0b]/70 px-4 py-2 shadow-lg shadow-black/40 backdrop-blur-sm">
        {partyMembers.length === 0 ? (
          <button
            ref={partyButtonRef}
            type="button"
            onClick={() => {
              setPartyDropdownOpen((open) => !open);
              setFriendsDropdownOpen(false);
            }}
            disabled={partyLocked}
            className="flex h-10 items-center gap-2 rounded border border-[#ffffff25] bg-[#111] px-3 text-sm font-semibold tracking-wide uppercase hover:bg-[#1a1a1a] disabled:opacity-40"
          >
            <FaUsers className="text-[#d4d4d4]" />
            Create Party
          </button>
        ) : (
          <button
            ref={partyButtonRef}
            type="button"
            onClick={() => {
              setPartyDropdownOpen((open) => !open);
              setFriendsDropdownOpen(false);
            }}
            disabled={partyLocked}
            className="flex h-10 items-center gap-1 rounded border border-[#ffffff25] bg-[#111] px-2 hover:bg-[#1a1a1a] disabled:opacity-40"
            title="Open party"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded border border-[#ffffff20] bg-[#1a1a1a] text-xs font-bold text-[#ff7300]">
              P
            </div>
            {[0, 1, 2, 3].map((slot) => {
              const member = partyMembers[slot];
              return (
                <React.Fragment key={`party-slot-bar-${slot}`}>
                  <div className="flex h-6 w-6 items-center justify-center rounded border border-[#ffffff15] bg-[#101010] text-xs text-neutral-500">
                    {member ? member.name.slice(0, 1).toUpperCase() : '+'}
                  </div>
                </React.Fragment>
              );
            })}
          </button>
        )}

        <div className="relative">
          <button
            ref={friendsButtonRef}
            type="button"
            onClick={() => {
              if (partyLocked) return;
              setFriendsDropdownOpen((open) => !open);
              setPartyDropdownOpen(false);
            }}
            disabled={partyLocked}
            className={`flex h-10 items-center gap-2 rounded border bg-[#111] px-3 text-sm font-semibold tracking-wide uppercase hover:bg-[#1a1a1a] disabled:opacity-40 ${
              incomingFriendRequest
                ? 'faceit-friends-request-pulse border-[#ff7300]'
                : 'border-[#ffffff25]'
            }`}
          >
            <FaUserFriends className="text-[#d4d4d4]" />
            Friends
            <span className="text-[#7cd75c]">{friends.length}</span>
            {incomingFriendRequest && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ff7300] px-1 text-[9px] font-bold text-white">
                1
              </span>
            )}
            <FaChevronDown className="text-xs opacity-70" />
          </button>
        </div>

        {friendsDropdownOpen &&
          createPortal(
            <div
              ref={dropdownRef}
              style={{ top: dropdownPos.top, left: dropdownPos.left, width: dropdownPos.width }}
              className="fixed z-[9999] rounded-md border border-[#ffffff30] bg-[#090909] p-3 shadow-2xl"
            >
              <div className="mb-2 text-sm font-semibold">Friends</div>

              {incomingFriendRequest && (
                <div className="mb-3 rounded border border-[#ff730080] bg-[#ff730012] p-2">
                  <div className="mb-2 text-[10px] font-bold tracking-wide text-[#ff7300] uppercase">
                    Incoming friend request
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">{incomingFriendRequest.name}</div>
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-neutral-400">
                        <img
                          src={LEVEL_IMAGES[resolvePlayerLevel(incomingFriendRequest)]}
                          className="h-5 w-5"
                          alt={`Level ${resolvePlayerLevel(incomingFriendRequest)}`}
                        />
                        {incomingFriendRequest.elo} ELO
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={acceptIncomingFriendRequest}
                      disabled={friends.length >= 30 || partyLocked}
                      className="rounded bg-[#ff7300] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {friends.length >= 30 ? 'Full' : 'Accept'}
                    </button>
                  </div>
                </div>
              )}

              <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                {friends.length === 0 ? (
                  <div className="text-xs text-neutral-400">No friends yet.</div>
                ) : (
                  friends.map((friend) => (
                    <div
                      key={friend.id}
                      className="flex items-center justify-between rounded border border-[#ffffff15] px-2 py-1 text-sm"
                    >
                      <span>{friend.name}</span>
                      <div className="flex items-center gap-2">
                        <img
                          src={LEVEL_IMAGES[resolvePlayerLevel(friend)]}
                          className="h-5 w-5"
                          alt={`Level ${resolvePlayerLevel(friend)}`}
                        />
                        <button
                          type="button"
                          onClick={() => removeFriend(friend.id)}
                          disabled={partyLocked}
                          className="text-[10px] tracking-wide text-neutral-400 uppercase hover:text-white disabled:opacity-40"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-3 border-t border-[#ffffff10] pt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setFriendsTab('suggestions')}
                    className={`rounded border px-2 py-1 text-xs uppercase ${
                      friendsTab === 'suggestions'
                        ? 'border-[#ff7300] text-[#ff7300]'
                        : 'border-[#ffffff20] text-neutral-400'
                    }`}
                  >
                    Suggestions
                  </button>
                  <span className="text-[10px] text-neutral-500">{friends.length}/30</span>
                </div>

                {friendsTab === 'suggestions' && (
                  <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                    {suggestions.length === 0 ? (
                      <div className="text-xs text-neutral-500">
                        No teammate suggestions right now.
                      </div>
                    ) : (
                      suggestions.map((teammate) => {
                        const requestPending = pendingRequests.includes(teammate.id);
                        const atLimit = friends.length >= 30;
                        return (
                          <div
                            key={teammate.id}
                            className="flex items-center justify-between rounded border border-[#ffffff15] px-2 py-1"
                          >
                            <div>
                              <div className="text-sm">{teammate.name}</div>
                              <div className="mt-1 flex items-center">
                                <img
                                  src={LEVEL_IMAGES[resolvePlayerLevel(teammate)]}
                                  className="h-5 w-5"
                                  alt={`Level ${resolvePlayerLevel(teammate)}`}
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => sendFriendRequest(teammate)}
                              disabled={requestPending || atLimit || partyLocked}
                              className="flex items-center gap-1 rounded border border-[#ffffff20] px-2 py-1 text-xs disabled:opacity-40"
                            >
                              <FaUserPlus />
                              {requestPending ? 'Pending' : atLimit ? 'Full' : 'Add'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>,
            document.body,
          )}

        <img
          src={level === 0 ? unrankedIcon : LEVEL_IMAGES[level]}
          className="h-10 w-10"
          alt={level === 0 ? 'Unranked' : `FACEIT level ${level}`}
        />

        <div className="flex w-56 flex-col">
          <div className="text-xl font-bold">{level === 0 ? 'Unranked' : elo}</div>

          {level === 0 ? (
            <div className="text-xs text-neutral-400">
              Placement matches: {placementMatchesPlayed}/3
            </div>
          ) : (
            <>
              <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-700">
                <div
                  className="h-full bg-[#ff7300]"
                  style={{ width: `${Math.min(100, Math.max(0, displayPct))}%` }}
                />
              </div>

              <div className="mt-1 flex justify-between text-xs opacity-80">
                <span>{low}</span>
                <span className="w-full text-center">
                  {level === 10 ? 'MAX LEVEL' : `-${elo - low}/+${high - elo}`}
                </span>
                <span>{level === 10 ? '∞' : high}</span>
              </div>
            </>
          )}
        </div>

        {partyDropdownOpen &&
          createPortal(
            <div
              ref={partyDropdownRef}
              style={{ top: partyPos.top, left: partyPos.left, width: partyPos.width }}
              className="fixed z-[9999] rounded-md border border-[#ffffff30] bg-[#090909] p-3 shadow-2xl"
            >
              <div className="mb-2 text-sm font-semibold">Party</div>

              <div className="mb-3 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded border border-[#ffffff20] bg-[#1a1a1a] text-[#ff7300]">
                  P
                </div>
                {[0, 1, 2, 3].map((slot) => {
                  const member = partyMembers[slot];
                  return member ? (
                    <button
                      key={member.id}
                      type="button"
                      title={`Remove ${member.name}`}
                      onClick={() => removeFromParty(member.id)}
                      disabled={partyLocked}
                      className="h-8 w-8 rounded border border-[#ffffff20] bg-[#1a1a1a] text-xs disabled:opacity-40"
                    >
                      {member.name.slice(0, 1).toUpperCase()}
                    </button>
                  ) : (
                    <div
                      key={`empty-${slot}`}
                      className="flex h-8 w-8 items-center justify-center rounded border border-[#ffffff15] bg-[#101010] text-neutral-500"
                    >
                      +
                    </div>
                  );
                })}
              </div>

              <div className="mb-2 text-xs text-neutral-400">
                Invite friends ({partyMembers.length}/4)
              </div>
              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                {friends.length === 0 ? (
                  <div className="text-xs text-neutral-500">
                    Add friends first to build a party.
                  </div>
                ) : (
                  friends.map((friend) => {
                    const status = dailyFriendStatus[friend.id];
                    const inParty = partyMembers.some((member) => member.id === friend.id);
                    const partyFull = partyMembers.length >= 4;
                    const awperBlocked = isAwperRole(friend.role) && awperSlotTaken;
                    const canInvite =
                      Boolean(status?.online) && !inParty && !partyFull && !awperBlocked;
                    return (
                      <div
                        key={`party-invite-${friend.id}`}
                        className="flex items-center justify-between rounded border border-[#ffffff15] px-2 py-1"
                      >
                        <div className="flex items-center gap-2">
                          <img
                            src={LEVEL_IMAGES[resolvePlayerLevel(friend)]}
                            className="h-5 w-5"
                            alt={`Level ${resolvePlayerLevel(friend)}`}
                          />
                          <div className="text-sm">{friend.name}</div>
                        </div>

                        <button
                          type="button"
                          onClick={() => inviteFriendToParty(friend)}
                          disabled={!canInvite || partyLocked}
                          className="rounded border border-[#ffffff20] px-2 py-1 text-xs disabled:opacity-40"
                        >
                          {inParty
                            ? 'In party'
                            : awperBlocked
                              ? 'AWPer blocked'
                              : status?.online
                                ? 'Invite'
                                : 'Offline'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// MAIN BODY
// ---------------------------------------------------------------------------

interface NormalFaceitBodyProps {
  recent: RecentMatch[];
  lifetime: any | null;
  last20: any | null;
  leaderboard: LeaderboardPlayer[];
  leaderboardRegionTitle: string;
  onOpenRecent: (id: number) => void;

  startQueue: () => void;
  cancelQueue: () => void;
  queueing: boolean;
  queueTimer: number;

  activeMatch: MatchRoomData | null;
  reopenMatchRoom: () => void;

  gameSlug: string;

  daily: DailyState | null;
  canQueue: boolean;
  queueBlockMessage: string | null;
  queueError: string | null;
}

function NormalFaceitBody({
  recent,
  lifetime,
  last20,
  leaderboard,
  leaderboardRegionTitle,
  onOpenRecent,
  startQueue,
  cancelQueue,
  queueing,
  queueTimer,
  activeMatch,
  reopenMatchRoom,
  gameSlug,
  daily,
  canQueue,
  queueBlockMessage,
  queueError,
}: NormalFaceitBodyProps) {
  const navigate = useNavigate();
  // ALL-TIME
  const kills = lifetime ? lifetime.kills : 0;
  const deaths = lifetime ? lifetime.deaths : 0;
  const hsPercent = lifetime ? Math.round(lifetime.hsPercent) : 0;
  const kdRatio = lifetime ? lifetime.kdRatio.toFixed(2) : '—';
  const winRate = lifetime ? Math.round(lifetime.winRate) : '—';
  const matchesPlayed = lifetime ? lifetime.matchesPlayed : '—';
  const gameEnum = gameSlug as Constants.Game;

  // LAST 20 GAMES
  const lastKills = last20 ? last20.kills : 0;
  const lastDeaths = last20 ? last20.deaths : 0;
  const lastHsPercent = last20 ? Math.round(last20.hsPercent) : 0;
  const lastKdRatio = last20 ? last20.kdRatio.toFixed(2) : '—';
  const lastWinRate = last20 ? Math.round(last20.winRate) : '—';
  const lastAverageKills =
    last20 && last20.matchesPlayed > 0 ? Math.floor(last20.kills / last20.matchesPlayed) : '—';

  return (
    <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-[minmax(0,1fr)] gap-6 p-6">
      {/* ------------------------------------------------------------------- */}
      {/* STATISTICS */}
      {/* ------------------------------------------------------------------- */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[#ffffff15] bg-[#0f0f0f]">
        {/* TOP HEADER — STATISTICS */}
        <div className="flex items-center justify-center border-b border-[#ff7300]/40 bg-[#0c0c0c] py-3">
          <h2 className="text-lg font-bold">STATISTICS</h2>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* ALL TIME CARD */}
          <div className="mx-6 mt-4 mb-2 rounded-lg border border-[#ffffff10] bg-neutral-900/40 p-4 text-center">
            <h1 className="text-lg font-bold tracking-wide">ALL TIME</h1>
          </div>

          {/* GRID ALL-TIME */}
          <div className="grid grid-cols-3 grid-rows-2 gap-4 px-4 pb-4">
            {/* KILLS */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={killsIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{kills}</div>
              <div className="mt-1 text-xs opacity-60">Kills</div>
            </div>

            {/* DEATHS */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={deathsIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{deaths}</div>
              <div className="mt-1 text-xs opacity-60">Deaths</div>
            </div>

            {/* HS% */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={headshotIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{hsPercent}%</div>
              <div className="mt-1 text-xs opacity-60">HS%</div>
            </div>

            {/* K/D */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{kdRatio}</div>
              <div className="mt-1 text-xs opacity-60">K/D</div>
            </div>

            {/* WIN RATE */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{winRate}%</div>
              <div className="mt-1 text-xs opacity-60">Win Rate</div>
            </div>

            {/* MATCHES PLAYED */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{matchesPlayed}</div>
              <div className="mt-1 text-xs opacity-60">Matches</div>
            </div>
          </div>

          {/* LAST 20 GAMES HEADER */}
          <div className="mx-6 mt-2 mb-2 rounded-lg border border-[#ffffff10] bg-neutral-900/40 p-4 text-center">
            <h1 className="text-lg font-bold tracking-wide">LAST 20 GAMES</h1>
          </div>

          {/* GRID LAST 20 */}
          <div className="grid grid-cols-3 grid-rows-2 gap-4 px-4 pb-6">
            {/* KILLS */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={killsIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{lastKills}</div>
              <div className="mt-1 text-xs opacity-60">Kills</div>
            </div>

            {/* DEATHS */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={deathsIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{lastDeaths}</div>
              <div className="mt-1 text-xs opacity-60">Deaths</div>
            </div>

            {/* HS% */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <img src={headshotIcon} className="mb-2 h-10 w-10 opacity-90" />
              <div className="text-lg font-bold">{lastHsPercent}%</div>
              <div className="mt-1 text-xs opacity-60">HS%</div>
            </div>

            {/* K/D */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{lastKdRatio}</div>
              <div className="mt-1 text-xs opacity-60">K/D</div>
            </div>

            {/* WIN RATE */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{lastWinRate}%</div>
              <div className="mt-1 text-xs opacity-60">Win Rate</div>
            </div>

            {/* AVERAGE KILLS */}
            <div className="flex h-28 flex-col items-center justify-center rounded-lg bg-neutral-900/40 p-3">
              <div className="text-xl font-bold">{lastAverageKills}</div>
              <div className="mt-1 text-xs opacity-60">Avg Kills</div>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t border-[#ffffff10] px-4 py-4">
          <button
            onClick={() =>
              navigate('/faceit/detailed-statistics', {
                state: {
                  fromFaceitDetailedStatisticsButton: true,
                },
              })
            }
            className="relative flex w-full items-center justify-center rounded-md border border-[#ffffff20] px-3 py-2 text-sm font-semibold transition hover:border-[#ff7300]/70 hover:bg-neutral-800/70"
          >
            <span className="text-white">DETAILED STATISTICS</span>
            <span className="absolute right-3 text-neutral-300">→</span>
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* MATCHMAKING BUTTON */}
      {/* ------------------------------------------------------------------- */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[#ffffff15] bg-[#0f0f0f]">
        <div className="flex w-full items-center justify-center border-b border-[#ff7300]/40 bg-[#0c0c0c] py-3">
          <h2 className="text-lg font-bold">MATCHMAKING</h2>
        </div>

        <div className="flex flex-col gap-4 p-5">
          <div className="relative flex flex-col items-center pt-6 pb-1">
            {activeMatch ? (
              <button
                onClick={reopenMatchRoom}
                className="w-56 rounded bg-orange-600 py-5 text-center text-xl text-white shadow-lg hover:bg-orange-700"
              >
                GO TO MATCH
              </button>
            ) : (
              <>
                <button
                  disabled={!canQueue && !queueing}
                  onClick={!queueing && canQueue ? startQueue : undefined}
                  className={`w-56 rounded py-5 text-center text-xl text-white shadow-lg transition-all ${queueing ? 'cursor-default bg-orange-600' : ''} ${!queueing && canQueue ? 'bg-orange-600 hover:bg-orange-700' : ''} ${!queueing && !canQueue ? 'cursor-not-allowed bg-neutral-600 opacity-70' : ''} `}
                >
                  {queueing
                    ? `SEARCHING... ${queueTimer}s`
                    : !canQueue
                      ? daily?.hasLiveUserMatchday
                        ? 'MATCH LIVE'
                        : 'LIMIT REACHED'
                      : 'FIND MATCH'}
                </button>
                {queueing && (
                  <button
                    data-interaction-sound="back"
                    onClick={cancelQueue}
                    className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-sm text-white shadow-md hover:bg-red-700"
                  >
                    ×
                  </button>
                )}
                {daily && (
                  <div className="mt-3 text-center text-xs opacity-70">
                    Matches today: {daily.playedToday}/{daily.maxToday}
                  </div>
                )}
                {queueError ? (
                  <div className="mt-2 px-6 text-center text-xs text-red-400">{queueError}</div>
                ) : queueBlockMessage ? (
                  <div className="mt-2 px-6 text-center text-xs text-neutral-300">
                    {queueBlockMessage}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-[#ffffff10] bg-neutral-900/40">
            <div className="border-b border-[#ffffff10] bg-[#0c0c0c]/60 px-4 py-3">
              <h3 className="text-center text-sm font-bold tracking-wide">
                {leaderboardRegionTitle}
              </h3>
            </div>

            <div className="max-h-[460px] overflow-y-auto">
              {leaderboard.length === 0 ? (
                <div className="px-4 py-4 text-sm opacity-60">No leaderboard data available.</div>
              ) : (
                <div className="divide-y divide-[#ffffff10]">
                  {leaderboard.slice(0, 5).map((player) => {
                    const rankBadge = getFaceitRankBadge(player.rank);
                    return (
                      <div
                        key={player.playerId}
                        className="flex items-center justify-between bg-neutral-900/20 px-4 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="w-6 text-xs text-neutral-300">#{player.rank}</span>
                          <img
                            src={LEVEL_IMAGES[player.faceitLevel] || LEVEL_IMAGES[1]}
                            className="h-6 w-6"
                          />
                          {player.countryCode ? (
                            <span className={`fp ${player.countryCode}`} />
                          ) : (
                            <span className="w-4" />
                          )}
                          <span className="truncate text-sm font-semibold">{player.nickname}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          {rankBadge ? (
                            <img src={rankBadge} className="h-11 w-17" />
                          ) : (
                            <div className="w-17" />
                          )}
                          <span className="text-sm font-bold text-white">{player.faceitElo}</span>
                        </div>
                      </div>
                    );
                  })}

                  <div className="bg-neutral-900/20 px-4 py-3">
                    <button
                      onClick={() =>
                        navigate('/faceit/rankings', {
                          state: {
                            fromFaceitRankingsButton: true,
                            leaderboardRegionTitle,
                          },
                        })
                      }
                      className="relative flex w-full items-center justify-center rounded-md border border-[#ffffff20] px-3 py-2 text-sm font-semibold transition hover:border-[#ff7300]/70 hover:bg-neutral-800/70"
                    >
                      <span className="text-white">OPEN FULL RANKINGS</span>
                      <span className="absolute right-3 text-neutral-300">→</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* RECENT MATCHES */}
      {/* ------------------------------------------------------------------- */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[#ffffff15] bg-[#0f0f0f]">
        <div className="flex w-full items-center justify-center border-b border-[#ff7300]/40 bg-[#0c0c0c] py-3">
          <h2 className="text-lg font-bold">RECENT MATCHES</h2>
        </div>

        <div className="min-h-0 flex-1 overflow-y-scroll p-6">
          {recent.length === 0 && <div className="opacity-50">No matches yet.</div>}

          <div className="mt-2 space-y-3">
            {recent.map((m) => {
              const label = Util.convertMapPool(m.map, gameEnum);
              const imgSrc = Util.convertMapPool(m.map, gameEnum, true);
              const formattedMatchDate = formatRecentMatchDate(m.date);

              const eloClass =
                m.eloDelta == null
                  ? 'text-neutral-200'
                  : m.eloDelta > 0
                    ? 'text-green-400'
                    : m.eloDelta < 0
                      ? 'text-red-400'
                      : 'text-neutral-200';

              const resultLabel = m.yourTeamWon === null ? 'N/A' : m.yourTeamWon ? 'WIN' : 'LOSS';

              const resultClass =
                m.yourTeamWon === null
                  ? 'bg-neutral-600/30 text-neutral-200'
                  : m.yourTeamWon
                    ? 'bg-green-500/15 text-green-400'
                    : 'bg-red-500/15 text-red-400';

              return (
                <button key={m.id} onClick={() => onOpenRecent(m.id)} className="w-full text-left">
                  <div className="flex h-20 overflow-hidden rounded-lg border border-[#ffffff15] bg-neutral-900/40 transition hover:border-[#ff7300]/60 hover:bg-neutral-800/60">
                    {/* MAP IMAGE */}
                    <div className="h-full w-28 shrink-0">
                      {imgSrc && <Image src={imgSrc} className="h-full w-full object-cover" />}
                    </div>

                    {/* TEXT CONTENT */}
                    <div className="relative flex flex-1 items-center justify-between gap-3 px-3 py-2">
                      <div className="flex flex-col">
                        <span
                          className={`text-lg font-bold ${m.yourTeamWon === true ? 'text-green-400' : ''} ${m.yourTeamWon === false ? 'text-red-400' : ''} ${m.yourTeamWon === null ? 'text-neutral-200' : ''} `}
                        >
                          {m.scoreA != null && m.scoreB != null
                            ? `${m.scoreA} - ${m.scoreB}`
                            : label || m.map}
                        </span>

                        <span className="text-xs opacity-70">{m.map}</span>

                        {m.eloDelta != null && (
                          <span className={`mt-1 text-xs ${eloClass}`}>
                            ELO: {m.eloDelta > 0 ? '+' : ''}
                            {m.eloDelta}
                          </span>
                        )}
                      </div>

                      {formattedMatchDate && (
                        <span className="absolute top-2 right-3 text-[10px] leading-none text-neutral-500">
                          {formattedMatchDate}
                        </span>
                      )}

                      {/* RESULT PILL */}
                      <div className="flex items-center">
                        <span className={`rounded-full px-3 py-1 text-xs font-bold ${resultClass}`}>
                          {resultLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

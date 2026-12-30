/**
 * Electron API context bridge functions.
 *
 * @note The shared module can't be imported because this module breaks, for some reason.
 * @see https://www.electronjs.org/docs/latest/tutorial/ipc#ipc-channels
 * @module
 */
import * as Constants from '@liga/shared/constants';
import * as Eagers from '@liga/shared/eagers';
import type AppInfo from 'package.json';
import type { Prisma, Profile, Team, Calendar } from '@prisma/client';
import { ipcRenderer } from 'electron';

/** @type {IPCRendererCallback} */
type IPCRendererCallback = (...args: unknown[]) => void;

type DailyState = {
  playedToday: number;
  maxToday: number;
  hasPendingUserMatchday: boolean;
  hasLiveUserMatchday: boolean;
  date: string;
};

type MatchVetoInput = {
  type: string;
  map: string;
  teamId?: number | null;
};
type MatchVetoRecord = MatchVetoInput & { id: number };

type FaceitFriendPlayer = {
  id: number;
  name: string;
  elo: number;
  level: number;
  role: string | null;
  countryId: number;
  teamId: number | null;
  teamCountryId: number | null;
};

/**
 * Exports this module.
 *
 * @exports
 */
export default {
  app: {
    detectGame: (game: Constants.Game) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_DETECT_GAME, game) as Promise<string>,
    detectDedicatedServer: () =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_DETECT_DEDICATED_SERVER) as Promise<string | false>,
    detectSteam: () => ipcRenderer.invoke(Constants.IPCRoute.APP_DETECT_STEAM) as Promise<string>,
    dialog: (parentId: string, options: Electron.OpenDialogOptions) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.APP_DIALOG,
        parentId,
        options,
      ) as Promise<Electron.OpenDialogReturnValue>,
    external: (url: string) => ipcRenderer.invoke(Constants.IPCRoute.APP_EXTERNAL, url),
    locale: () => ipcRenderer.invoke(Constants.IPCRoute.APP_LOCALE) as Promise<LocaleData>,
    messageBox: (parentId: string, options: Electron.MessageBoxOptions) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.APP_MESSAGE_BOX,
        parentId,
        options,
      ) as Promise<Electron.MessageBoxReturnValue>,
    info: () => ipcRenderer.invoke(Constants.IPCRoute.APP_INFO) as Promise<typeof AppInfo>,
    presence: (update: {
      mode: 'career' | 'custom-games' | 'main-menu';
      date?: string | null;
      role?: string | null;
    }) => ipcRenderer.invoke(Constants.IPCRoute.APP_PRESENCE_UPDATE, update) as Promise<void>,
    quit: () => ipcRenderer.invoke(Constants.IPCRoute.APP_QUIT) as Promise<unknown>,
    arenaModeStatus: (settings?: typeof Constants.Settings) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_ARENA_MODE_STATUS, settings) as Promise<{
        installed: boolean;
        equalizerApoConfigPath: string;
        managedConfigFile: string;
        equalizerApoInstalled: boolean;
        valhallaSupermassiveInstalled: boolean;
        detectedVstPluginPath: string;
      }>,
    installArenaMode: (settings: typeof Constants.Settings) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_ARENA_MODE_INSTALL, settings) as Promise<{
        installed: boolean;
        equalizerApoConfigPath: string;
        managedConfigFile: string;
        equalizerApoInstalled: boolean;
        valhallaSupermassiveInstalled: boolean;
        detectedVstPluginPath: string;
      }>,
    uninstallArenaMode: (settings: typeof Constants.Settings) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_ARENA_MODE_UNINSTALL, settings) as Promise<{
        installed: boolean;
        equalizerApoConfigPath: string;
        managedConfigFile: string;
        equalizerApoInstalled: boolean;
        valhallaSupermassiveInstalled: boolean;
        detectedVstPluginPath: string;
      }>,
    status: (settings?: typeof Constants.Settings) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_STATUS, settings),
    upload: (file: string) =>
      ipcRenderer.invoke(Constants.IPCRoute.APP_UPLOAD, file) as Promise<string>,
    whatsNew: () => ipcRenderer.invoke(Constants.IPCRoute.APP_WHATS_NEW) as Promise<void>,
  },
  blazonry: {
    all: () => ipcRenderer.invoke(Constants.IPCRoute.BLAZONRY_ALL),
  },
  bonus: {
    all: () =>
      ipcRenderer.invoke(Constants.IPCRoute.BONUS_ALL) as Promise<
        Array<Prisma.BonusGetPayload<unknown>>
      >,
    buy: (id: number) => ipcRenderer.invoke(Constants.IPCRoute.BONUS_BUY, id) as Promise<unknown>,
  },
  calendar: {
    confirmClose: () => ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_CONFIRM_CLOSE),
    create: (data: Prisma.CalendarCreateInput) =>
      ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_CREATE, data) as Promise<Calendar>,
    find: (query: Prisma.CalendarFindFirstArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_FIND, query) as Promise<
        Prisma.CalendarGetPayload<unknown>
      >,
    requestMainMenu: () => ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_REQUEST_MAIN_MENU),
    sim: () => ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_SIM),
    start: (max?: number, saveId?: number | null) =>
      ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_START, max, saveId),
    stop: () => ipcRenderer.invoke(Constants.IPCRoute.CALENDAR_STOP),
  },
  competitions: {
    all: <T = typeof Eagers.competition>(query: Prisma.CompetitionFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.COMPETITIONS_ALL, query) as Promise<
        Array<Prisma.CompetitionGetPayload<T>>
      >,
    find: <T = typeof Eagers.competition>(query: Prisma.CompetitionFindFirstArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.COMPETITIONS_FIND, query) as Promise<
        Prisma.CompetitionGetPayload<T>
      >,
    mvps: (options: { competitionId?: number; playerId?: number }) =>
      ipcRenderer.invoke(Constants.IPCRoute.COMPETITIONS_MVPS, options) as Promise<
        Array<{
          id: number;
          competitionId: number;
          playerId: number;
          teamId: number | null;
          score: number;
          rating: number;
          maps: number;
          placement: number;
          opponentElo: number | null;
          formulaVersion: number;
          createdAt: Date | string;
          player: {
            id: number;
            name: string;
            avatar: string | null;
            country: { code: string; name: string } | null;
          };
          team: { id: number; name: string; blazon: string | null } | null;
          competition: {
            id: number;
            season: number | null;
            location: string | null;
            organizer: string | null;
            federation: { slug: string; name: string };
            tier: { slug: string; name: string; league: { name: string; slug: string } };
          };
        }>
      >,
    participantLineup: (competitionId: number, teamId: number) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.COMPETITIONS_PARTICIPANT_LINEUP,
        competitionId,
        teamId,
      ) as Promise<
        Array<{
          id: number;
          name: string;
          country: {
            code: string;
            name: string;
            continent: { code: string };
          };
        }>
      >,
    winners: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.COMPETITIONS_WINNERS, id) as Promise<
        Prisma.CompetitionGetPayload<typeof Eagers.competition>['competitors']
      >,
  },
  continents: {
    all: <T = typeof Eagers.continent>(query: Prisma.ContinentFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.CONTINENTS_ALL, query) as Promise<
        Array<Prisma.ContinentGetPayload<T>>
      >,
  },
  database: {
    connect: (id?: string) => ipcRenderer.invoke(Constants.IPCRoute.DATABASE_CONNECT, id),
    disconnect: () => ipcRenderer.invoke(Constants.IPCRoute.DATABASE_DISCONNECT),
    current: () => ipcRenderer.invoke(Constants.IPCRoute.DATABASE_CURRENT) as Promise<number>,
  },
  emails: {
    all: <T = typeof Eagers.email>(query: Prisma.EmailFindManyArgs = Eagers.email) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_ALL, query) as Promise<
        Array<Prisma.EmailGetPayload<T>>
      >,
    delete: (ids: Array<number>) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_DELETE, ids) as Promise<unknown>,
    notify: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_NOTIFY, id) as Promise<void>,
    replyFaceitOpening: (choice: 'accept' | 'decline') =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_FACEIT_OPENING_REPLY, choice) as Promise<{
        email: Prisma.EmailGetPayload<typeof Eagers.email>;
        recommendation: {
          id: number;
          name: string;
          elo: number;
          role: string | null;
          countryId: number;
          teamId: number | null;
          teamCountryId: number | null;
        } | null;
      }>,
    rosterStabilityStatus: () =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_ROSTER_STABILITY_STATUS) as Promise<{
        available: boolean;
        departed: number;
        required: number;
        coach: {
          id: number;
          name: string;
          role: string;
          teamName: string;
          teamBlazon: string | null;
        } | null;
      }>,
    startRosterStabilityRequest: () =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_ROSTER_STABILITY_START) as Promise<
        Prisma.EmailGetPayload<typeof Eagers.email>
      >,
    completeRosterStabilityRequest: (emailId: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_ROSTER_STABILITY_COMPLETE, emailId) as Promise<
        Prisma.EmailGetPayload<typeof Eagers.email>
      >,
    replyTrial: (emailId: number, transferId: number, choice: 'accept' | 'reject') =>
      ipcRenderer.invoke(
        Constants.IPCRoute.EMAILS_TRIAL_REPLY,
        emailId,
        transferId,
        choice,
      ) as Promise<Prisma.EmailGetPayload<typeof Eagers.email>>,
    updateDialogue: <T = typeof Eagers.email>(query: Prisma.DialogueUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_UPDATE_DIALOGUE, query) as Promise<
        Prisma.EmailGetPayload<T>
      >,
    updateMany: <T = typeof Eagers.email>(query: Prisma.EmailUpdateManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.EMAILS_UPDATE_MANY, query) as Promise<
        Array<Prisma.EmailGetPayload<T>>
      >,
  },
  federations: {
    all: <T = unknown>() =>
      ipcRenderer.invoke(Constants.IPCRoute.FEDERATIONS_ALL) as Promise<
        Array<Prisma.FederationGetPayload<T>>
      >,
  },
  faceit: {
    friends: () => ipcRenderer.invoke('faceit:getFriends') as Promise<FaceitFriendPlayer[]>,
    addFriend: (playerId: number) =>
      ipcRenderer.invoke('faceit:addFriend', playerId) as Promise<FaceitFriendPlayer[]>,
    removeFriend: (playerId: number) =>
      ipcRenderer.invoke('faceit:removeFriend', playerId) as Promise<FaceitFriendPlayer[]>,
    importFriends: (playerIds: number[]) =>
      ipcRenderer.invoke('faceit:importFriends', playerIds) as Promise<FaceitFriendPlayer[]>,
    profile: () =>
      ipcRenderer.invoke('faceit:getProfile') as Promise<{
        faceitElo: number;
        faceitLevel: number;
        placementMatchesPlayed: number;
        placementMatchesRequired: number;
        recent: any[];
        lifetime: {
          matchesPlayed: number;
          wins: number;
          losses: number;
          winRate: number;
          kills: number;
          deaths: number;
          assists: number;
          kdRatio: number;
          hsPercent: number;
        };
        leaderboard?: Array<{
          rank: number;
          playerId: number;
          nickname: string;
          countryCode?: string | null;
          faceitElo: number;
          faceitLevel: number;
        }>;
        offerProgress?: {
          federationSlug: string | null;
          faceit: {
            eligible: boolean;
            minimumMatches: number;
            offerCeilingMatch: number;
            performanceScore: number;
            band: 'poor' | 'adequate' | 'good' | 'excellent' | 'absurd';
            offerChance: number;
            guaranteed: boolean;
            inactivityWeeks: number;
            inactivityPenaltyPct: number;
            minimumElo: number;
            blockedReason: string | null;
          } | null;
          advance: {
            chance: number;
            band: 'inactive' | 'low' | 'established' | 'strong' | 'exceptional';
            matches: number;
            maps: number;
          } | null;
        };
        daily?: DailyState | null;
      }>,
    queue: (payload?: { queueElo?: number; maxPartyEloDelta?: number }) =>
      ipcRenderer.invoke('faceit:queuePug', payload) as Promise<{
        room: any;
        matchId: number | null;
      }>,
    pendingMatchRoom: () =>
      ipcRenderer.invoke('faceit:getPendingMatchRoom') as Promise<{
        room: any;
        matchId: number;
      } | null>,
    activeMatch: () =>
      ipcRenderer.invoke('faceit:getActiveMatch') as Promise<{
        id: number;
        status: number;
      } | null>,
    persistMatchRoom: (room: any) =>
      ipcRenderer.invoke('faceit:persistMatchRoom', room) as Promise<{
        room: any;
        matchId: number;
      }>,
    leaderboard: (
      page = 1,
      perPage = 50,
      filters?: {
        region?: 'ALL' | 'EUROPE' | 'AMERICAS' | 'ASIA' | 'OCEANIA';
        countryCode?: string | null;
      },
    ) =>
      ipcRenderer.invoke('faceit:getLeaderboard', {
        page,
        perPage,
        region: filters?.region || 'ALL',
        countryCode: filters?.countryCode || undefined,
      }) as Promise<{
        entries: Array<{
          rank: number;
          playerId: number;
          nickname: string;
          countryCode?: string | null;
          faceitElo: number;
          faceitLevel: number;
        }>;
        page: number;
        perPage: number;
        total: number;
        totalPages: number;
        region: 'ALL' | 'EUROPE' | 'AMERICAS' | 'ASIA' | 'OCEANIA';
        countryCode: string | null;
        availableCountries: Array<{ code: string; name: string }>;
      }>,
    startMatch: (room: {
      fakeRoomId: string;
      teamA: any[];
      teamB: any[];
      expectedWinA: number;
      expectedWinB: number;
      eloGain: number;
      eloLoss: number;
      selectedMap?: string;
      persistedMatchId?: number;
    }) => ipcRenderer.invoke('faceit:startMatch', room),
    getMatchData: (id: number | string) => ipcRenderer.invoke('faceit:getMatchData', id),
    last20Stats: () =>
      ipcRenderer.invoke('faceit:getLast20Stats') as Promise<{
        matchesPlayed: number;
        wins: number;
        losses: number;
        winRate: number;
        kills: number;
        deaths: number;
        assists: number;
        kdRatio: number;
        hsPercent: number;
      }>,
    detailedStats: () =>
      ipcRenderer.invoke('faceit:getDetailedStats') as Promise<{
        allTime: {
          kills: number;
          deaths: number;
          hsPercent: number;
          kdRatio: number;
          highestKills: number;
          matchesPlayed: number;
          wins: number;
          losses: number;
          winRate: number;
        };
        byMap: Record<
          string,
          {
            kills: number;
            deaths: number;
            hsPercent: number;
            kdRatio: number;
            highestKills: number;
            matchesPlayed: number;
            wins: number;
            losses: number;
            winRate: number;
          }
        >;
        eloHistory: Array<{
          matchId: number;
          date: string | Date;
          elo: number;
          eloDelta: number;
          map: string;
        }>;
        byWeapon: Array<{
          weapon: string;
          kills: number;
          headshots: number;
          hsPercent: number;
        }>;
      }>,
  },
  ipc: {
    invoke: (route: string, payload: unknown) =>
      ipcRenderer.invoke(route, payload) as Promise<unknown>,
    on: (route: string, cb: IPCRendererCallback) => {
      const listener = (_: Electron.IpcRendererEvent, args: unknown) => cb(args);
      ipcRenderer.on(route, listener);
      return () => ipcRenderer.removeListener(route, listener);
    },
  },
  issues: {
    all: () =>
      ipcRenderer.invoke(Constants.IPCRoute.ISSUES_ALL) as Promise<Array<GitHubIssueResponse>>,
    comments: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.ISSUES_COMMENTS, id) as Promise<
        Array<GitHubCommentResponse>
      >,
    create: (data: unknown) =>
      ipcRenderer.invoke(Constants.IPCRoute.ISSUES_CREATE, data) as Promise<GitHubIssueResponse>,
    createComment: (id: number, data: unknown) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.ISSUES_COMMENTS_CREATE,
        id,
        data,
      ) as Promise<GitHubCommentResponse>,
    find: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.ISSUES_FIND, id) as Promise<GitHubIssueResponse>,
  },
  mapPool: {
    find: (query: Prisma.MapPoolFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.MAP_POOL_FIND, query) as Promise<
        Array<Prisma.MapPoolGetPayload<typeof Eagers.mapPool>>
      >,
    update: (query: Prisma.MapPoolUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.MAP_POOL_UPDATE, query) as Promise<unknown>,
    updateMany: (query: Prisma.MapPoolUpdateManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.MAP_POOL_UPDATE_MANY, query) as Promise<unknown>,
  },
  match: {
    find: (query: Prisma.MatchFindFirstArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCH_FIND, query) as Promise<
        Prisma.MatchGetPayload<unknown>
      >,
    findVetoList: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCH_FIND_VETO_LIST, id) as Promise<
        Array<MatchVetoRecord>
      >,
    updateMapList: (id: number, mapList: Array<string>) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCH_UPDATE_MAP_LIST, id, mapList) as Promise<unknown>,
    updateVetoList: (id: number, vetoList: Array<MatchVetoInput>) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.MATCH_UPDATE_VETO_LIST,
        id,
        vetoList,
      ) as Promise<unknown>,
  },
  matches: {
    all: <T = typeof Eagers.match>(query: Prisma.MatchFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_ALL, query) as Promise<
        Array<Prisma.MatchGetPayload<T>>
      >,
    count: (where?: Prisma.MatchWhereInput) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_COUNT, where) as Promise<number>,
    globalPlayerStats: (params: {
      competitionId?: number;
      competitionIds?: number[];
      currentDate?: Date | string;
      countryCode?: string;
      federationSlug?: string;
      matchType?: 'LAN' | 'ONLINE';
      name?: string;
      page: number;
      pageSize: number;
      sort: 'rating' | 'kills' | 'deaths' | 'maps' | 'majorWins' | 'name' | 'team';
      role?: string;
      teamId?: number;
      tierId?: number;
      transferStatus?: 'active' | 'freeAgent' | 'listed' | 'retired';
      year?: string;
    }) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_GLOBAL_PLAYER_STATS, params) as Promise<{
        players: Array<{
          id: number;
          name: string;
          avatar?: string | null;
          country?: { code: string; name: string } | null;
          team?: {
            id: number;
            name: string;
            blazon?: string | null;
            tier?: number | null;
            tierSlug?: string | null;
          } | null;
          rating: number;
          kills: number;
          deaths: number;
          assists: number;
          maps: number;
          majorWins: number;
          mvp?: {
            score: number;
            rating: number;
            maps: number;
            placement: number;
          } | null;
        }>;
        total: number;
      }>,
    playerRatingGames: (playerId: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_PLAYER_RATING_GAMES, playerId) as Promise<
        Array<{ date: Date | string; teamIds: number[]; rating: number }>
      >,
    playersRatingGames: (playerIds: number[], teamId: number) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.MATCHES_PLAYERS_RATING_GAMES,
        playerIds,
        teamId,
      ) as Promise<
        Record<number, Array<{ date: Date | string; teamIds: number[]; rating: number }>>
      >,
    playerStatMatches: <T = typeof Eagers.match>(
      query: Prisma.MatchFindManyArgs,
      playerId: number,
    ) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.MATCHES_PLAYER_STAT_MATCHES,
        query,
        playerId,
      ) as Promise<Array<Prisma.MatchGetPayload<T>>>,
    playerAllTimeStats: (playerId: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_PLAYER_ALL_TIME_STATS, playerId) as Promise<{
        assists: number;
        deaths: number;
        dpr: number | null;
        kills: number;
        kpr: number | null;
        maps: number;
        rating: number | null;
      } | null>,
    previous: <T = typeof Eagers.match>(
      query: Prisma.MatchFindManyArgs,
      id: number,
      limit?: number,
    ) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_PREVIOUS, query, id, limit) as Promise<
        Array<Prisma.MatchGetPayload<T>>
      >,
    recentPlayerRatings: (teamIds: number[], from: Date | string, to: Date | string) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_RECENT_PLAYER_RATINGS, {
        teamIds,
        from,
        to,
      }) as Promise<Record<number, { maps: number; rating: number }>>,
    upcoming: <T = typeof Eagers.match>(query: Partial<Prisma.MatchFindManyArgs>, limit?: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.MATCHES_UPCOMING, query, limit) as Promise<
        Array<Prisma.MatchGetPayload<T>>
      >,
  },
  mods: {
    all: () => ipcRenderer.invoke(Constants.IPCRoute.MODS_ALL) as Promise<Array<ModMetadata>>,
    delete: () => ipcRenderer.invoke(Constants.IPCRoute.MODS_DELETE) as Promise<Array<void>>,
    download: (name: string) => ipcRenderer.send(Constants.IPCRoute.MODS_DOWNLOAD, name),
    installed: () => ipcRenderer.invoke(Constants.IPCRoute.MODS_GET_INSTALLED) as Promise<string>,
  },
  news: {
    all: (query?: Prisma.NewsItemFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.NEWS_ALL, query) as Promise<
        Array<Prisma.NewsItemGetPayload<unknown>>
      >,
    clearTest: () =>
      ipcRenderer.invoke(Constants.IPCRoute.NEWS_CLEAR_TEST) as Promise<Prisma.BatchPayload>,
    generateTest: () =>
      ipcRenderer.invoke(Constants.IPCRoute.NEWS_GENERATE_TEST) as Promise<
        Array<Prisma.NewsItemGetPayload<unknown>>
      >,
    revealTopPlayer: (id: number, rank: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.NEWS_REVEAL_TOP_PLAYER, id, rank) as Promise<void>,
    updateMany: (query: Prisma.NewsItemUpdateManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.NEWS_UPDATE_MANY, query) as Promise<
        Array<Prisma.NewsItemGetPayload<unknown>>
      >,
  },
  play: {
    exhibitionFederations: <T = unknown>() =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAY_EXHIBITION_FEDERATIONS) as Promise<
        Array<Prisma.FederationGetPayload<T>>
      >,
    exhibitionTeams: <T = typeof Eagers.team>(query: Prisma.TeamFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAY_EXHIBITION_TEAMS, query) as Promise<
        Array<Prisma.TeamGetPayload<T>>
      >,
    exhibitionPlayers: <T = typeof Eagers.player>(query?: Prisma.PlayerFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAY_EXHIBITION_PLAYERS, query) as Promise<
        Array<Prisma.PlayerGetPayload<T>>
      >,
    exhibition: (
      settings: typeof Constants.Settings,
      teamIds: Array<number>,
      teamId: number,
      rosterOverrides?: Array<{ teamId: number; playerIds: Array<number> }>,
      spectating?: boolean,
      customGameOptions?: Constants.CustomGameOptions,
    ) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.PLAY_EXHIBITION,
        settings,
        teamIds,
        teamId,
        rosterOverrides,
        spectating,
        customGameOptions,
      ),
    start: (spectating?: boolean) => ipcRenderer.invoke(Constants.IPCRoute.PLAY_START, spectating),
  },
  plugins: {
    start: () => ipcRenderer.send(Constants.IPCRoute.PLUGINS_START),
  },
  players: {
    all: <T = typeof Eagers.player>(query?: Prisma.PlayerFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAYERS_ALL, query) as Promise<
        Array<Prisma.PlayerGetPayload<T>>
      >,
    count: (where?: Prisma.PlayerWhereInput) =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAYERS_COUNT, where) as Promise<number>,
    transferHistory: <T>() =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAYERS_TRANSFER_HISTORY) as Promise<T>,
    find: <T = typeof Eagers.player>(query: Prisma.PlayerFindFirstArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.PLAYERS_FIND, query) as Promise<
        Prisma.PlayerGetPayload<T>
      >,
  },
  profiles: {
    create: (
      data: {
        user?: Partial<Prisma.PlayerGetPayload<unknown>>;
        team?: Partial<Prisma.TeamGetPayload<unknown>>;
        today?: Date;
        faceitElo: 1200;
        faceitLevel: 4;
      },
      settings?: string,
    ) => ipcRenderer.invoke(Constants.IPCRoute.PROFILES_CREATE, data, settings) as Promise<Profile>,

    createPlayerCareer: (data: {
      playerName: string;
      age: number;
      countryId: number;
      role: string;
      equipment?: {
        isUSP: boolean;
        isM4A1: boolean;
        isCZ: boolean;
      };
      audioSettings?: {
        volume: number | string;
        musicVolume: number | string;
        faceitMatchFoundTune: string | null;
      };
      faceitShortMatches?: boolean;
      simulateNpcMatchStats?: boolean;
    }) => ipcRenderer.invoke('profiles:createPlayerCareer', data) as Promise<Profile>,

    current: <T = typeof Eagers.profile>() =>
      ipcRenderer.invoke(Constants.IPCRoute.PROFILES_CURRENT) as Promise<
        Prisma.ProfileGetPayload<T>
      >,
    backfillNpcMatchStats: () =>
      ipcRenderer.invoke(Constants.IPCRoute.PROFILES_NPC_MATCH_STATS_BACKFILL) as Promise<{
        completed: number;
        total: number;
        profile: Prisma.ProfileGetPayload<typeof Eagers.profile>;
      }>,
    train: (bonusIds: Array<number>) =>
      ipcRenderer.invoke(Constants.IPCRoute.PROFILES_TRAIN, bonusIds) as Promise<unknown>,
    update: <T = unknown>(query: Prisma.ProfileUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.PROFILES_UPDATE, query) as Promise<
        Prisma.ProfileGetPayload<T>
      >,
  },
  saves: {
    all: <T = typeof Eagers.profile>() =>
      ipcRenderer.invoke(Constants.IPCRoute.SAVES_ALL) as Promise<
        Array<Prisma.ProfileGetPayload<T>>
      >,
    delete: (id: number) => ipcRenderer.invoke(Constants.IPCRoute.SAVES_DELETE, id),
  },
  shortlist: {
    all: <T = typeof Eagers.shortlist>(query?: Prisma.ShortlistFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.SHORTLIST_ALL, query) as Promise<
        Array<Prisma.ShortlistGetPayload<T>>
      >,
    create: (query: Prisma.ShortlistCreateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.SHORTLIST_CREATE, query),
    delete: (query: Prisma.ShortlistDeleteArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.SHORTLIST_DELETE, query),
  },
  squad: {
    all: <T = typeof Eagers.player>() =>
      ipcRenderer.invoke(Constants.IPCRoute.SQUAD_ALL) as Promise<
        Array<Prisma.PlayerGetPayload<T>>
      >,
    update: <T = typeof Eagers.player>(query: Prisma.PlayerUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.SQUAD_UPDATE, query) as Promise<
        Array<Prisma.PlayerGetPayload<T>>
      >,
    release: <T = typeof Eagers.player>(query: Prisma.PlayerUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.SQUAD_RELEASE_PLAYER, query) as Promise<
        Array<Prisma.PlayerGetPayload<T>>
      >,
  },
  team: {
    worldRanking: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAM_RANKING, id) as Promise<number>,
    worldRankingHistory: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAM_RANKING_HISTORY, id) as Promise<
        Array<{ date: Date; rank: number }>
      >,
    competitionWorldRankings: (competitionId: number, teamIds?: number[]) =>
      ipcRenderer.invoke(
        Constants.IPCRoute.TEAM_COMPETITION_RANKINGS,
        competitionId,
        teamIds,
      ) as Promise<Record<number, number>>,
    transfers: <T = typeof Eagers.transfer>(id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAM_TRANSFERS, id) as Promise<
        Array<Prisma.TransferGetPayload<T>>
      >,
  },
  teams: {
    all: <T = unknown>(query?: Prisma.TeamFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAMS_ALL, query) as Promise<
        Array<Prisma.TeamGetPayload<T>>
      >,
    create: (data: Prisma.TeamCreateInput) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAMS_CREATE, data) as Promise<Team>,
    update: <T = unknown>(query: Prisma.TeamUpdateArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.TEAMS_UPDATE, query) as Promise<
        Prisma.TeamGetPayload<T>
      >,
  },
  tiers: {
    all: <T = typeof Eagers.tier>(query?: Prisma.TierFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.TIERS_ALL, query) as Promise<
        Array<Prisma.TierGetPayload<T>>
      >,
  },
  transfers: {
    accept: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.TRANSFER_ACCEPT, id) as Promise<number | null>,
    all: <T = typeof Eagers.transfer>(query: Prisma.TransferFindManyArgs) =>
      ipcRenderer.invoke(Constants.IPCRoute.TRANSFER_ALL, query) as Promise<
        Array<Prisma.TransferGetPayload<T>>
      >,
    create: (
      transfer: Partial<Prisma.TransferCreateInput>,
      offer: Partial<Prisma.OfferCreateInput>,
    ) =>
      ipcRenderer.invoke(Constants.IPCRoute.TRANSFER_CREATE, transfer, offer) as Promise<
        Prisma.TransferGetPayload<typeof Eagers.transfer>
      >,
    reject: (id: number) =>
      ipcRenderer.invoke(Constants.IPCRoute.TRANSFER_REJECT, id) as Promise<number | null>,
  },
  updater: {
    install: () => ipcRenderer.send(Constants.IPCRoute.UPDATER_INSTALL),
    start: () => ipcRenderer.send(Constants.IPCRoute.UPDATER_START),
  },
  window: {
    close: (id: string, closeAll = false) =>
      ipcRenderer.send(Constants.IPCRoute.WINDOW_CLOSE, id, closeAll),
    open: (id: string) => ipcRenderer.send(Constants.IPCRoute.WINDOW_OPEN, id),
    send: <T = unknown>(id: string, data: T, delay = 500) =>
      ipcRenderer.send(Constants.IPCRoute.WINDOW_SEND, id, data, delay),
    setFullscreen: (enabled: boolean) =>
      ipcRenderer.send(Constants.IPCRoute.WINDOW_SET_FULLSCREEN, enabled),
  },
};

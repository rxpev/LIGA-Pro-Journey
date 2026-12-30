/**
 * Game management module.
 *
 * @module
 */
import * as FileManager from './file-manager';
import * as DiscordPresence from './discord-presence';
import * as PluginManager from './plugins';
import * as RCON from './rcon';
import * as Scorebot from './scorebot';
import * as Sqrl from 'squirrelly';
import * as VDF from './vdf';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import util from 'node:util';
import log from 'electron-log';
import { spawn, ChildProcessWithoutNullStreams, exec as execSync } from 'node:child_process';
import { app } from 'electron';
import { glob } from 'glob';
import { Prisma, Profile } from '@prisma/client';
import { compact, flatten, random, uniq } from 'lodash';
import { Constants, Bot, Chance, Util, Eagers, Dedent, is } from '@liga/shared';
import DatabaseClient from './database-client';
import { CSGO_BOTPROFILE_TEMPLATE } from './csgo-botprofile-template';

/**
 * Promisified version of `exec`.
 *
 * @constant
 */
const exec = util.promisify(execSync);

/**
 * Track the game process instance at the module level so
 * other modules know if the app has launched the process
 * or if it was launched by something else.
 *
 * @constant
 */
let gameClientProcess: ChildProcessWithoutNullStreams;

const LAN_TIER_SLUGS = new Set<string>([
  Constants.TierSlug.BLAST_FINALS,
  Constants.TierSlug.CCT_GLOBAL_FINALS,
  Constants.TierSlug.ESL_CHALLENGER,
  Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS,
  Constants.TierSlug.IEM_COLOGNE_GROUP_A,
  Constants.TierSlug.IEM_COLOGNE_GROUP_B,
  Constants.TierSlug.IEM_COLOGNE_PLAYOFFS,
  Constants.TierSlug.IEM_KRAKOW_GROUP_A,
  Constants.TierSlug.IEM_KRAKOW_GROUP_B,
  Constants.TierSlug.IEM_KRAKOW_PLAYOFFS,
  Constants.TierSlug.LEAGUE_PRO,
  Constants.TierSlug.LEAGUE_PRO_PLAYOFFS,
  Constants.TierSlug.MAJOR_AMERICAS_RMR,
  Constants.TierSlug.MAJOR_ASIA_RMR,
  Constants.TierSlug.MAJOR_CHALLENGERS_STAGE,
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
  Constants.TierSlug.MAJOR_EUROPE_RMR_A,
  Constants.TierSlug.MAJOR_EUROPE_RMR_B,
  Constants.TierSlug.MAJOR_LEGENDS_STAGE,
]);

const CSGO_TEAM_LOGOS_DIR = 'materials/panorama/images/tournaments/teams';
const CSGO_BOT_STUFF_PLUGIN = 'addons/sourcemod/plugins/bot_stuff.smx';
const CSGO_BOT_STUFF_DM_PLUGIN = 'addons/sourcemod/plugins/dm/bot_stuff.smx';
const CSGO_CLIENT_CONFIG = 'lpj_client.cfg';

const WORLD_SERVER_HOSTNAME_BY_TIER: Partial<Record<Constants.TierSlug, string>> = {
  [Constants.TierSlug.BLAST_FINALS]: 'BLAST Finals',
  [Constants.TierSlug.CCT_GLOBAL_FINALS]: 'CCT Global Finals',
  [Constants.TierSlug.ESL_CHALLENGER]: 'ESL Challenger Group Stage',
  [Constants.TierSlug.ESL_CHALLENGER_PLAYOFFS]: 'ESL Challenger Playoffs',
  [Constants.TierSlug.IEM_COLOGNE_GROUP_A]: 'IEM Cologne Group Stage',
  [Constants.TierSlug.IEM_COLOGNE_GROUP_B]: 'IEM Cologne Group Stage',
  [Constants.TierSlug.IEM_COLOGNE_PLAYOFFS]: 'IEM Cologne Playoffs',
  [Constants.TierSlug.IEM_KRAKOW_GROUP_A]: 'IEM Krakow Group Stage',
  [Constants.TierSlug.IEM_KRAKOW_GROUP_B]: 'IEM Krakow Group Stage',
  [Constants.TierSlug.IEM_KRAKOW_PLAYOFFS]: 'IEM Krakow Playoffs',
  [Constants.TierSlug.LEAGUE_PRO]: 'ESL Pro League',
  [Constants.TierSlug.LEAGUE_PRO_PLAYOFFS]: 'ESL Pro League Playoffs',
};

const REGIONAL_SERVER_HOSTNAME_BY_TIER: Partial<Record<Constants.TierSlug, string>> = {
  [Constants.TierSlug.CCT_OCE_PLAYOFFS]: 'CCT Series Playoffs',
  [Constants.TierSlug.CCT_OCE_SERIES]: 'CCT Series',
  [Constants.TierSlug.CCT_SERIES]: 'CCT Series',
  [Constants.TierSlug.CCT_SERIES_PLAYOFFS]: 'CCT Series Playoffs',
  [Constants.TierSlug.ESEA_CASH_CUP]: 'ESEA Cash Cup',
  [Constants.TierSlug.IEM_COLOGNE_OPEN_QUALIFIER]: 'IEM Cologne Open Qualifier',
  [Constants.TierSlug.IEM_KRAKOW_OPEN_QUALIFIER]: 'IEM Krakow Open Qualifier',
  [Constants.TierSlug.LEAGUE_OPEN]: 'ESEA Open',
  [Constants.TierSlug.LEAGUE_OPEN_PLAYOFFS]: 'ESEA Open Playoffs',
  [Constants.TierSlug.LEAGUE_INTERMEDIATE]: 'ESEA Intermediate',
  [Constants.TierSlug.LEAGUE_INTERMEDIATE_PLAYOFFS]: 'ESEA Intermediate Playoffs',
  [Constants.TierSlug.LEAGUE_MAIN]: 'ESEA Main',
  [Constants.TierSlug.LEAGUE_MAIN_PLAYOFFS]: 'ESEA Main Playoffs',
  [Constants.TierSlug.LEAGUE_ADVANCED]: 'ESEA Advanced',
  [Constants.TierSlug.LEAGUE_ADVANCED_PLAYOFFS]: 'ESEA Advanced Playoffs',
  [Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_1]: 'RMR Open Qualifier #1',
  [Constants.TierSlug.MAJOR_ASIA_OPEN_QUALIFIER_2]: 'RMR Open Qualifier #2',
  [Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_1]: 'RMR Open Qualifier #1',
  [Constants.TierSlug.MAJOR_OCE_OPEN_QUALIFIER_2]: 'RMR Open Qualifier #2',
  [Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_1]: 'RMR Open Qualifier #1',
  [Constants.TierSlug.MAJOR_AMERICAS_OPEN_QUALIFIER_2]: 'RMR Open Qualifier #2',
  [Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_1]: 'RMR Open Qualifier #1',
  [Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_2]: 'RMR Open Qualifier #2',
  [Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_3]: 'RMR Open Qualifier #3',
  [Constants.TierSlug.MAJOR_EUROPE_OPEN_QUALIFIER_4]: 'RMR Open Qualifier #4',
};

const RMR_SERVER_HOSTNAME_BY_TIER: Partial<Record<Constants.TierSlug, string>> = {
  [Constants.TierSlug.MAJOR_EUROPE_RMR_A]: 'Europe RMR A',
  [Constants.TierSlug.MAJOR_EUROPE_RMR_B]: 'Europe RMR B',
  [Constants.TierSlug.MAJOR_ASIA_RMR]: 'Asia RMR',
  [Constants.TierSlug.MAJOR_AMERICAS_RMR]: 'Americas RMR',
};

const SERVER_HOSTNAME_REGION_BY_FEDERATION: Partial<Record<Constants.FederationSlug, string>> = {
  [Constants.FederationSlug.ESPORTS_EUROPA]: 'Europe',
  [Constants.FederationSlug.ESPORTS_ASIA]: 'Asia',
  [Constants.FederationSlug.ESPORTS_AMERICAS]: 'Americas',
  [Constants.FederationSlug.ESPORTS_OCE]: 'Oceania',
};

/**
 * Custom error to throw when a process
 * has been detected as running.
 *
 * @class
 */
class ProcessRunningError extends Error {
  errno: number;
  code: string;
  path: string;

  constructor(message: string) {
    super();
    this.errno = -1337;
    this.code = Constants.ErrorCode.ERUNNING;
    this.path = message;
  }
}

/**
 * Get Steam's installation path.
 *
 * @function
 */
export async function discoverSteamPath() {
  if (is.osx()) {
    return `${os.homedir()}/Library/Application Support/Steam`;
  }

  // get steam path from windows registry
  const [arch] = os.arch().match(/\d+/);
  const regPath = `HKLM\\SOFTWARE${Number(arch) === 64 && '\\Wow6432Node'}\\Valve\\Steam`;

  try {
    const { stdout } = await exec(`reg query "${regPath}" /v InstallPath`);
    const match = stdout.match(/InstallPath\s+REG_SZ\s+(.*)/);
    return match ? match[1].trim() : null;
  } catch (error) {
    log.warn('failed to detect steam installation path: %s', error.message);
    return null;
  }
}

/**
 * Get a game's installation root by their enum id.
 *
 * @param enumId    The game enum id.
 * @param steamPath The steam path.
 * @function
 */
export async function discoverGamePath(enumId: string, steamPath?: string) {
  if (!steamPath) {
    steamPath = await discoverSteamPath();
  }

  // get the game app id from its short name
  const id = Constants.GameSettings.CSGO_APPID;

  // the libraries manifest file contains a dictionary
  // containing installed game enums
  const librariesFileContent = await fs.promises.readFile(
    path.join(steamPath, Constants.GameSettings.STEAM_LIBRARIES_FILE),
    'utf8',
  );
  const { libraryfolders } = VDF.parse(librariesFileContent);

  // find the folder containing the game id
  const library = Object.values(libraryfolders).find((folder: Record<string, unknown>) => {
    return Object.keys(folder.apps).includes(String(id));
  }) as Record<string, unknown>;

  // if none is found, throw an error
  if (!library) {
    throw Error(`${enumId} not found!`);
  }

  // otherwise return the path
  return Promise.resolve(library.path as string);
}

/**
 * Detects the CSGO dedicated server installation root.
 *
 * @param steamPath The steam path.
 * @function
 */
export async function discoverDedicatedServerPath(steamPath?: string) {
  if (!steamPath) {
    steamPath = await discoverSteamPath();
  }

  const appId = String(Constants.GameSettings.CSGO_DS_APPID);
  const fallbackDirs = [
    'Counter-Strike Global Offensive Dedicated Server',
    'Counter-Strike Global Offensive Beta - Dedicated Server',
  ];

  const libraryPaths = new Set<string>();

  if (steamPath) {
    try {
      const librariesFileContent = await fs.promises.readFile(
        path.join(steamPath, Constants.GameSettings.STEAM_LIBRARIES_FILE),
        'utf8',
      );
      const { libraryfolders } = VDF.parse(librariesFileContent) as {
        libraryfolders?: Record<string, Record<string, unknown>>;
      };

      const libraries = Object.values(libraryfolders || {}) as Array<Record<string, unknown>>;
      libraries.forEach((library) => {
        if (typeof library.path === 'string' && library.path.trim()) {
          libraryPaths.add(path.normalize(library.path));
        }
      });
    } catch (error) {
      log.warn('failed to parse steam libraryfolders.vdf: %s', error);
    }

    // include Steam root as an additional fallback library path
    libraryPaths.add(path.normalize(steamPath));
  }

  // explicit fallback for common custom-library location on Windows
  if (process.platform === 'win32') {
    libraryPaths.add(path.normalize('D:/SteamLibrary'));
  }

  for (const libraryPath of libraryPaths) {
    const steamAppsPath = path.join(libraryPath, 'steamapps');
    const manifestPath = path.join(steamAppsPath, `appmanifest_${appId}.acf`);

    try {
      const manifestContent = await fs.promises.readFile(manifestPath, 'utf8');
      const parsed = VDF.parse(manifestContent) as {
        AppState?: { installdir?: string };
      };
      const installDir = parsed.AppState?.installdir;

      if (installDir) {
        const resolvedPath = path.join(steamAppsPath, 'common', installDir);
        const srcdsPath = path.join(resolvedPath, 'srcds.exe');

        await fs.promises.access(srcdsPath, fs.constants.F_OK);
        log.info('detected dedicated server via appmanifest at: %s', resolvedPath);
        return resolvedPath;
      }
    } catch (_) {
      // appmanifest not found or malformed in this library, continue fallbacks
    }

    for (const directory of fallbackDirs) {
      const resolvedPath = path.join(steamAppsPath, 'common', directory);
      const srcdsPath = path.join(resolvedPath, 'srcds.exe');

      try {
        await fs.promises.access(srcdsPath, fs.constants.F_OK);
        log.info('detected dedicated server via fallback directory at: %s', resolvedPath);
        return resolvedPath;
      } catch (_) {
        // try next fallback
      }
    }
  }

  throw Error('CSGO dedicated server not found!');
}

/**
 * Gets the specified game's executable.
 *
 * @param game      The game.
 * @param rootPath  The game's root directory.
 * @function
 */
export function getGameExecutable(game: string, rootPath: string | null) {
  return path.join(
    rootPath || '',
    Constants.GameSettings.CSGO_BASEDIR,
    Constants.GameSettings.CSGO_EXE,
  );
}

/**
 * Gets the specified game's log file.
 *
 * @param game      The game.
 * @param rootPath  The game's root directory.
 * @function
 */
export async function getGameLogFile(
  game: string,
  rootPath: string,
  options?: { preferredPort?: number; minMtimeMs?: number },
) {
  const basePaths = [
    path.join(rootPath, Constants.GameSettings.LOGS_DIR),
    path.join(rootPath, Constants.GameSettings.CSGO_GAMEDIR, Constants.GameSettings.LOGS_DIR),
    path.join(
      rootPath,
      Constants.GameSettings.CSGO_BASEDIR,
      Constants.GameSettings.CSGO_GAMEDIR,
      Constants.GameSettings.LOGS_DIR,
    ),
  ];

  let basePath = '';

  for (const candidate of basePaths) {
    try {
      await fs.promises.access(candidate, fs.constants.F_OK);
      basePath = candidate;
      break;
    } catch (_) {
      // try next candidate
    }
  }

  log.debug(`[getGameLogFile] game=${game}, rootPath=${rootPath}, basePath=${basePath || 'N/A'}`);

  // bail early if no logs path exists
  if (!basePath) {
    log.warn(
      `[getGameLogFile] logs path does not exist for any candidate: ${basePaths.join(' | ')}`,
    );
    return '';
  }

  // grab log files and sort by newest
  const files = await glob('*.log', { cwd: basePath, withFileTypes: true, stat: true });
  files.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

  if (!files.length) {
    log.warn(`[getGameLogFile] no log files in ${basePath}`);
    return '';
  }

  const preferredPort = options?.preferredPort;
  const minMtimeMs = options?.minMtimeMs || 0;
  const byMtime = files.filter((file) => file.mtime.getTime() >= minMtimeMs);
  const candidatesByPort = preferredPort
    ? byMtime.filter((file) => new RegExp(`_${preferredPort}_`).test(file.name))
    : [];
  const candidates = candidatesByPort.length ? candidatesByPort : byMtime.length ? byMtime : files;

  const full = candidates[0].fullpath();
  log.debug(
    `[getGameLogFile] picked log: ${full} (total=${files.length}, filtered=${candidates.length})`,
  );
  return full;
}

async function isLikelyClosedLogFile(filePath: string) {
  try {
    const stats = await fs.promises.stat(filePath);
    const readSize = Math.min(2048, stats.size);
    const handle = await fs.promises.open(filePath, 'r');

    try {
      const buffer = Buffer.alloc(readSize);
      await handle.read(buffer, 0, readSize, stats.size - readSize);
      const tail = buffer.toString('utf8');
      return /Log file closed\s*$/.test(tail.trimEnd());
    } finally {
      await handle.close();
    }
  } catch (_) {
    return false;
  }
}

/**
 * Throws an exception if the specified game is running.
 *
 * @todo        add macos support
 * @param name  The name of the process to look for.
 * @function
 */
export async function isRunningAndThrow(name: string) {
  const { stdout } = await exec('tasklist');
  const isRunning = stdout.includes(path.basename(name));

  if (isRunning && !gameClientProcess) {
    throw new ProcessRunningError(`${name} is running!`);
  }
}

/**
 * The game server.
 *
 * @class
 */
export class Server {
  private baseDir: string;
  private botCommandFile: string;
  private botConfigFile: string;
  private gameDir: string;
  private gameClientProcess: ChildProcessWithoutNullStreams;
  private profile: Profile;
  private rcon: RCON.Client;
  private scorebot: Scorebot.Watcher;
  private serverConfigFile: string;
  private settings: typeof Constants.Settings;
  private spectating?: boolean;
  private cleanupCallbacks: Array<() => Promise<void> | void>;
  private progressCallbacks: Array<(status: string) => Promise<void> | void>;
  private cleanupStarted: boolean;
  private clientConnectedCallbacks: Array<() => Promise<void> | void>;
  private clientConnected: boolean;
  private clientProcessMonitor?: NodeJS.Timeout;
  private clientProcessSeen: boolean;
  private livePresenceHalf: number;
  private livePresenceRounds: number;
  private livePresenceScoreByTeamId: Record<number, number>;

  // FACEIT fields
  private isFaceit: boolean;
  private faceitRoom: any;
  private faceitSides?: Record<number, 't' | 'ct'>;
  private faceitUserSide?: 't' | 'ct';
  private sideTeamIds?: { t: number; ct: number };
  private clientLaunchedViaSteam: boolean;
  public faceitUserServerId: string | null;

  public getFaceitSides() {
    return this.faceitSides;
  }
  public getFaceitUserSide() {
    return this.faceitUserSide;
  }
  public getSideTeamIds() {
    return this.sideTeamIds;
  }

  public competitors: Server['match']['competitors'];
  public log: log.LogFunctions;
  public match: Prisma.MatchGetPayload<typeof Eagers.match>;
  public matchGame: Server['match']['games'][number];
  public result: Scorebot.EventPayloadGameOver;

  /**
   * Tracks the match's scorebot events in memory.
   *
   * @constant
   */
  public scorebotEvents: Array<{
    type: Scorebot.EventIdentifier;
    payload:
      | Scorebot.EventPayloadPlayerAssisted
      | Scorebot.EventPayloadPlayerKilled
      | Scorebot.EventPayloadRoundOver;
  }>;

  /**
   * Constructor.
   *
   * @param profile       The user profile object.
   * @param match         The match object (can be FACEIT pseudo-match).
   * @param gameOverride  Game override.
   * @param spectating    Whether user is spectating this match.
   */
  constructor(
    profile: Server['profile'],
    match: Server['match'],
    gameOverride?: Constants.Game,
    spectating?: boolean,
  ) {
    // set up plain properties
    this.log = log.scope('gameserver');

    // FACEIT detection (match may be a pseudo object with extra fields)
    this.isFaceit = Boolean((match as any)?.isFaceit);
    this.faceitRoom = (match as any)?.faceitRoom || null;

    this.match = match;

    if (Array.isArray((match as any).games)) {
      this.matchGame = match.games.find(
        (game: any) => game.status !== Constants.MatchStatus.COMPLETED,
      );
    } else {
      this.matchGame = null as any;
    }

    this.profile = profile;
    this.settings = Util.loadSettings(profile.settings);
    this.scorebotEvents = [];
    this.spectating = Boolean(spectating);
    this.clientLaunchedViaSteam = false;
    this.cleanupCallbacks = [];
    this.progressCallbacks = [];
    this.cleanupStarted = false;
    this.clientConnectedCallbacks = [];
    this.clientConnected = false;
    this.clientProcessSeen = false;
    this.faceitUserServerId = null;
    this.livePresenceHalf = 0;
    this.livePresenceRounds = 1;
    this.livePresenceScoreByTeamId = {};

    // handle game override
    if (gameOverride) {
      this.settings.general.game = gameOverride;
    }

    // set up properties dependent on game version
    this.baseDir = Constants.GameSettings.CSGO_BASEDIR;
    this.botCommandFile = Constants.GameSettings.CSGO_BOT_COMMAND_FILE;
    this.botConfigFile = Constants.GameSettings.CSGO_BOT_CONFIG;
    this.gameDir = Constants.GameSettings.CSGO_GAMEDIR;
    this.serverConfigFile = Constants.GameSettings.CSGO_SERVER_CONFIG_FILE;

    // build competitors data
    if (this.isFaceit && this.faceitRoom) {
      // Build pseudo competitors from FACEIT match room; user will be the only human.
      const userId = this.profile.playerId;

      // Where is the human?
      const userOnTeamA = this.faceitRoom.teamA.some((p: any) => p.id === userId);
      const userOnTeamB = this.faceitRoom.teamB.some((p: any) => p.id === userId);
      const userTeamId = userOnTeamA ? 1 : userOnTeamB ? 2 : 1;

      // Remove human from both bot rosters just in case
      const cleanTeamA = this.faceitRoom.teamA.filter((p: any) => p.id !== userId);
      const cleanTeamB = this.faceitRoom.teamB.filter((p: any) => p.id !== userId);

      // Same naming convention as the FACEIT match room UI
      const teamAName = this.faceitRoom.teamA.length
        ? `Team_${this.faceitRoom.teamA[0].name}`
        : 'Team_A';
      const teamBName = this.faceitRoom.teamB.length
        ? `Team_${this.faceitRoom.teamB[0].name}`
        : 'Team_B';

      const teamA = {
        teamId: 1,
        team: {
          id: 1,
          name: teamAName,
          slug: teamAName.toLowerCase().replace(/\s+/g, '-'),
          country: { code: 'EU' } as any,
          players: cleanTeamA.map(this.toServerPlayerFromMatchPlayer.bind(this)),
        },
      };

      const teamB = {
        teamId: 2,
        team: {
          id: 2,
          name: teamBName,
          slug: teamBName.toLowerCase().replace(/\s+/g, '-'),
          country: { code: 'EU' } as any,
          players: cleanTeamB.map(this.toServerPlayerFromMatchPlayer.bind(this)),
        },
      };

      // Randomize which logical team (1/2) starts T / CT once for this match
      const teamAStartsT = Math.random() < 0.5;
      this.faceitSides = teamAStartsT ? { 1: 't', 2: 'ct' } : { 1: 'ct', 2: 't' };

      this.faceitUserSide = this.faceitSides[userTeamId];

      this.competitors = [teamA, teamB] as any;
    } else {
      this.competitors = match.competitors.map((competitor) => {
        const isUserTeam = competitor.teamId === this.profile.teamId;

        let forceSize = Constants.Application.SQUAD_MIN_LENGTH;

        if (this.isDeathmatchCustomGame) {
          forceSize =
            isUserTeam && !this.spectating
              ? this.deathmatchPlayersPerSide - 1
              : this.deathmatchPlayersPerSide;
        } else if (!this.isChaosCustomGame && !this.spectating && isUserTeam) {
          forceSize = Constants.Application.SQUAD_MIN_LENGTH - 1;
        }

        return {
          ...competitor,
          team: {
            ...competitor.team,
            players: Util.getSquad(competitor.team, this.profile, false, forceSize),
          },
        };
      });
    }
  }

  /**
   * Gets the hostname for the game server.
   *
   * @function
   */
  private get hostname() {
    if (this.isFaceit) {
      return `FACEIT | PUG #${this.faceitRoom?.matchId ?? ''}`;
    }

    const { federation, tier } = this.match.competition;
    if (tier.slug === Constants.TierSlug.EXHIBITION_FRIENDLY) {
      if (this.isDeathmatchCustomGame) {
        return 'Custom Games - Deathmatch';
      }

      if (this.isChaosCustomGame) {
        return 'Custom Games - Chaos';
      }

      return 'Custom Games - Classic 5v5';
    }

    const tierSlug = tier.slug as Constants.TierSlug;
    const federationSlug = federation.slug as Constants.FederationSlug;
    const worldHostname = WORLD_SERVER_HOSTNAME_BY_TIER[tierSlug];

    if (worldHostname && federationSlug === Constants.FederationSlug.ESPORTS_WORLD) {
      return worldHostname;
    }

    if (Util.isMajorStageTier(tierSlug)) {
      const city = Util.getCompetitionHostingLocationCity(this.match.competition.location);
      return [this.match.competition.organizer || 'LIGA', city, Constants.IdiomaticTier[tierSlug]]
        .filter(Boolean)
        .join(' ');
    }

    const rmrHostname = RMR_SERVER_HOSTNAME_BY_TIER[tierSlug];
    if (rmrHostname) {
      return rmrHostname;
    }

    if (
      tierSlug === Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_1 ||
      tierSlug === Constants.TierSlug.MAJOR_CHINA_OPEN_QUALIFIER_2
    ) {
      return Constants.IdiomaticTier[tierSlug];
    }

    const regionalHostname = REGIONAL_SERVER_HOSTNAME_BY_TIER[tierSlug];
    const region = SERVER_HOSTNAME_REGION_BY_FEDERATION[federationSlug];

    if (regionalHostname && region) {
      return `${regionalHostname} ${region}`;
    }

    return Util.getCompetitionDisplayName(tier.league.name, tierSlug);
  }

  /**
   * Gets the map for the match.
   *
   * @function
   */
  private get map() {
    if (this.isFaceit) {
      return this.matchGame.map;
    }

    return this.matchGame.map;
  }

  private get customGameOptions() {
    return (this.match as any)?.customGameOptions as Constants.CustomGameOptions | undefined;
  }

  private get isDeathmatchCustomGame() {
    return this.customGameOptions?.mode === 'deathmatch';
  }

  private get isChaosCustomGame() {
    return this.customGameOptions?.mode === 'chaos';
  }

  private get deathmatchServerSettings() {
    const deathmatch = this.customGameOptions?.deathmatch;

    if (!this.isDeathmatchCustomGame || !deathmatch) {
      return {
        isDeathmatch: 0,
        gameTime: 0,
        playerLimit: 10,
        headshotOnly: 0,
        pistolsOnly: 0,
        forceBuy: 0,
      };
    }

    return {
      isDeathmatch: 1,
      gameTime: deathmatch.gameTime,
      playerLimit: deathmatch.playerLimit || 10,
      headshotOnly: +deathmatch.headshotOnly,
      pistolsOnly: +deathmatch.pistolsOnly,
      forceBuy: +deathmatch.forceBuy,
    };
  }

  private get deathmatchPlayersPerSide() {
    const playerLimit = this.deathmatchServerSettings.playerLimit;

    return Math.max(1, Math.floor(playerLimit / 2));
  }

  private get presenceMatchType(): DiscordPresence.LiveMatchType {
    if (this.isFaceit) {
      return 'faceit';
    }

    if (this.match?.competition?.tier?.slug === Constants.TierSlug.EXHIBITION_FRIENDLY) {
      return 'custom';
    }

    return 'league';
  }

  private get presenceUserTeamId(): number | undefined {
    if (this.spectating) {
      return undefined;
    }

    if (this.isFaceit && this.faceitRoom) {
      const userId = this.profile.playerId;
      if (this.faceitRoom.teamA?.some((player: any) => player.id === userId)) {
        return 1;
      }
      if (this.faceitRoom.teamB?.some((player: any) => player.id === userId)) {
        return 2;
      }
    }

    return this.profile.teamId ?? undefined;
  }

  private get livePresenceOrderedScore(): [number, number] {
    const [leftTeamId, rightTeamId] = this.livePresenceOrderedTeamIds;

    return [
      this.livePresenceScoreByTeamId[leftTeamId] ?? 0,
      this.livePresenceScoreByTeamId[rightTeamId] ?? 0,
    ];
  }

  private get livePresenceOrderedTeamIds(): [number, number] {
    const competitorTeamIds = this.competitors.map((competitor) => competitor.teamId);
    const userTeamId = this.presenceUserTeamId;
    const leftTeamId =
      userTeamId && competitorTeamIds.includes(userTeamId) ? userTeamId : competitorTeamIds[0];
    const rightTeamId =
      competitorTeamIds.find((teamId) => teamId !== leftTeamId) ?? competitorTeamIds[1];

    return [leftTeamId, rightTeamId];
  }

  private get livePresenceTeamNames(): [string, string] {
    const [leftTeamId, rightTeamId] = this.livePresenceOrderedTeamIds;
    const leftTeam = this.competitors.find((competitor) => competitor.teamId === leftTeamId);
    const rightTeam = this.competitors.find((competitor) => competitor.teamId === rightTeamId);

    return [leftTeam?.team?.name ?? 'Team A', rightTeam?.team?.name ?? 'Team B'];
  }

  private updateLiveDiscordPresence(): void {
    const isDeathmatch = this.isDeathmatchCustomGame;
    const isChaos = this.isChaosCustomGame;

    DiscordPresence.update({
      chaos: isChaos,
      deathmatch: isDeathmatch,
      map: this.map,
      mode: DiscordPresence.PresenceMode.LIVE_MATCH,
      matchType: this.presenceMatchType,
      score: isDeathmatch ? undefined : this.livePresenceOrderedScore,
      spectating: this.spectating,
      teams:
        isDeathmatch || isChaos || this.presenceMatchType === 'faceit'
          ? undefined
          : this.livePresenceTeamNames,
    }).catch((error) => this.log.debug('Discord Rich Presence live match update failed', error));
  }

  private recordLivePresenceRound(payload: Scorebot.EventPayloadRoundOver): void {
    const { maxRounds, maxRoundsOvertime } = this.settings.matchRules;
    let invert = this.livePresenceHalf % 2 === 1;

    if (this.livePresenceRounds > maxRounds) {
      const roundsOvertime = this.livePresenceRounds - maxRounds;
      const overtimeCount = Math.ceil(roundsOvertime / maxRoundsOvertime);

      if (overtimeCount % 2 === 1) {
        invert = this.livePresenceHalf % 2 === 0;
      }
    }

    const winnerSideAtStart = invert ? 1 - payload.winner : payload.winner;
    const winnerTeamId =
      winnerSideAtStart === 0
        ? (this.sideTeamIds?.t ?? this.competitors[0]?.teamId)
        : (this.sideTeamIds?.ct ?? this.competitors[1]?.teamId);

    if (winnerTeamId != null) {
      this.livePresenceScoreByTeamId[winnerTeamId] =
        (this.livePresenceScoreByTeamId[winnerTeamId] ?? 0) + 1;
    }

    if (this.livePresenceRounds > maxRounds) {
      const roundsOvertime = this.livePresenceRounds - maxRounds;
      const overtimeRound = ((roundsOvertime - 1) % maxRoundsOvertime) + 1;

      if (overtimeRound === maxRoundsOvertime / 2 || overtimeRound === maxRoundsOvertime) {
        this.livePresenceHalf += 1;
      }
    } else if (this.livePresenceRounds === maxRounds / 2 || this.livePresenceRounds === maxRounds) {
      this.livePresenceHalf += 1;
    }

    this.livePresenceRounds += 1;
    this.updateLiveDiscordPresence();
  }

  /**
   * Determines whether overtime is allowed.
   *
   * @function
   */
  private get overtime() {
    if (this.isFaceit) {
      // FACEIT: use settings only
      return this.settings.matchRules.overtime;
    }

    // override if playoff match
    if (!this.match.competition.tier.groupSize) {
      return true;
    }

    return this.settings.matchRules.overtime;
  }

  /**
   * Gets the path to the resources folder depending
   * on the current runtime environment.
   *
   * @function
   */
  private get resourcesPath() {
    return process.env['NODE_ENV'] === 'cli' || is.dev()
      ? path.normalize(path.join(process.env.INIT_CWD, 'src/resources'))
      : process.resourcesPath;
  }

  /**
   * Gets the user's custom launch arguments.
   *
   * @function
   */
  private get userArgs() {
    if (this.settings.general.gameLaunchOptions) {
      return this.settings.general.gameLaunchOptions.split(' ');
    }

    return [];
  }

  /**
   * Resolves dedicated server root path.
   *
   * @function
   */
  private getDedicatedServerRoot() {
    return this.settings.general.dedicatedServerPath || 'E:/steamcmd/csgo-ds';
  }

  /**
   * Cleans up processes and other things after
   * closing the game server or client.
   *
   * @function
   */
  private async cleanup() {
    if (this.cleanupStarted) {
      return;
    }

    this.cleanupStarted = true;
    this.log.info('Cleaning up...');
    DiscordPresence.restoreNonLive().catch((error) =>
      this.log.debug('Discord Rich Presence restore failed', error),
    );

    await Promise.all(
      this.cleanupCallbacks.map(async (callback) => {
        try {
          await callback();
        } catch (error) {
          this.log.warn(error);
        }
      }),
    );

    // clean up connections to processes and/or files
    try {
      if (this.clientProcessMonitor) {
        clearInterval(this.clientProcessMonitor);
        this.clientProcessMonitor = undefined;
      }

      if (this.scorebot) {
        await this.scorebot.quit();
      }
      gameClientProcess = null;
    } catch (error) {
      this.log.warn(error);
    }

    const restorePath =
      this.settings.general.game === Constants.Game.CSGO
        ? path.join(this.getDedicatedServerRoot(), this.gameDir)
        : this.settings.general.gamePath
          ? path.join(this.settings.general.gamePath, this.baseDir, this.gameDir)
          : '';

    if (!restorePath) {
      this.log.warn('Skipping file restore because no restore path is configured');
      return;
    }

    // restore files
    try {
      return await FileManager.restore(restorePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'EBUSY') {
        this.log.warn(
          `Restore skipped due to locked files (server still using plugins): ${restorePath}`,
        );
        return;
      }

      throw error;
    }
  }

  /**
   * Generates the bot profile config (botprofile.db).
   *
   * @function
   */
  private async generateBotConfig() {
    const baseDir = path.join(this.getDedicatedServerRoot(), this.gameDir);
    const original = path.join(baseDir, this.botConfigFile); // e.g. "botprofile.db"
    const [home, away] = this.competitors;

    const homePlayers = home.team.players;
    const awayPlayers = away.team.players;
    const allPlayers = [...homePlayers, ...awayPlayers];
    await this.exportBotTemplatesJSON(allPlayers);

    const rendered = Sqrl.render(
      CSGO_BOTPROFILE_TEMPLATE,
      {
        home: homePlayers.map(this.generateBotDifficulty.bind(this)),
        away: awayPlayers.map(this.generateBotDifficulty.bind(this)),
      },
      { autoEscape: false },
    );

    await fs.promises.chmod(original, 0o666).catch((): void => undefined);
    await fs.promises.writeFile(original, rendered, 'utf8');
    await fs.promises.chmod(original, 0o444).catch((): void => undefined);
    this.log.info(`Generated botprofile at: ${original}`);
  }

  /**
   * Generates a single bot profile block (used in botprofile.db)
   * Includes LookAngle tuning values based on difficulty template.
   */
  private generateBotDifficulty(player: Server['competitors'][number]['team']['players'][number]) {
    const xp = new Bot.Exp(player);
    const template = xp.getBotTemplate();
    const difficulty = template.name;
    const voice = random(
      Constants.GameSettings.BOT_VOICEPITCH_MIN,
      Constants.GameSettings.BOT_VOICEPITCH_MAX,
    );

    // Determine weapon template based on role
    const weapon =
      player.role === Constants.PlayerRole.SNIPER
        ? Constants.WeaponTemplate.SNIPER
        : Constants.WeaponTemplate.RIFLE;

    // Determine personality (fallback for missing values)
    const personality = player.personality || Constants.PersonalityTemplate.RIFLE;

    // Lookup for LookAngle params by difficulty
    const lookAngleMap: Record<
      string,
      { normal: number; attack: number; stiff: number; damp: number }
    > = {
      [Constants.BotDifficulty.ABYSMAL]: {
        normal: 20000,
        attack: 9500,
        stiff: 600,
        damp: 35.0,
      },
      [Constants.BotDifficulty.NOTGOOD]: {
        normal: 20000,
        attack: 10500,
        stiff: 625,
        damp: 38.5,
      },
      [Constants.BotDifficulty.WORSE]: {
        normal: 20000,
        attack: 11500,
        stiff: 650,
        damp: 40.0,
      },
      [Constants.BotDifficulty.REALLYBAD]: {
        normal: 20000,
        attack: 11500,
        stiff: 675,
        damp: 42.0,
      },
      [Constants.BotDifficulty.POOR]: {
        normal: 20000,
        attack: 12500,
        stiff: 700,
        damp: 43.5,
      },
      [Constants.BotDifficulty.BAD]: {
        normal: 20000,
        attack: 19375,
        stiff: 910,
        damp: 45.5,
      },
      [Constants.BotDifficulty.LOW]: {
        normal: 20000,
        attack: 20925,
        stiff: 942.5,
        damp: 47.5,
      },
      [Constants.BotDifficulty.AVG]: {
        normal: 20000,
        attack: 22475,
        stiff: 1007.5,
        damp: 50.0,
      },
      [Constants.BotDifficulty.MEDIUM]: {
        normal: 20000,
        attack: 24025,
        stiff: 1040,
        damp: 53.0,
      },
      [Constants.BotDifficulty.SOLID]: {
        normal: 20000,
        attack: 25575,
        stiff: 1072.5,
        damp: 56.5,
      },
      [Constants.BotDifficulty.FRAGGER]: {
        normal: 20000,
        attack: 27125,
        stiff: 1105,
        damp: 58.0,
      },
      [Constants.BotDifficulty.STAR]: {
        normal: 20000,
        attack: 75000,
        stiff: 1500,
        damp: 60.0,
      },
    };

    const look = lookAngleMap[difficulty] || lookAngleMap[Constants.BotDifficulty.ABYSMAL];

    // Build bot profile string (with dynamic LookAngle values)
    return Dedent.dedent`
${difficulty}+${weapon}+${personality} "${player.name}"
        VoicePitch = ${voice}
        LookAngleMaxAccelNormal = ${look.normal.toFixed(1)}
        LookAngleMaxAccelAttacking = ${look.attack.toFixed(1)}
        LookAngleStiffnessAttacking = ${look.stiff.toFixed(1)}
        LookAngleDampingAttacking = ${look.damp.toFixed(1)}
End\n
`;
  }

  private async exportBotTemplatesJSON(players: any[]) {
    const exportData: Record<string, string> = {};

    for (const player of players) {
      const xp = new Bot.Exp(player);
      const difficulty = xp.getBotTemplate().name;
      exportData[player.name] = difficulty;
    }

    // Build the export path inside LIGA's local server directory
    const exportDir = path.join(
      process.env.APPDATA || '',
      'LIGA Pro Journey',
      'plugins',
      'csgo',
      'addons',
      'sourcemod',
      'configs',
    );

    await fs.promises.mkdir(exportDir, { recursive: true });

    const exportFile = path.join(exportDir, 'bot_templates.json');
    await fs.promises.writeFile(exportFile, JSON.stringify(exportData, null, 2), 'utf8');

    console.log(` Exported ${Object.keys(exportData).length} bot templates to ${exportFile}`);
  }

  /**
   * FACEIT helper: convert MatchPlayer → Server player-like object
   */
  private toServerPlayerFromMatchPlayer(p: any) {
    return {
      id: p.id,
      name: p.name,
      role: p.role ?? null,
      personality: p.personality ?? null,
      countryId: p.countryId,
      xp: p.xp ?? 0,
    } as any;
  }

  /**
   * Generates a SourceMod-compatible AWPers list file.
   * Stored under LIGA's plugin configs so it's auto-copied to the server.
   */
  private async generateAWPersFile() {
    const awpers = this.competitors
      .flatMap((c) => c.team.players)
      .filter((p) => p.role === Constants.PlayerRole.SNIPER);

    // Build VDF structure
    const lines = ['"AWPers"', '{'];
    for (const p of awpers) {
      lines.push(`    "${p.name}" {}`);
    }
    lines.push('}');

    // Ensure correct directory:
    const exportDir = path.join(
      process.env.APPDATA || '',
      'LIGA Pro Journey',
      'plugins',
      'csgo',
      'addons',
      'sourcemod',
      'configs',
    );

    // Make sure it exists
    fs.mkdirSync(exportDir, { recursive: true });

    const targetPath = path.join(exportDir, 'AWPers.txt');

    // Write the file
    fs.writeFileSync(targetPath, lines.join('\n'), 'utf-8');
    this.log.info(`[AWPers] File written to: ${targetPath}`);
  }

  /**
   * Patches the scoreboard so that it doesn't show BOT
   * in the prefix or ping column for the players.
   *
   * Since the prefix is controlled client-side we
   * cannot patch it from the SourceMod plugin.
   *
   * @note csgo only.
   * @function
   */
  private async generateScoreboardConfig() {
    if (!this.settings.general.gamePath) {
      this.log.warn('No gamePath set, skipping scoreboard language patch');
      return;
    }

    const original = path.join(
      this.settings.general.gamePath,
      this.baseDir,
      this.gameDir,
      Constants.GameSettings.CSGO_LANGUAGE_FILE,
    );
    const template = await fs.promises.readFile(original, 'utf16le');
    const content = template
      .replace(/"SFUI_bot_decorated_name"[\s]+"BOT %s1"/g, '"SFUI_bot_decorated_name" "%s1"')
      .replace(/"SFUI_scoreboard_lbl_bot"[\s]+"BOT"/g, '"SFUI_scoreboard_lbl_bot" "5"');
    return fs.promises.writeFile(original, content, 'utf16le');
  }

  /**
   * Generates the server configuration file and the bot command file (liga-bots.cfg).
   *
   * @function
   */
  private async generateServerConfig() {
    const dedicatedDir = this.getDedicatedServerRoot();
    if (!this.settings.general.dedicatedServerPath) {
      this.log.warn(
        `No dedicatedServerPath set, using fallback for cfg generation: ${dedicatedDir}`,
      );
    }

    const prisma = DatabaseClient.prisma;

    const user = await prisma.player.findUnique({
      where: { id: this.profile.playerId },
      select: { role: true },
    });

    const isCustomGame =
      this.match.competition.tier.slug === Constants.TierSlug.EXHIBITION_FRIENDLY;
    const isCustomGameIglMode =
      isCustomGame && !this.isDeathmatchCustomGame && Boolean(this.customGameOptions?.classic?.igl);
    const userCompetitor = this.competitors.find(
      (competitor) => competitor.teamId === this.profile.teamId,
    );
    const teamHasAwper = !!userCompetitor?.team?.players?.some(
      (player) =>
        player.role === Constants.UserRole.AWPER || player.role === Constants.PlayerRole.SNIPER,
    );
    const isUserAwper = user?.role === Constants.UserRole.AWPER;
    const shouldForceAwpForCustomGame = isCustomGame && !isCustomGameIglMode && !teamHasAwper;
    const chaosForceUserAwp = this.isChaosCustomGame
      ? Boolean(this.customGameOptions?.chaos?.forceUserAwp)
      : undefined;
    const shouldEnableAwp =
      chaosForceUserAwp !== undefined
        ? chaosForceUserAwp
        : !this.spectating && !isCustomGameIglMode && (isUserAwper || shouldForceAwpForCustomGame);
    const isAWP = shouldEnableAwp ? 1 : 0;
    const isM4A1 = !this.spectating && this.settings.gameSettings?.isM4A1 ? 1 : 0;
    const isUSP = !this.spectating && this.settings.gameSettings?.isUSP ? 1 : 0;
    const isCZ = !this.spectating && this.settings.gameSettings?.isCZ ? 1 : 0;
    const userIsIGL = !this.spectating && user?.role === Constants.UserRole.IGL;
    const isIGL = !this.isFaceit && (userIsIGL || isCustomGameIglMode) ? 1 : 0;
    const bot_defer_to_human_items = isIGL;
    const isLan = this.getIsLanMatch() ? 1 : 0;
    const deathmatchSettings = this.deathmatchServerSettings;
    const isChaos = !this.isFaceit && this.isChaosCustomGame ? 1 : 0;
    const customServerSettings =
      isCustomGame && this.customGameOptions?.mode !== 'deathmatch'
        ? this.customGameOptions?.serverSettings
        : undefined;
    const maxRounds = customServerSettings?.mpMaxRounds || this.settings.matchRules.maxRounds;
    const startMoney = customServerSettings?.mpStartMoney ?? 800;
    const freezeTime = customServerSettings?.mpFreezeTime ?? 8;
    const overtimeEnable = (customServerSettings?.mpOvertimeEnable ?? true) ? 1 : 0;
    const svCheats = customServerSettings?.svCheats ? 1 : 0;
    const hasCustomServerSettings = customServerSettings ? 1 : 0;

    // ------------------------------
    // 1) SERVER.CFG TEMPLATE + PATH
    // ------------------------------
    const serverTemplatePath = path.join(
      PluginManager.getPath(),
      this.gameDir,
      this.serverConfigFile, // e.g. "cfg/server.cfg"
    );
    const serverTemplate = await fs.promises.readFile(serverTemplatePath, 'utf8');

    const serverCfgPath = path.join(
      dedicatedDir,
      this.gameDir,
      this.serverConfigFile, // same "cfg/server.cfg"
    );

    await fs.promises.mkdir(path.dirname(serverCfgPath), { recursive: true });

    const [home, away] = this.competitors as any;

    // For FACEIT, sides may be randomized; map them to T/CT.
    let tTeam = home;
    let ctTeam = away;

    if (this.isFaceit && this.faceitSides) {
      const maybeT = this.competitors.find((c: any) => this.faceitSides?.[c.teamId] === 't');
      const maybeCT = this.competitors.find((c: any) => this.faceitSides?.[c.teamId] === 'ct');

      if (maybeT) tTeam = maybeT;
      if (maybeCT) ctTeam = maybeCT;
    }

    if (!this.isFaceit && !isCustomGame && !this.spectating && this.profile.teamId) {
      const userCompetitor = this.competitors.find(
        (competitor) => competitor.teamId === this.profile.teamId,
      ) as any;
      const enemyCompetitor = this.competitors.find(
        (competitor) => competitor.teamId !== this.profile.teamId,
      ) as any;

      if (userCompetitor && enemyCompetitor) {
        let userStartsT = Math.random() < 0.5;

        // BO1 is random. For BO3/BO5:
        // - user's pick => user starts T
        // - enemy pick => user starts CT
        // - decider => random
        if (this.match.games.length > 1 && this.match?.id) {
          try {
            const vetoEntries = await DatabaseClient.prisma.$queryRaw<
              Array<{ type: string; map: string; teamId: number | null }>
            >`SELECT "type", "map", "teamId" FROM "MatchVeto" WHERE "matchId" = ${this.match.id} ORDER BY "id" ASC`;

            const currentMap = this.matchGame?.map;
            const currentVeto = vetoEntries.find((entry) => entry.map === currentMap);
            const vetoType = currentVeto?.type?.toLowerCase();

            if (vetoType === Constants.MapVetoAction.PICK) {
              userStartsT = currentVeto?.teamId === this.profile.teamId;
            } else if (vetoType === Constants.MapVetoAction.DECIDER) {
              userStartsT = Math.random() < 0.5;
            } else if (currentVeto?.teamId != null) {
              userStartsT = currentVeto.teamId === this.profile.teamId;
            }
          } catch (error) {
            this.log.warn(
              'Unable to resolve side assignment from vetoes for match(id=%d): %s',
              this.match.id,
              (error as Error)?.message || 'unknown error',
            );
          }
        }

        tTeam = userStartsT ? userCompetitor : enemyCompetitor;
        ctTeam = userStartsT ? enemyCompetitor : userCompetitor;
      }
    }

    this.sideTeamIds = {
      t: tTeam.teamId,
      ct: ctTeam.teamId,
    };

    const humanteam = this.spectating
      ? 'any'
      : this.profile.teamId === tTeam.teamId
        ? 'T'
        : this.profile.teamId === ctTeam.teamId
          ? 'CT'
          : 'any';

    let tStats: any;
    let ctStats: any;

    if (!this.isFaceit) {
      [tStats, ctStats] = [
        this.match.competition.competitors.find((competitor) => competitor.teamId === tTeam.teamId),
        this.match.competition.competitors.find(
          (competitor) => competitor.teamId === ctTeam.teamId,
        ),
      ];
    }

    const resolveTeamBlazonName = async (
      team: { blazon?: string | null; slug?: string | null },
      fallback: string,
    ) => {
      const blazon = team.blazon?.trim();

      if (!blazon) {
        return fallback;
      }

      const match = /^(?<protocol>.+):\/\/(?<filePath>.+)$/g.exec(blazon);
      const filePath = match?.groups?.filePath || blazon;
      const blazonName = path.parse(filePath).name;

      if (!blazonName) {
        return fallback;
      }

      if (this.settings.general.game !== Constants.Game.CSGO) {
        return blazonName;
      }

      return this.resolveCSGOTeamLogoName(blazonName);
    };

    const shortnameT = await resolveTeamBlazonName(tTeam.team, tTeam.team.slug);
    const shortnameCT = await resolveTeamBlazonName(ctTeam.team, ctTeam.team.slug);
    const shouldUseDefaultTeamLogos =
      this.isDeathmatchCustomGame || this.isFaceit || this.isChaosCustomGame;
    const teamBranding = shouldUseDefaultTeamLogos
      ? {
          teamname_t: this.isFaceit || this.isChaosCustomGame ? tTeam.team.name : 'Terrorist',
          teamname_ct:
            this.isFaceit || this.isChaosCustomGame ? ctTeam.team.name : 'Counter Terrorist',
          teamflag_t: '',
          teamflag_ct: '',
          shortname_t: '',
          shortname_ct: '',
        }
      : {
          teamname_t: tTeam.team.name,
          teamname_ct: ctTeam.team.name,
          teamflag_t: tTeam.team.country?.code || 'EU',
          teamflag_ct: ctTeam.team.country?.code || 'EU',
          shortname_t: shortnameT,
          shortname_ct: shortnameCT,
        };

    const serverCfgData = this.isFaceit
      ? {
          demo: true,
          hostname: this.hostname,
          maxrounds: maxRounds,
          ot: +this.overtime,
          rcon_password: Constants.GameSettings.RCON_PASSWORD,
          teamname_t: teamBranding.teamname_t,
          teamname_ct: teamBranding.teamname_ct,
          gameover_delay: Constants.GameSettings.SERVER_CVAR_GAMEOVER_DELAY,
          spectating: +this.spectating,
          damage_prints: 0,
          isAWP,
          isM4A1,
          isUSP,
          isCZ,
          isFaceit: 1,
          isLan,
          isIGL,
          isChaos,
          bot_defer_to_human_items,
          isDeathmatch: deathmatchSettings.isDeathmatch,
          deathmatch_game_time: deathmatchSettings.gameTime,
          deathmatch_headshot_only: deathmatchSettings.headshotOnly,
          deathmatch_pistols_only: deathmatchSettings.pistolsOnly,
          deathmatch_force_buy: deathmatchSettings.forceBuy,

          match_stat: 'FACEIT PUG',
          teamflag_t: teamBranding.teamflag_t,
          teamflag_ct: teamBranding.teamflag_ct,
          shortname_t: teamBranding.shortname_t,
          shortname_ct: teamBranding.shortname_ct,
          stat_t: '',
          stat_ct: '',
          humanteam:
            this.faceitUserSide === 't' ? 'T' : this.faceitUserSide === 'ct' ? 'CT' : 'any',
        }
      : {
          demo: true,
          hostname: this.hostname,
          maxrounds: maxRounds,
          ot: +this.overtime,
          rcon_password: Constants.GameSettings.RCON_PASSWORD,
          teamname_t: teamBranding.teamname_t,
          teamname_ct: teamBranding.teamname_ct,
          gameover_delay: Constants.GameSettings.SERVER_CVAR_GAMEOVER_DELAY,
          spectating: +this.spectating,
          damage_prints: 0,
          isAWP,
          isM4A1,
          isUSP,
          isCZ,
          isFaceit: 0,
          isLan,
          isIGL,
          isChaos,
          bot_defer_to_human_items,
          isDeathmatch: deathmatchSettings.isDeathmatch,
          deathmatch_game_time: deathmatchSettings.gameTime,
          deathmatch_headshot_only: deathmatchSettings.headshotOnly,
          deathmatch_pistols_only: deathmatchSettings.pistolsOnly,
          deathmatch_force_buy: deathmatchSettings.forceBuy,
          humanteam,

          match_stat: isCustomGame ? 'Custom Games' : this.match.competition.tier.name,
          teamflag_t: teamBranding.teamflag_t,
          teamflag_ct: teamBranding.teamflag_ct,
          shortname_t: teamBranding.shortname_t,
          shortname_ct: teamBranding.shortname_ct,
          stat_t: tStats?.position ? Util.toOrdinalSuffix(tStats.position) : '',
          stat_ct: ctStats?.position ? Util.toOrdinalSuffix(ctStats.position) : '',
        };

    let serverCfgRendered = Sqrl.render(serverTemplate, serverCfgData, {
      autoEscape: false,
    });
    const upsertConVar = (content: string, name: string, value: string | number) => {
      const pattern = new RegExp(`^\\s*${name}\\s+\\S+.*$`, 'im');
      const line = `${name} "${value}"`;

      return pattern.test(content)
        ? content.replace(pattern, line)
        : content.replace(/\r?\n*$/, `\n${line}\n`);
    };

    serverCfgRendered = upsertConVar(serverCfgRendered, 'isLan', isLan);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'isCZ', isCZ);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'isIGL', isIGL);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'isChaos', isChaos);
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'bot_defer_to_human_items',
      bot_defer_to_human_items,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'isDeathmatch',
      deathmatchSettings.isDeathmatch,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'deathmatch_game_time',
      deathmatchSettings.gameTime,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'deathmatch_headshot_only',
      deathmatchSettings.headshotOnly,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'deathmatch_pistols_only',
      deathmatchSettings.pistolsOnly,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'deathmatch_force_buy',
      deathmatchSettings.forceBuy,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'liga_custom_game_server_settings',
      hasCustomServerSettings,
    );
    serverCfgRendered = upsertConVar(serverCfgRendered, 'liga_custom_game_mp_maxrounds', maxRounds);
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'liga_custom_game_mp_startmoney',
      startMoney,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'liga_custom_game_mp_freezetime',
      freezeTime,
    );
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'liga_custom_game_mp_overtime_enable',
      overtimeEnable,
    );
    serverCfgRendered = upsertConVar(serverCfgRendered, 'liga_custom_game_sv_cheats', svCheats);
    serverCfgRendered = upsertConVar(
      serverCfgRendered,
      'liga_faceit_short_matches',
      +(this.isFaceit && this.settings.matchRules.faceitShortMatches),
    );
    serverCfgRendered = upsertConVar(serverCfgRendered, 'mp_maxrounds', maxRounds);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'mp_startmoney', startMoney);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'mp_freezetime', freezeTime);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'mp_overtime_enable', overtimeEnable);
    serverCfgRendered = upsertConVar(serverCfgRendered, 'sv_cheats', svCheats);

    await fs.promises.writeFile(serverCfgPath, serverCfgRendered, 'utf8');
    this.log.info(`Generated server.cfg at: ${serverCfgPath}`);

    // -------------------------------------------
    // 2) LIGA-BOTS.CFG TEMPLATE + PATH (COMMANDS)
    // -------------------------------------------
    const botCmdTemplatePath = path.join(
      PluginManager.getPath(),
      this.gameDir,
      this.botCommandFile, // e.g. "cfg/liga-bots.cfg"
    );
    const botCmdTemplate = await fs.promises.readFile(botCmdTemplatePath, 'utf8');

    const botCmdPath = path.join(
      dedicatedDir,
      this.gameDir,
      this.botCommandFile, // same "cfg/liga-bots.cfg"
    );

    await fs.promises.mkdir(path.dirname(botCmdPath), { recursive: true });

    const bots = flatten(
      this.competitors.map((competitor) =>
        competitor.team.players.map((player) => {
          const xp = new Bot.Exp(player);

          const side =
            this.isFaceit && this.faceitSides
              ? this.faceitSides[competitor.teamId] || 't'
              : competitor.teamId === tTeam.teamId
                ? 't'
                : 'ct';
          return {
            difficulty: xp.getBotTemplate().difficulty,
            name: player.name,
            team: side,
          };
        }),
      ),
    );

    const botCmdRendered = Sqrl.render(botCmdTemplate, { bots }, { autoEscape: false });

    await fs.promises.writeFile(botCmdPath, botCmdRendered, 'utf8');
    this.log.info(`Generated ${this.botCommandFile} at: ${botCmdPath}`);
  }

  private getIsLanMatch() {
    if (this.isFaceit) {
      return false;
    }

    const tierSlug = this.match?.competition?.tier?.slug;

    if (tierSlug === Constants.TierSlug.EXHIBITION_FRIENDLY) {
      return true;
    }

    return LAN_TIER_SLUGS.has(tierSlug) || Boolean(this.match?.competition?.tier?.lan);
  }

  private async resolveCSGOTeamLogoName(blazonName: string) {
    const normalized = blazonName.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const words = blazonName
      .toLowerCase()
      .split(/[^a-z0-9]+/g)
      .filter(Boolean);
    const candidates = compact([blazonName.toLowerCase(), normalized.slice(0, 7)]);
    const academyIndex = words.indexOf('academy');

    if (academyIndex > 0) {
      const academyBase = words.slice(0, academyIndex).join('');
      candidates.push(
        `${academyBase.slice(0, 3)}acad`,
        `${academyBase.slice(0, 4)}aca`,
        `${academyBase.slice(0, 6)}a`,
      );
    }

    const logosDir = path.join(PluginManager.getPath(), this.gameDir, CSGO_TEAM_LOGOS_DIR);

    try {
      const logoNames = await fs.promises.readdir(logosDir);
      const logoStems = logoNames
        .filter((file) => path.extname(file).toLowerCase() === '.svg')
        .map((file) => path.parse(file).name.toLowerCase());

      const directMatch = candidates.find((candidate) => logoStems.includes(candidate));
      if (directMatch) {
        return directMatch;
      }

      const prefixMatches = logoStems.filter(
        (stem) => stem.length <= 7 && normalized.startsWith(stem),
      );
      const prefixMatch = prefixMatches.sort((a, b) => b.length - a.length)[0];
      if (prefixMatch) {
        return prefixMatch;
      }
    } catch (error) {
      this.log.warn(
        `Unable to inspect CS:GO team logo assets at ${logosDir}; using generated logo name: ${
          (error as Error)?.message || error
        }`,
      );
    }

    return normalized.slice(0, 7) || blazonName;
  }

  private async applyLanConVar() {
    if (!this.rcon) {
      return;
    }

    const isLan = this.getIsLanMatch() ? 1 : 0;
    await this.rcon.send(`isLan "${isLan}"`);
    this.log.info(`Applied isLan "${isLan}" over RCON.`);
  }

  private scheduleLanConVarReapply() {
    const delays = [1_000, 3_000, 6_000];

    for (const delay of delays) {
      setTimeout(() => {
        this.applyLanConVar().catch((error) => {
          this.log.warn(
            'Unable to apply isLan over RCON after %dms: %s',
            delay,
            (error as Error)?.message || 'unknown error',
          );
        });
      }, delay);
    }
  }

  /**
   * Gets the local ip address.
   *
   * @function
   */
  private getLocalIP() {
    const allAddresses: Array<string> = [];
    const interfaces = os.networkInterfaces();

    Object.keys(interfaces).forEach((name) => {
      interfaces[name].forEach((networkInterface) => {
        if (networkInterface.family !== 'IPv4') {
          return;
        }

        allAddresses.push(networkInterface.address);
      });
    });

    const [localAddress] = uniq(allAddresses.sort()).filter((IP) => IP !== '127.0.0.1');
    return localAddress;
  }

  /**
   * Gets the file path to a team's logo/blazon.
   *
   * @param uri       The uri of the logo/blazon.
   * @param useBase64 Return as a base64-encoded string.
   * @function
   */
  private async getTeamLogo(uri: string, useBase64 = true) {
    const { protocol, filePath } = /^(?<protocol>.+):\/\/(?<filePath>.+)/g.exec(uri).groups;

    if (!protocol || !filePath) {
      return '';
    }

    if (process.env['NODE_ENV'] === 'cli' && protocol === 'custom') {
      return '';
    }

    let logoPath = '';

    switch (protocol) {
      case 'resources':
        logoPath = path.join(this.resourcesPath, filePath);
        break;
      case 'custom':
      case 'uploads':
        logoPath =
          process.env['NODE_ENV'] === 'cli'
            ? path.join(process.env.APPDATA as string, 'LIGA Pro Journey', protocol, filePath)
            : path.join(app.getPath('userData'), protocol, filePath);
        break;
    }

    if (useBase64) {
      const MIME_TYPES: Record<string, string> = {
        '.svg': 'image/svg+xml',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
      };
      const ext = path.extname(logoPath);
      const base64 = await fs.promises.readFile(logoPath, { encoding: 'base64' });
      const mime = MIME_TYPES[ext.toLowerCase()];
      return `data:${mime};base64,${base64}`;
    }

    return logoPath;
  }

  /**
   * Triggers a one-time delayed steam://connect attempt after the
   * game process has already been launched.
   *
   * @function
   */
  private scheduleSteamConnectCSGOOnce() {
    const connectAddress = `${this.getLocalIP()}:${Constants.GameSettings.RCON_PORT}`;
    const connectURI = `steam://connect/${connectAddress}`;
    const handoffDelayMs = 15000;

    const openURI = (uri: string) => {
      if (is.osx()) {
        const process = spawn('open', [uri], { detached: true, stdio: 'ignore' });
        process.unref();
        return;
      }

      if (is.win()) {
        const process = spawn('cmd', ['/c', 'start', '', uri], { detached: true, stdio: 'ignore' });
        process.unref();
        return;
      }

      const process = spawn('xdg-open', [uri], { detached: true, stdio: 'ignore' });
      process.unref();
    };

    setTimeout(() => {
      if (gameClientProcess?.exitCode !== null) {
        this.log.warn(
          'Skipping delayed steam://connect because client process has already exited.',
        );
        return;
      }

      try {
        this.log.debug('Steam connect handoff after 30s: opening %s', connectURI);
        openURI(connectURI);
      } catch (error) {
        this.log.warn('Delayed steam://connect attempt failed: %s', error);
      }
    }, handoffDelayMs);
  }

  /**
   * Launches the CSGO game client.
   *
   * @function
   */
  private async launchClientCSGO() {
    this.clientLaunchedViaSteam = false;

    const resolvedSteamPath = this.settings.general.steamPath || (await discoverSteamPath());
    let gameLibrary = this.settings.general.gamePath;

    if (!gameLibrary) {
      try {
        gameLibrary = await discoverGamePath(
          this.settings.general.game,
          resolvedSteamPath || undefined,
        );
        this.settings.general.gamePath = gameLibrary;
      } catch (_) {
        // Keep the existing Steam launch fallback when the installation cannot be found.
      }
    }

    const clientConfigArgs: string[] = [];
    if (gameLibrary) {
      const source = path.join(this.resourcesPath, 'csgo', 'cfg', CSGO_CLIENT_CONFIG);
      const target = path.join(
        gameLibrary,
        Constants.GameSettings.CSGO_BASEDIR,
        Constants.GameSettings.CSGO_GAMEDIR,
        'cfg',
        CSGO_CLIENT_CONFIG,
      );
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(source, target);
      clientConfigArgs.push('+exec', CSGO_CLIENT_CONFIG);
      this.log.info(`Installed CS:GO client config: ${target}`);
    } else {
      this.log.warn('Unable to locate the CS:GO client; automatic slow reload binding was skipped.');
    }

    const defaultArgs = [
      '-insecure',
      '-novid',
      '-tickrate 128',
      '+rate',
      '786432',
      '+cl_updaterate',
      '128',
      '+cl_cmdrate',
      '128',
    ];

    const launchArgs = [...defaultArgs, ...this.userArgs, ...clientConfigArgs];

    if (is.osx()) {
      this.clientLaunchedViaSteam = true;
      gameClientProcess = spawn(
        'open',
        [`steam://rungameid/${Constants.GameSettings.CSGO_APPID}//'${launchArgs.join(' ')}'`],
        { shell: true },
      );
    } else {
      if (gameLibrary) {
        const gameInstallPath = path.join(gameLibrary, Constants.GameSettings.CSGO_BASEDIR);
        const gameExecutable = path.join(gameInstallPath, Constants.GameSettings.CSGO_EXE);

        try {
          await fs.promises.access(gameExecutable, fs.constants.F_OK);
          gameClientProcess = spawn(gameExecutable, launchArgs, { cwd: gameInstallPath });
        } catch (_) {
          this.log.warn(`CS:GO executable not found at: ${gameExecutable}`);
        }
      }

      if (!gameClientProcess) {
        const steamExecutable = resolvedSteamPath
          ? path.join(resolvedSteamPath, Constants.GameSettings.STEAM_EXE)
          : null;
        const steamArgs = [
          '-applaunch',
          Constants.GameSettings.CSGO_APPID.toString(),
          ...launchArgs,
        ];

        if (steamExecutable) {
          try {
            await fs.promises.access(steamExecutable, fs.constants.F_OK);
            this.clientLaunchedViaSteam = true;
            gameClientProcess = spawn(steamExecutable, steamArgs);
          } catch (_) {
            this.log.warn(`Steam executable not found at: ${steamExecutable}`);
          }
        }
      }

      if (!gameClientProcess) {
        throw new Error(
          'Unable to launch CS:GO client. Neither csgo.exe nor steam.exe could be started.',
        );
      }
    }

    this.log.debug(gameClientProcess.spawnargs);
    return Promise.resolve();
  }

  private scheduleClientProcessMonitorCSGO() {
    const clientExecutable = Constants.GameSettings.CSGO_EXE;

    const isClientRunning = async () => {
      try {
        const { stdout } = await exec(`tasklist /FI "IMAGENAME eq ${clientExecutable}"`);
        return stdout.includes(clientExecutable);
      } catch (error) {
        this.log.warn('Unable to inspect CS:GO process state: %s', error);
        return false;
      }
    };

    this.clientProcessMonitor = setInterval(async () => {
      const running = await isClientRunning();

      if (running) {
        this.clientProcessSeen = true;
        return;
      }

      if (this.clientProcessSeen) {
        this.log.info('Detected CS:GO client exit.');
        await this.cleanup();
      }
    }, 500);
    this.clientProcessMonitor.unref?.();
  }

  /**
   * Waits for the server to create a fresh log file newer than the
   * provided timestamp.
   *
   * @function
   */
  private async waitForLogFile(logRoot: string, markerTime: Date) {
    const retryIntervalMs = 500;
    const configuredTimeoutSeconds = Number(this.settings.general.gameLaunchTimeout);
    const timeoutSeconds = Number.isFinite(configuredTimeoutSeconds)
      ? Math.max(1, configuredTimeoutSeconds)
      : 10;
    const maxAttempts = Math.ceil((timeoutSeconds * 1000) / retryIntervalMs);

    for (let logsRetryNum = 0; logsRetryNum < maxAttempts; logsRetryNum++) {
      this.log.debug('Waiting for new server log file (attempt #%d)...', logsRetryNum + 1);

      const logFilePath = await getGameLogFile(this.settings.general.game, logRoot, {
        preferredPort: Constants.GameSettings.RCON_PORT,
        minMtimeMs: markerTime.getTime(),
      });

      if (!logFilePath) {
        await Util.sleep(retryIntervalMs);
        continue;
      }

      const logFileStat = await fs.promises.stat(logFilePath);

      if (logFileStat.mtime <= markerTime) {
        await Util.sleep(retryIntervalMs);
        continue;
      }

      const isClosed = await isLikelyClosedLogFile(logFilePath);

      if (isClosed) {
        this.log.debug(`Skipping closed log candidate: ${logFilePath}`);
        await Util.sleep(retryIntervalMs);
        continue;
      }

      this.log.debug('Found %s!', logFilePath);
      return logFilePath;
    }

    throw new Error(`Could not find log file or one that is newer than ${markerTime.toString()}.`);
  }

  private launchServerCSGO() {
    const serverRoot = this.getDedicatedServerRoot();
    const serverExe = path.join(serverRoot, 'srcds.exe');
    const serverCfg = 'server.cfg';

    const args = [
      '-console',
      '-usercon',
      '-insecure',
      '-tickrate 128',
      '+sv_minupdaterate',
      '128',
      '+sv_maxupdaterate',
      '128',
      '+sv_mincmdrate',
      '128',
      '+sv_maxcmdrate',
      '128',
      '+sv_minrate',
      '786432',
      '+sv_maxrate',
      '0',
      '-maxplayers_override',
      this.deathmatchServerSettings.playerLimit.toString(),
      '-game',
      'csgo',
      '+game_type',
      '0',
      '+game_mode',
      '1',
      '-port',
      Constants.GameSettings.RCON_PORT.toString(),
      '+exec',
      serverCfg,
      '+map',
      Util.convertMapPool(this.map, this.settings.general.game),
      '+rcon_password',
      Constants.GameSettings.RCON_PASSWORD,
    ];

    const srcdsCommand = `"${serverExe}" ${args.join(' ')}`;

    const serverDrive = path.parse(serverRoot).root.replace(/[\\/]+$/, '');
    const cmdString = `${serverDrive} && cd /d "${path.join(
      serverRoot,
      'csgo',
    )}" && ${srcdsCommand}`;

    spawn('cmd.exe', ['/c', 'start', '""', 'cmd', '/c', cmdString], {
      detached: true,
      windowsHide: false,
      shell: true,
    });
  }

  /**
   * Sets up and configures the files that are
   * necessary for the game server to run.
   *
   * @function
   */
  private async prepare() {
    const localGameDir = this.gameDir;
    const from = path.join(PluginManager.getPath(), localGameDir);

    // decide where to copy files to
    // if game is CS:GO, use dedicated server path instead of client path
    const isDedicated = this.settings.general.game === Constants.Game.CSGO;
    const dedicatedServerPath = this.getDedicatedServerRoot();

    const to = isDedicated
      ? path.join(dedicatedServerPath, 'csgo')
      : path.join(this.settings.general.gamePath, this.baseDir, this.gameDir);

    this.log.info(`Preparing server files from: ${from}`);
    this.log.info(`Copying to: ${to}`);

    if (this.settings.general.game === Constants.Game.CSGO) {
      const [home, away] = this.competitors;
      const allPlayers = [...home.team.players, ...away.team.players];
      await this.exportBotTemplatesJSON(allPlayers);
      await this.generateAWPersFile();
    }

    // find and extract zip files
    const zipFiles = await glob('**/*.zip', { cwd: from });
    await Promise.all(zipFiles.map((file) => FileManager.extract(path.join(from, file), to)));

    // copy plain files
    await FileManager.copy(
      '**/!(*.zip)',
      from,
      to,
      true,
      this.settings.general.game === Constants.Game.CSGO
        ? [
            `${CSGO_TEAM_LOGOS_DIR}/**`,
            this.botConfigFile,
            CSGO_BOT_STUFF_PLUGIN,
            CSGO_BOT_STUFF_DM_PLUGIN,
          ]
        : [],
    );

    // CS:GO client + server both require steam.inf from plugin package.
    if (this.settings.general.game === Constants.Game.CSGO) {
      await this.copySelectedBotStuffPlugin(from, to);
      await this.copyCSGOTeamLogosToClient(from);
      await this.copySteamInfForCSGO(from);
    }

    // generate server and bot configs
    await this.generateServerConfig();
    await this.generateBotConfig();

    // configure game files
    await this.generateScoreboardConfig();

    this.log.info('Server preparation complete.');
  }

  /**
   * Selects the BetterBotsPlus plugin variant for the active mode.
   *
   * @param from Source plugins/csgo directory.
   * @param to Target server csgo directory.
   * @function
   */
  private async copySelectedBotStuffPlugin(from: string, to: string) {
    const sourceRelativePath = this.isDeathmatchCustomGame
      ? CSGO_BOT_STUFF_DM_PLUGIN
      : CSGO_BOT_STUFF_PLUGIN;
    const source = path.join(from, sourceRelativePath);
    const target = path.join(to, CSGO_BOT_STUFF_PLUGIN);
    const targetBak = `${target}.bak`;

    try {
      await fs.promises.access(source, fs.constants.F_OK);
    } catch (_) {
      const error = new Error('Selected bot_stuff plugin is missing') as NodeJS.ErrnoException;
      error.code = Constants.ErrorCode.EINVAL;
      error.path = source;
      throw error;
    }

    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    try {
      await fs.promises.access(target, fs.constants.F_OK);
      await fs.promises.access(targetBak, fs.constants.F_OK);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).path === targetBak) {
        await fs.promises.copyFile(target, targetBak);
      }
    }

    await fs.promises.copyFile(source, target);
    this.log.info(
      `Copied bot_stuff plugin for ${
        this.isDeathmatchCustomGame ? 'deathmatch' : 'standard'
      } mode: ${source} -> ${target}`,
    );
  }

  /**
   * Copies CS:GO team logo SVGs into the client install so
   * `mp_teamlogo_*` can resolve custom tournament team logos.
   *
   * @param from Source plugins/csgo directory.
   * @function
   */
  private async copyCSGOTeamLogosToClient(from: string) {
    if (!this.settings.general.gamePath) {
      this.log.warn('No gamePath set; skipping CS:GO client team logo copy.');
      return;
    }

    const source = path.join(from, CSGO_TEAM_LOGOS_DIR);

    try {
      await fs.promises.access(source, fs.constants.F_OK);
    } catch (_) {
      this.log.warn(`CS:GO team logos not found in plugin source: ${source}`);
      return;
    }

    const target = path.join(
      this.settings.general.gamePath,
      Constants.GameSettings.CSGO_BASEDIR,
      Constants.GameSettings.CSGO_GAMEDIR,
    );

    await FileManager.copy(`${CSGO_TEAM_LOGOS_DIR}/**/*.svg`, from, target, false);
    this.log.info(`Copied CS:GO team logos to client: ${path.join(target, CSGO_TEAM_LOGOS_DIR)}`);
  }

  /**
   * Copies CS:GO `steam.inf` from the plugin package into both
   * the dedicated server and client game directories.
   *
   * @param from Source plugins/csgo directory.
   * @function
   */
  private async copySteamInfForCSGO(from: string) {
    const steamInfName = 'steam.inf';
    const source = path.join(from, steamInfName);

    try {
      await fs.promises.access(source, fs.constants.F_OK);
    } catch (_) {
      this.log.warn(`steam.inf not found in plugin source: ${source}`);
      return;
    }

    const targets = [
      path.join(this.getDedicatedServerRoot(), Constants.GameSettings.CSGO_GAMEDIR, steamInfName),
    ];

    if (this.settings.general.gamePath) {
      targets.push(
        path.join(
          this.settings.general.gamePath,
          Constants.GameSettings.CSGO_BASEDIR,
          Constants.GameSettings.CSGO_GAMEDIR,
          steamInfName,
        ),
      );
    } else {
      this.log.warn('No gamePath set; skipping client steam.inf copy.');
    }

    for (const target of targets) {
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(source, target);
      this.log.info(`Copied steam.inf to: ${target}`);
    }
  }

  /**
   * Starts the game client.
   *
   *
   *
   * @function
   */
  public async start(): Promise<void> {
    const logWaitMarkerTime = new Date();

    await this.notifyProgress('PREPARING_MATCH');

    if (this.settings.general.gamePath) {
      const gameExecutable = getGameExecutable(
        this.settings.general.game,
        this.settings.general.gamePath,
      );

      try {
        await fs.promises.access(gameExecutable, fs.constants.F_OK);
      } catch (_) {
        const error = new Error('Game Library Path is set incorrectly') as NodeJS.ErrnoException;
        error.code = Constants.ErrorCode.EINVAL;
        error.path = this.settings.general.gamePath;
        throw error;
      }
    }

    if (
      this.settings.general.game === Constants.Game.CSGO &&
      !this.settings.general.dedicatedServerPath
    ) {
      try {
        this.settings.general.dedicatedServerPath = await discoverDedicatedServerPath(
          this.settings.general.steamPath || undefined,
        );
      } catch (_) {
        this.log.warn(
          `Falling back to default dedicated server path: ${this.getDedicatedServerRoot()}`,
        );
      }
    }

    if (this.settings.general.game === Constants.Game.CSGO && !this.settings.general.gamePath) {
      try {
        this.settings.general.gamePath = await discoverGamePath(
          this.settings.general.game,
          this.settings.general.steamPath || undefined,
        );
      } catch (_) {
        this.log.warn(
          'Unable to auto-detect gamePath for CS:GO client launch; Steam fallback will be used.',
        );
      }
    }

    // 1) Prepare files / plugins / cfgs
    await this.notifyProgress('COPYING_FILES');
    await this.prepare();

    // 2) Launch server
    await this.notifyProgress('STARTING_SERVER');
    this.launchServerCSGO();

    // 3) Connect to RCON (server)
    await this.notifyProgress('CONNECTING_SERVER');
    this.rcon = new RCON.Client(
      this.getLocalIP(),
      Constants.GameSettings.RCON_PORT,
      Constants.GameSettings.RCON_PASSWORD,
      {
        tcp: true,
        retryMax: Constants.GameSettings.RCON_MAX_ATTEMPTS,
      },
    );

    try {
      await this.rcon.init();
      await this.applyLanConVar();
      this.scheduleLanConVarReapply();
    } catch (error) {
      this.log.warn(error);
    }

    // 4) Resolve active server log file before issuing +connect
    const logRoot =
      this.settings.general.game === Constants.Game.CSGO
        ? // Prefer dedicated server logs for CS:GO score parsing and
          // fallback to game path if needed.
          this.settings.general.dedicatedServerPath || this.settings.general.gamePath
        : this.settings.general.gamePath;

    await this.notifyProgress('WAITING_FOR_SERVER');
    const logFile = await this.waitForLogFile(logRoot, logWaitMarkerTime);

    // 5) now launch the client (after server log is ready)
    await this.notifyProgress('STARTING_CLIENT');
    await this.launchClientCSGO();
    this.scheduleClientProcessMonitorCSGO();

    // 5b) Perform one delayed steam://connect handoff after client launch.
    // We intentionally avoid startup +connect to prevent overlapping connect
    // attempts while loading, which can destabilize some client installs.
    this.scheduleSteamConnectCSGOOnce();

    // 6) Attach client process handlers
    if (gameClientProcess) {
      gameClientProcess.on('error', (error) => {
        this.log.error(error);
      });

      // Steam launcher processes can exit immediately after handoff to the game.
      // Do not interpret that launcher exit as match shutdown.
      if (!this.clientLaunchedViaSteam) {
        gameClientProcess.on('close', this.cleanup.bind(this));
      }
    }

    // 7) Start scorebot on the selected log file
    this.log.info(`Scorebot watching log file: ${logFile}`);
    await this.notifyProgress('WATCHING_MATCH');

    this.scorebot = new Scorebot.Watcher(logFile);

    const handleClientConnected = () => {
      this.notifyClientConnected().catch((error) => this.log.warn(error));
    };

    this.scorebot.once(Scorebot.EventIdentifier.PLAYER_CONNECTED, handleClientConnected);
    this.scorebot.once(Scorebot.EventIdentifier.PLAYER_ENTERED, handleClientConnected);
    this.scorebot.on(Scorebot.EventIdentifier.PLAYER_ENTERED, (payload) => {
      if (!this.isFaceit || payload.steamId === 'BOT' || payload.steamId === 'Console') {
        return;
      }

      this.faceitUserServerId = payload.serverId;
    });

    try {
      await this.scorebot.start();
    } catch (error) {
      this.log.error(error);
      throw error;
    }

    this.livePresenceHalf = 0;
    this.livePresenceRounds = 1;
    this.livePresenceScoreByTeamId = Object.fromEntries(
      this.competitors.map((competitor) => [competitor.teamId, 0]),
    );
    this.updateLiveDiscordPresence();

    // 8) Push events into in-memory buffer
    this.scorebot.on(Scorebot.EventIdentifier.PLAYER_ASSISTED, (payload) =>
      this.scorebotEvents.push({ type: Scorebot.EventIdentifier.PLAYER_ASSISTED, payload }),
    );
    this.scorebot.on(Scorebot.EventIdentifier.PLAYER_KILLED, (payload) =>
      this.scorebotEvents.push({ type: Scorebot.EventIdentifier.PLAYER_KILLED, payload }),
    );
    this.scorebot.on(Scorebot.EventIdentifier.ROUND_OVER, (payload) => {
      this.scorebotEvents.push({ type: Scorebot.EventIdentifier.ROUND_OVER, payload });
      this.recordLivePresenceRound(payload);
    });

    // 9) Resolve when GAME_OVER fires, reject if cleanup happens first.
    return new Promise((resolve, reject) => {
      let settled = false;

      this.onCleanup(() => {
        if (settled) {
          return;
        }

        settled = true;
        const error = new Error('The match was abandoned.') as NodeJS.ErrnoException;
        error.code = Constants.ErrorCode.EABANDONED;
        reject(error);
      });

      this.scorebot.on(Scorebot.EventIdentifier.SERVER_LOG_CLOSED, () => {
        if (settled) {
          return;
        }

        settled = true;
        this.cleanup().catch((cleanupError) => this.log.warn(cleanupError));
        const error = new Error('The match was abandoned.') as NodeJS.ErrnoException;
        error.code = Constants.ErrorCode.EABANDONED;
        reject(error);
      });

      this.scorebot.on(Scorebot.EventIdentifier.GAME_OVER, async (payload) => {
        if (settled) {
          return;
        }

        settled = true;

        // In CS:GO we delay + adjust score ordering for OT
        if (true) {
          await Util.sleep(Constants.GameSettings.SERVER_CVAR_GAMEOVER_DELAY * 1000);

          const totalRoundsPlayed = payload.score.reduce((a, b) => a + b, 0);
          if (totalRoundsPlayed > this.settings.matchRules.maxRounds) {
            const totalRoundsOvertime = totalRoundsPlayed - this.settings.matchRules.maxRounds;
            const overtimeCount = Math.ceil(
              totalRoundsOvertime / this.settings.matchRules.maxRoundsOvertime,
            );

            // odd overtime segments → swap reported scores
            if (overtimeCount % 2 === 1) {
              payload.score.reverse();
            }
          }
        }
        if (gameClientProcess && !gameClientProcess.killed) {
          try {
            gameClientProcess.kill();
          } catch (e) {}
        }
        this.log.info('Final result: %O', payload);
        this.result = payload;
        DiscordPresence.restoreNonLive().catch((error) =>
          this.log.debug('Discord Rich Presence restore failed', error),
        );
        resolve();
      });
    });
  }

  private async notifyClientConnected() {
    if (this.clientConnected) {
      return;
    }

    this.clientConnected = true;
    this.log.info('Client connected to server.');

    await Promise.all(
      this.clientConnectedCallbacks.map(async (callback) => {
        try {
          await callback();
        } catch (error) {
          this.log.warn(error);
        }
      }),
    );
  }

  public onCleanup(callback: () => Promise<void> | void) {
    this.cleanupCallbacks.push(callback);
  }

  public onProgress(callback: (status: string) => Promise<void> | void) {
    this.progressCallbacks.push(callback);
  }

  public onClientConnected(callback: () => Promise<void> | void) {
    this.clientConnectedCallbacks.push(callback);
  }

  private async notifyProgress(status: string) {
    await Promise.all(
      this.progressCallbacks.map(async (callback) => {
        try {
          await callback(status);
        } catch (error) {
          this.log.warn(error);
        }
      }),
    );
  }
}

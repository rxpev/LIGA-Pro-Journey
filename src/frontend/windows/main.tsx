/**
 * The application's main window.
 *
 * @module
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import Routes from '@liga/frontend/routes';
import { format as formatDate } from 'date-fns';
import { Toast, Toaster, toast } from 'react-hot-toast';
import {
  FaBars,
  FaCaretDown,
  FaChevronRight,
  FaExclamationTriangle,
  FaHome,
  FaRegEnvelope,
} from 'react-icons/fa';
import { Constants, Eagers, Util } from '@liga/shared';
import { cx, getTeamHue } from '@liga/frontend/lib';
import { AppStateContext, AppStateProvider } from '@liga/frontend/redux';
import { useAudio, useLoopingAudio, useTheme, useTranslation } from '@liga/frontend/hooks';
import {
  AnimatedOutlet,
  BenchedTeamReveal,
  type BenchedTeamRevealData,
  Confetti,
  Image,
  JoinedTeamReveal,
  TournamentReveal,
  type TournamentRevealData,
} from '@liga/frontend/components';
import awperIcon from '@liga/frontend/assets/awper.png';
import riflerIcon from '@liga/frontend/assets/rifler.png';
import iglIcon from '@liga/frontend/assets/igl.png';
import {
  continentsUpdate,
  emailsUpdate,
  profileUpdate,
  appStatusUpdate,
  localeUpdate,
  play,
  shortlistUpdate,
} from '@liga/frontend/redux/actions';
import {
  createMemoryRouter,
  RouterProvider,
  useLocation,
  useNavigate,
  useMatch,
  PathMatch,
  Link,
} from 'react-router-dom';
import InAppModal from './in-app-modal';
import '@liga/frontend/assets/styles.css';
import { DevtoolsOverlay, devtoolsEnabled } from '@liga/devtools/frontend';

/** @constant */
const ROLE_LABELS: Record<string, string> = {
  RIFLER: 'Rifler',
  AWPER: 'AWPer',
  IGL: 'IGL',
};

const ROLE_COLOR_CLASSES: Record<string, string> = {
  RIFLER: 'text-blue-300',
  AWPER: 'text-purple-300',
  IGL: 'text-green-300',
};

const ROLE_ICON_SRC: Record<string, string> = {
  AWPER: awperIcon,
  RIFLER: riflerIcon,
  IGL: iglIcon,
};

const ROLE_BADGE_CLASSES: Record<string, string> = {
  AWPER: 'bg-purple-300',
  RIFLER: 'bg-blue-300',
  IGL: 'bg-green-300',
};

/** @constant */
const SETTINGS_VALIDATE_FREQUENCY = 5000;

/** @constant */
const MAIN_MENU_RELEASE_DELAY = 700;

/** @constant */
const CALENDAR_CLOSE_CLICK_DELAY = 700;

/**
 * Configure routes.
 *
 * @constant
 */
const routes = createMemoryRouter([
  {
    path: '/',
    element: <Root />,
    children: [
      // standalone routes
      {
        element: <Routes.Main.Dashboard />,
        index: true,
      },
      {
        path: '/inbox',
        element: <Routes.Main.Inbox />,
      },
      {
        path: '/news',
        element: <Routes.Main.News />,
      },
      {
        path: '/squad',
        element: <Routes.Main.Squad />,
      },
      {
        path: '/calendar',
        element: <Routes.Main.Calendar />,
      },
      {
        path: '/stats',
        element: <Routes.Main.Stats />,
      },
      {
        path: '/faceit',
        element: <Routes.Main.Faceit />,
      },
      {
        path: '/faceit/rankings',
        element: <Routes.Main.FaceitRankings />,
      },
      {
        path: '/faceit/detailed-statistics',
        element: <Routes.Main.FaceitDetailedStatistics />,
      },

      // composite routes
      {
        path: '/competitions',
        element: <Routes.Main.Competitions.Competitions />,
        children: [
          {
            element: <Routes.Main.Competitions.Overview />,
            index: true,
          },
          {
            path: 'results',
            element: <Routes.Main.Competitions.Overview />,
          },
          {
            path: 'statistics',
            element: <Routes.Main.Competitions.Overview />,
          },
          {
            path: 'participants',
            element: <Routes.Main.Competitions.Overview />,
          },
          {
            path: 'news',
            element: <Routes.Main.Competitions.Overview />,
          },
        ],
      },
      {
        path: '/teams',
        element: <Routes.Main.Teams.Teams />,
        children: [
          {
            element: <Routes.Main.Teams.Roster />,
            index: true,
          },
          {
            path: 'roster',
            element: <Routes.Main.Teams.Roster />,
          },
          {
            path: 'matches',
            element: <Routes.Main.Teams.Matches />,
          },
          {
            path: 'events',
            element: <Routes.Main.Teams.Events />,
          },
          {
            path: 'achievements',
            element: <Routes.Main.Teams.Achievements />,
          },
          {
            path: 'history',
            element: <Routes.Main.Teams.History />,
          },
          {
            path: 'news',
            element: <Routes.Main.Teams.News />,
          },
        ],
      },
    ],
  },
]);

/**
 * Custom toast for incoming e-mail notifications.
 *
 * @param props       Root props.
 * @param props.email The email payload.
 * @function
 */
function ToastEmail(
  props: Toast & {
    email: Parameters<typeof emailsUpdate>[number][number];
    onOpen: () => void;
  },
) {
  const teammateAvatar = props.email.from.role?.match(/\[avatar:([^\]]+)\]/)?.[1];
  const playerId = Number(props.email.from.role?.match(/\[player:(\d+)\]/)?.[1]);
  const isTeamSender = props.email.from.role === 'Management Board';
  const teamName = props.email.from.team?.name;
  const fallbackAvatar = isTeamSender
    ? props.email.from.team?.blazon || 'resources://blazonry/noteam.svg'
    : teammateAvatar
      ? decodeURIComponent(teammateAvatar)
      : `resources://coaches/${props.email.from.name === 'T.c' ? 'tc' : props.email.from.name}.png`;
  const [avatar, setAvatar] = React.useState(fallbackAvatar);
  const teamHue = teamName ? getTeamHue(teamName) : 0;
  const complementaryTeamHue = (teamHue + 180) % 360;

  React.useEffect(() => {
    if (!Number.isInteger(playerId) || teammateAvatar) return;

    api.players
      .all({ where: { id: playerId }, select: { avatar: true } })
      .then(([player]) => player?.avatar && setAvatar(player.avatar));
  }, [playerId, teammateAvatar]);

  return (
    <button type="button" className="new-message-toast" onClick={props.onOpen}>
      <figure className="new-message-toast__avatar">
        <img
          src={avatar}
          alt=""
          style={
            isTeamSender && teamName
              ? {
                  background: `linear-gradient(135deg, hsl(${teamHue} 55% 25%) 0%, hsl(${complementaryTeamHue} 45% 12%) 100%)`,
                  boxShadow: `inset 0 0 0 1px hsl(${teamHue} 65% 58% / 0.35)`,
                  padding: '0.35rem',
                }
              : undefined
          }
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = isTeamSender
              ? 'resources://blazonry/noteam.svg'
              : 'resources://avatars/empty.png';
          }}
        />
      </figure>
      <span className="new-message-toast__divider" aria-hidden="true" />
      <span className="new-message-toast__mail" aria-hidden="true">
        <FaRegEnvelope />
        <span />
      </span>
      <p className="new-message-toast__copy">
        <strong>New Message</strong>
        <small>from {props.email.from.name}</small>
      </p>
      <FaChevronRight className="new-message-toast__chevron" aria-hidden="true" />
    </button>
  );
}

/**
 * The root component.
 *
 * @component
 */
function Root() {
  const { dispatch, state } = React.useContext(AppStateContext);
  const navigate = useNavigate();
  const location = useLocation();
  const t = useTranslation('components');
  const [calendarClosePromptVisible, setCalendarClosePromptVisible] = React.useState(false);
  const audioHover = useAudio('button-hover.wav');
  const audioClick = useAudio('button-click-inapp.wav');
  const audioRelease = useAudio('button-release.wav');
  const audioNegativeAlert = useAudio('negative-alert.wav');
  const audioNotification = useAudio('notification.wav');
  const [hasUnreadNews, setHasUnreadNews] = React.useState(false);
  const [trialReveal, setTrialReveal] = React.useState<{
    email: (typeof state.emails)[number];
    teamName: string;
    teamBlazon?: string | null;
    series: number;
  } | null>(null);
  const [tournamentReveal, setTournamentReveal] = React.useState<TournamentRevealData | null>(null);
  const [benchedReveal, setBenchedReveal] = React.useState<BenchedTeamRevealData | null>(null);

  React.useEffect(() => {
    const showTrialReveal = (event: Event) => {
      setTrialReveal((event as CustomEvent<NonNullable<typeof trialReveal>>).detail);
    };
    window.addEventListener('liga:trial-reveal', showTrialReveal);
    return () => window.removeEventListener('liga:trial-reveal', showTrialReveal);
  }, []);

  const completeTrialReveal = React.useCallback(async () => {
    if (!trialReveal) return;
    const { email } = trialReveal;
    setTrialReveal(null);
    window.dispatchEvent(new CustomEvent('liga:trial-coach-typing', { detail: true }));
    const coachDialogueId = Math.max(...email.dialogues.map((dialogue) => dialogue.id));
    dispatch(
      emailsUpdate([
        {
          ...email,
          dialogues: email.dialogues.filter((dialogue) => dialogue.id !== coachDialogueId),
        },
      ]),
    );
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
    dispatch(emailsUpdate([email]));
    window.dispatchEvent(new CustomEvent('liga:trial-coach-typing', { detail: false }));
  }, [dispatch, trialReveal]);

  const completeTournamentReveal = React.useCallback(() => {
    if (!tournamentReveal) return;

    const { postgameMatchId, fireworks } = tournamentReveal;
    setTournamentReveal(null);
    api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
      target: '/postgame',
      payload: postgameMatchId,
      fireworks,
    });
  }, [tournamentReveal]);

  const completeBenchedReveal = React.useCallback(() => setBenchedReveal(null), []);

  React.useEffect(() => {
    const removeClosePromptListener = api.ipc.on(Constants.IPCRoute.CALENDAR_CONFIRM_CLOSE, () => {
      audioNegativeAlert();
      setCalendarClosePromptVisible(true);
    });

    return () => {
      removeClosePromptListener();
    };
  }, []);

  React.useEffect(() => {
    const interactiveSelector = [
      'button',
      'a',
      '[role="button"]',
      'input[type="button"]',
      'input[type="submit"]',
      'input[type="checkbox"]',
      'input[type="radio"]',
      'select',
      '.cursor-pointer',
    ].join(',');
    const getInteractiveElement = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>(interactiveSelector) : null;
    const canPlayInteractionSound = (element: HTMLElement | null) =>
      !!element &&
      !element.closest('#in-app-modal') &&
      element.dataset.interactionSound !== 'none' &&
      !element.matches(':disabled, [aria-disabled="true"], .menu-disabled');
    const canPlayInteractionHoverSound = (element: HTMLElement | null) =>
      canPlayInteractionSound(element) &&
      element.closest<HTMLElement>('[data-interaction-hover-sound="none"]') == null;
    const onInteractionHover = (event: MouseEvent) => {
      const element = getInteractiveElement(event.target);

      if (
        !canPlayInteractionHoverSound(element) ||
        (event.relatedTarget instanceof Node && element.contains(event.relatedTarget))
      ) {
        return;
      }

      audioHover();
    };
    const onInteractionDown = (event: MouseEvent) => {
      const element = getInteractiveElement(event.target);

      if (event.button !== 0 || !canPlayInteractionSound(element)) {
        return;
      }

      if (element.dataset.interactionSound === 'back') {
        audioRelease();
        return;
      }

      audioClick();
    };
    const onMouseNavigate = (event: MouseEvent) => {
      if (event.button === 3) {
        event.preventDefault();
        audioRelease();
        navigate(-1);
      } else if (event.button === 4) {
        event.preventDefault();
        navigate(1);
      }
    };

    document.addEventListener('mouseover', onInteractionHover);
    document.addEventListener('mousedown', onInteractionDown);
    window.addEventListener('mousedown', onMouseNavigate);

    // what's new modal check
    api.app.whatsNew();

    // initial data fetch
    api.continents
      .all(Eagers.continent)
      .then((continents) => dispatch(continentsUpdate(continents)));
    api.emails.all().then((emails) => dispatch(emailsUpdate(emails)));
    api.news
      .all({
        take: 1,
        where: {
          read: false,
        },
      })
      .then((items) => setHasUnreadNews(items.length > 0));
    api.profiles.current().then((profile) => dispatch(profileUpdate(profile)));
    api.database.current().then((saveId) => {
      if (Number.isFinite(saveId) && saveId > 0) {
        localStorage.setItem('liga-active-save-id', String(saveId));
      }
    });
    api.app.status().then((resp) => dispatch(appStatusUpdate(resp)));
    api.app.locale().then((locale) => dispatch(localeUpdate(locale)));
    api.shortlist.all().then((shortlist) => dispatch(shortlistUpdate(shortlist)));

    // handle incoming e-mail notifications
    api.ipc.on(Constants.IPCRoute.EMAILS_NEW, (email: (typeof state.emails)[number]) => {
      dispatch(emailsUpdate([email]));
      audioNotification();

      const [dialogue] = email.dialogues.slice(-1);

      if (!/^(accepted|rejected)/gi.test(dialogue.content)) {
        toast(
          (data) => (
            <ToastEmail
              {...data}
              email={email}
              onOpen={() => {
                navigate('/inbox', { state: { selectedFromId: email.fromId } });
                toast.dismiss('latest-email-notification');
              }}
            />
          ),
          {
            id: 'latest-email-notification',
            duration: 7000,
          },
        );
      }
    });

    // handle incoming profile updates
    api.ipc.on(Constants.IPCRoute.PROFILES_CURRENT, (profile: typeof state.profile) =>
      dispatch(profileUpdate(profile)),
    );

    // handle incoming shortlist updates
    api.ipc.on(Constants.IPCRoute.SHORTLIST_UPDATE, () =>
      api.shortlist.all().then((shortlist) => dispatch(shortlistUpdate(shortlist))),
    );

    api.ipc.on(Constants.IPCRoute.NEWS_ITEMS_UPDATED, () =>
      api.news
        .all({
          take: 1,
          where: {
            read: false,
          },
        })
        .then((items) => setHasUnreadNews(items.length > 0)),
    );

    // handle awards
    api.ipc.on(Constants.IPCRoute.CONFETTI_START, Confetti.start);

    // handle play events / external navigation requests
    api.ipc.on(
      Constants.IPCRoute.WINDOW_SEND,
      (payload: number | (ModalRequest & { inAppModal?: boolean })) => {
        if (typeof payload === 'number') {
          return dispatch(play(payload));
        }

        if (payload?.target === '/tournament-reveal') {
          setTournamentReveal(payload.payload as TournamentRevealData);
        } else if (payload?.target === '/benched-reveal') {
          setBenchedReveal(payload.payload as BenchedTeamRevealData);
        } else if (payload?.target && !payload.inAppModal) {
          navigate(payload.target, { state: payload.payload });
        }
      },
    );

    // setup app status heartbeat
    const heartbeat = setInterval(
      () => api.app.status().then((resp) => dispatch(appStatusUpdate(resp))),
      SETTINGS_VALIDATE_FREQUENCY,
    );
    return () => {
      document.removeEventListener('mouseover', onInteractionHover);
      document.removeEventListener('mousedown', onInteractionDown);
      window.removeEventListener('mousedown', onMouseNavigate);
      clearInterval(heartbeat);
    };
  }, []);

  // setup the theme
  useTheme();
  const careerMusic = useLoopingAudio('transferroom.wav', {
    enabled: !!state.profile && !state.playing,
    fadeDuration: 1200,
    fadeInDuration: 1200,
  });

  React.useEffect(() => {
    if (!state.profile) {
      return;
    }

    api.window.setFullscreen(Util.loadSettings(state.profile.settings).general.fullscreen);
  }, [state.profile?.settings]);

  React.useEffect(() => {
    if (!state.profile?.date) {
      return;
    }

    const date =
      state.profile.date instanceof Date ? state.profile.date : new Date(state.profile.date);

    api.app.presence({
      mode: 'career',
      date: Number.isNaN(date.getTime())
        ? String(state.profile.date)
        : formatDate(date, Constants.Settings.calendar.calendarDateFormat),
      role: state.profile.player?.role ?? null,
    });
  }, [state.profile?.date, state.profile?.player?.role]);

  // setup the navigation menu items
  const navItems = [
    ['/', t('navigation.dashboard')],
    ['/squad', t('navigation.squadHub')],
    ['/faceit', 'FACEIT'],
    ['/calendar', t('navigation.calendar')],
    ...(state.profile?.simulateNpcMatchStats ? [['/news', 'News']] : []),
    ['/competitions', t('navigation.competitions'), useMatch('/competitions/*')],
    ['/teams', t('navigation.teams'), useMatch('/teams/*')],
    ['/stats', 'Statistics'],
    ['/inbox', t('navigation.inbox')],
  ];
  const isFaceitRoute = location.pathname.startsWith('/faceit');
  const isBenched = Boolean(
    state.profile?.team && !state.profile.trialTeam && state.profile.player?.starter === false,
  );

  React.useEffect(() => {
    document.documentElement.dataset.faceitRoute = String(isFaceitRoute);

    return () => {
      delete document.documentElement.dataset.faceitRoute;
    };
  }, [isFaceitRoute]);

  return (
    <React.StrictMode>
      {benchedReveal && (
        <BenchedTeamReveal
          {...benchedReveal}
          className="fixed inset-0 z-[320]"
          onComplete={completeBenchedReveal}
        />
      )}
      {tournamentReveal && (
        <TournamentReveal
          {...tournamentReveal}
          className="fixed inset-0 z-[310]"
          onComplete={completeTournamentReveal}
        />
      )}
      {trialReveal && (
        <JoinedTeamReveal
          className="fixed inset-0 z-[300]"
          teamName={trialReveal.teamName}
          teamBlazon={trialReveal.teamBlazon}
          kicker="Career update"
          title={`Joined ${trialReveal.teamName} on Trial`}
          term={
            trialReveal.series > 0
              ? `For ${trialReveal.series} ${trialReveal.series === 1 ? 'match' : 'matches'}`
              : 'Trial period started'
          }
          copy="The chance is yours. Show the world why you belong here."
          onComplete={completeTrialReveal}
        />
      )}
      <header
        className={cx(
          'navbar fixed top-0 z-50 h-16 border-b p-0',
          isFaceitRoute ? 'border-[#ff7300] bg-[#0f0f0f]' : 'border-base-content/10 bg-base-200',
        )}
      >
        {/* HAMBURGER MENU DROPDOWN FOR SMALLER RESOLUTIONS */}
        <nav className="dropdown flex-1 p-2 xl:hidden">
          <section tabIndex={0} role="button" className="btn btn-ghost">
            <FaBars className="size-5" />
          </section>
          <ul
            tabIndex={-1}
            className="menu dropdown-content bg-base-100 rounded-box w-64 shadow-sm"
          >
            {navItems.map(([id, name, isMatch]: [string, string, PathMatch | undefined]) => (
              <li
                key={id}
                className={cx(
                  (isMatch || location.pathname === id) && 'bg-base-content/10 rounded-lg',
                  !!state.working && 'menu-disabled',
                )}
                onClick={() => (document.activeElement as HTMLElement)?.blur()}
              >
                <Link to={id} state={{ freshTab: true }}>
                  {name}
                  {id.includes('inbox') && state.emails.some((email) => !email.read) && (
                    <span className="badge-xxs badge badge-info" />
                  )}
                  {id.includes('news') && hasUnreadNews && (
                    <span className="badge-xxs badge badge-info" />
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav className="xl:stack-x hidden h-full w-full gap-0!">
          {navItems.map(([id, name, isMatch]: [string, string, PathMatch | undefined]) => {
            const isActive =
              isMatch ||
              location.pathname === id ||
              (id !== '/' && location.pathname.startsWith(`${id}/`));

            return (
              <button
                key={id}
                className={cx(
                  'btn relative h-full min-w-32',
                  'border-r-base-content/10 rounded-none border-0 border-r border-b-2 border-b-transparent',
                  isFaceitRoute && '!bg-[#0f0f0f] hover:!bg-[#111]',
                  isFaceitRoute && '!text-[#f2f2f2] hover:!text-white',
                  isFaceitRoute ? 'hover:border-b-[#ff7300]' : 'hover:border-b-primary',
                  'disabled:bg-transparent!',
                  isActive &&
                    cx(
                      isFaceitRoute ? '!border-b-[#ff7300]' : '!border-b-primary',
                      isFaceitRoute ? '!bg-[#111]' : 'bg-base-300',
                      'cursor-default',
                    ),
                )}
                disabled={state.working}
                onClick={() => navigate(id, { state: { freshTab: true } })}
              >
                {name}
                {id.includes('inbox') && state.emails.some((email) => !email.read) && (
                  <span className="badge-xxs badge badge-info absolute top-2 right-2" />
                )}
                {id.includes('news') && hasUnreadNews && (
                  <span className="badge-xxs badge badge-info absolute top-2 right-2" />
                )}
              </button>
            );
          })}
        </nav>
        <section className="dropdown dropdown-end p-2">
          <article
            tabIndex={0}
            role="button"
            className={cx(
              'btn btn-ghost',
              isFaceitRoute &&
                '!bg-[#0f0f0f] !text-[#f2f2f2] hover:!bg-neutral-800/70 hover:!text-white',
            )}
          >
            <span className="relative flex h-full items-center">
              <Image
                src={
                  state.profile?.trialTeam?.blazon || state.profile?.team?.blazon
                    ? (state.profile.trialTeam?.blazon ?? state.profile.team.blazon)
                    : 'resources://blazonry/noteam.svg'
                }
                className="h-full w-auto"
              />
              {state.profile?.trialTeamId && (
                <span className="absolute -right-1 -bottom-2 rounded bg-[#ff7300] px-1 text-[8px] leading-3 font-black tracking-wide text-black">
                  TRIAL
                </span>
              )}
              {isBenched && (
                <span className="absolute -right-1 -bottom-2 rounded bg-gray-500 px-1 text-[8px] leading-3 font-black tracking-wide text-white">
                  BENCH
                </span>
              )}
            </span>
            <FaCaretDown />
          </article>

          <ul
            tabIndex={-1}
            className={cx(
              'menu dropdown-content rounded-box w-64 shadow-sm',
              isFaceitRoute
                ? 'faceit-profile-menu border border-[#ffffff15] bg-[#0f0f0f] text-[#f2f2f2] shadow-black/40'
                : 'bg-base-100',
            )}
          >
            <>
              <li className="py-2">
                <div className="flex w-full justify-center text-lg font-bold">
                  {state.profile?.player?.name}
                </div>
              </li>
              <li className="py-2">
                <div className="flex items-center justify-between gap-3">
                  {/* Left: FLAG • ROLENAME */}
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      title={state.profile?.player?.country?.name || 'Unknown Country'}
                      className={cx(
                        'fp',
                        (state.profile?.player?.country?.code || '').toLowerCase(),
                      )}
                    />
                    <span className="opacity-60">•</span>
                    <span
                      className={cx(
                        'truncate text-base font-semibold',
                        ROLE_COLOR_CLASSES[state.profile?.player?.role ?? ''] || 'text-blue-300',
                      )}
                    >
                      {ROLE_LABELS[state.profile?.player?.role ?? ''] || 'Rifler'}
                    </span>
                  </div>

                  {/* Right: role icon (your filled circle + larger icon) */}
                  <div className="shrink-0">
                    <div
                      className={cx(
                        'grid h-9 w-9 place-items-center rounded-full',
                        ROLE_BADGE_CLASSES[state.profile?.player?.role ?? ''] || 'bg-blue-300',
                      )}
                    >
                      <img
                        src={ROLE_ICON_SRC[state.profile?.player?.role ?? ''] || riflerIcon}
                        alt={`${ROLE_LABELS[state.profile?.player?.role ?? ''] || 'Rifler'} icon`}
                        className="h-8 w-8 opacity-95"
                      />
                    </div>
                  </div>
                </div>
              </li>
              <div className="divider mt-2 mb-0 before:h-px after:h-px" />
              <li>
                <a
                  role="button"
                  className="text-warning text-sm font-semibold"
                  onClick={() => navigate('/squad')}
                >
                  <Image
                    src={
                      state.profile?.team?.blazon
                        ? state.profile.team.blazon
                        : 'resources://blazonry/noteam.svg'
                    }
                    className="h-5 w-5 object-contain"
                  />
                  <span>
                    {state.profile?.team?.name ?? 'You are currently teamless'}
                    {isBenched && <strong className="ml-1 text-red-500">(BENCHED)</strong>}
                  </span>
                </a>
              </li>
              <div className="divider mt-2 mb-0 before:h-px after:h-px" />
              <li>
                <a
                  onClick={() =>
                    api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                      target: '/user',
                    })
                  }
                >
                  Edit Player Avatar
                </a>
              </li>
              <li>
                <a
                  onClick={() =>
                    api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                      target: '/settings',
                    })
                  }
                >
                  {t('shared.settings')}
                </a>
              </li>
              <div className="divider mt-2 mb-0 before:h-px after:h-px" />
              <li>
                <a
                  data-interaction-sound="back"
                  onClick={async () => {
                    careerMusic.fadeOut();
                    await Util.sleep(Math.max(MAIN_MENU_RELEASE_DELAY, 1200));
                    api.calendar.requestMainMenu();
                  }}
                >
                  <FaHome />
                  Main Menu
                </a>
              </li>
            </>
          </ul>
        </section>
      </header>
      <AnimatedOutlet />
      {devtoolsEnabled && <DevtoolsOverlay />}
      <InAppModal />
      {calendarClosePromptVisible && (
        <section className="bg-base-300/80 fixed inset-0 z-[200] flex h-screen w-screen items-center justify-center p-6 backdrop-blur-sm">
          <article className="bg-base-100 border-base-content/10 max-w-lg border p-6 shadow-2xl">
            <header className="stack-y mb-6">
              <div className="flex items-center gap-3">
                <FaExclamationTriangle className="text-warning size-8 shrink-0" />
                <p className="text-lg font-bold">The calendar is still advancing.</p>
              </div>
              <p>Returning to the main menu now may cause database corruption.</p>
              <p>Are you sure you want to continue and risk potential data loss?</p>
            </header>
            <footer className="flex justify-end gap-2">
              <button
                type="button"
                data-interaction-sound="back"
                className="btn"
                onClick={() => setCalendarClosePromptVisible(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-error"
                onClick={async () => {
                  await Util.sleep(CALENDAR_CLOSE_CLICK_DELAY);
                  api.calendar.confirmClose();
                }}
              >
                Continue
              </button>
            </footer>
          </article>
        </section>
      )}
    </React.StrictMode>
  );
}

/**
 * The index component
 *
 * @component
 */
function Index() {
  return (
    <AppStateProvider>
      <Confetti.Confetti />
      <Toaster
        position="bottom-right"
        gutter={0}
        containerStyle={{ right: '1rem', bottom: '1rem' }}
        toastOptions={{
          className: 'react-hot-toast',
        }}
      />
      <RouterProvider router={routes} />
    </AppStateProvider>
  );
}

/**
 * React bootstrapping logic.
 *
 * @name anonymous
 * @function
 */
(() => {
  // grab the root container
  const container = document.getElementById('root');
  container.setAttribute('id', Constants.WindowIdentifier.Main);

  if (!container) {
    throw new Error('Failed to find the root element.');
  }

  // render the react application
  ReactDOM.createRoot(container).render(<Index />);
})();

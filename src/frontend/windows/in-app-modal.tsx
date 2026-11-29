/**
 * Hosts the application's modal routes inside the active fullscreen window.
 *
 * @module
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import Routes from '@liga/frontend/routes';
import { Constants } from '@liga/shared';
import { AppStateContext, AppStateProvider } from '@liga/frontend/redux';
import { localeUpdate, profileUpdate, shortlistUpdate } from '@liga/frontend/redux/actions';
import { useAudio, useTheme } from '@liga/frontend/hooks';
import { MemoryRouter, Route, Routes as RouterRoutes } from 'react-router-dom';
import { FaTimes } from 'react-icons/fa';
import { Confetti } from '@liga/frontend/components';

type InAppModalRequest = ModalRequest & {
  inAppModal?: boolean;
};

const MODAL_CLOSE_DURATION = 220;

function ModalStateLoader(props: { children: React.ReactNode }) {
  const { dispatch } = React.useContext(AppStateContext);
  const [loaded, setLoaded] = React.useState(false);

  useTheme();

  React.useEffect(() => {
    api.profiles.current().then((profile) => {
      dispatch(profileUpdate(profile));
      setLoaded(true);
    });
    api.shortlist.all().then((shortlist) => dispatch(shortlistUpdate(shortlist)));
    api.app.locale().then((locale) => dispatch(localeUpdate(locale)));

    const removeProfileListener = api.ipc.on(
      Constants.IPCRoute.PROFILES_CURRENT,
      (profile: Parameters<typeof profileUpdate>[0]) => dispatch(profileUpdate(profile)),
    );
    const removeShortlistListener = api.ipc.on(Constants.IPCRoute.SHORTLIST_UPDATE, () =>
      api.shortlist.all().then((shortlist) => dispatch(shortlistUpdate(shortlist))),
    );

    return () => {
      removeProfileListener();
      removeShortlistListener();
    };
  }, []);

  if (!loaded) {
    return (
      <main className="h-full w-full">
        <section className="center h-full">
          <span className="loading loading-bars" />
        </section>
      </main>
    );
  }

  return props.children;
}

function ModalApplication(props: {
  isTop: boolean;
  request: InAppModalRequest;
  onClose: () => void;
  stackIndex: number;
}) {
  const [isClosing, setIsClosing] = React.useState(false);
  const closeTimeout = React.useRef<number>();

  const close = React.useCallback(() => {
    if (closeTimeout.current != null) {
      return;
    }

    setIsClosing(true);
    closeTimeout.current = window.setTimeout(props.onClose, MODAL_CLOSE_DURATION);
  }, [props.onClose]);

  React.useEffect(
    () => () => {
      if (closeTimeout.current != null) {
        window.clearTimeout(closeTimeout.current);
      }
    },
    [],
  );

  return (
    <AppStateProvider>
      <ModalStateLoader>
        <ModalContent {...props} isClosing={isClosing} onClose={close} />
      </ModalStateLoader>
    </AppStateProvider>
  );
}

function ModalContent(props: {
  request: InAppModalRequest;
  isClosing: boolean;
  isTop: boolean;
  onClose: () => void;
  stackIndex: number;
}) {
  const audioHover = useAudio('button-hover.wav');
  const audioClick = useAudio('button-click-inapp.wav');
  const audioRelease = useAudio('button-release.wav');
  const overflowClass = props.request.target === '/settings' ? 'overflow-hidden' : 'overflow-auto';
  const hasHeader = props.request.target === '/postgame';
  const isCareerWindow = !!document.getElementById(Constants.WindowIdentifier.Main);
  const isFaceitRoute = isCareerWindow && document.documentElement.dataset.faceitRoute === 'true';
  const routeState =
    props.request.target === '/settings'
      ? {
          ...(props.request.payload as Record<string, unknown> | undefined),
          inCareer: isCareerWindow,
          useMainMenuTheme: isFaceitRoute,
        }
      : props.request.payload;

  React.useEffect(() => {
    if (props.request.target === '/postgame' && props.request.fireworks) {
      Confetti.start();
    }
  }, [props.request.fireworks, props.request.target]);

  React.useEffect(() => {
    if (!props.isTop) {
      return;
    }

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        props.onClose();
      }
    };

    document.addEventListener('mouseover', onInteractionHover);
    document.addEventListener('mousedown', onInteractionDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mouseover', onInteractionHover);
      document.removeEventListener('mousedown', onInteractionDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [audioClick, audioHover, audioRelease, props.isTop, props.onClose]);

  return (
    <dialog
      className={`in-app-modal modal modal-open fixed inset-0 z-[100] h-screen w-screen ${
        props.stackIndex > 0 ? 'in-app-modal-nested' : ''
      } ${props.isClosing ? 'in-app-modal-closing' : ''}`}
    >
      <section
        className={`modal-box bg-base-100 relative h-[75vh] max-h-none w-1/2 max-w-none ${
          props.request.target === '/settings'
            ? isCareerWindow && !isFaceitRoute
              ? 'career-settings-modal'
              : 'landing-settings-modal'
            : ''
        } ${hasHeader ? 'flex flex-col overflow-hidden' : overflowClass} rounded-lg p-0 shadow-2xl`}
      >
        {hasHeader ? (
          <header className="border-base-content/10 bg-base-200 flex h-12 shrink-0 items-center justify-end border-b px-4">
            <button
              type="button"
              aria-label="Close modal"
              data-interaction-sound="back"
              className="in-app-modal-close-button"
              onClick={props.onClose}
            >
              <FaTimes />
            </button>
          </header>
        ) : (
          <button
            type="button"
            aria-label="Close modal"
            data-interaction-sound="back"
            className="in-app-modal-close-button absolute top-4 right-4 z-[110]"
            onClick={props.onClose}
          >
            <FaTimes />
          </button>
        )}
        <div
          className={`w-full ${hasHeader ? 'min-h-0 flex-1 overflow-auto' : 'h-full'} [&>main]:!h-full [&>main]:!w-full`}
        >
          <MemoryRouter initialEntries={[{ pathname: props.request.target, state: routeState }]}>
            <RouterRoutes>
              <Route path="/brackets" element={<Routes.Modal.Brackets />} />
              <Route path="/contract-offer" element={<Routes.Modal.ContractOffer />} />
              <Route path="/map-pool" element={<Routes.Modal.MapPool />} />
              <Route path="/mods" element={<Routes.Modal.Mods />} />
              <Route path="/play" element={<Routes.Modal.Play />} />
              <Route path="/postgame" element={<Routes.Modal.Postgame />} />
              <Route path="/pregame" element={<Routes.Modal.Pregame />} />
              <Route path="/settings" element={<Routes.Modal.Settings />} />
              <Route path="/transfer" element={<Routes.Modal.Transfer />} />
              <Route path="/transfer-history" element={<Routes.Modal.TransferHistory />} />
              <Route path="/trial-contract" element={<Routes.Modal.TrialContract />} />
              <Route path="/user" element={<Routes.Modal.User />} />
              <Route path="/issues/all" element={<Routes.Modal.Issues.All />} />
              <Route path="/issues/comments" element={<Routes.Modal.Issues.Comments />} />
              <Route path="/issues/create" element={<Routes.Modal.Issues.Create />} />
              <Route path="/markdown/changelog" element={<Routes.Modal.Markdown.Changelog />} />
              <Route path="/markdown/csgo.exe" element={<Routes.Modal.Markdown.CSGO />} />
              <Route path="/markdown/whats-new" element={<Routes.Modal.Markdown.WhatsNew />} />
              <Route path="/team/gallery" element={<Routes.Modal.Team.Gallery />} />
            </RouterRoutes>
          </MemoryRouter>
        </div>
      </section>
    </dialog>
  );
}

/**
 * Listens for modal requests and renders them into an independent React root.
 *
 * @component
 */
export default function InAppModal(): React.ReactNode {
  const root = React.useRef<ReactDOM.Root>();
  const container = React.useRef<HTMLDivElement>();
  const modals = React.useRef<Array<{ id: number; request: InAppModalRequest }>>([]);

  React.useEffect(() => {
    let instance = 0;
    container.current = document.createElement('div');
    container.current.id = 'in-app-modal';
    document.body.appendChild(container.current);
    root.current = ReactDOM.createRoot(container.current);

    const renderModals = () => {
      root.current?.render(
        <>
          {modals.current.map((modal) => (
            <ModalApplication
              key={modal.id}
              request={modal.request}
              isTop={modals.current.indexOf(modal) === modals.current.length - 1}
              stackIndex={modals.current.indexOf(modal)}
              onClose={() => {
                modals.current = modals.current.filter(({ id }) => id !== modal.id);
                renderModals();
              }}
            />
          ))}
        </>,
      );
    };

    const removeSendListener = api.ipc.on(
      Constants.IPCRoute.WINDOW_SEND,
      (data: InAppModalRequest) => {
        if (!data?.inAppModal || !data.target) {
          return;
        }

        modals.current.push({ id: instance++, request: data });
        renderModals();
      },
    );

    const removeCloseListener = api.ipc.on(
      Constants.IPCRoute.WINDOW_CLOSE,
      (
        request:
          | Constants.WindowIdentifier
          | { closeAll?: boolean; id: Constants.WindowIdentifier },
      ) => {
        const id = typeof request === 'string' ? request : request.id;

        if (id === Constants.WindowIdentifier.Modal) {
          if (typeof request === 'object' && request.closeAll) {
            modals.current = [];
          } else {
            modals.current.pop();
          }
          renderModals();
        }
      },
    );

    return () => {
      removeSendListener();
      removeCloseListener();
      root.current?.unmount();
      container.current?.remove();
      modals.current = [];
    };
  }, []);

  return null;
}

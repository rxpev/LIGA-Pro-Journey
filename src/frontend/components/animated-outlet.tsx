/**
 * Freezes the outlet component whenever the route changes
 * in order to properly render route exit transitions.
 *
 * @module
 */
import React from 'react';
import { MainTabEntryContext } from '@liga/frontend/hooks/main-tab-refresh';
import {
  UNSAFE_LocationContext as LocationContext,
  useLocation,
  useOutlet,
} from 'react-router-dom';

const MAIN_TAB_PATHS = [
  '/',
  '/news',
  '/faceit',
  '/squad',
  '/stats',
  '/teams',
  '/competitions',
  '/calendar',
  '/inbox',
];

const RELOAD_ON_OPEN_TABS = new Set([
  MAIN_TAB_PATHS.indexOf('/news'),
  MAIN_TAB_PATHS.indexOf('/inbox'),
]);

const CALENDAR_TAB = MAIN_TAB_PATHS.indexOf('/calendar');

// Calendar keeps a separate instance per history entry. A normal open gets a
// fresh screen; Back/Forward restores the instance stored for that entry.
const pageIdentity = (tab: number, routeKey: string) =>
  tab === CALENDAR_TAB ? `calendar:${routeKey}` : String(tab);

type Page = {
  content: React.ReactNode;
  locationContext: React.ContextType<typeof LocationContext>;
  routeKey: string;
  tab: number;
};

function getMainTabIndex(path: string) {
  return MAIN_TAB_PATHS.findIndex(
    (tabPath) => path === tabPath || (tabPath !== '/' && path.startsWith(`${tabPath}/`)),
  );
}

/**
 * Exports this module.
 *
 * @exports
 */
export default function AnimatedOutlet() {
  const outlet = useOutlet();
  const location = useLocation();
  const locationContext = React.useContext(LocationContext);
  const initialTab = getMainTabIndex(location.pathname);
  const initialPage: Page = {
    content: outlet,
    locationContext,
    routeKey: location.key,
    tab: initialTab,
  };
  const [pages, setPages] = React.useState<Page[]>([initialPage]);
  const [activeTab, setActiveTab] = React.useState(initialTab);
  const activeTabRef = React.useRef(initialTab);
  const activeRouteKeyRef = React.useRef(location.key);
  const [exitingRouteKey, setExitingRouteKey] = React.useState<string | null>(null);
  const [exitingTab, setExitingTab] = React.useState<number | null>(null);
  const [direction, setDirection] = React.useState<'forward' | 'backward' | null>(null);

  React.useLayoutEffect(() => {
    const nextTab = getMainTabIndex(location.pathname);
    const currentTab = activeTabRef.current;
    const currentRouteKey = activeRouteKeyRef.current;
    activeRouteKeyRef.current = location.key;
    const nextPage: Page = {
      content: outlet,
      locationContext,
      routeKey: location.key,
      tab: nextTab,
    };

    setPages((current) => {
      const existing = current.find(
        (page) => pageIdentity(page.tab, page.routeKey) === pageIdentity(nextTab, location.key),
      );

      if (existing?.routeKey === location.key) {
        return current;
      }

      return existing
        ? current.map((page) => (page === existing ? nextPage : page))
        : [...current, nextPage];
    });

    // Only animate moves between the primary navigation tabs. Sub-navigation
    // remains instant, so local tabs do not feel like full-page navigation.
    if (currentTab === -1 || nextTab === -1 || currentTab === nextTab) {
      activeTabRef.current = nextTab;
      setActiveTab(nextTab);
      setExitingTab(null);
      setDirection(null);
      return;
    }

    activeTabRef.current = nextTab;
    setExitingTab(currentTab);
    setExitingRouteKey(currentRouteKey);
    setActiveTab(nextTab);
    setDirection(nextTab > currentTab ? 'forward' : 'backward');
  }, [location.key, location.pathname]);

  const transitionClass = direction ? `route-transition-${direction}` : '';

  return (
    <section className="route-transition-viewport">
      {pages.map((page) => (
        <div
          key={pageIdentity(page.tab, page.routeKey)}
          aria-hidden={
            page.tab !== activeTab || (page.tab === CALENDAR_TAB && page.routeKey !== location.key)
          }
          className={`route-transition-page ${
            page.tab === exitingTab &&
            (page.tab !== CALENDAR_TAB || page.routeKey === exitingRouteKey)
              ? `route-transition-exit ${transitionClass}`
              : page.tab === activeTab && exitingTab !== null
                ? `route-transition-enter ${transitionClass}`
                : ''
          }`}
          style={{
            display:
              (page.tab === activeTab &&
                (page.tab !== CALENDAR_TAB || page.routeKey === location.key)) ||
              (page.tab === exitingTab &&
                (page.tab !== CALENDAR_TAB || page.routeKey === exitingRouteKey))
                ? undefined
                : 'none',
          }}
          onAnimationEnd={(event) => {
            if (
              page.tab === activeTab &&
              event.target === event.currentTarget &&
              event.animationName.startsWith('main-route-enter')
            ) {
              setExitingTab(null);
              setDirection(null);
            }
          }}
        >
          <LocationContext.Provider
            key={RELOAD_ON_OPEN_TABS.has(page.tab) ? page.routeKey : undefined}
            value={page.locationContext}
          >
            <MainTabEntryContext.Provider value={page.routeKey}>
              {page.content}
            </MainTabEntryContext.Provider>
          </LocationContext.Provider>
        </div>
      ))}
    </section>
  );
}

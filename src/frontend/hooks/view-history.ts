/**
 * Remembers what each history entry was showing, so that Back and Forward
 * return to the exact tab, filters and selection the player left.
 *
 * - `useViewState` replaces `useState` for anything that should be restored.
 *   Changing it does not add a history entry.
 * - `usePushView` changes it *and* adds a history entry, for moves that Back
 *   should undo one at a time (page tabs, opening a player or a team).
 *
 * @module
 */
import React from 'react';
import { useLocation, useNavigate, type To } from 'react-router-dom';

type ViewPatch = Record<string, unknown>;

// lives as long as the window, like the memory router's history
const views = new Map<string, Map<string, unknown>>();

function getViewPatch(state: unknown) {
  return (state as { viewPatch?: ViewPatch } | null)?.viewPatch;
}

/**
 * `useState` whose value belongs to the current history entry.
 *
 * @param name          Unique name of the value within the page.
 * @param initialValue  Value used when the entry has nothing remembered.
 */
export function useViewState<T>(name: string, initialValue: T | (() => T)) {
  const location = useLocation();
  const patch = getViewPatch(location.state);
  const appliedKey = React.useRef(location.key);
  const [value, setValue] = React.useState<T>(() => {
    const view = views.get(location.key);
    if (view?.has(name)) return view.get(name) as T;
    if (patch && name in patch) return patch[name] as T;
    return initialValue instanceof Function ? initialValue() : initialValue;
  });

  React.useLayoutEffect(() => {
    let view = views.get(location.key);

    // a new entry was pushed while this component stayed mounted
    if (appliedKey.current !== location.key) {
      appliedKey.current = location.key;

      if (!view?.has(name) && patch && name in patch && !Object.is(patch[name], value)) {
        setValue(patch[name] as T);
        return;
      }
    }

    if (!view) views.set(location.key, (view = new Map()));
    view.set(name, value);
  }, [location.key, name, value]);

  return [value, setValue] as const;
}

/**
 * Returns a function that adds a history entry showing the given view values.
 */
export function usePushView() {
  const location = useLocation();
  const navigate = useNavigate();

  return React.useCallback(
    (viewPatch: ViewPatch, to: To = { pathname: location.pathname, search: location.search }) =>
      navigate(to, { state: { viewPatch } }),
    [location.pathname, location.search, navigate],
  );
}

/**
 * Whether this component mounted into an entry that was already visited,
 * which is the case when arriving through Back or Forward.
 */
export function useIsRestoredView() {
  const location = useLocation();
  const [restored] = React.useState(() => views.has(location.key));
  return restored;
}

/**
 * `useEffect` that runs only when a dependency actually changes, not on mount.
 * Use it for "reset the page when the filter changes" effects, which would
 * otherwise wipe restored values as soon as the component mounts.
 */
export function useChangeEffect(effect: () => void, deps: React.DependencyList) {
  const previous = React.useRef(deps);

  React.useEffect(() => {
    const changed = deps.some((dep, index) => !Object.is(dep, previous.current[index]));
    previous.current = deps;
    if (changed) effect();
  }, deps);
}

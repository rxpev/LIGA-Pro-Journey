import React from 'react';
import { AppStateContext } from '@liga/frontend/redux';

// Refresh cached pages without resetting their local navigation state.
export const MainTabEntryContext = React.createContext('');
export function useMainTabRefresh() {
  const entryKey = React.useContext(MainTabEntryContext);
  const { state } = React.useContext(AppStateContext);
  const playing = Boolean(state.playing);
  return React.useMemo(() => ({}), [entryKey, state.profile, playing, state.faceitMatchCompleted]);
}

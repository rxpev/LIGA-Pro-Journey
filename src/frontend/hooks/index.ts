/**
 * Shared application react hooks.
 *
 * @module
 */
import React from 'react';
import { Constants } from '@liga/shared';

/**
 * Exports other hooks.
 *
 * @exports
 */
export * from './use-translation';
export * from './use-audio';
export * from './use-FormatAppDate';

/**
 * Applies the application's dark theme regardless of saved or system preferences.
 *
 * @function
 * @exports
 */
export function useTheme() {
  React.useLayoutEffect(() => {
    document.documentElement.dataset.theme = Constants.ThemeSetting.DARK;
  }, []);
}

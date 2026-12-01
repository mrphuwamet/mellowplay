import type { DrawTheme } from './types';
import { christmasTheme } from './christmas';

// Add a season here (and its key to the backend's THEMES list) to make it selectable.
const THEMES: Record<string, DrawTheme> = { christmas: christmasTheme };

/** Unknown keys fall back to the default rather than breaking a live event. */
export const getTheme = (key: string | undefined | null): DrawTheme => (key && THEMES[key]) || christmasTheme;
export type { DrawTheme, Lang } from './types';

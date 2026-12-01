import type React from 'react';

/** Gradient stops (top → bottom) for the box and its ribbon. */
export interface GiftPalette {
  box: [string, string];
  ribbon: [string, string];
}

export interface DrawThemeText {
  title: string;
  subtitle: string;
  pickCategory: string;
  categoryUnavailable: string;
  nicknameLabel: string;
  pickGift: string;
  openGift: string;
  opening: string;
  congrats: string;
  special: string;
  again: string;
  changeCategory: string;
  finish: string;
  allClaimed: string;
  pinTitle: string;
  enter: string;
  closed: string;
  expired: string;
  retryNetwork: string;
  thanks: string;
}

/**
 * Everything that makes one event look different from another. The game logic
 * and the canvas engine know nothing about Christmas — they only read this —
 * so a new season is one new file in themes/ plus a line in the registry.
 */
export interface DrawTheme {
  key: string;
  /** CSS background for the full-screen backdrop. */
  background: string;
  /** Extra backdrop layers drawn behind the canvas (ground, hills, glow). */
  Backdrop: React.FC;
  snowColor: string;
  sparkleColors: string[];
  burst: { standard: string[]; special: string[]; confetti: string[] };
  palettes: GiftPalette[];
  paintGift(ctx: CanvasRenderingContext2D, size: number, palette: GiftPalette): void;
  Character: React.FC<{ className?: string }>;
  text: DrawThemeText;
}

import type React from 'react';

/** Gradient stops (top → bottom) for the box and its ribbon. */
export interface GiftPalette {
  box: [string, string];
  ribbon: [string, string];
}

export type Lang = 'th' | 'en';

/** A tune the synth plays on a loop behind the game. Notes are names like 'E5'; null is a rest. */
export interface SongSpec {
  name: string;
  bpm: number;
  beatsPerBar: number;
  /** [note, length in beats] */
  melody: [string | null, number][];
  /** One chord name per bar (looping), used for the bass and the soft arpeggio underneath. */
  chords: string[];
  /** Sleigh-bell shaker on the off-beats. */
  shaker?: boolean;
  /** A quieter, calmer mix. */
  soft?: boolean;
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
  installTitle: string;
  installBody: string;
  fullscreen: string;
  dismiss: string;
  changeBox: string;
  changeBoxHint: string;
  soundMusic: string;
  soundEffects: string;
  pinWrong: string;
  pinTooMany: string;
  retry: string;
  genericError: string;
  testModeBadge: string;
  testModeResult: string;
}

/** A standing model placed on the ground, positioned in screen fractions so it fits any device. */
export interface StageProp {
  /** Node name inside the theme's GLB. */
  name: string;
  /** Horizontal centre and where its feet land, as fractions of the screen (0-1). */
  x: number;
  feet: number;
  /** Height as a fraction of screen height. */
  height: number;
  /** Depth: larger = nearer the camera. */
  z: number;
  /** Yaw in radians (positive turns it toward screen-right). */
  rotY: number;
  /** Hidden when width / height is below this (e.g. portrait phones, where it would crowd the UI). */
  minAspect?: number;
}

/** Optional 3D presentation. Without it (or without WebGL) the 2D sprites are used. */
export interface Stage3DConfig {
  modelUrl: string;
  /** Gradient-palette texture the models are UV-mapped to. */
  atlasUrl: string;
  /** GLB node names of the boxes that fall and can be caught. */
  gifts: string[];
  character: StageProp;
  props: StageProp[];
  light: { sky: number; ground: number; key: number; rim: number };
  /** Something that flies across the sky now and then, back and forth (Christmas: Santa's sleigh and reindeer). */
  flyer?: {
    body: string;
    /** Models placed in front of the body, pulling it. */
    pullers: string[];
    /** Body height as a fraction of screen height, and its screen-height position (0 = top). */
    height: number;
    y: number;
    /** Depth; keep it behind the falling gifts and in front of the far scenery. */
    z: number;
    /** Seconds to cross the screen. */
    seconds: number;
  };
  /** Glow colours put round falling gifts. Assigned at random, so a colour says nothing about the prize inside. */
  auraColors: string[];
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
  /** Background music. Sound effects are shared; only the tunes are themed. */
  audio?: { songs: SongSpec[] };
  stage3d?: Stage3DConfig;
  /** All wording, per language. Names typed in the CRM (categories, prizes) are shown as entered. */
  text: Record<Lang, DrawThemeText>;
}

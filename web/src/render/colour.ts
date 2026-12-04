/** Linear-ish RGB triple; components nominally 0..1 but may exceed 1 for light. */
export type RGB = readonly [number, number, number];

/* Angband attribute colours (TERM_DARK .. TERM_L_UMBER) used until the engine sends its palette. */
export const BASE_ATTR_COLOURS: readonly RGB[] = [
  [0, 0, 0],
  [1, 1, 1],
  [0.5, 0.5, 0.5],
  [1, 0.5, 0],
  [0.75, 0, 0],
  [0, 0.5, 0.25],
  [0, 0.25, 1],
  [0.5, 0.25, 0],
  [0.25, 0.25, 0.25],
  [0.75, 0.75, 0.75],
  [1, 0, 1],
  [1, 1, 0],
  [1, 0.25, 0.25],
  [0, 1, 0],
  [0, 1, 1],
  [0.75, 0.5, 0.25],
];

export function add(a: RGB, b: RGB): RGB {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function scale(a: RGB, k: number): RGB {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export function multiply(a: RGB, b: RGB): RGB {
  return [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function luminance(a: RGB): number {
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
}

export function desaturate(a: RGB, amount: number): RGB {
  const l = luminance(a);
  return mix(a, [l, l, l], amount);
}

function channel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

export function toCss(a: RGB): string {
  return `rgb(${channel(a[0])},${channel(a[1])},${channel(a[2])})`;
}

/** Deterministic hash of a cell position to 0..1. */
export function cellHash(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Smooth time-varying noise in -1..1 for a cell, used for flicker and shimmer. */
export function cellNoise(x: number, y: number, t: number, speed = 1): number {
  const phase = cellHash(x, y) * Math.PI * 2;
  const p2 = cellHash(y, x, 7) * Math.PI * 2;
  return 0.6 * Math.sin(t * 2.1 * speed + phase) + 0.4 * Math.sin(t * 3.7 * speed + p2);
}

/** Lightens a colour darker than `minLuminance` towards white, keeping its hue. */
export function lifted(a: RGB, minLuminance: number): RGB {
  const l = luminance(a);
  if (l >= minLuminance) return a;
  return mix(a, [1, 1, 1], Math.min(0.75, (minLuminance - l) / (1 - l) + 0.15));
}

const WHITE: RGB = [1, 1, 1];
const BLACK: RGB = [0, 0, 0];
const WEIGHTS: RGB = [0.2126, 0.7152, 0.0722];
/** Least separation a symbol keeps from its ground before it is outlined (Brogue's MIN_COLOR_DIFF of 600, raised to 1000, on a 0..1 scale). */
export const MIN_SEPARATION = 0.1;
/** Least separation a dim symbol keeps from its ground before it is recoloured (Brogue's own MIN_COLOR_DIFF). */
export const MIN_RECOLOUR = 0.06;
/** How dark an outline is, as a share of its ground. */
const OUTLINE_SHADE = 0.2;

function clamped(a: RGB): RGB {
  return [Math.max(0, Math.min(1, a[0])), Math.max(0, Math.min(1, a[1])), Math.max(0, Math.min(1, a[2]))];
}

/** How far apart two colours look as shown: squared channel differences weighted by luminance (Brogue's COLOR_DIFF). */
export function separation(a: RGB, b: RGB): number {
  const [x, y] = [clamped(a), clamped(b)];
  return WEIGHTS[0] * (x[0] - y[0]) ** 2 + WEIGHTS[1] * (x[1] - y[1]) ** 2 + WEIGHTS[2] * (x[2] - y[2]) ** 2;
}

/** The least share of `target` that mixed into `fg` brings it `MIN_RECOLOUR` from `bg`: above 1 when even `target` does not. */
function mixNeeded(fg: RGB, bg: RGB, target: RGB): number {
  let a = 0;
  let b = 0;
  let c = -MIN_RECOLOUR;
  for (let i = 0; i < 3; i++) {
    const gap = fg[i] - bg[i];
    const room = target[i] - fg[i];
    a += WEIGHTS[i] * room * room;
    b += 2 * WEIGHTS[i] * gap * room;
    c += WEIGHTS[i] * gap * gap;
  }
  return a === 0 ? Infinity : (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

export interface Separated {
  fg: RGB;
  /** A dark edge drawn round the symbol, or null. */
  outline: RGB | null;
}

/** How a symbol is kept from its ground: outlined, keeping its colour, or recoloured darker or lighter. */
export type Parting = 'outline' | 'darken' | 'lighten';

/**
 * Keeps a symbol readable on its ground, after Brogue's separateColors. A dim symbol is moved just far enough
 * from its ground, towards black (`darken`) or white (`lighten`; the other way when that one cannot reach);
 * a bright one (`outline`), or a dim one neither way parts from its ground, keeps its colour and gets a dark
 * outline, deepening from nothing as the two come closer.
 */
export function separate(fg: RGB, bg: RGB, parting: Parting): Separated {
  const gap = separation(fg, bg);
  const f = clamped(fg);
  const ground = clamped(bg);
  if (parting !== 'outline') {
    if (gap >= MIN_RECOLOUR) return { fg, outline: null };
    for (const target of parting === 'darken' ? [BLACK, WHITE] : [WHITE, BLACK]) {
      const t = mixNeeded(f, ground, target);
      if (t <= 1) return { fg: mix(f, target, t), outline: null };
    }
  }
  if (gap >= MIN_SEPARATION) return { fg, outline: null };
  const strength = Math.min(1, 2 * (1 - gap / MIN_SEPARATION));
  return { fg, outline: mix(ground, scale(ground, OUTLINE_SHADE), strength) };
}

/**
 * Lightens dark text colours (tome2's dark blue, dark grey...) so they stay
 * readable on the black panels. Accepts and returns "rgb(r, g, b)" strings.
 */
export function readableColour(css: string, minLuminance = 0.32): string {
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(css);
  if (!m) return css;
  const colour: RGB = [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  const [r, g, b] = lifted(colour, minLuminance);
  if (r === colour[0] && g === colour[1] && b === colour[2]) return css;
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

import {
  BASE_ATTR_COLOURS,
  add,
  cellHash,
  cellNoise,
  desaturate,
  lifted,
  luminance,
  mix,
  multiply,
  scale,
  separate,
  type Parting,
  type RGB,
} from './colour.ts';
import { lightAt, type LightFrame } from './lighting.ts';
import { attrColour, type Material } from './materials.ts';
import {
  CAVE_SEEN,
  isKnownCell,
  LAYER_MASK,
  LAYER_MULTI_HUED,
  LAYER_PLAYER,
  LAYER_TERRAIN,
  LAYER_UNKNOWN,
  NO_EFFECT,
} from './snapshot.ts';

export type GlyphMode = 'brogue' | 'classic';

export interface CellAppearance {
  glyph: string;
  fg: RGB;
  bg: RGB;
  solid: boolean;
  /** Terrain symbol (centred by its ink) rather than a creature or item letter. */
  terrain: boolean;
  /** A landmark's symbol (a shop's door, stairs...): drawn bold, and as a dot where the map is too small for symbols. */
  landmark: boolean;
  /** A dark edge drawn round a symbol too close to its ground (the hero on torchlit ice), or null. */
  outline: RGB | null;
}

export interface AppearanceContext {
  frame: LightFrame;
  materials: readonly Material[];
  palette: readonly RGB[];
  glyphMode: GlyphMode;
}

const MEMORY_TINT: RGB = [0.0, 0.02, 0.09];
/** Least luminance of a landmark's symbol before light and memory. */
const LANDMARK_LUMINANCE = 0.45;
/** Least luminance of a symbol's own colour for it to keep that colour and take an outline rather than be recoloured (slate is below, orange above). */
const BRIGHT_SYMBOL = 0.55;
const HALLUCINATION_GLYPHS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ&!?=$|"~';
const UNKNOWN_MATERIAL: Material = {
  glyph: null,
  fg: null,
  bg: [0.11, 0.1, 0.09],
  solid: false,
  blocksLight: false,
  dance: 0,
  emit: null,
  walkable: false,
  door: false,
  floor: false,
};

export function rememberedColour(c: RGB, brightness: number): RGB {
  return add(scale(desaturate(c, 0.75), brightness), MEMORY_TINT);
}

function shimmerColour(palette: readonly RGB[], x: number, y: number, time: number): RGB {
  const index = 1 + (Math.floor(time * 3 + cellHash(x, y) * 15) % 15);
  return attrColour(index, palette);
}

/** How a symbol is kept from its ground: a bright one outlined; a dim one moved away on the side of its calm ground it is on, so flickering light never turns it over. */
function parting(own: RGB, calmGround: () => RGB): Parting {
  const l = luminance(own);
  if (l >= BRIGHT_SYMBOL) return 'outline';
  return l < luminance(calmGround()) ? 'darken' : 'lighten';
}

/**
 * Resolves the glyph and lit colours for one map cell, or null for unknown cells.
 */
export function cellAppearance(ctx: AppearanceContext, x: number, y: number): CellAppearance | null {
  const { frame, materials, palette, glyphMode } = ctx;
  const { snap, time, animate } = frame;
  const i = y * snap.width + x;
  const layerByte = snap.layer[i];
  const layer = layerByte & LAYER_MASK;
  if (layer === LAYER_UNKNOWN) return null;

  const flags = snap.info[i];
  const visible = (flags & CAVE_SEEN) !== 0;
  const terrainKnown = isKnownCell(snap.info, i);
  const mat = terrainKnown ? (materials[snap.feat[i]] ?? UNKNOWN_MATERIAL) : UNKNOWN_MATERIAL;
  const isTerrain = layer === LAYER_TERRAIN;
  const engineChar = String.fromCharCode(snap.glyph[i]);

  let bg: RGB = terrainKnown ? mat.bg : [0, 0, 0];
  let fg: RGB;
  let glyph: string;

  if (isTerrain) {
    glyph = glyphMode === 'brogue' && mat.glyph !== null ? mat.glyph : engineChar;
    fg = glyphMode === 'brogue' && mat.fg ? mat.fg : attrColour(snap.attr[i], palette);
  } else {
    glyph = engineChar;
    fg = attrColour(snap.attr[i], palette);
  }

  if (layerByte & LAYER_MULTI_HUED && !isTerrain) fg = shimmerColour(palette, x, y, animate ? time : 0);

  const landmark = isTerrain && mat.landmark === true;
  if (landmark) fg = lifted(fg, LANDMARK_LUMINANCE);
  /* Plain terrain's symbol takes the light; a landmark's, like a creature's or an item's, keeps most of its own colour. */
  const symbolShaded = isTerrain && !landmark;
  let own = fg;

  const solid = isTerrain && mat.solid && glyphMode === 'brogue';
  if (mat.solid) bg = scale(bg, 0.9 + 0.2 * cellHash(x, y));
  /* The ground without its dance or flicker. */
  let calm = bg;

  if (mat.dance && animate) {
    const n = cellNoise(x, y, time, 1.3);
    bg = scale(bg, 1 + mat.dance * n);
    fg = scale(fg, 1 + mat.dance * 0.6 * n);
  }

  const effect = snap.effect[i];
  if (effect !== NO_EFFECT) {
    const gas = attrColour(effect, palette);
    bg = mix(bg, scale(gas, 0.55), 0.6);
    calm = mix(calm, scale(gas, 0.55), 0.6);
  }

  if (visible) {
    const light = lightAt(frame, x, y);
    bg = multiply(bg, light);
    if (symbolShaded) fg = multiply(fg, light);
    else if (layer !== LAYER_PLAYER) fg = mix(fg, multiply(fg, light), 0.3);
  } else {
    bg = rememberedColour(bg, 0.32);
    if (symbolShaded) fg = rememberedColour(fg, 0.42);
    else if (layer !== LAYER_PLAYER) fg = mix(fg, rememberedColour(fg, 0.6), 0.5);
  }

  if (snap.hallucinating && !isTerrain && layer !== LAYER_PLAYER) {
    const phase = Math.floor(time * 2);
    fg = BASE_ATTR_COLOURS[1 + Math.floor(cellHash(x, y, phase) * 15)];
    own = fg;
    glyph = HALLUCINATION_GLYPHS[Math.floor(cellHash(y, x, phase) * HALLUCINATION_GLYPHS.length)];
  }

  /* A symbol that keeps its own colour (the hero, creatures, items, landmarks) is kept apart from its ground; plain terrain blends in. */
  let outline: RGB | null = null;
  if (!symbolShaded) ({ fg, outline } = separate(fg, bg, parting(own, () => (visible ? multiply(calm, lightAt({ ...frame, animate: false }, x, y)) : rememberedColour(calm, 0.32)))));

  return { glyph, fg, bg, solid, terrain: isTerrain, landmark, outline };
}

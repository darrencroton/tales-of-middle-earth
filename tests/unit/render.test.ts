import { FlameField } from '../../web/src/render/fire.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellAppearance, rememberedColour, type AppearanceContext } from '../../web/src/render/appearance.ts';
import { BASE_ATTR_COLOURS, MIN_RECOLOUR, cellHash, desaturate, luminance, mix, separate, separation, toCss } from '../../web/src/render/colour.ts';
import { drawnEffects } from '../../web/src/render/effects.ts';
import { computeEmissive, falloff, hasLineOfLight, lightAt, type LightFrame } from '../../web/src/render/lighting.ts';
import { FB_FLOOR, FB_NO_VISION, FB_NO_WALK, FB_WALL, buildMaterials, classifyFeature, type FeatureInfo } from '../../web/src/render/materials.ts';
import {
  CAVE_GLOW,
  CAVE_MARK,
  CAVE_PLIT,
  CAVE_SEEN,
  LAYER_MONSTER,
  LAYER_MULTI_HUED,
  LAYER_PLAYER,
  LAYER_TERRAIN,
  type LevelSnapshot,
} from '../../web/src/render/snapshot.ts';
import { snapshot } from './fixtures.ts';

const feature = (name: string, flags = 0, ch = '.', attr = 1): FeatureInfo => ({ name, ch: ch.charCodeAt(0), attr, flags });

const FEATURES: FeatureInfo[] = [
  feature('nothing'),
  feature('open floor', FB_FLOOR),
  feature('granite wall', FB_WALL | FB_NO_VISION | FB_NO_WALK, '#'),
  feature('pool of deep lava', FB_FLOOR, '.', 12),
  feature('Building', FB_FLOOR, '7', 8),
  feature('ice', FB_FLOOR),
];
const WALL = 2;
const LAVA = 3;
const SHOP = 4;
const ICE = 5;

describe('colour helpers', () => {
  it('formats and clamps CSS colours', () => {
    assert.equal(toCss([0, 0.5, 2]), 'rgb(0,128,255)');
  });

  it('mixes and desaturates', () => {
    assert.deepEqual(mix([0, 0, 0], [1, 1, 1], 0.25), [0.25, 0.25, 0.25]);
    const grey = desaturate([1, 0, 0], 1);
    assert.ok(Math.abs(grey[0] - grey[1]) < 1e-9 && Math.abs(grey[1] - grey[2]) < 1e-9);
    assert.ok(Math.abs(luminance(grey) - luminance([1, 0, 0])) < 1e-9);
  });

  it('keeps a symbol apart from its ground', () => {
    const white: [number, number, number] = [1, 1, 1];
    assert.deepEqual(separate(white, [0.2, 0.15, 0.1], 'outline'), { fg: white, outline: null }, 'nothing changes on dark ground');
    const onIce = separate(white, [0.92, 0.99, 0.8], 'outline');
    assert.deepEqual(onIce.fg, white, 'a bright symbol keeps its colour');
    assert.ok(onIce.outline && luminance(onIce.outline) < 0.25, 'and gets a dark outline');
    const floor: [number, number, number] = [0.24, 0.18, 0.11];
    const dim = separate([0.3, 0.3, 0.3], floor, 'lighten');
    assert.equal(dim.outline, null);
    assert.ok(Math.abs(separation(dim.fg, floor) - MIN_RECOLOUR) < 1e-9, 'a dim symbol is moved just far enough');
    assert.ok(luminance(dim.fg) > 0.3, 'lighter');
    const darker = separate([0.45, 0.45, 0.45], [0.6, 0.6, 0.6], 'darken');
    assert.ok(luminance(darker.fg) < 0.45, 'or darker');
    assert.equal(separate([0.3, 0.3, 0.3], [0.95, 0.95, 0.95], 'darken').outline, null, 'a dim symbol on pale ground is already apart');
    const close = separate(white, [0.85, 0.85, 0.85], 'outline').outline!;
    const touching = separate(white, [0.95, 0.95, 0.95], 'outline').outline!;
    assert.ok(luminance(close) / 0.85 > luminance(touching) / 0.95, 'the outline deepens as the two come closer');
  });

  it('hashes cells deterministically into 0..1', () => {
    assert.equal(cellHash(3, 4), cellHash(3, 4));
    assert.notEqual(cellHash(3, 4), cellHash(4, 3));
    for (let i = 0; i < 100; i++) {
      const h = cellHash(i, i * 7);
      assert.ok(h >= 0 && h <= 1);
    }
  });
});

describe('materials', () => {
  it('classifies tome2 terrain by name', () => {
    assert.equal(classifyFeature(feature('granite wall', FB_WALL)).solid, true);
    assert.equal(classifyFeature(feature('open floor', FB_FLOOR)).glyph, '·');
    assert.equal(classifyFeature(feature('pool of deep water')).glyph, '≈');
    assert.ok(classifyFeature(feature('pool of deep lava')).emit);
    assert.equal(classifyFeature(feature('tree')).glyph, '♣');
    assert.equal(classifyFeature(feature('locked door')).glyph, '+');
  });

  it('keeps shop entrances as glyphs, not solid blocks', () => {
    const shop = classifyFeature(feature('Building', 0, '1'));
    assert.equal(shop.solid, false);
    assert.equal(shop.glyph, null);
  });

  it('prefers treasure veins over plain veins', () => {
    const vein = classifyFeature(feature('magma vein with treasure', FB_WALL, '*'));
    assert.equal(vein.glyph, '*');
    assert.equal(vein.solid, false);
  });

  it('falls back on flags for unknown features', () => {
    assert.equal(classifyFeature(feature('mystery rock', FB_WALL | FB_NO_VISION | FB_NO_WALK)).solid, true);
    const odd = classifyFeature(feature('strange glyph', FB_FLOOR, '&'));
    assert.equal(odd.solid, false);
    assert.equal(odd.glyph, null);
  });
});

describe('lighting', () => {
  const materials = buildMaterials(FEATURES);

  it('falls off smoothly to zero beyond the radius', () => {
    assert.equal(falloff(0, 3), 1);
    assert.ok(falloff(1, 3) > falloff(2, 3));
    assert.equal(falloff(4, 3), 0);
  });

  it('blocks light behind walls', () => {
    const snap = snapshot(5, 1);
    assert.equal(hasLineOfLight(snap, materials, 0, 0, 4, 0), true);
    snap.feat[2] = WALL;
    assert.equal(hasLineOfLight(snap, materials, 0, 0, 4, 0), false);
    assert.equal(hasLineOfLight(snap, materials, 0, 0, 2, 0), true, 'the wall itself is lit');
  });

  it('spreads lava glow to visible cells only, stopping at walls', () => {
    const snap = snapshot(7, 1, { info: new Uint16Array(7).fill(CAVE_SEEN) });
    snap.feat[0] = LAVA;
    snap.feat[3] = WALL;
    snap.info[1] = 0;
    const emissive = computeEmissive(snap, materials);
    assert.ok(emissive[0] > 0, 'source lit');
    assert.equal(emissive[1 * 3], 0, 'unseen cell unlit');
    assert.ok(emissive[2 * 3] > 0, 'seen cell lit');
    assert.equal(emissive[4 * 3], 0, 'cell behind wall unlit');
  });

  it('combines torch light, room light and a visibility floor', () => {
    const snap = snapshot(6, 1, { info: new Uint16Array(6).fill(CAVE_SEEN) });
    snap.info[0] |= CAVE_PLIT;
    snap.info[1] |= CAVE_PLIT;
    snap.info[3] |= CAVE_GLOW;
    const frame: LightFrame = { snap, emissive: new Float32Array(6 * 3), time: 0, animate: false };
    const near = lightAt(frame, 0, 0);
    const far = lightAt(frame, 1, 0);
    assert.ok(near[0] > far[0], 'torch is brighter at the player');
    assert.ok(near[0] > near[2], 'torch light is warm');
    assert.ok(lightAt(frame, 3, 0)[0] > 0.5, 'glowing room is lit');
    assert.ok(lightAt(frame, 5, 0)[0] > 0, 'visible cells are never pitch black');
  });
});

describe('cell appearance', () => {
  const materials = buildMaterials(FEATURES);
  const context = (snap: LevelSnapshot, glyphMode: 'brogue' | 'classic' = 'brogue'): AppearanceContext => ({
    frame: { snap, emissive: new Float32Array(snap.width * snap.height * 3), time: 0, animate: false },
    materials,
    palette: BASE_ATTR_COLOURS,
    glyphMode,
  });

  it('hides unknown cells', () => {
    const snap = snapshot(1, 1, { layer: new Uint8Array(1) });
    assert.equal(cellAppearance(context(snap), 0, 0), null);
  });

  it('uses Brogue glyphs or classic characters', () => {
    const snap = snapshot(1, 1, { info: new Uint16Array([CAVE_SEEN | CAVE_GLOW]) });
    assert.equal(cellAppearance(context(snap), 0, 0)?.glyph, '·');
    assert.equal(cellAppearance(context(snap, 'classic'), 0, 0)?.glyph, '.');
  });

  it('draws walls as solid blocks in Brogue mode only', () => {
    const snap = snapshot(1, 1, { info: new Uint16Array([CAVE_SEEN | CAVE_GLOW]), feat: new Uint8Array([WALL]) });
    assert.equal(cellAppearance(context(snap), 0, 0)?.solid, true);
    assert.equal(cellAppearance(context(snap, 'classic'), 0, 0)?.solid, false);
  });

  it('tints remembered cells dim and blue', () => {
    const snap = snapshot(2, 1, { info: new Uint16Array(2).fill(CAVE_MARK) });
    snap.info[1] = CAVE_SEEN | CAVE_GLOW;
    const remembered = cellAppearance(context(snap), 0, 0)!;
    const visible = cellAppearance(context(snap), 1, 0)!;
    assert.ok(luminance(remembered.fg) < luminance(visible.fg));
    assert.ok(remembered.bg[2] > remembered.bg[0], 'memory is blue-tinted');
    const memory = rememberedColour([1, 0, 0], 0.4);
    assert.ok(memory[0] < 1 && memory[2] > 0);
  });

  it('keeps a landmark readable in the dark and in memory, its ground as dark as the rest', () => {
    const snap = snapshot(3, 1, { info: new Uint16Array([CAVE_MARK, CAVE_MARK, CAVE_SEEN]), feat: new Uint8Array([1, SHOP, SHOP]) });
    snap.glyph.set([46, 55, 55]);
    snap.attr.set([8, 8, 8]);
    const floor = cellAppearance(context(snap), 0, 0)!;
    const remembered = cellAppearance(context(snap), 1, 0)!;
    const unlit = cellAppearance(context(snap), 2, 0)!;
    assert.equal(remembered.landmark, true);
    assert.equal(floor.landmark, false);
    assert.ok(luminance(remembered.fg) > 0.3, 'a dark grey shop number is lifted');
    assert.ok(luminance(unlit.fg) > 0.3, 'and keeps its colour out of the light');
    assert.ok(luminance(remembered.bg) < 0.1, 'the building stays dark');
    snap.info[1] = 0;
    assert.equal(cellAppearance(context(snap), 1, 0)?.landmark, false, 'a landmark the hero does not know is not told apart');
  });

  it('outlines the hero on torchlit ice, never plain terrain', () => {
    const snap = snapshot(2, 1, { info: new Uint16Array(2).fill(CAVE_SEEN | CAVE_GLOW | CAVE_PLIT), feat: new Uint8Array([ICE, ICE]) });
    snap.layer[0] = LAYER_PLAYER;
    snap.glyph[0] = '@'.charCodeAt(0);
    const hero = cellAppearance(context(snap), 0, 0)!;
    assert.deepEqual(hero.fg, BASE_ATTR_COLOURS[1], 'the hero stays white');
    assert.ok(hero.outline && luminance(hero.outline) < luminance(hero.bg) / 2);
    assert.equal(cellAppearance(context(snap), 1, 0)?.outline, null);
  });

  it('keeps a dim symbol on one side of its ground while the torch flickers', () => {
    const snap = snapshot(3, 1, { info: new Uint16Array(3).fill(CAVE_SEEN | CAVE_PLIT), feat: new Uint8Array(3).fill(ICE) });
    snap.layer[2] = LAYER_MONSTER;
    snap.attr[2] = 2;
    const frames = Array.from({ length: 200 }, (_, k) => cellAppearance({ ...context(snap), frame: { ...context(snap).frame, time: k * 0.037, animate: true } }, 2, 0)!);
    const darker = frames.map((c) => luminance(c.fg) < luminance(c.bg));
    assert.ok(darker.every((d) => d === darker[0]));
  });

  it('keeps monsters vivid in dim light', () => {
    const snap = snapshot(1, 1, { info: new Uint16Array([CAVE_SEEN]), layer: new Uint8Array([LAYER_MONSTER]) });
    snap.attr[0] = 4;
    snap.glyph[0] = 'o'.charCodeAt(0);
    const cell = cellAppearance(context(snap), 0, 0)!;
    assert.equal(cell.glyph, 'o');
    assert.ok(cell.fg[0] > 0.5, 'monster colour survives darkness');
  });
});

describe('drawn effects', () => {
  const COLS = 20;
  const ROWS = 4;
  const code = (c: string) => c.charCodeAt(0);
  /** A 4x2 level drawn at row 1, column 13 of a 20x4 terminal, as tome2 shows it. */
  const setup = (over: Partial<LevelSnapshot> = {}) => {
    const snap = snapshot(4, 2, over);
    const screen = { chars: new Uint8Array(COLS * ROWS).fill(0x20), attrs: new Uint8Array(COLS * ROWS) };
    for (let y = 0; y < snap.height; y++) {
      for (let x = 0; x < snap.width; x++) {
        const i = (y + snap.rowMap) * COLS + x + snap.colMap;
        screen.chars[i] = snap.glyph[y * snap.width + x];
        screen.attrs[i] = snap.attr[y * snap.width + x];
      }
    }
    const base = { chars: screen.chars.slice(), attrs: screen.attrs.slice() };
    const at = (x: number, y: number) => (y + snap.rowMap) * COLS + x + snap.colMap;
    return { snap, screen, base, at };
  };

  it('finds a bolt drawn over the map', () => {
    const { snap, screen, base, at } = setup();
    screen.chars[at(2, 1)] = code('*');
    screen.attrs[at(2, 1)] = 6;
    assert.deepEqual(drawnEffects(snap, screen, base, COLS, ROWS, { row: 0, col: 0 }), [{ x: 2, y: 1, ch: code('*'), attr: 6 }]);
  });

  it('ignores grids tome2 only redrew: shimmering water, a creature that moved', () => {
    const { snap, screen, base, at } = setup();
    snap.glyph.fill(code('~'));
    snap.layer.fill(LAYER_TERRAIN | LAYER_MULTI_HUED);
    for (let x = 0; x < 4; x++) {
      screen.chars[at(x, 0)] = base.chars[at(x, 0)] = code('~');
      screen.attrs[at(x, 0)] = 14;
    }
    snap.glyph[snap.width + 1] = code('o');
    snap.layer[snap.width + 1] = LAYER_MONSTER;
    screen.chars[at(1, 1)] = code('o');
    assert.deepEqual(drawnEffects(snap, screen, base, COLS, ROWS, { row: 0, col: 0 }), []);
  });

  it('compares each grid with where it was drawn when the view has moved with the hero', () => {
    const { snap, base } = setup();
    snap.glyph.set([...'abcdefgh'].map(code));
    for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) base.chars[(y + 1) * COLS + x + 13] = snap.glyph[y * 4 + x];
    /* The view now starts a column on: every grid is drawn a column to the left, one of them under a bolt. */
    snap.panelCol = 1;
    const screen = { chars: new Uint8Array(COLS * ROWS).fill(0x20), attrs: base.attrs.slice() };
    for (let y = 0; y < 2; y++) for (let x = 1; x < 4; x++) screen.chars[(y + 1) * COLS + x - 1 + 13] = snap.glyph[y * 4 + x];
    screen.chars[2 * COLS + 2 - 1 + 13] = code('*');
    screen.attrs[2 * COLS + 2 - 1 + 13] = 6;
    /* What was already drawn on a grid at the last idle, though not the snapshot's, is not new. */
    base.chars[1 * COLS + 3 + 13] = code('X');
    screen.chars[1 * COLS + 3 - 1 + 13] = code('X');
    assert.deepEqual(drawnEffects(snap, screen, base, COLS, ROWS, { row: 0, col: 0 }), [{ x: 2, y: 1, ch: code('*'), attr: 6 }]);
  });

  it('ignores the symbols hallucination gives creatures', () => {
    const { snap, screen, base, at } = setup({ hallucinating: true });
    snap.glyph[1] = code('k');
    snap.layer[1] = LAYER_MONSTER;
    screen.chars[at(1, 0)] = code('D');
    assert.deepEqual(drawnEffects(snap, screen, base, COLS, ROWS, { row: 0, col: 0 }), []);
  });
});

describe('flames', () => {
  it('stay low on wide and tall screens', () => {
    for (const [cols, rows, reach] of [[210, 98, 0.34], [98, 210, 0.46], [350, 175, 0.4]] as const) {
      const flames = new FlameField({ reach, rise: 8, intensity: 1 });
      flames.resize(cols, rows);
      for (const t of [0, 3.7, 11.2, 40]) {
        flames.update(t, 1.2);
        let top = 0;
        let bottom = 0;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            if (y < rows * 0.3) top = Math.max(top, flames.heat[y * cols + x]);
            if (y > rows * 0.8) bottom = Math.max(bottom, flames.heat[y * cols + x]);
          }
        }
        assert.equal(top, 0, `heat near the top of ${cols}x${rows} at ${t}s`);
        assert.ok(bottom > 0.3, `flames at the bottom of ${cols}x${rows}`);
      }
    }
  });
});

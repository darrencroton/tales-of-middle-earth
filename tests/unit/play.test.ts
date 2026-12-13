import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandGroups, commandKeys, commandRefusal, contextActions, contextualAction, CONTROLLING, converseMacro, creaturePowersMacro, exploreRefusal, pickupCommand, releaseMacro, restMacro, speedAction, transitionUnderfoot, waitCommand, WORLD_MAP_EXPLORE_LEVEL, type CommandContext } from '../../web/src/play/actions.ts';
import { findPath, floodFill, gridDistance, type TravelGrid } from '../../web/src/play/pathfinding.ts';
import { classifyPrompt, directionDigit, isAdjacent, isIrreversible } from '../../web/src/play/prompts.ts';
import { TargetPicker, cursorMoves } from '../../web/src/play/targeting.ts';
import { approachTarget, FAR_WALK_STEPS, goAction, isKnown, outOfSight, pushPast, rubbleBeside, stepTowards, STOP_MESSAGES, stopMessage, tapAction, TOO_HARD, Travel, travelGrid, type StopContext, type TravelContext } from '../../web/src/play/travel.ts';
import { FB_DOOR, FB_NO_VISION, FB_NO_WALK, FB_WALL, buildMaterials, walkableFor, type FeatureInfo } from '../../web/src/render/materials.ts';
import { CAVE_MARK, CAVE_SEEN, LAYER_MONSTER, LAYER_TERRAIN, type LevelSnapshot, type MonsterState } from '../../web/src/render/snapshot.ts';
import { monster, snapshot } from './fixtures.ts';

const keys = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('prompt classification', () => {
  it('recognises tome2 prompts', () => {
    assert.equal(classifyPrompt(''), 'none');
    assert.equal(classifyPrompt('You feel hungry. -more-'), 'more');
    assert.equal(classifyPrompt('Really quit? [y/n] '), 'yesno');
    assert.equal(classifyPrompt("Direction ('*' to choose a target, Escape to cancel)? "), 'aim');
    assert.equal(classifyPrompt("Direction ('5' for target, '*' to re-target, Escape to cancel)? "), 'aim');
    assert.equal(classifyPrompt('Direction (Escape to cancel)? '), 'direction');
    assert.equal(classifyPrompt('(Inven: b-e, ESC) Wear/Wield which item?'), 'item');
    assert.equal(classifyPrompt('You see a Kobold.'), 'other');
  });

  it('recognises a shop question whose [y/n] runs off the screen', () => {
    const row0 = (text: string) => text.slice(0, 80).trim();
    assert.equal(classifyPrompt(row0('Sell an Elven Bar Chain Mail of Resistance (-2 to accuracy) [18,+12] (+3 to stealth)? [y/n/RET/ESC] ')), 'yesno');
    assert.equal(classifyPrompt(row0('Buy a Spectral Lucerne Hammer (*Defender*) (2d5) (+1,-2) [+1] (+4 to stealth)? [y/n/RET/ESC] ')), 'yesno');
    assert.equal(classifyPrompt('(Inven: a-w, / for Equip, ESC) Sell which item?'), 'item');
  });

  it('recognises yes/no questions however tome2 words their keys', () => {
    assert.equal(classifyPrompt('Leave this unique level forever (y/n) ? ', true), 'yesno');
    assert.equal(classifyPrompt('Again(Y/N)?', true), 'yesno');
    assert.equal(classifyPrompt('Allow shots to pierce? ', true), 'yesno');
    assert.equal(classifyPrompt('Recall details? (k/p/y/n): ', true), 'other');
  });

  it('asks a single lettered choice, but not an armour named in a message', () => {
    assert.equal(classifyPrompt('Create [S]hots? ', true), 'choice');
    assert.equal(classifyPrompt('You see a Soft Leather Armour [8].'), 'other');
  });

  it('marks a yes that cannot be taken back', () => {
    assert.ok(isIrreversible('Leave this unique level forever?'));
    assert.ok(isIrreversible('Really abandon the quest?'));
    assert.ok(isIrreversible('This will destroy the ring. Do you wish to continue?'));
    assert.ok(isIrreversible('Abandon it permanently?'));
    assert.ok(!isIrreversible('Do you want to abandon the creature?'));
    assert.ok(!isIrreversible('Really leave the level?'));
    assert.ok(!isIrreversible('Next time, recall to this level?'));
  });
});

describe('staying still', () => {
  it('waits without picking up, whichever way always_pickup is set', () => {
    assert.equal(waitCommand(false), ',');
    assert.equal(waitCommand(true), 'g');
    assert.notEqual(waitCommand(false), pickupCommand(false));
    assert.notEqual(waitCommand(true), pickupCommand(true));
  });
});

describe('directions', () => {
  it('maps deltas to keypad digits', () => {
    assert.equal(directionDigit(0, -1), '8');
    assert.equal(directionDigit(1, 1), '3');
    assert.equal(directionDigit(-5, 0), '4');
    assert.equal(directionDigit(0, 0), '5');
  });

  it('detects adjacency including diagonals', () => {
    assert.ok(isAdjacent(5, 5, 6, 6));
    assert.ok(!isAdjacent(5, 5, 5, 5));
    assert.ok(!isAdjacent(5, 5, 7, 5));
  });
});

function gridFrom(rows: string[]): TravelGrid {
  return {
    width: rows[0].length,
    height: rows.length,
    passable: (x, y) => rows[y][x] !== '#',
  };
}

describe('pathfinding', () => {
  it('finds the shortest 8-way path', () => {
    const path = findPath(gridFrom(['.....', '.....', '.....']), { x: 0, y: 0 }, { x: 4, y: 2 })!;
    assert.equal(path.length, 4);
    assert.deepEqual(path.at(-1), { x: 4, y: 2 });
  });

  it('routes around walls', () => {
    const grid = gridFrom(['.#...', '.#.#.', '...#.']);
    const path = findPath(grid, { x: 0, y: 0 }, { x: 4, y: 0 })!;
    assert.ok(path);
    for (const p of path) assert.notEqual(grid.passable(p.x, p.y), false, `stepped on wall at ${p.x},${p.y}`);
  });

  it('returns null when unreachable and [] when already there', () => {
    assert.equal(findPath(gridFrom(['.#.', '.#.', '.#.']), { x: 0, y: 0 }, { x: 2, y: 2 }), null);
    assert.deepEqual(findPath(gridFrom(['..']), { x: 1, y: 0 }, { x: 1, y: 0 }), []);
  });

  it('counts steps to every reachable cell, nearest first, until the visitor has seen enough', () => {
    const grid = gridFrom(['..#.', '.##.', '....']);
    assert.deepEqual([...floodFill(grid, { x: 0, y: 0 })], [0, 1, -1, 5, 1, -1, -1, 4, 2, 2, 3, 4]);
    const seen: number[] = [];
    floodFill(grid, { x: 0, y: 0 }, (i) => (seen.push(i), i === 0));
    assert.deepEqual(seen, [0]);
    assert.equal(gridDistance({ x: 0, y: 0 }, { x: 3, y: -2 }), 3);
  });

  it('allows an impassable goal such as a monster', () => {
    const grid = gridFrom(['..#']);
    assert.deepEqual(findPath(grid, { x: 0, y: 0 }, { x: 2, y: 0 }), [{ x: 1, y: 0 }, { x: 2, y: 0 }]);
  });
});

const FEATURES = [
  { name: 'nothing', ch: 32, attr: 0, flags: 0 },
  { name: 'open floor', ch: 46, attr: 1, flags: 0 },
  { name: 'granite wall', ch: 35, attr: 1, flags: FB_WALL | FB_NO_WALK | FB_NO_VISION, dig: 56 },
  { name: 'door', ch: 43, attr: 7, flags: FB_DOOR | FB_NO_WALK | FB_NO_VISION },
  { name: 'permanent wall', ch: 35, attr: 1, flags: FB_WALL | FB_NO_WALK | FB_NO_VISION },
  { name: 'magma vein', ch: 35, attr: 1, flags: FB_WALL | FB_NO_WALK | FB_NO_VISION, dig: 14 },
];
const MATERIALS = buildMaterials(FEATURES);

function level(rows: string[], player: { x: number; y: number }): LevelSnapshot {
  const width = rows[0].length;
  const height = rows.length;
  const n = width * height;
  const feat = new Uint8Array(n);
  const layer = new Uint8Array(n).fill(LAYER_TERRAIN);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const i = y * width + x;
      feat[i] = ch === '#' ? 2 : ch === '+' ? 3 : ch === '%' ? 4 : ch === '*' ? 5 : 1;
      if (ch === 'k') layer[i] = LAYER_MONSTER;
    }),
  );
  return snapshot(width, height, { py: player.y, px: player.x, lightRadius: 1, depth: 1, feat, info: new Uint16Array(n).fill(CAVE_SEEN), layer });
}

describe('travel', () => {
  const ctx = (snap: LevelSnapshot, monsters: MonsterState[] = [], hp = 10): TravelContext => ({ snap, materials: MATERIALS, monsters, hp });

  it('treats walls and visible monsters as blocking', () => {
    const grid = travelGrid(level(['.#k'], { x: 0, y: 0 }), MATERIALS);
    assert.equal(grid.passable(1, 0), false);
    assert.equal(grid.passable(2, 0), false);
    assert.equal(grid.passable(0, 0), true);
  });

  it('stops when the way keeps changing and the hero goes round in circles', () => {
    const snap = level(['......'], { x: 2, y: 0 });
    const travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    const at = (x: number) => travel.step(ctx({ ...snap, px: x }));
    for (const x of [2, 3, 2, 3]) assert.equal(at(x).kind, 'keys');
    assert.deepEqual(at(2), { kind: 'stop', reason: 'blocked' });
  });

  it('steps towards the goal and stops on arrival', () => {
    const snap = level(['.....'], { x: 0, y: 0 });
    const travel = new Travel({ x: 2, y: 0 }, ctx(snap));
    const first = travel.step(ctx(snap));
    assert.deepEqual(first.kind === 'keys' && first.keys, [92, ...keys(';6')]);
    assert.equal(travel.walked, 1);
    snap.px = 2;
    assert.deepEqual(travel.step(ctx(snap)), { kind: 'stop', reason: 'arrived' });
  });

  it('stops when the hero lands far from the last step (a new area of the land)', () => {
    const snap = level(['..........'], { x: 1, y: 0 });
    const travel = new Travel({ x: 0, y: 0 }, ctx(snap));
    assert.equal(travel.step(ctx(snap)).kind, 'keys');
    snap.px = 8;
    assert.deepEqual(travel.step(ctx(snap)), { kind: 'stop', reason: 'interrupted' });
  });

  it('takes one step towards an unseen tap, round a known wall within 45°', () => {
    const open = level(['.....', '.....', '.....'], { x: 2, y: 1 });
    assert.deepEqual(stepTowards(open, MATERIALS, { x: 9, y: 1 }), { x: 3, y: 1 });
    assert.deepEqual(stepTowards(open, MATERIALS, { x: 9, y: 4 }), { x: 3, y: 2 });
    assert.deepEqual(stepTowards(open, MATERIALS, { x: 2, y: -6 }), { x: 2, y: 0 });
    const walled = level(['.....', '...#.', '.....'], { x: 2, y: 1 });
    assert.deepEqual(stepTowards(walled, MATERIALS, { x: 9, y: 2 }), { x: 3, y: 2 });
    const boxed = level(['...#', '..##', '...#'], { x: 2, y: 1 });
    assert.equal(stepTowards(boxed, MATERIALS, { x: 9, y: 1 }), null);
  });

  it('steps along the edge of the level towards a tap beyond it', () => {
    const edge = level(['...', '...'], { x: 2, y: 0 });
    assert.deepEqual(stepTowards(edge, MATERIALS, { x: 6, y: 3 }), { x: 2, y: 1 });
    assert.equal(stepTowards(level(['...'], { x: 2, y: 0 }), MATERIALS, { x: 6, y: 0 }), null);
  });

  it('takes a one-step journey without stopping or a word after it', () => {
    const snap = level(['...'], { x: 0, y: 0 });
    const travel = new Travel({ x: 1, y: 0 }, ctx(snap), { oneStep: true });
    assert.equal(travel.step(ctx(snap, [monster({ id: 9, x: 2, y: 0 })])).kind, 'keys');
    assert.deepEqual(travel.step(ctx(snap, [monster({ id: 9, x: 2, y: 0 })])), { kind: 'stop', reason: 'interrupted' });
  });

  it('tells known cells from unseen ones', () => {
    const snap = level(['............'], { x: 0, y: 0 });
    for (let x = 4; x < 12; x++) snap.info[x] = 0;
    assert.equal(isKnown(snap, { x: 9, y: 0 }), false);
    assert.equal(isKnown(snap, { x: 2, y: 0 }), true);
  });

  it('decides a tap by the question tome2 asks', () => {
    const snap = level(['.....', '.....', '.....'], { x: 2, y: 1 });
    const tap = (x: number, y: number, prompt: Parameters<typeof tapAction>[3]) => tapAction(snap, MATERIALS, { x, y }, prompt);
    assert.deepEqual(tap(3, 0, 'direction'), { kind: 'direction', digit: '9' });
    assert.deepEqual(tap(0, 0, 'direction'), { kind: 'none' });
    assert.deepEqual(tap(1, 1, 'aim'), { kind: 'direction', digit: '4' });
    assert.deepEqual(tap(0, 0, 'aim'), { kind: 'target', cell: { x: 0, y: 0 } });
    assert.deepEqual(tap(2, 1, 'point'), { kind: 'point', cell: { x: 2, y: 1 } });
    snap.atCommand = false;
    assert.deepEqual(tap(0, 0, 'none'), { kind: 'interrupt' });
    assert.deepEqual(tap(0, 0, 'other'), { kind: 'none' });
    snap.atCommand = true;
    assert.deepEqual(tap(2, 1, 'none'), { kind: 'wait' });
  });

  it('travels to a known place, steps to a neighbour and towards the unseen', () => {
    const snap = level(['............'], { x: 0, y: 0 });
    for (let x = 4; x < 12; x++) snap.info[x] = 0;
    assert.deepEqual(goAction(snap, MATERIALS, { x: 3, y: 0 }), { kind: 'travel', cell: { x: 3, y: 0 } });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 1, y: 0 }), { kind: 'step', cell: { x: 1, y: 0 } });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 9, y: 0 }), { kind: 'step', cell: { x: 1, y: 0 } });
    assert.deepEqual(goAction(snap, MATERIALS, { x: -5, y: 0 }), { kind: 'none' });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 3, y: 0 }, 'none'), { kind: 'travel', cell: { x: 3, y: 0 } });
  });

  it('talks to a neutral creature tapped beside the hero, and steps towards anyone else', () => {
    const snap = level(['.....'], { x: 2, y: 0 });
    const creature = (x: number, status: number) => ({ id: 1, name: 'Melinda Proudfoot', ch: 104, attr: 1, x, y: 0, hp: 9, maxhp: 9, asleep: 0, afraid: 0, unique: 1, status });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 1, y: 0 }, 'none', { monsters: [creature(1, 0)] }), { kind: 'talk', digit: '4' });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 3, y: 0 }, { monsters: [creature(3, 0)] }), { kind: 'talk', digit: '6' });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 3, y: 0 }, { monsters: [creature(3, -2)] }), { kind: 'step', cell: { x: 3, y: 0 } });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 4, y: 0 }, { monsters: [creature(4, 0)] }), { kind: 'travel', cell: { x: 4, y: 0 } });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 1, y: 0 }, 'direction', { monsters: [creature(1, 0)] }), { kind: 'direction', digit: '4' });
  });

  it('marks a wall beside a hero who can dig on the first tap and digs on the second, says when it is too hard, and only bumps a door, a permanent wall or the level\'s edge', () => {
    const snap = level(['#####', '#*#+#', '#%..#', '#####'], { x: 2, y: 2 });
    snap.info.fill(CAVE_MARK);
    const weak = { dig: 30 };
    const vein = { x: 1, y: 1 };
    assert.deepEqual(tapAction(snap, MATERIALS, vein, 'none', weak), { kind: 'arm', cell: vein });
    assert.deepEqual(tapAction(snap, MATERIALS, vein, 'none', { ...weak, armed: vein }), { kind: 'dig', digit: '7' });
    assert.deepEqual(goAction(snap, MATERIALS, vein, { ...weak, armed: { x: 2, y: 1 } }), { kind: 'arm', cell: vein });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 2, y: 1 }, { ...weak, armed: { x: 2, y: 1 } }), { kind: 'refuse', why: TOO_HARD });
    assert.deepEqual(goAction(snap, MATERIALS, { x: 2, y: 1 }, { dig: 56, armed: { x: 2, y: 1 } }), { kind: 'dig', digit: '8' });
    for (const [x, y, ctx] of [[2, 1, {}], [3, 1, weak], [1, 2, weak], [2, 3, weak]] as const) {
      assert.deepEqual(goAction(snap, MATERIALS, { x, y }, ctx), { kind: 'step', cell: { x, y } });
    }
    assert.equal(goAction(snap, walkableFor(MATERIALS, { passes: [5] }), { x: 1, y: 1 }, weak).kind, 'step');
    snap.layer[6] = LAYER_MONSTER;
    assert.equal(goAction(snap, MATERIALS, { x: 1, y: 1 }, weak).kind, 'step');
  });

  it('steers the creature the hero controls a step towards the place tapped', () => {
    const snap = level(['.....', '.....', '.....'], { x: 0, y: 0 });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 4, y: 2 }, 'none', { steered: { x: 2, y: 1 } }), { kind: 'steer', digit: '3' });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 0, y: 0 }, 'none', { steered: { x: 2, y: 1 } }), { kind: 'steer', digit: '7' });
    assert.deepEqual(tapAction(snap, MATERIALS, { x: 2, y: 1 }, 'none', { steered: { x: 2, y: 1 } }), { kind: 'none' });
    assert.equal(tapAction(snap, MATERIALS, { x: 4, y: 2 }, 'none', { steered: null }).kind, 'refuse');
  });

  it('words why a journey stopped', () => {
    const base: StopContext = { light: false, exploring: false, walked: 0, approximate: false, depth: 1, lightRadius: 1 };
    const stop = (reason: Parameters<typeof stopMessage>[0]['reason'], extra = {}) => ({ kind: 'stop' as const, reason, ...extra });
    assert.equal(stopMessage(stop('hurt'), base), STOP_MESSAGES.hurt);
    assert.equal(stopMessage(stop('monster', { creature: 'the Cave spider', asleep: true }), base), 'You stop: Cave spider in sight, asleep.');
    assert.match(stopMessage(stop('explored'), { ...base, exploring: true, lightRadius: 0 }) ?? '', /too dark to explore further/);
    assert.match(stopMessage(stop('explored'), { ...base, exploring: true, lightRadius: 0, light: true }) ?? '', /Tap Light/);
    assert.equal(stopMessage(stop('explored'), { ...base, exploring: true, depth: 0, lightRadius: 0 }), STOP_MESSAGES.explored);
    assert.match(stopMessage(stop('dark'), { ...base, light: true }) ?? '', /Tap Light to light your way again/);
    assert.equal(stopMessage(stop('dark'), base), STOP_MESSAGES.dark);
  });

  it('says a walk ended short of the place only after a long enough walk', () => {
    const arrived = { kind: 'stop' as const, reason: 'arrived' as const };
    const short: StopContext = { light: false, exploring: false, walked: FAR_WALK_STEPS - 1, approximate: true, depth: 1, lightRadius: 1 };
    assert.equal(stopMessage(arrived, short), null);
    assert.equal(stopMessage(arrived, { ...short, walked: FAR_WALK_STEPS }), 'This is as far as you know the way.');
    assert.equal(stopMessage(arrived, { ...short, walked: FAR_WALK_STEPS, approximate: false }), null);
  });

  it('walks round a corner as near as the known way leads to an unseen tap', () => {
    const snap = level(['....#', '###.#', '###..'], { x: 0, y: 0 });
    assert.deepEqual(approachTarget(snap, MATERIALS, { x: 9, y: 9 }), { point: { x: 4, y: 2 }, exact: false });
  });

  it('opens closed doors on the way, saying which only when tome2 asks', () => {
    const snap = level(['.+..'], { x: 0, y: 0 });
    const travel = new Travel({ x: 3, y: 0 }, ctx(snap));
    const step = travel.step(ctx(snap));
    assert.deepEqual(step.kind === 'keys' && step.keys, [92, ...keys('o')]);
    assert.ok(travel.answering);
    const asked = travel.step({ ...ctx({ ...snap, atCommand: false }), prompt: 'direction' });
    assert.deepEqual(asked.kind === 'keys' && asked.keys, keys('6'));
    assert.ok(!travel.answering);
  });

  it('stops when a door stays shut after an attempt to open it', () => {
    const snap = level(['.+..'], { x: 0, y: 0 });
    const travel = new Travel({ x: 3, y: 0 }, ctx(snap));
    assert.equal(travel.step(ctx(snap)).kind, 'keys');
    assert.deepEqual(travel.step(ctx(snap)), { kind: 'stop', reason: 'shut' });
  });

  it('stops when hurt, blocked, the light goes out, or a creature comes into view', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    let travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    travel.step(ctx(snap));
    assert.deepEqual(travel.step(ctx(snap, [], 8)), { kind: 'stop', reason: 'hurt' });

    travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    travel.step(ctx(snap));
    assert.deepEqual(travel.step(ctx(snap)), { kind: 'stop', reason: 'blocked' });

    travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    travel.step(ctx(snap));
    assert.deepEqual(travel.step(ctx({ ...snap, px: 1, lightRadius: 0 })), { kind: 'stop', reason: 'dark' });

    travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    assert.deepEqual(travel.step(ctx(snap, [monster({ id: 7, x: 5, y: 5 })])), { kind: 'stop', reason: 'monster', creature: 'kobold', asleep: false });
  });

  it('stops for a sleeping creature that comes into view too', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    assert.deepEqual(travel.step(ctx(snap, [monster({ id: 7, x: 4, y: 0, asleep: 1 })])), { kind: 'stop', reason: 'monster', creature: 'kobold', asleep: true });
  });

  it('ignores creatures already in sight, however close, and allies', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const known = [monster({ id: 1, x: 5, y: 0, asleep: 1 }), monster({ id: 2, x: 1, y: 0, status: 3 }), monster({ id: 3, x: 1, y: 1 })];
    const travel = new Travel({ x: 3, y: 0 }, ctx(snap, known));
    assert.equal(travel.step(ctx(snap, known)).kind, 'keys');
    snap.px = 1;
    assert.equal(travel.step(ctx(snap, known.map((m) => ({ ...m, asleep: 0 })))).kind, 'keys');
  });

  it('stops once for a creature coming into sight, and not again while it stays', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const leper = [monster({ id: 1, x: 4, y: 0 })];
    const first = new Travel({ x: 5, y: 0 }, ctx(snap));
    assert.deepEqual(first.step(ctx(snap, leper)), { kind: 'stop', reason: 'monster', creature: 'kobold', asleep: false });
    const second = new Travel({ x: 5, y: 0 }, ctx(snap, leper));
    assert.equal(second.step(ctx(snap, leper)).kind, 'keys');
    snap.px = 1;
    const other = [...leper, monster({ id: 2, x: 1, y: 1 })];
    assert.deepEqual(second.step(ctx(snap, other)), { kind: 'stop', reason: 'monster', creature: 'kobold', asleep: false });
  });

  it('still stops when hurt by a creature in sight', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const leper = [monster({ id: 1, x: 2, y: 0 })];
    const travel = new Travel({ x: 5, y: 0 }, ctx(snap, leper));
    assert.equal(travel.step(ctx(snap, leper)).kind, 'keys');
    snap.px = 1;
    assert.deepEqual(travel.step(ctx(snap, leper, 8)), { kind: 'stop', reason: 'hurt' });
  });

  it('does not stop for a creature only sensed, out of line of sight', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const travel = new Travel({ x: 5, y: 0 }, ctx(snap));
    assert.equal(travel.step(ctx(snap, [monster({ id: 1, x: 4, y: 0, view: 0, target: 0 })])).kind, 'keys');
  });

  it('stops when a thief takes gold, though health is untouched', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const travel = new Travel({ x: 5, y: 0 }, { ...ctx(snap), gold: 100 });
    assert.equal(travel.step({ ...ctx(snap), gold: 100 }).kind, 'keys');
    assert.deepEqual(travel.step({ ...ctx({ ...snap, px: 1 }), gold: 60 }), { kind: 'stop', reason: 'robbed' });
  });

  it('stops again for a creature that leaves sight and comes back mid-journey', () => {
    const snap = level(['......'], { x: 0, y: 0 });
    const leper = [monster({ id: 1, x: 2, y: 0 })];
    const travel = new Travel({ x: 5, y: 0 }, ctx(snap, leper));
    assert.equal(travel.step(ctx(snap, leper)).kind, 'keys');
    snap.px = 1;
    assert.equal(travel.step(ctx(snap)).kind, 'keys');
    snap.px = 2;
    assert.deepEqual(travel.step(ctx(snap, [monster({ id: 1, x: 3, y: 0 })])), { kind: 'stop', reason: 'monster', creature: 'kobold', asleep: false });
  });

  it('walks through a companion in a corridor, pushing past it as tome2 does', () => {
    const snap = level(['..k..'], { x: 0, y: 0 });
    const friend = [monster({ id: 1, x: 2, y: 0, status: 3, name: 'dog', swap: 1 })];
    const passing = pushPast(snap, friend);
    assert.deepEqual([...passing], [2]);
    assert.equal(travelGrid(snap, MATERIALS, passing).passable(2, 0), true);
    const travel = new Travel({ x: 4, y: 0 }, { ...ctx(snap, friend), passing });
    assert.equal(travel.step({ ...ctx(snap, friend), passing }).kind, 'keys');
    assert.equal(new Travel({ x: 4, y: 0 }, ctx(snap, friend)).step(ctx(snap, friend)).kind, 'stop');
  });

  it('walks into a creature only on a journey to it; one found at another goal stands in the way', () => {
    const snap = level(['...'], { x: 0, y: 0 });
    const foe = monster({ id: 1, x: 2, y: 0, asleep: 1 });
    const hunt = new Travel({ x: 2, y: 0 }, ctx(snap, [foe]));
    assert.equal(hunt.step(ctx(snap, [foe])).kind, 'keys');
    const there = { ...snap, px: 1 };
    assert.deepEqual(hunt.step(ctx(there, [foe])).kind, 'keys');
    assert.deepEqual(hunt.step(ctx(there, [foe])), { kind: 'stop', reason: 'arrived' });
    const walk = new Travel({ x: 2, y: 0 }, ctx(snap));
    walk.step(ctx(snap));
    const neutral = monster({ id: 2, x: 2, y: 0, status: 0 });
    assert.deepEqual(walk.step(ctx(there, [neutral])), { kind: 'stop', reason: 'creatureInWay' });
  });

  it('plans through a creature shown but not in sight, which cannot then turn the way back and forth', () => {
    const snap = level(['.....k.'], { x: 0, y: 0 });
    const passing = outOfSight(snap, [monster({ id: 1, x: 5, y: 0, view: 0 })]);
    assert.deepEqual([...passing], [5]);
    assert.equal(travelGrid(snap, MATERIALS, passing).passable(5, 0), true);
    assert.equal(outOfSight(snap, [monster({ id: 1, x: 5, y: 0 })]).size, 0);
  });

  it('pushes past a companion beside the hero only when it can take their place, as the engine judges', () => {
    const snap = level(['..k..'], { x: 0, y: 0 });
    assert.equal(pushPast(snap, [monster({ id: 1, x: 2, y: 0, status: 4 })]).size, 0, 'not one the hero cannot push past');
    assert.equal(pushPast(snap, [monster({ id: 1, x: 2, y: 0, status: 4, swap: 1 })]).size, 1, 'one further off is planned through');
    const beside = { ...snap, px: 1 };
    assert.equal(pushPast(beside, [monster({ id: 1, x: 2, y: 0, status: 4, swap: 1 })]).size, 0, 'not one beside that cannot stand where the hero is');
    assert.equal(pushPast(beside, [monster({ id: 1, x: 2, y: 0, status: 4, swap: 2 })]).size, 1, 'one beside that can');
  });

  it('walks the terrain as the hero can: over a pit with levitation, round lava unless the way round is long, never into what bars them', () => {
    const features: FeatureInfo[] = [
      ...FEATURES,
      { name: 'dark pit', ch: 35, attr: 1, flags: FB_NO_WALK },
      { name: 'stream of shallow lava', ch: 46, attr: 1, flags: 0 },
      { name: 'web', ch: 43, attr: 1, flags: 0 },
    ];
    const base = buildMaterials(features);
    const hero = walkableFor(base, { passes: [6], barred: [8], harms: [7] });
    assert.ok(hero[6].walkable && hero[6].shortcut && !base[6].walkable);
    assert.ok(hero[7].walkable && hero[7].hazard && !hero[8].walkable && base[8].walkable);
    const at = (rows: string[], materials = hero) => {
      const snap = level(rows, { x: 0, y: 1 });
      const codes: Record<string, number> = { P: 6, L: 7, W: 8 };
      rows.forEach((row, y) => [...row].forEach((ch, x) => ch in codes && (snap.feat[y * snap.width + x] = codes[ch])));
      return findPath(travelGrid(snap, materials), { x: 0, y: 1 }, { x: rows[0].length - 1, y: 1 });
    };
    assert.equal(at(['#####', '.PPP.', '#####'])?.length, 4, 'crosses a chasm with levitation');
    assert.equal(at(['#####', '.PPP.', '#####'], base), null, 'not without it');
    assert.ok(at(['.....', '.LLL.', '#####'])!.every((p) => p.y === 0 || p.x === 4), 'goes round lava');
    assert.equal(at(['#####', '.LLL.', '#####'])?.length, 4, 'crosses it with no way round');
    assert.equal(at(['#####', '.WWW.', '#####']), null, 'never through a web');
  });

  it('stops when the engine is no longer waiting for a command', () => {
    const snap = level(['...'], { x: 0, y: 0 });
    const travel = new Travel({ x: 2, y: 0 }, ctx(snap));
    snap.atCommand = false;
    assert.deepEqual(travel.step(ctx(snap)), { kind: 'stop', reason: 'interrupted' });
  });
});

describe('targeting', () => {
  it('moves a free cursor diagonally first', () => {
    assert.deepEqual(cursorMoves(2, -1), keys('96'));
    assert.deepEqual(cursorMoves(0, 0), []);
  });

  it('selects a cycled target when the cursor lands on it', () => {
    const picker = new TargetPicker({ x: 5, y: 5 }, 2);
    assert.deepEqual(picker.begin(), keys('*'));
    assert.deepEqual(picker.step({ x: 1, y: 1 }, { x: 0, y: 0 }, true), { kind: 'keys', keys: keys(' ') });
    assert.deepEqual(picker.step({ x: 5, y: 5 }, { x: 0, y: 0 }, true), { kind: 'keys', keys: keys('t') });
    assert.deepEqual(picker.step(null, { x: 0, y: 0 }, false), { kind: 'done' });
  });

  it('falls back to free targeting after cycling round', () => {
    const picker = new TargetPicker({ x: 3, y: 1 }, 1);
    picker.begin();
    assert.deepEqual(picker.step({ x: 9, y: 9 }, { x: 1, y: 1 }, true).kind, 'keys');
    const free = picker.step({ x: 9, y: 9 }, { x: 1, y: 1 }, true);
    assert.deepEqual(free, { kind: 'keys', keys: keys('p66t') });
  });

  it('fails if the targeting interface did not open', () => {
    const picker = new TargetPicker({ x: 3, y: 1 }, 0);
    picker.begin();
    assert.deepEqual(picker.step(null, { x: 0, y: 0 }, false), { kind: 'fail' });
  });
});

const COMMANDS: CommandContext = { where: 'dungeon', underfoot: '', feat: 1, beside: false, pray: 0, runes: false, steals: false, magic: false, powers: false, magicItems: false, controlling: false, town: false, level: 1, targets: false };

describe('actions', () => {
  it('prefixes commands with a keymap bypass', () => {
    assert.deepEqual(commandKeys({ command: 'R' }), [92, ...keys('R')]);
    for (const group of commandGroups(COMMANDS)) for (const c of group.commands) assert.ok(c.command.length >= 1 || c.native);
  });

  it('names the transition underfoot and the command that takes it', () => {
    assert.deepEqual(transitionUnderfoot('down staircase'), { id: 'descend', label: 'Descend', icon: '>', command: '>' });
    assert.deepEqual(transitionUnderfoot('shaft down'), { id: 'descend', label: 'Shaft down', icon: '⇊', command: '>' });
    assert.equal(transitionUnderfoot('shaft up')?.label, 'Shaft up');
    assert.equal(transitionUnderfoot('up staircase')?.label, 'Ascend');
    assert.equal(transitionUnderfoot('path to the previous area')?.id, 'ascend');
    assert.equal(transitionUnderfoot('path to the next area')?.command, '>');
    assert.equal(transitionUnderfoot('void jumpgate')?.label, 'Enter rift');
    assert.equal(transitionUnderfoot('quest entrance')?.id, 'enter');
    assert.equal(transitionUnderfoot('quest exit')?.command, '<');
    assert.equal(transitionUnderfoot('open floor'), null);
  });

  it('picks up with the key that matches the always_pickup option', () => {
    const pickup = (always: boolean) => contextualAction({ mode: 'map', prompt: 'none', atCommand: true, underfoot: 'open floor', floorObjects: 1, alwaysPickup: always }).effect;
    assert.deepEqual(pickup(false), { kind: 'keys', keys: [92, ...keys('g')] });
    assert.deepEqual(pickup(true), { kind: 'keys', keys: [92, ...keys(',')] });
  });

  it('adapts to prompts and the command state', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false };
    assert.deepEqual(contextActions({ ...base, prompt: 'more' }).map((a) => a.id), ['continue', 'skip', 'menu']);
    assert.ok(contextActions({ ...base, prompt: 'yesno' }).some((a) => a.id === 'yes'));
    assert.ok(contextActions({ ...base, prompt: 'aim' }).some((a) => a.id === 'nearest'));
    assert.deepEqual(
      contextActions({ ...base, mode: 'title', atCommand: false, prompt: 'none' }).map((a) => a.id),
      ['escape', 'enter', 'keyboard', 'menu'],
    );
    assert.deepEqual(contextActions({ ...base, mode: 'overlay', atCommand: false, prompt: 'none' }).map((a) => a.id), ['escape', 'up', 'down', 'menu']);
    assert.deepEqual(contextActions({ ...base, mode: 'overlay', atCommand: false, prompt: 'none', listShown: true }).map((a) => a.id), ['escape', 'menu']);
    assert.deepEqual(contextActions({ ...base, prompt: 'yesno', cardShown: true }).map((a) => a.id), ['menu']);
    assert.deepEqual(contextActions({ ...base, mode: 'overlay', atCommand: false, prompt: 'none', screen: 'file' }).map((a) => [a.id, a.label]), [
      ['escape', 'Done'],
      ['menu', 'Menu'],
    ]);
    assert.deepEqual(contextActions({ ...base, mode: 'overlay', atCommand: false, prompt: 'none', screen: 'file' })[0].effect, { kind: 'native', view: 'closeFile' });
  });

  it('opens native views for items, looking and the level map', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    assert.deepEqual(contextActions(base).find((a) => a.id === 'inventory')?.effect, { kind: 'native', view: 'inventory' });
    assert.deepEqual(contextActions({ ...base, looking: true }).map((a) => a.id), ['lookdone']);
    assert.deepEqual(contextActions({ ...base, overview: true }).map((a) => a.id), ['overviewdone']);
    assert.deepEqual(contextActions(base).find((a) => a.id === 'explore')?.effect, { kind: 'native', view: 'explore' });
    const sheet = commandGroups(COMMANDS).flatMap((g) => g.commands);
    assert.equal(sheet.find((c) => c.label === 'Look')?.native, 'look');
    assert.equal(sheet.find((c) => c.label === 'Level map')?.native, 'overview');
  });

  it('keeps one changing button first and the hero\'s own buttons in their places', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const ids = (ctx: Partial<Parameters<typeof contextActions>[0]>) => contextActions({ ...base, ...ctx }).map((a) => a.id);
    const mage = { quick: { label: 'Manathrust' }, magic: 'Cast' };
    const layout = ids(mage).slice(1);
    assert.deepEqual(layout, ['recast', 'cast', 'inventory', 'rest', 'commands', 'menu']);
    for (const changing of [{ foe: '6' }, { floorObjects: 2 }, { underfoot: 'down staircase' }, { gear: 'light' as const }, { exploreNext: 'down' as const }]) {
      assert.deepEqual(ids({ ...mage, ...changing }).slice(1), layout);
    }
    const unavailable = contextActions({ ...base, ...mage, quick: { label: 'Manathrust', unavailable: 'No target in sight.' } }).find((a) => a.id === 'recast');
    assert.deepEqual([unavailable?.label, unavailable?.unavailable], ['Manathrust', 'No target in sight.']);
    assert.deepEqual(ids({}), ['explore', 'inventory', 'rest', 'commands', 'menu']);
    assert.deepEqual(ids({ fire: {} }), ['explore', 'fire', 'inventory', 'rest', 'commands', 'menu']);
    const ranger = ids({ ...mage, fire: { unavailable: 'Your quiver is empty.' } });
    assert.deepEqual(ranger, ['explore', 'recast', 'cast', 'fire', 'inventory', 'commands', 'menu']);
    const powers = contextActions({ ...base, magic: 'Powers' }).find((a) => a.id === 'cast');
    assert.deepEqual([powers?.label, powers?.effect], ['Powers', { kind: 'native', view: 'powers' }]);
    assert.deepEqual(contextActions({ ...base, magic: 'Cast' }).find((a) => a.id === 'cast')?.effect, { kind: 'native', view: 'magic' });
  });

  it('rests only when tome2 asks how long, and dims Rest on a Void Jumpgate', () => {
    const base = { mode: 'map' as const, atCommand: true, floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const rest = (feat: number) => contextActions({ ...base, underfoot: '', feat }).find((a) => a.id === 'rest');
    assert.deepEqual(rest(1)?.effect, { kind: 'native', view: 'rest' });
    assert.equal(rest(1)?.unavailable, undefined);
    assert.equal(rest(160)?.unavailable, 'Resting on a Void Jumpgate is too dangerous.');
    const asked = restMacro();
    assert.deepEqual(asked.next().value, [92, ...keys('R')]);
    assert.deepEqual(asked.next({ prompt: "Rest (0-9999, '*' for HP/SP, '&' as needed): &", screen: '', atCommand: false }).value, [13]);
    const refused = restMacro();
    refused.next();
    assert.ok(refused.next({ prompt: 'Resting is impossible while undead!', screen: '', atCommand: true }).done);
  });

  it('holds the hero\'s own actions while they control another creature, and offers its own', () => {
    const held = { worldMap: false, controlling: true };
    assert.equal(commandRefusal('q', held), CONTROLLING);
    assert.equal(commandRefusal('d', held), CONTROLLING);
    assert.equal(commandRefusal('l', held), null);
    assert.equal(commandRefusal('q', { worldMap: true, controlling: false }), 'Not on the world map.');
    const sheet = (controlling: boolean) => commandGroups({ ...COMMANDS, beside: true, controlling }).flatMap((g) => g.commands);
    const why = (label: string) => sheet(true).find((c) => c.label === label)?.unavailable;
    assert.equal(why('Talk'), CONTROLLING);
    assert.equal(why('Explore'), CONTROLLING);
    assert.equal(why('Rest'), CONTROLLING);
    assert.equal(why('Look'), undefined);
    assert.equal(why('Release creature'), undefined);
    assert.equal(why('Creature drops all'), undefined);
    assert.ok(!sheet(false).some((c) => c.label === 'Release creature'));
    const base = { mode: 'map' as const, atCommand: true, underfoot: 'down staircase', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const bar = contextActions({ ...base, quick: { label: 'Manathrust' }, magic: 'Cast', controlling: true });
    assert.deepEqual(bar[0].effect, { kind: 'native', view: 'release' });
    assert.deepEqual(
      bar.filter((a) => a.unavailable).map((a) => a.id),
      ['recast', 'cast', 'rest'],
    );
    const release = releaseMacro();
    assert.deepEqual(release.next().value, [92, ...keys('m')]);
    assert.deepEqual(release.next({ prompt: 'Do you want to abandon the creature? [y/n]', screen: '', atCommand: false }).value, keys('y'));
    assert.deepEqual(release.next({ prompt: 'Abandon it permanently? [y/n]', screen: '', atCommand: false }).value, keys('n'));
    const powers = creaturePowersMacro();
    powers.next();
    assert.deepEqual(powers.next({ prompt: 'Do you want to abandon the creature? [y/n]', screen: '', atCommand: false }).value, keys('n'));
    assert.deepEqual(powers.next({ prompt: '(Powers a-b, *=List, ESC=exit) Use which power of your golem?', screen: '', atCommand: false }).value, keys('*'));
  });

  it('talks or gives in a direction only once tome2 asks for it', () => {
    const asked = converseMacro('y', '6');
    assert.deepEqual(asked.next().value, [92, ...keys('y')]);
    assert.deepEqual(asked.next({ prompt: 'Direction (Escape to cancel)?', screen: '', atCommand: false }).value, keys('6'));
    const ignored = converseMacro('Y', '6');
    ignored.next();
    assert.ok(ignored.next({ prompt: '', screen: '', atCommand: true }).done);
  });

  it('puts the most pressing thing first, else Explore named for what it will do', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const first = (ctx: Partial<Parameters<typeof contextualAction>[0]>) => {
      const a = contextualAction({ ...base, ...ctx });
      return [a.id, a.label];
    };
    assert.deepEqual(first({}), ['explore', 'Explore']);
    assert.deepEqual(first({ exploreNext: 'down' }), ['explore', 'Way down']);
    assert.deepEqual(first({ exploreNext: 'up' }), ['explore', 'Way up']);
    assert.deepEqual(first({ gear: 'light' }), ['equip', 'Light']);
    assert.deepEqual(first({ gear: 'light', underfoot: 'fountain' }), ['drink', 'Drink']);
    assert.deepEqual(first({ gear: 'light', altar: 'worship' }), ['worship', 'Worship']);
    assert.deepEqual(first({ altar: 'offer' }), ['offer', 'Sacrifice']);
    assert.deepEqual(contextualAction({ ...base, altar: 'worship' }).effect, { kind: 'native', view: 'altar' });
    assert.deepEqual(first({ underfoot: 'altar of being', altar: null }), ['explore', 'Explore']);
    assert.deepEqual(first({ gear: 'light', floorObjects: 1 }), ['pickup', 'Pick up']);
    assert.deepEqual(first({ floorObjects: 1, foe: '6' }), ['attack', 'Attack']);
    assert.deepEqual(contextualAction({ ...base, foe: '6' }).effect, { kind: 'keys', keys: [92, 59, 54] });
    assert.deepEqual(first({ foe: '6', underfoot: 'down staircase' }), ['descend', 'Descend']);
    assert.deepEqual(contextualAction({ ...base, underfoot: 'up staircase' }).effect, { kind: 'keys', keys: [92, ...keys('<')] });
    assert.deepEqual(first({ underfoot: 'void jumpgate' }), ['rift', 'Enter rift']);
  });

  it('is always the stair underfoot, whatever else applies', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: 'up staircase', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const first = (ctx: Partial<Parameters<typeof contextualAction>[0]>) => contextualAction({ ...base, ...ctx }).label;
    for (const exploreNext of ['explore', 'down', 'up', 'none'] as const) assert.equal(first({ exploreNext }), 'Ascend');
    assert.equal(first({ foe: '6', floorObjects: 1, gear: 'light' }), 'Ascend');
    assert.equal(first({ underfoot: 'down staircase', exploreNext: 'up' }), 'Descend');
    assert.equal(first({ underfoot: 'path to the next area', exploreNext: 'here' }), 'Descend');
    assert.equal(first({ underfoot: 'open floor', exploreNext: 'down' }), 'Way down');
  });

  it('is the way into a building the hero stands at, over Explore', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: 'building', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const shop = contextualAction({ ...base, entrance: 'Enter shop', foe: '6' });
    assert.equal(shop.label, 'Enter shop');
    assert.deepEqual(shop.effect, { kind: 'keys', keys: [92, ...keys('_')] });
    assert.equal(contextualAction({ ...base, underfoot: 'open floor' }).label, 'Explore');
  });

  it('explores towns, quests and dungeons, and the world map only from level 20', () => {
    const at = (where: CommandContext['where'], town: boolean, level: number) => exploreRefusal({ where, town, level, controlling: false });
    assert.equal(at('dungeon', false, 1), null);
    assert.equal(at('land', true, 1), null);
    assert.equal(at('land', false, 50), 'Explore works in towns and dungeons.');
    assert.match(at('worldMap', false, WORLD_MAP_EXPLORE_LEVEL - 1) ?? '', /from level 20/);
    assert.equal(at('worldMap', false, WORLD_MAP_EXPLORE_LEVEL), null);
    assert.equal(exploreRefusal({ where: 'dungeon', town: false, level: 1, controlling: true }), CONTROLLING);
    const base = { mode: 'map' as const, atCommand: true, underfoot: 'grass', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const dimmed = contextualAction({ ...base, exploreRefusal: 'Explore works in towns and dungeons.' });
    assert.deepEqual([dimmed.id, dimmed.unavailable, dimmed.primary], ['explore', 'Explore works in towns and dungeons.', false]);
    const explore = commandGroups({ ...COMMANDS, where: 'worldMap', level: 5 }).flatMap((g) => g.commands).find((c) => c.native === 'explore');
    assert.match(explore?.unavailable ?? '', /perilous/);
  });

  it('shows Stop, Speed and Menu while exploring, between steps too; Speed leaves it running', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const exploring = contextActions({ ...base, exploring: 'normal' });
    assert.deepEqual(exploring.map((a) => [a.id, a.label]), [
      ['stop', 'Stop'],
      ['pace', 'Speed'],
      ['menu', 'Menu'],
    ]);
    assert.equal(exploring[1].continues, true);
    assert.deepEqual(contextActions({ ...base, atCommand: false, exploring: 'relaxed' }).map((a) => a.id), ['stop', 'pace', 'menu']);
    assert.equal(speedAction('relaxed').label, 'Speed');
    assert.notEqual(speedAction('relaxed').icon, speedAction('normal').icon);
  });

  it('offers the commands that apply where the hero is, dimming those that need someone beside them', () => {
    const labels = (ctx: Partial<CommandContext>) => commandGroups({ ...COMMANDS, ...ctx }).flatMap((g) => g.commands.map((c) => c.label));
    const talk = (ctx: Partial<CommandContext>) => commandGroups({ ...COMMANDS, ...ctx }).flatMap((g) => g.commands).find((c) => c.label === 'Talk');
    assert.equal(talk({})?.unavailable, 'There is no one beside you.');
    assert.equal(talk({ beside: true })?.unavailable, undefined);
    assert.deepEqual(commandKeys(talk({ beside: true })!), [92, ...keys('Y')]);
    assert.ok(labels({}).includes('Give') && labels({}).includes('Companions'));
    assert.ok(!labels({}).includes('Steal') && labels({ steals: true }).includes('Steal'));
    assert.ok(!labels({}).includes('Pray') && labels({ pray: 1 }).includes('Pray') && labels({ pray: 2 }).includes('Stop praying'));
    assert.ok(!labels({}).includes('Engrave a rune') && labels({ runes: true }).includes('Engrave a rune'));
    const why = (label: string, ctx: Partial<CommandContext>) => commandGroups({ ...COMMANDS, ...ctx }).flatMap((g) => g.commands).find((c) => c.label === label)?.unavailable;
    assert.equal(why('Drink from fountain', {}), 'There is no fountain here.');
    assert.equal(why('Drink from fountain', { underfoot: 'fountain' }), undefined);
    assert.equal(why('Kneel at altar', {}), 'There is no altar here.');
    assert.equal(why('Kneel at altar', { underfoot: 'altar of being' }), undefined);
    assert.equal(why('Rest', { feat: 160 }), 'Resting on a Void Jumpgate is too dangerous.');
    assert.equal(why('Rest', { feat: 176 }), undefined);
    assert.equal(why('Talk', { where: 'worldMap', beside: true }), 'Not on the world map.');
    assert.equal(why('Read scroll', { where: 'worldMap' }), 'Not on the world map.');
    assert.equal(why('Eat', { where: 'worldMap' }), undefined);
    assert.equal(why('Level map', { where: 'worldMap' }), undefined);
    assert.equal(why('Choose target', {}), 'No target in sight.');
    assert.equal(why('Choose target', { targets: true }), undefined);
    assert.equal(why('Magic', {}), 'You know no magic yet.');
    assert.equal(why('Powers', { magic: true }), 'You have no powers yet.');
    assert.equal(why('Powers', { powers: true }), undefined);
    assert.deepEqual(
      commandGroups(COMMANDS).map((g) => g.title),
      ['Get around', 'Fight and magic', 'Use an item', 'People and creatures', 'Doors', 'Journal'],
    );
    assert.ok(commandGroups(COMMANDS)[0].commands.some((c) => c.label === 'Tunnel'));
    assert.deepEqual(commandGroups(COMMANDS)[1].commands.slice(0, 2).map((c) => [c.label, c.native]), [
      ['Magic', 'magic'],
      ['Powers', 'powers'],
    ]);
    assert.ok(!labels({}).includes('Search') && !labels({}).includes('Bonus power'));
    assert.equal(new Set(commandGroups(COMMANDS).map((g) => g.title)).size, commandGroups(COMMANDS).length);
  });

  it('talks to a neutral creature beside the hero once nothing more pressing applies', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const talk = contextualAction({ ...base, talk: true, exploreNext: 'down' });
    assert.deepEqual([talk.id, talk.label], ['talk', 'Talk']);
    assert.deepEqual(talk.effect, { kind: 'native', view: 'talk' });
    assert.equal(contextualAction({ ...base, talk: true, foe: '6' }).id, 'attack');
    assert.equal(contextualAction({ ...base, talk: true, floorObjects: 1 }).id, 'pickup');
    assert.equal(contextualAction({ ...base, talk: true, gear: 'light' }).id, 'equip');
  });

  it('tunnels through rubble beside the hero, below everything but Explore', () => {
    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const one = contextualAction({ ...base, rubble: ['6'], exploreNext: 'down' });
    assert.deepEqual([one.id, one.label, one.primary], ['tunnel', 'Tunnel', true]);
    assert.deepEqual(one.effect, { kind: 'keys', keys: [92, ...keys('T6')] });
    assert.deepEqual(contextualAction({ ...base, rubble: ['6', '2'] }).effect, { kind: 'keys', keys: [92, ...keys('T')] });
    assert.equal(contextualAction({ ...base, rubble: [] }).id, 'explore');
    for (const over of [{ foe: '6' }, { floorObjects: 1 }, { gear: 'light' as const }, { talk: true }, { underfoot: 'down staircase' }]) {
      assert.notEqual(contextualAction({ ...base, rubble: ['6'], ...over }).id, 'tunnel');
    }
  });

  it('finds remembered rubble beside the hero that blocks the way', () => {
    const features: FeatureInfo[] = Array.from({ length: 50 }, () => ({ name: 'open floor', ch: 46, attr: 1, flags: 0 }));
    features[49] = { name: 'pile of rubble', ch: 58, attr: 1, flags: FB_NO_WALK | FB_WALL | FB_NO_VISION, dig: 2 };
    features[2] = { name: 'granite wall', ch: 35, attr: 1, flags: FB_NO_WALK | FB_WALL | FB_NO_VISION, dig: 56 };
    const materials = buildMaterials(features);
    const snap = snapshot(5, 5, { px: 2, py: 2 });
    snap.info.fill(CAVE_MARK);
    snap.feat.set([2, 2, 2, 2, 2, 2, 49, 2, 2, 2, 2, 1, 1, 49, 2, 2, 2, 2, 49, 2, 2, 2, 2, 2, 49]);
    assert.deepEqual(rubbleBeside(snap, materials), ['7', '6', '3']);
    assert.deepEqual(rubbleBeside(snap, walkableFor(materials, { passes: [49] })), []);
    snap.info[13] = 0;
    snap.layer[18] = LAYER_MONSTER;
    assert.deepEqual(rubbleBeside(snap, materials), ['7']);
    assert.deepEqual(rubbleBeside({ ...snap, px: 4, py: 4 }, materials), []);
  });

  it('names the way to and from the world map on the surface', () => {
    const labels = (where: CommandContext['where']) => commandGroups({ ...COMMANDS, where }).flatMap((g) => g.commands.map((c) => c.label));
    assert.ok(labels('dungeon').includes('Go up') && labels('dungeon').includes('Go down'));
    assert.ok(labels('land').includes('World map') && labels('land').includes('Go down') && !labels('land').includes('Go up'));
    assert.ok(labels('worldMap').includes('Walk here') && !labels('worldMap').includes('Go up') && !labels('worldMap').includes('Go down'));

    const base = { mode: 'map' as const, atCommand: true, underfoot: '', floorObjects: 0, alwaysPickup: false, prompt: 'none' as const };
    const map = contextActions({ ...base, worldMap: true });
    assert.equal(map.find((a) => a.id === 'walkhere')?.primary, true);
    assert.deepEqual(map.find((a) => a.id === 'walkhere')?.effect, { kind: 'keys', keys: [92, ...keys('>')] });
    assert.ok(!map.some((a) => a.id === 'explore'));
    assert.ok(contextActions(base).some((a) => a.id === 'explore') && !contextActions(base).some((a) => a.id === 'dungeon'));
  });

  it('recognises quantity and typed-text prompts', () => {
    assert.equal(classifyPrompt('Quantity (1-6): 1'), 'quantity');
    assert.equal(classifyPrompt('Inscription: ', true), 'text');
    assert.equal(classifyPrompt('Inscription: '), 'other');
    assert.equal(classifyPrompt('Jump to level? ', true), 'other');
    assert.equal(classifyPrompt('Engrave what? ', true), 'text');
    assert.equal(classifyPrompt('Wish for what? ', true), 'text');
    assert.equal(classifyPrompt('What do you want to call the artifact? ', true), 'text');
    assert.equal(classifyPrompt('Select a skill (a-98), @ to select by name, +/- to scroll:', true), 'item');
    assert.equal(classifyPrompt('Which dungeon? Mirkwood', true), 'text');
  });

  it('recognises numbers asked for with a range, and the choice of where Word of Recall leads', () => {
    assert.equal(classifyPrompt('Which level in Barrow-Downs(1-5)? 1', true), 'quantity');
    assert.equal(classifyPrompt('Your wager (1-5000) ? ', true), 'quantity');
    assert.equal(classifyPrompt('Jump to level (0-127): ', true), 'quantity');
    assert.equal(classifyPrompt('Select a dungeon (a-c), * to list, @ to select by name, +/- to scroll:'), 'dungeon');
    assert.equal(classifyPrompt('Select a dungeon (a-`), * to list, @ to select by name, +/- to scroll:'), 'dungeon');
  });

  it('recognises yes/no prompts with extra answers', () => {
    assert.equal(classifyPrompt('Buy 2 Wooden Torches? [y/n/RET/ESC]'), 'yesno');
  });
});

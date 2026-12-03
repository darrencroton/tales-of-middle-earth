import type { Page } from '@playwright/test';
import {
  castUntilAimed,
  continueAs,
  createCharacter,
  dismissMore,
  equipSuggested,
  expect,
  findFeature,
  jumpToLevel,
  keptLevelFiles,
  playerPos,
  pressExplore,
  saveAndQuit,
  screenText,
  sendText,
  stepOffStairs,
  summonBeside,
  test,
  travelTo,
  viewMode,
  waitAtCommand,
  waitForEngine,
  waitForScreen,
  waitForSettle,
  wizardCommand,
  wizardGive,
} from './helpers.ts';

/* r_info and k_info indices. */
const KOBOLD = 30;
const DEMONSHIELD = 789;
const DEMONHORN = 790;
const SCROLL_OF_GENOCIDE = 207;
/* d_info index. */
const ILLUSORY_CASTLE = 17;

async function actionIds(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__tome!.actions());
}

async function packCount(page: Page, pattern: RegExp): Promise<number> {
  return page.evaluate(
    (source) => {
      const re = new RegExp(source);
      return (window.__tome!.engine.inventory()?.pack ?? []).filter((i) => re.test(i.name)).reduce((n, i) => n + i.number, 0);
    },
    pattern.source,
  );
}

test('tapping the map steps towards unseen ground, travels along a known path, and waits on the hero', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Walker');
  await jumpToLevel(page, 2);
  await equipSuggested(page);
  await dismissMore(page);
  await waitAtCommand(page);

  /* A tap on unseen ground takes one step towards it; a level whose arrival shows none nearby (walled in by trees or a lit room) gives way to another, past the depths of random quests (3, 8… with the default 20), whose card would cover the map. */
  const unseenNearby = () => page.evaluate(() => {
    const tome = window.__tome!;
    const snap = tome.engine.snapshot()!;
    const features = tome.engine.features();
    const known = (x: number, y: number) => (snap.info[y * snap.width + x] & 0x11) !== 0;
    const open = (x: number, y: number) => {
      const i = y * snap.width + x;
      return known(x, y) && (features[snap.feat[i]].flags & 1) === 0 && (snap.layer[i] & 0x7f) === 1;
    };
    const onMap = (x: number, y: number) => {
      const p = tome.mapCellCentre(x, y);
      return document.elementFromPoint(p.x, p.y)?.id === 'map';
    };
    const far = Math.max(1, snap.lightRadius) + 3;
    let best: { x: number; y: number } | null = null;
    let bestScore = Infinity;
    for (let y = 0; y < snap.height; y++) {
      for (let x = 0; x < snap.width; x++) {
        const d = Math.max(Math.abs(x - snap.px), Math.abs(y - snap.py));
        if (d < far || d > far + 4 || known(x, y) || !onMap(x, y)) continue;
        /* The neighbour in the tap's direction (as `stepTowards` picks it first) is open floor. */
        const octant = Math.round(Math.atan2(y - snap.py, x - snap.px) / (Math.PI / 4)) * (Math.PI / 4);
        const ahead = open(snap.px + Math.round(Math.cos(octant)), snap.py + Math.round(Math.sin(octant)));
        if (ahead && d < bestScore) {
          bestScore = d;
          best = { x, y };
        }
      }
    }
    return best;
  });
  let unseen = await unseenNearby();
  for (let depth = 4; !unseen && depth < 8; depth++) {
    await jumpToLevel(page, depth);
    unseen = await unseenNearby();
  }
  expect(unseen, 'no unseen cell on the map to stride towards').not.toBeNull();

  const origin = await playerPos(page);
  const point = await page.evaluate(([x, y]) => window.__tome!.mapCellCentre(x, y), [unseen!.x, unseen!.y] as const);
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => window.__tome!.travelling()), { timeout: 20_000 }).toBe(false);
  const stepped = await playerPos(page);
  const stepCause = await page.evaluate(() => window.__tome!.lastStopCause());
  const stepContext = `stopped (${stepCause || 'never started'}) at ${JSON.stringify(stepped)} from ${JSON.stringify(origin)} towards ${JSON.stringify(unseen)}\n${await screenText(page)}`;
  await expect(page.locator('#toast'), stepContext).not.toContainText('no way there');
  const distance = (p: { x: number; y: number }) => Math.hypot(p.x - unseen!.x, p.y - unseen!.y);
  if (!/monster|hurt/.test(stepCause)) expect(distance(stepped), stepContext).toBeLessThan(distance(origin));
  expect(Math.max(Math.abs(stepped.x - origin.x), Math.abs(stepped.y - origin.y)), stepContext).toBeLessThanOrEqual(1);

  /* With the level lit and nothing about, a tap on a known place travels there. */
  await wizardCommand(page, 'w');
  await wizardCommand(page, 'z');

  const target = await page.evaluate(() => {
    const tome = window.__tome!;
    const snap = tome.engine.snapshot()!;
    const features = tome.engine.features();
    const ok = (x: number, y: number) => {
      const i = y * snap.width + x;
      return (snap.info[i] & 0x11) !== 0 && (features[snap.feat[i]].flags & 1) === 0 && (snap.layer[i] & 0x7f) === 1;
    };
    const onMap = (x: number, y: number) => {
      const p = tome.mapCellCentre(x, y);
      return document.elementFromPoint(p.x, p.y)?.id === 'map';
    };
    /* A known floor three to five steps away along known floor, at least two cells off, so the tap travels rather than steps. */
    const steps = new Map([[snap.py * snap.width + snap.px, 0]]);
    const queue = [snap.py * snap.width + snap.px];
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i];
      const d = steps.get(at)!;
      if (d === 5) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = (at % snap.width) + dx;
          const y = Math.floor(at / snap.width) + dy;
          const next = y * snap.width + x;
          if (x < 0 || y < 0 || x >= snap.width || y >= snap.height || steps.has(next) || !ok(x, y)) continue;
          steps.set(next, d + 1);
          queue.push(next);
        }
      }
    }
    const far = [...steps].filter(([, d]) => d >= 3).sort((a, b) => b[1] - a[1]);
    for (const [cell] of far) {
      const x = cell % snap.width;
      const y = Math.floor(cell / snap.width);
      if (Math.max(Math.abs(x - snap.px), Math.abs(y - snap.py)) >= 2 && onMap(x, y)) return { x, y };
    }
    return null;
  });
  expect(target, 'no known floor a few steps away to test travel').not.toBeNull();

  const start = await playerPos(page);
  const before = Math.max(Math.abs(start.x - target!.x), Math.abs(start.y - target!.y));
  let end = start;
  let cause = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    await dismissMore(page);
    await waitAtCommand(page);
    const point = await page.evaluate(([x, y]) => window.__tome!.mapCellCentre(x, y), [target!.x, target!.y] as const);
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => page.evaluate(() => window.__tome!.travelling()), { timeout: 20_000 }).toBe(false);
    end = await playerPos(page);
    cause = await page.evaluate(() => window.__tome!.lastStopCause());
    const progressed = end.x !== start.x || end.y !== start.y;
    if (progressed || /monster|hurt|blocked/.test(cause)) break;
  }
  const after = Math.max(Math.abs(end.x - target!.x), Math.abs(end.y - target!.y));
  const context = `stopped (${cause || 'never started'}) at ${JSON.stringify(end)} from ${JSON.stringify(start)} towards ${JSON.stringify(target)}\n${await screenText(page)}`;
  if (after > 0 && cause !== 'interrupted') {
    await expect(page.locator('#toast'), context).toContainText(/in sight|hurt|blocked|light/);
  }
  expect(after, context).toBeLessThan(before);

  /* A tap on the hero waits a turn where they stand. */
  await dismissMore(page);
  await waitAtCommand(page);
  const here = await playerPos(page);
  const turn = await page.evaluate(() => window.__tome!.engine.snapshot()!.turn);
  const self = await page.evaluate(([x, y]) => window.__tome!.mapCellCentre(x, y), [here.x, here.y] as const);
  const under = await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return `${hit?.tagName}#${hit?.id}.${hit?.className}`;
  }, self);
  await page.mouse.click(self.x, self.y);
  const waitContext = async () => `tapped ${JSON.stringify(here)} at ${JSON.stringify(self)} on ${under}, mode ${await viewMode(page)}\n${await screenText(page)}`;
  await expect
    .poll(() => page.evaluate(() => window.__tome!.engine.snapshot()!.turn), { message: await waitContext() })
    .toBeGreaterThan(turn);
  expect(await playerPos(page)).toEqual(here);
});

test('items are dropped by the number chosen, used, wielded and taken off from the native inventory, and tome2 menus show as tappable lists with a movable highlight', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Packer');

  const food = await packCount(page, /Ration/);
  expect(food).toBeGreaterThan(2);
  await page.locator('#toolbar [data-action="inventory"]').click();
  await page.locator('.sheet .item-row', { hasText: 'Ration' }).click();
  await expect(page.locator('.sheet [data-action="dropall"]')).toHaveCount(0);
  await page.locator('.sheet [data-action="drop"]').click();
  await expect(page.locator('.sheet.sheet-quantity .stepper-value')).toHaveText('1');
  await page.locator('.sheet.sheet-quantity .stepper-button', { hasText: `All ${food}` }).click();
  await page.locator('.sheet.sheet-quantity .stepper-button', { hasText: '−' }).click();
  await page.locator('.sheet.sheet-quantity .stepper-button', { hasText: '−' }).click();
  await expect(page.locator('.sheet.sheet-quantity [data-action="confirm"]')).toHaveText(`Drop ${food - 2}`);
  await page.locator('.sheet.sheet-quantity [data-action="confirm"]').click();
  await expect.poll(() => packCount(page, /Ration/), { timeout: 10_000 }).toBe(2);
  await dismissMore(page);
  await waitAtCommand(page);

  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Eat' }).click();
  await waitForScreen(page, /Eat which item/);
  if (!/Floor:/.test((await screenText(page)).split('\n')[0])) await page.locator('.termview .pop-tab', { hasText: 'Floor' }).click();
  await waitForScreen(page, /\(Floor:/);
  await expect(page.locator('.termview .tv-choice')).toHaveCount(1);
  await expect(page.locator('.termview .tv-choice')).toContainText('Ration');
  expect(await page.locator('.termview').innerText()).not.toMatch(/###/);
  await page.keyboard.press('Escape');
  await waitAtCommand(page);

  await expect.poll(() => actionIds(page)).toEqual(expect.arrayContaining(['inventory', 'commands', 'menu']));

  const rations = await packCount(page, /Ration/);
  await page.locator('#toolbar [data-action="inventory"]').click();
  await expect(page.locator('.sheet .item-row').first()).toBeVisible();
  await page.locator('.sheet .item-row', { hasText: 'Ration' }).click();
  await page.locator('.sheet .sheet-action', { hasText: 'Eat' }).click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await expect.poll(() => packCount(page, /Ration/), { timeout: 10_000 }).toBe(rations - 1);
  expect(await viewMode(page)).toBe('map');

  await dismissMore(page);
  await page.locator('#toolbar [data-action="inventory"]').click();
  /* What was used heads the pack under Recent, highlighted first, as in the Magic panel. */
  await expect(page.locator('.sheet .recent h3')).toHaveText('Recent');
  await expect(page.locator('.sheet .recent-button.is-active')).toContainText('Ration');
  await page.locator('.sheet .item-row', { hasText: /Sword|Dagger|Axe|Mace|Spear|Whip/ }).first().click();
  /* A weapon's card tells the blows and damage it would give the hero, as tome2's examining does. */
  await expect(page.locator('.sheet-item .sheet-section h3', { hasText: 'Average damage a turn' })).toBeVisible();
  await expect(page.locator('.sheet-item .stat', { hasText: 'Blows a turn' })).toBeVisible();
  await page.locator('.sheet .sheet-action', { hasText: 'Wield' }).click();
  const weapon = () => page.evaluate(() => window.__tome!.engine.inventory()!.equip.find((e) => e.i === 24)?.name ?? '');
  await expect.poll(weapon, { timeout: 10_000 }).not.toBe('');

  await dismissMore(page);
  await page.locator('#toolbar [data-action="inventory"]').click();
  await page.locator('.sheet [data-tab="equip"]').click();
  await page.locator('.sheet .item-row:not(.empty-slot)').first().click();
  await page.locator('.sheet .sheet-action', { hasText: 'Take off' }).click();
  await expect.poll(weapon, { timeout: 10_000 }).toBe('');

  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Throw' }).click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await waitForScreen(page, /Throw which item/);
  await expect.poll(() => viewMode(page)).toBe('overlay');
  await expect(page.locator('.termview .sheet-title')).toHaveText(/Throw which item/);

  const first = await page.locator('.termview .tv-choice.is-active').getAttribute('data-key');
  await page.keyboard.press('ArrowDown');
  const second = await page.locator('.termview .tv-choice.is-active').getAttribute('data-key');
  expect(second).not.toBe(first);

  /* ⓘ beside an item tome2 offers opens its card over the list, which stays when the card closes. */
  await page.locator('.termview .tv-row', { hasText: 'Torch' }).locator('.tv-info').click();
  await expect(page.locator('.sheet-item .sheet-title')).toContainText('Torch');
  await expect(page.locator('.sheet-item .sheet-action')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-item')).toBeHidden();
  await expect(page.locator('.termview .sheet-title')).toHaveText(/Throw which item/);
  await page.locator('.termview .tv-choice', { hasText: 'Torch' }).click();
  await waitForScreen(page, /Direction/);
  await page.keyboard.press('Escape');
  await dismissMore(page);
  await waitAtCommand(page);

  await page.keyboard.press('=');
  await expect.poll(() => viewMode(page)).toBe('overlay');
  await expect(page.locator('.termview .sheet-close')).toBeVisible();
  const outside = await page.evaluate(() => {
    const map = document.querySelector('#map')!.getBoundingClientRect();
    const corners = [
      [map.left + 3, map.top + 3],
      [map.right - 3, map.top + 3],
      [map.left + 3, map.bottom - 3],
      [map.right - 3, map.bottom - 3],
    ];
    return corners.find(([x, y]) => !document.elementFromPoint(x, y)?.closest('.termview, #hud, #toolbar')) ?? corners[0];
  });
  await page.mouse.click(outside[0], outside[1]);
  await expect.poll(() => viewMode(page)).toBe('map');
});

test('the character sheet keeps its tabs at the foot and its skill rows still, and closing after spending saves and returns to the map', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Scholar');
  await jumpToLevel(page, 1);
  const points = () => page.evaluate(() => window.__tome!.engine.gameState()?.player?.skillPoints ?? 0);
  for (let i = 0; i < 8 && (await points()) < 2; i++) {
    await wizardCommand(page, 'x');
  }
  expect(await points()).toBeGreaterThan(1);

  await page.locator('.hud-player').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Scholar');
  await expect(page.locator('.sheet .pop-tab.selected')).toContainText('Summary');
  const size = async () => page.locator('.sheet').evaluate((el) => Math.round(el.getBoundingClientRect().height));
  const tabsAt = async () => page.locator('.sheet .pop-tabs').evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.waitForTimeout(400);
  const height = await size();
  const tabs = await tabsAt();

  await page.locator('.sheet [data-tab="skills"]').click();
  await expect(page.locator('.sheet .skill-row').first()).toBeVisible();
  await expect(page.locator('.sheet [data-action="raise"]')).toBeVisible();
  expect(await size()).toBe(height);
  expect(await tabsAt()).toBe(tabs);

  await page.locator('.sheet [data-tab="abilities"]').click();
  await expect(page.locator('.sheet .pop-tab.selected')).toContainText('Abilities');
  await expect(page.locator('.sheet .skill-row').first()).toBeVisible();
  /* The first ability needs more than a new hero has: Learn is dimmed and says what. */
  const learn = page.locator('.sheet [data-action="learn"]');
  await expect(learn).toHaveClass(/unavailable/);
  await learn.click();
  await expect(page.locator('#toast')).toContainText('Needs');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Scholar');
  expect(await size()).toBe(height);

  await page.locator('.sheet [data-tab="sheet"]').click();
  await expect(page.locator('.sheet .stat-label', { hasText: 'Fighting' })).toBeVisible();
  await page.locator('.sheet [data-action="page-2"]').click();
  await expect(page.locator('.sheet-subtitle')).toHaveText('Defences');
  /* The census shows every defence, those the hero lacks too, each opening a card of what it does and what gives it. */
  await expect(page.locator('.sheet [data-key="property-fire"]')).toBeVisible();
  await expect(page.locator('.sheet .property-row.off').first()).toBeVisible();
  await page.locator('.sheet [data-key="property-fire"]').click();
  await expect(page.locator('.sheet-property .description')).toContainText('Fire burns');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-property')).toBeHidden();
  expect(await tabsAt()).toBe(tabs);

  await page.locator('.sheet [data-tab="summary"]').click();
  await expect(page.locator('.sheet .stat-grid.six .stat')).toHaveCount(6);
  await waitAtCommand(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* Typing a character command opens the same sheet on its tab. */
  await page.keyboard.press('G');
  await expect(page.locator('.sheet .pop-tab.selected')).toContainText('Skills');
  await page.locator('.sheet-close').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await waitAtCommand(page);

  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Knowledge' }).click();
  await page.locator('.sheet .row-button', { hasText: 'Fates' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Fates');
  await page.locator('.sheet-back').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Knowledge');
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Fates');
  /* Quests is our own log: those under way first, each opening its card. */
  await page.locator('.sheet .row-button', { hasText: 'Quests' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Quests');
  const underWay = page.locator('.sheet .sheet-section', { hasText: 'Under way' });
  await underWay.locator('.quest-row', { hasText: 'Dol Guldur' }).click();
  await expect(page.locator('.sheet-quest .sheet-subtitle')).toHaveText('Under way · danger level 70');
  await expect(page.locator('.sheet-quest')).toContainText('Necromancer');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-quest')).toBeHidden();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Quests');
  await page.locator('.sheet-back').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Knowledge');
  await page.locator('.sheet-back').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Menu');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* Skill rows stay put while the cursor moves. */
  await page.keyboard.press('G');
  const rows = page.locator('.sheet .skill-row');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(17);
  for (const n of [4, 12, count - 1, 2]) {
    await rows.nth(n).scrollIntoViewIfNeeded();
    const before = (await rows.nth(n).boundingBox())!.y;
    await rows.nth(n).click();
    await expect(rows.nth(n)).toHaveClass(/current/);
    await expect(rows).toHaveCount(count);
    expect((await rows.nth(n).boundingBox())!.y).toBeCloseTo(before, 0);
  }
  const name = (await rows.nth(2).locator('.skill-name').textContent()) ?? '';
  await expect(page.locator('.sheet .skill-detail-title')).toHaveText(name);

  const learnable = page.locator('.sheet .skill-row.learnable, .sheet .skill-row.normal').filter({ hasText: '/pt' }).first();
  await learnable.click();
  const raise = page.locator('.sheet [data-action="raise"]');
  const lower = page.locator('.sheet [data-action="lower"]');
  const save = page.locator('.sheet [data-action="save"]');
  /* Nothing moved yet: Lower and Save are dimmed and say why; Raise is the default. */
  await expect(lower).toHaveClass(/unavailable/);
  await expect(save).toHaveClass(/unavailable/);
  await expect(raise).toHaveClass(/primary/);
  await save.click();
  await expect(page.locator('#toast')).toContainText('Nothing to save');
  const spare = await points();
  await raise.click();
  await expect(page.locator('.sheet-subtitle')).toContainText('1 point not saved');
  await expect(page.locator('.sheet .skill-row.current .skill-pending')).toHaveText('+1 pt');
  await expect(save).toHaveClass(/primary/);
  await lower.click();
  await expect(page.locator('.sheet-subtitle')).not.toContainText('not saved');
  await expect(lower).toHaveClass(/unavailable/);
  /* Save asks first, keeps the points, and stays on the skills. */
  await raise.click();
  await expect(page.locator('.sheet-subtitle')).toContainText('not saved');
  await save.click();
  await expect(page.locator('.sheet-card')).toContainText('cannot be taken back');
  await page.locator('.sheet-card [data-action="save"]').click();
  await expect(page.locator('.sheet-card')).toBeHidden();
  await expect(page.locator('.sheet .skill-row').first()).toBeVisible();
  await expect(page.locator('.sheet-subtitle')).not.toContainText('not saved');
  await expect(page.locator('.sheet .pop-tab.selected')).toContainText('Skills');
  expect(await points()).toBe(spare - 1);
  /* Points still moved when the sheet closes are asked about on the map. */
  const before = (await page.locator('.sheet-subtitle').textContent()) ?? '';
  await expect(raise).not.toHaveClass(/unavailable/);
  await raise.click();
  await expect(page.locator('.sheet-subtitle')).not.toHaveText(before);
  await page.locator('.sheet-layer .sheet-close').click();
  await expect(page.locator('.prompt-card')).toContainText('Save and use these skill values?');
  await page.locator('.prompt-card .card-button.primary').click();
  await waitAtCommand(page);
  await expect(page.locator('.sheet-layer')).toBeHidden();
  expect(await viewMode(page)).toBe('map');
});

test.describe(() => {
  /* Bolts are drawn, and heard, only with animation. */
  test.use({ settings: { animation: 'full' } });

  test('spells are cast from the Magic sheet with their sound, and recent ones are offered first', async ({ page }) => {
    await page.goto('./');
    await waitForEngine(page);
    await createCharacter(page, 'Caster', { race: 'High-Elf', cls: 'Mage' });

    const openMagic = async () => {
      await page.locator('#toolbar [data-action="commands"]').click();
      await page.locator('.sheet .command', { hasText: 'Magic' }).click();
      await expect(page.locator('.sheet .sheet-title')).toHaveText('Magic');
    };
    await openMagic();
    await expect(page.locator('.sheet .recent-button')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-layer')).toBeHidden();
    /* Its sound plays as it is let go, before its bolt, and only once; a failed one fizzles. */
    const heard = () => page.evaluate(() => window.__tome!.audio.status.recent);
    const direction = await page.evaluate(() => {
      const snap = window.__tome!.engine.snapshot()!;
      const floor = snap.feat[snap.py * snap.width + snap.px];
      const ways: [string, number, number][] = [['6', 1, 0], ['4', -1, 0], ['2', 0, 1], ['8', 0, -1]];
      const open = ways.find(([, dx, dy]) =>
        [1, 2, 3].every((k) => {
          const x = snap.px + dx * k;
          const y = snap.py + dy * k;
          return x >= 0 && y >= 0 && x < snap.width && y < snap.height && snap.feat[y * snap.width + x] === floor;
        }),
      );
      return open?.[0] ?? '6';
    });
    let start = (await heard()).length;
    await castUntilAimed(page, 'Manathrust', async () => {
      await expect.poll(async () => (await heard()).slice(start)).toContain('fizzle');
      expect((await heard()).slice(start)).not.toContain('cast');
      start = (await heard()).length;
    });
    const released = (await heard()).length;
    await page.evaluate((d) => window.__tome!.sendText(d), direction);
    await dismissMore(page);
    await waitAtCommand(page);
    await expect.poll(async () => (await heard()).slice(released)).toContain('cast');
    const sounds = (await heard()).slice(released);
    expect(sounds.filter((id) => id === 'cast')).toHaveLength(1);
    expect(sounds.indexOf('bolt')).toBeGreaterThan(sounds.indexOf('cast'));

    /* A magic user's buttons keep their places after the changing first one: the last spell, then Cast. */
    const ids = () => page.locator('#toolbar button').evaluateAll((buttons) => buttons.slice(1).map((b) => b.getAttribute('data-action')));
    expect(await ids()).toEqual(['recast', 'cast', 'inventory', 'rest', 'commands', 'menu']);
    await expect(page.locator('#toolbar [data-action="recast"]')).toContainText('Manathrust');
    const mana = () => page.evaluate(() => window.__tome!.engine.gameState()?.player?.csp ?? 0);
    const turn = () => page.evaluate(() => window.__tome!.engine.snapshot()?.turn ?? 0);
    const [before, then] = [await mana(), await turn()];
    await page.locator('#toolbar [data-action="recast"]').click();
    /* Aimed at the nearest foe when one is in sight; otherwise refused, without taking a turn. */
    await expect
      .poll(async () => (await mana()) < before || /No target in sight/.test((await page.locator('#toast').textContent()) ?? ''), { timeout: 20_000 })
      .toBe(true);
    if ((await mana()) === before) expect(await turn()).toBe(then);
    await dismissMore(page);
    await waitAtCommand(page);

    await openMagic();
    await expect(page.locator('.sheet .recent-button')).toHaveText(/Manathrust/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-layer')).toBeHidden();

    /* A spell book's card lists its spells; each opens its own card over it, with the hero's figures and Cast. */
    await page.locator('#toolbar [data-action="inventory"]').click();
    await page.locator('.sheet .item-row', { hasText: 'Cantrips' }).click();
    await expect(page.locator('.sheet-item .spell-row').first()).toContainText('Manathrust');
    await page.locator('.sheet-item .spell-row', { hasText: 'Manathrust' }).click();
    await expect(page.locator('.sheet-item .sheet-title').last()).toHaveText('Manathrust');
    await expect(page.locator('.sheet-item .stat', { hasText: 'Fail' }).last()).toBeVisible();
    await expect(page.locator('.sheet-item .sheet-action', { hasText: 'Cast Manathrust' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-item .sheet-title')).toHaveText(/Cantrips/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-layer')).toBeHidden();
  });
});

test('race powers are under their race in Powers, their lettered questions are buttons, and they are offered again; gear and devices are there too, and Genocide is aimed at a creature tapped on the map', async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Stormwing', { race: 'Thunderlord', cls: 'Warrior' });

  /* More's Powers, and the toolbar's, open the panel on Powers, each power under what grants it; Magic is its other tab. */
  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Powers' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Powers');
  await expect(page.locator('.sheet .sheet-section h3', { hasText: 'Thunderlord' })).toBeVisible();
  await page.locator('.sheet .pop-tab', { hasText: 'Magic' }).click();
  await expect(page.locator('.sheet .sheet-section h3', { hasText: 'Magic arts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  const openMagic = async () => {
    await page.locator('#toolbar [data-action="cast"]', { hasText: 'Powers' }).click();
    await expect(page.locator('.sheet .sheet-title')).toHaveText('Powers');
  };
  /* A power can fail to concentrate; a hero tries again. */
  const aimed = async () => (await screenText(page)).split('\n')[0].startsWith('Direction');
  for (let attempt = 0; attempt < 4 && !(await aimed()); attempt++) {
    await dismissMore(page);
    await waitAtCommand(page);
    await openMagic();
    await page.locator('.sheet .row-button', { hasText: "Thunderlord's Powers" }).click();
    await expect(page.locator('.sheet-layer')).toBeHidden();
    const strike = page.locator('.prompt-card [data-choice="T"]');
    await expect(strike).toHaveText('Thunder strike');
    await strike.click();
    await expect
      .poll(async () => (await aimed()) || (await page.evaluate(() => window.__tome!.engine.snapshot()?.atCommand ?? false)), { timeout: 10_000 })
      .toBe(true);
  }
  await waitForScreen(page, /^Direction/);
  await page.keyboard.press('Escape');
  await dismissMore(page);
  await waitAtCommand(page);

  await openMagic();
  await expect(page.locator('.sheet .recent-button')).toContainText('Thunder strike');
  await page.keyboard.press('Escape');

  /* What activates is under Gear, the wands carried under Devices: carried, the Phial says it must be worn, and its card wears it. */
  await wizardGive(page, 'C', 1);
  await wizardGive(page, '-', 270);
  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Activate or zap' }).click();
  const phial = page.locator('.sheet .spell-line', { hasText: 'Phial of Galadriel' });
  await expect(phial.locator('.spell-row.unavailable')).toContainText('Not worn');
  const wand = page.locator('.sheet .sheet-section', { hasText: 'Devices' }).locator('.spell-row');
  await expect(wand).toContainText(/Wand of Manathrust.*Aim.*\d+ charges/s);
  await expect(wand).toHaveClass(/is-active/);
  await phial.locator('.spell-row').click();
  await expect(page.locator('#toast')).toHaveText('Wear the Phial of Galadriel to activate it.');
  await phial.locator('.tv-info').click();
  await page.locator('.sheet-item .sheet-action', { hasText: 'Wear' }).click();
  await expect.poll(() => page.evaluate(() => window.__tome!.engine.inventory()!.equip.some((e) => /Phial/.test(e.name ?? '')))).toBe(true);
  await dismissMore(page);
  await waitAtCommand(page);

  /* Activated from Powers (it may fail, as tome2 rolls it), it joins Recent; a wand aimed from there becomes the quick repeat. */
  await openMagic();
  await expect(phial.locator('.spell-row:not(.unavailable)')).toContainText('Ready');
  await phial.locator('.spell-row').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await dismissMore(page);
  await waitAtCommand(page);
  await openMagic();
  await expect(page.locator('.sheet .recent-button', { hasText: 'Phial of Galadriel' })).toBeVisible();
  await page.keyboard.press('Escape');
  for (let attempt = 0; attempt < 4 && !(await aimed()); attempt++) {
    await dismissMore(page);
    await waitAtCommand(page);
    await openMagic();
    await page.locator('.sheet .spell-row', { hasText: 'Wand of Manathrust' }).click();
    await expect
      .poll(async () => (await aimed()) || (await page.evaluate(() => window.__tome!.engine.snapshot()?.atCommand ?? false)), { timeout: 10_000 })
      .toBe(true);
  }
  await waitForScreen(page, /^Direction/);
  await page.keyboard.press('Escape');
  await dismissMore(page);
  await waitAtCommand(page);
  await expect(page.locator('#toolbar [data-action="recast"]')).toContainText('Wand of Manathrust');

  /* Genocide asks for a creature on the map (tome2's point cursor): a tap marks it, Choose erases its kind, and a banner says so. */
  await summonBeside(page, KOBOLD);
  await wizardGive(page, '-', SCROLL_OF_GENOCIDE);
  const scroll = await page.evaluate(() => window.__tome!.engine.inventory()!.pack.findIndex((p) => /Genocide/.test(p.name)));
  await sendText(page, `r${String.fromCharCode(97 + scroll)}`);
  const pick = page.locator('.prompt-card.point');
  await expect(pick).toContainText('Choose a creature to erase');
  await pick.locator('[data-choose]').click();
  await expect(page.locator('#toast')).toHaveText('Tap a creature on the map first.');
  const kobold = await page.evaluate(() => window.__tome!.engine.gameState()!.monsters!.find((m) => m.name === 'Kobold')!);
  const tapKobold = async () => {
    const at = await page.evaluate(({ x, y }) => window.__tome!.mapCellCentre(x, y), kobold);
    await page.mouse.click(at.x, at.y);
  };
  /* A mark far off moves tome2's panel while it asks; once chosen, the panel is as it was, so creatures by the hero stay seen. */
  const panel = () => page.evaluate(() => [window.__tome!.engine.snapshot()!.panelCol, window.__tome!.engine.snapshot()!.panelRow]);
  const before = await panel();
  const far = await page.evaluate(() => {
    const s = window.__tome!.engine.snapshot()!;
    return { x: s.px < s.width / 2 ? s.width - 2 : 1, y: s.py < s.height / 2 ? s.height - 2 : 1 };
  });
  expect(await page.evaluate(({ x, y }) => window.__tome!.engine.pointAt(x, y), far)).toBe('marked');
  await sendText(page, '5');
  await expect.poll(panel).not.toEqual(before);
  await tapKobold();
  await expect(pick).toContainText('Marked: Kobold (k)');
  await pick.locator('[data-choose]').click();
  await expect(page.locator('.feel-banner')).toHaveText(/Genocide.*Kobold and its kind \(k\) erased/);
  await waitAtCommand(page);
  expect(await page.evaluate(() => window.__tome!.engine.gameState()!.monsters!.some((m) => m.name === 'Kobold'))).toBe(false);
  expect(await panel()).toEqual(before);
});

/* Wears an item from the pack, saying yes when tome2 asks before a cursed one is worn. */
async function wear(page: Page, name: RegExp): Promise<void> {
  const letter = await page.evaluate((source) => {
    const item = window.__tome!.engine.inventory()!.pack.find((i) => new RegExp(source).test(i.name));
    return item ? String.fromCharCode(97 + item.i) : '';
  }, name.source);
  let text = await screenText(page);
  await sendText(page, `\\w${letter}`);
  text = await waitForSettle(page, text, 5_000);
  if (/Really use/.test(text)) {
    await sendText(page, 'y');
    await waitForSettle(page, text, 5_000);
  }
  await dismissMore(page);
  await waitAtCommand(page);
}

test('a Demonologist sees Doom Shield take hold, what it does and the turns it has left, then feels it fade; Discharge Minion asks for a pet and blows it up; the Illusory Castle says what hurts', async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Demonist', { race: 'Human', cls: 'Warrior', spec: 'Demonologist' });
  /* Doom Shield is cast from a wielded Demonshield (k_info 789). */
  await wizardGive(page, '-', DEMONSHIELD);
  await wear(page, /Demonshield/);
  const shield = () => page.evaluate(() => window.__tome!.engine.gameState()?.player?.effects?.find((e) => e.id === 'shield') ?? null);
  /* At this level it fails 95% of the time: Intelligence, its casting stat, raised to 18/100 brings that to 5%; mana is restored before each attempt. */
  await wizardCommand(page, 'e\r118\r\x1b');
  for (let attempt = 0; attempt < 12 && !(await shield()); attempt++) {
    await wizardCommand(page, 'a');
    await page.locator('#toolbar [data-action="commands"]').click();
    await page.locator('.sheet .command', { hasText: 'Magic' }).click();
    await page.locator('.sheet .spell-row', { hasText: 'Doom Shield' }).click();
    await expect(page.locator('.sheet-layer')).toBeHidden();
    await dismissMore(page);
    await waitAtCommand(page);
  }
  const cast = (await shield())!;
  expect(cast.armour).toBeLessThan(0);

  /* A blessing alone in the strip shows its name over a full bar; its card says what it does and how long it has. */
  const chip = page.locator('#hud .effect-tile.boon[data-id="shield"]');
  await expect(chip).toHaveText('Doom shield');
  await expect(chip).toHaveAttribute('aria-label', `Doom shield, ${cast.turns} turns left`);
  const left = () => chip.locator('.effect-bar').evaluate((bar) => parseFloat((bar as HTMLElement).style.getPropertyValue('--left')));
  expect(await left()).toBe(100);
  await chip.click();
  const card = page.locator('.sheet-effect');
  await expect(card.locator('.sheet-title')).toHaveText('Doom shield');
  await expect(card.locator('.sheet-subtitle')).toHaveText(`Blessing · ${cast.turns} turns left`);
  await expect(card).toContainText(`Armour −${-cast.armour!}`);
  await expect(card).toContainText(`bashed for ${cast.dice} damage`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await page.locator('#hud .hud-player').click();
  const row = page.locator('.sheet-character .sheet-section', { hasText: 'Blessings' }).locator('.effect-row', { hasText: 'Doom shield' });
  await expect(row).toContainText(`${cast.turns} turns left`);
  await row.click();
  await expect(card.locator('.sheet-title')).toHaveText('Doom shield');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* Rested to its last turns its bar runs low and it breathes; once gone, its name floats away over the hero. */
  /* Rests until the shield has `turns` left or fewer (a creature coming into view stops a rest; then a turn is waited out). */
  const restUntil = async (turns: number) => {
    for (let tries = 0; tries < 40; tries++) {
      const now = (await shield())?.turns ?? 0;
      if (now <= turns) return;
      const before = await screenText(page);
      if (tries % 2) {
        await sendText(page, '\\,');
        await waitForSettle(page, before, 2_000).catch(() => undefined);
      } else {
        await sendText(page, '\\R');
        await waitForScreen(page, /^Rest/);
        await sendText(page, `${now - turns}\r`);
      }
      await dismissMore(page);
      await waitAtCommand(page);
    }
  };
  await restUntil(5);
  await expect(chip).toHaveClass(/fading/);
  expect(await left()).toBeLessThan(25);
  await restUntil(0);
  await expect.poll(shield).toBeNull();
  await expect(chip).toBeHidden();
  await expect(page.locator('.feel-float.blessing.faded', { hasText: 'Doom shield fades' })).toBeAttached();

  /* Discharge Minion (from a worn Demonhorn) needs Demonology 10: experience, then the points raised. */
  await wizardCommand(page, 'x', 5_000_000);
  await page.keyboard.press('G');
  await page.locator('.sheet .skill-row', { hasText: 'Demonology' }).click();
  const raise = page.locator('.sheet [data-action="raise"]');
  for (let i = 0; i < 12; i++) {
    const before = (await page.locator('.sheet-subtitle').textContent()) ?? '';
    await raise.click();
    await expect(page.locator('.sheet-subtitle')).not.toHaveText(before);
  }
  await page.locator('.sheet [data-action="save"]').click();
  await page.locator('.sheet-card [data-action="save"]').click();
  await expect(page.locator('.sheet-card')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await waitAtCommand(page);
  await wizardGive(page, '-', DEMONHORN);
  await wear(page, /Demonhorn/);
  await summonBeside(page, KOBOLD, true);
  /* tome2's pet status (MSTATUS_PET), read again before it is tapped, as a pet may wander. */
  const findPet = () => page.evaluate(() => window.__tome!.engine.gameState()!.monsters!.find((m) => m.status === 3)!);
  const tap = async (cell: { x: number; y: number }) => {
    const at = await page.evaluate(({ x, y }) => window.__tome!.mapCellCentre(x, y), cell);
    await page.mouse.click(at.x, at.y);
  };
  /* Casts it until it asks for a pet: a cast can fail (5% at best), and tome2 says so; mana is restored before each attempt. */
  const discharge = async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await wizardCommand(page, 'a');
      const total = await page.evaluate(() => window.__tome!.engine.gameState()?.messageTotal ?? 0);
      await page.locator('#toolbar [data-action="commands"]').click();
      await page.locator('.sheet .command', { hasText: 'Magic' }).click();
      await page.locator('.sheet .spell-row', { hasText: 'Discharge Minion' }).click();
      let failed = false;
      await expect
        .poll(async () => {
          failed = await page.evaluate((before) => {
            const state = window.__tome!.engine.gameState();
            const fresh = (state?.messages ?? []).slice(0, Math.max(0, (state?.messageTotal ?? 0) - before));
            return fresh.some((m) => /You failed to get the spell off/.test(m.text));
          }, total);
          return failed || (await pick.isVisible());
        })
        .toBe(true);
      if (!failed) break;
      await dismissMore(page);
      await waitAtCommand(page);
    }
    await expect(pick).toContainText('Choose a pet');
  };
  /* It asks for a pet: the hero is refused, an empty place is not the default, and tome2's refusal is told. */
  const pick = page.locator('.prompt-card.point');
  await discharge();
  await pick.locator('[data-choose]').click();
  await expect(page.locator('#toast')).toHaveText('Tap one of your pets on the map first.');
  const empty = await page.evaluate(() => {
    const { px, py } = window.__tome!.engine.snapshot()!;
    const taken = window.__tome!.engine.gameState()!.monsters!;
    const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: px + dx, y: py + dy })));
    return around.find((c) => (c.x !== px || c.y !== py) && !taken.some((m) => m.x === c.x && m.y === c.y))!;
  });
  await tap(empty);
  await expect(pick).toContainText('No creature seen there');
  await expect(pick.locator('[data-choose]')).not.toHaveClass(/primary/);
  await pick.locator('[data-choose]').click();
  await expect(page.locator('#toast')).toHaveText('You must target a pet.');
  await waitAtCommand(page);
  /* Chosen, the pet explodes and is gone. */
  await discharge();
  const pet = await findPet();
  await tap(pet);
  await expect(pick).toContainText(`Marked: ${pet.name} (k)`);
  await expect(pick.locator('[data-choose]')).toHaveClass(/primary/);
  await pick.locator('[data-choose]').click();
  const exploded = (text: string) => page.evaluate((text) => window.__tome!.engine.gameState()!.messages!.some((m) => m.text === text), text);
  await expect.poll(() => exploded(`Your ${pet.name} explodes in a burst of gravity!`)).toBe(true);
  await waitAtCommand(page);
  expect(await page.evaluate((id) => window.__tome!.engine.gameState()!.monsters!.some((m) => m.id === id), pet.id)).toBe(false);

  /* The Illusory Castle hurts whoever is in it every few turns, and now says so. */
  await wizardCommand(page, 'D', ILLUSORY_CASTLE);
  await wizardCommand(page, 'z');
  await wizardCommand(page, 'a');
  const hurt = () => page.evaluate(() => window.__tome!.engine.gameState()!.messages!.some((m) => m.text === 'The illusions of this place assail your mind.'));
  for (let turn = 0; turn < 12 && !(await hurt()); turn++) {
    const before = await screenText(page);
    await sendText(page, '\\,');
    await waitForSettle(page, before, 2_000).catch(() => undefined);
    await dismissMore(page);
    await waitAtCommand(page);
  }
  expect(await hurt()).toBe(true);
});

test('dragging pans the map without moving, long press describes (an altar\'s god too, who can be worshipped), sheets open from the HUD, and a tap acts once on what was pressed', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Looker');
  await equipSuggested(page);
  /* Something left underfoot, for look to find. */
  const shown = await screenText(page);
  await sendText(page, '\\da');
  if (/Quantity/.test((await waitForSettle(page, shown, 3_000)).split('\n')[0])) await sendText(page, '\r');
  await dismissMore(page);
  await waitAtCommand(page);

  const start = await playerPos(page);
  const box = (await page.locator('#map').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(cx - i * 12, cy - i * 8);
  await page.mouse.up();
  expect(await playerPos(page)).toEqual(start);
  await expect(page.locator('#recentre')).toBeVisible();
  await page.locator('#recentre').click();
  await expect(page.locator('#recentre')).toBeHidden();

  const playerCentre = () =>
    page.evaluate(() => {
      const snap = window.__tome!.engine.snapshot()!;
      const p = window.__tome!.mapCellCentre(snap.px, snap.py);
      return { x: Math.round(p.x), y: Math.round(p.y) };
    });
  let point = await playerCentre();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(100);
    const next = await playerCentre();
    if (next.x === point.x && next.y === point.y) break;
    point = next;
  }
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.locator('#look-card .look-note')).toHaveText('Where you stand');
  /* What lies there is listed, each opening its card. */
  const dropped = page.locator('#look-card .look-row').first();
  await expect(dropped).toHaveClass(/is-active/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet-item')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await page.locator('#look-card .look-button', { hasText: '✕' }).click();

  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Look' }).click();
  await expect(page.locator('#look-banner')).toBeVisible();
  await page.mouse.click(point.x + 30, point.y);
  await expect(page.locator('#look-card .look-title')).not.toBeEmpty();
  await page.locator('#toolbar [data-action="lookdone"]').click();
  await expect(page.locator('#look-banner')).toBeHidden();
  expect(await playerPos(page)).toEqual(start);

  await page.locator('#hud .hud-player').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Looker');
  await expect(page.locator('.sheet .stat-grid.six .stat')).toHaveCount(6);
  await page.mouse.click(5, 5);
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* An altar underfoot: the look card names its god, whose card offers worship; praying then shows on the HUD and the character sheet. */
  await wizardCommand(page, 'F', 161);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.locator('#look-card .look-row', { hasText: 'Eru Ilúvatar' }).click();
  const god = page.locator('.sheet-god');
  await expect(god.locator('.god-gifts li')).toHaveCount(4);
  await god.locator('.sheet-action', { hasText: 'Worship Eru Ilúvatar' }).click();
  await expect.poll(() => page.evaluate(() => window.__tome!.engine.gameState()!.player!.god)).toBe('Eru Iluvatar');
  await dismissMore(page);
  await waitAtCommand(page);
  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Pray' }).click();
  await page.locator('#hud .effect-tile[data-id="praying"]').click();
  await expect(god.locator('.sheet-subtitle')).toContainText('praying');
  await god.locator('.sheet-action', { hasText: 'Stop praying' }).click();
  await expect(page.locator('#hud .effect-tile[data-id="praying"]')).toBeHidden();
  await waitAtCommand(page);
  await page.locator('#hud .hud-player').click();
  await page.locator('.sheet .row-button', { hasText: 'Eru Ilúvatar' }).click();
  await expect(god.locator('.sheet-subtitle')).toContainText('not praying');
  /* Without his book, the card says where his prayers are written. */
  await expect(god.locator('.god-note', { hasText: 'You carry no book of these prayers' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  await page.locator('#toolbar [data-action="menu"]').click();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Messages');
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Messages');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Menu');
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Messages');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  expect(await page.evaluate(() => window.__tome!.travelling())).toBe(false);

  /* The click a browser sends after a touch would land on what the tap opened under the finger. */
  for (const selector of ['#toolbar [data-action="menu"]', '#toolbar [data-action="inventory"]', '#hud .hud-player']) {
    await page.locator(selector).tap();
    await expect(page.locator('.sheet-layer')).toBeVisible();
    await page.waitForTimeout(600);
    await expect(page.locator('.sheet-layer'), selector).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-layer')).toBeHidden();
  }

  /* A press let go beside the button, over its neighbour, does nothing. */
  const items = (await page.locator('#toolbar [data-action="inventory"]').boundingBox())!;
  await page.mouse.move(items.x + items.width - 2, items.y + items.height / 2);
  await page.mouse.down();
  await page.mouse.move(items.x + items.width + 8, items.y + items.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* A button given another action during the press does nothing when let go. */
  const inventory = page.locator('#toolbar [data-action="inventory"]');
  const centre = (await inventory.boundingBox())!;
  await page.mouse.move(centre.x + centre.width / 2, centre.y + centre.height / 2);
  await page.mouse.down();
  await inventory.evaluate((button) => (button.dataset.tap = 'changed'));
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(page.locator('.sheet-layer')).toBeHidden();
});

test('hiding the app autosaves at the command prompt', async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Sleeper');

  const exists = () =>
    page.evaluate(() => {
      const engine = window.__tome!.engine;
      try {
        engine.fs!.stat(`${engine.savePath}/2.4/save/Sleeper`);
        return true;
      } catch {
        return false;
      }
    });
  expect(await exists()).toBe(false);

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(exists, { timeout: 10_000 }).toBe(true);

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(500);
  await page.reload();
  await waitForEngine(page);
  await expect(page.locator('#title-screen .title-choice').first()).toContainText('Sleeper');
});

test.describe(() => {
  /* Steps that take time at either pace, so exploring lasts long enough to be changed and stopped. */
  test.use({ settings: { animation: 'full', explorePace: 'relaxed' } });

  test('while exploring, Speed switches the pace without stopping and Stop stops', async ({ page }) => {
    await page.goto('./?wizard');
    await waitForEngine(page);
    await createCharacter(page, 'Pacer');
    await jumpToLevel(page, 2);
    await equipSuggested(page);
    const travelling = () => page.evaluate(() => window.__tome!.travelling());
    /* Exploring stops when a creature comes into sight: send those about away and begin again. */
    const begin = async () => {
      for (let attempt = 0; attempt < 5 && !(await travelling()); attempt++) {
        await dismissMore(page);
        await wizardCommand(page, 'z');
        await stepOffStairs(page);
        const explore = page.locator('#toolbar [data-action="explore"]');
        if (await explore.count()) {
          await explore.tap();
        } else {
          await page.locator('#toolbar [data-action="commands"]').tap();
          await page.locator('.sheet .command', { hasText: 'Explore' }).tap();
        }
        await expect.poll(travelling, { timeout: 2_000 }).toBe(true).catch(() => undefined);
      }
      expect(await travelling(), 'exploring never got under way').toBe(true);
    };
    await begin();
    await expect(page.locator('#toolbar button')).toHaveText([/Stop/, /Speed/, /Menu/]);
    await page.locator('#toolbar [data-action="pace"]').tap();
    expect(await page.evaluate(() => window.__tome!.settings().explorePace)).toBe('normal');
    expect(await travelling(), `Speed stopped exploring (${await page.evaluate(() => window.__tome!.lastStopCause())})`).toBe(true);

    /* Stop, beginning again should exploring have ended on its own meanwhile. */
    await begin();
    await page.locator('#toolbar [data-action="stop"]').tap();
    expect(await travelling()).toBe(false);
  });
});

test('Explore in town never leads to a way down, the quest level below Bree stays native, and rubble alongside is tunnelled once a digger is worn, by the toolbar or two taps', async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Delver');

  await equipSuggested(page);
  await expect(page.locator('#toolbar [data-action="inventory"]')).toBeVisible();
  const first = async () => (await page.evaluate(() => window.__tome!.actions()))[0];
  const stop = async () => (await page.evaluate(() => window.__tome!.exploreStop()))?.kind;
  for (let i = 0, next = await stop(); i < 30 && next !== 'none'; i++, next = await stop()) {
    expect(next).not.toBe('exit');
    await dismissMore(page);
    await waitAtCommand(page);
    const attack = page.locator('#toolbar [data-action="attack"]');
    if (await attack.count()) {
      await attack.click();
      await page.waitForTimeout(300);
      continue;
    }
    if ((await first()) !== 'explore') await stepOffStairs(page);
    await pressExplore(page);
  }
  /* Explored, the town offers no way off it: Explore stays Explore. */
  await expect(page.locator('#toolbar [data-action="explore"]')).toContainText('Explore');
  await expect(page.locator('#toolbar [data-action="explore"]')).not.toHaveClass(/unavailable/);

  /* The way down is the player's to find: travel to it, and its button takes it. */
  const stairs = await findFeature(page, /down staircase|quest down/i, { known: true });
  expect(stairs).not.toBeNull();
  await travelTo(page, stairs!);
  await waitAtCommand(page);
  const why = await page.evaluate(() => {
    const snap = window.__tome!.engine.snapshot()!;
    return `travel stopped (${window.__tome!.lastStopCause()}) at ${snap.px},${snap.py}`;
  });
  await expect(page.locator('#toolbar [data-action="descend"]'), `${why}, stairs at ${stairs!.x},${stairs!.y}`).toBeVisible();

  const depthBefore = await page.evaluate(() => window.__tome!.engine.snapshot()!.depth);
  await page.locator('#toolbar [data-action="descend"]').click();
  await expect.poll(() => page.evaluate(() => window.__tome!.engine.snapshot()!.depth), { timeout: 30_000 }).toBeGreaterThan(depthBefore);
  await waitAtCommand(page);
  expect(await viewMode(page)).toBe('map');
  await expect(page.locator('.termview')).toBeHidden();
  expect((await screenText(page)).split('\n')[0]).not.toMatch(/-more-/);
  expect(await page.evaluate(() => window.__tome!.engine.gameState()!.messages!.length)).toBeGreaterThan(0);

  /* Rubble left behind: Explore stays first until a digger is worn, then Tunnel digs it and gives way to Explore again. */
  await equipSuggested(page);
  await wizardCommand(page, 'w');
  await wizardCommand(page, 'z');
  /* Two bare floor cells side by side, the nearest the hero can reach with no rubble about: rubble made on the first, the hero steps to the second. */
  const spots = await page.evaluate(() => {
    const tome = window.__tome!;
    const snap = tome.engine.snapshot()!;
    const features = tome.engine.features();
    const bare = (x: number, y: number) => {
      const i = y * snap.width + x;
      return x >= 0 && y >= 0 && x < snap.width && y < snap.height && /floor$|^dirt$|grass$/.test(features[snap.feat[i]]?.name ?? '') && snap.layer[i] === 1 && (snap.info[i] & 0x11) !== 0;
    };
    const rubbleNear = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (snap.feat[(y + dy) * snap.width + x + dx] === 49) return true;
      return false;
    };
    const steps: [string, number, number][] = [['6', 1, 0], ['2', 0, 1], ['3', 1, 1], ['1', -1, 1]];
    const found: { x: number; y: number; way: string }[] = [];
    for (let y = 0; y < snap.height; y++) {
      for (let x = 0; x < snap.width; x++) {
        const step = bare(x, y) && steps.find(([, dx, dy]) => bare(x + dx, y + dy) && !rubbleNear(x + dx, y + dy));
        if (step) found.push({ x, y, way: step[0] });
      }
    }
    const distance = (p: { x: number; y: number }) => Math.max(Math.abs(p.x - snap.px), Math.abs(p.y - snap.py));
    return found.sort((a, b) => distance(a) - distance(b)).slice(0, 5);
  });
  let spot: (typeof spots)[number] | undefined;
  for (const candidate of spots) {
    await travelTo(page, candidate);
    const here = await playerPos(page);
    if (here.x === candidate.x && here.y === candidate.y) {
      spot = candidate;
      break;
    }
  }
  expect(spot, 'no bare floor within reach').toBeDefined();
  const rubble = { x: spot!.x, y: spot!.y };
  const way = spot!.way;
  await waitAtCommand(page);
  await wizardCommand(page, 'F', 49);
  await sendText(page, `\\;${way}`);
  await expect.poll(() => playerPos(page)).not.toEqual(rubble);
  await dismissMore(page);
  await waitAtCommand(page);
  expect(await first()).toBe('explore');
  await wizardGive(page, '-', 84);
  await page.locator('#toolbar [data-action="inventory"]').click();
  await page.locator('.sheet .item-row', { hasText: 'Shovel' }).click();
  await page.locator('.sheet .sheet-action', { hasText: 'Wield' }).click();
  await expect(page.locator('#toolbar [data-action="tunnel"]')).toBeVisible();
  expect(await first()).toBe('tunnel');
  const feat = () => page.evaluate(({ x, y }) => window.__tome!.engine.snapshot()!.feat[y * window.__tome!.engine.snapshot()!.width + x], rubble);
  /* tome2 digs on until the pile is gone or something disturbs it; Tunnel again after a disturbance. */
  for (let i = 0; i < 5 && (await feat()) === 49; i++) {
    await dismissMore(page);
    await waitAtCommand(page);
    await page.locator('#toolbar [data-action="tunnel"]').click();
    await expect.poll(feat, { timeout: 20_000 }).not.toBe(49).catch(() => undefined);
  }
  expect(await feat()).not.toBe(49);
  await dismissMore(page);
  await waitAtCommand(page);
  await expect.poll(first).toBe('explore');

  /* Rubble again: the look card offers Dig; a first tap on the pile only marks it, and a second digs it. */
  await sendText(page, `\\;${10 - Number(way)}`);
  await expect.poll(() => playerPos(page)).toEqual(rubble);
  await waitAtCommand(page);
  await wizardCommand(page, 'F', 49);
  await sendText(page, `\\;${way}`);
  await expect.poll(() => playerPos(page)).not.toEqual(rubble);
  await dismissMore(page);
  await waitAtCommand(page);
  const pile = await page.evaluate(({ x, y }) => window.__tome!.mapCellCentre(x, y), rubble);
  await page.mouse.move(pile.x, pile.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.locator('#look-card .look-button', { hasText: 'Dig' })).toBeVisible();
  await page.locator('#look-card .look-button', { hasText: '✕' }).click();
  const tapPile = () => page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), rubble);
  const turn = () => page.evaluate(() => window.__tome!.engine.snapshot()!.turn);
  for (let i = 0; i < 5 && (await feat()) === 49; i++) {
    await dismissMore(page);
    await waitAtCommand(page);
    const before = await turn();
    await tapPile();
    await expect(page.locator('#toast')).toHaveText('Tap again to dig.');
    expect(await turn()).toBe(before);
    await tapPile();
    await expect.poll(feat, { timeout: 20_000 }).not.toBe(49).catch(() => undefined);
  }
  expect(await feat()).not.toBe(49);
  expect(await playerPos(page)).not.toEqual(rubble);
});

test('a random quest is told on arrival, its chip tells what it asks, it survives a save, and it is named again on the next visit', async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Seeker');
  /* The Barrow-Downs, a main dungeon: of tome2's default 20 random quests, the first waits at its depth 3. */
  await wizardCommand(page, 'D', 4);
  const quest = () => page.evaluate(() => window.__tome!.engine.gameState()?.player?.quest ?? null);
  const chip = page.locator('#hud .entity.quest');
  for (let visit = 0; visit < 2; visit++) {
    await jumpToLevel(page, 3);
    const here = await quest();
    expect(here?.state).toBe('active');
    expect(here?.title).toMatch(/Captured princess!|Lost sword!/);
    expect(await page.evaluate(() => window.__tome!.engine.place()?.kept)).toBe(0);
    /* Its own music, whichever kind it is, and the map's edge in the quest's colour. */
    expect(await page.evaluate(() => window.__tome!.engine.place()?.levelQuest)).toBe(5);
    await expect(page.locator('.feel-layer')).toHaveClass(/\bquest\b/);
    if (visit === 0) {
      /* The first arrival is told in a card with what the quest asks. */
      const card = page.locator('.sheet-quest');
      await expect(card.locator('.sheet-title')).toHaveText(here!.title);
      await expect(card.locator('.sheet-subtitle')).toHaveText('Barrow-Downs · 150 ft');
      await expect(card).toContainText(here!.random!.foe);
      await card.locator('[data-action="onward"]').click();
      await expect(page.locator('.sheet-layer')).toBeHidden();
    } else {
      /* A return gets the banner. */
      await expect(page.locator('.sheet-quest')).toHaveCount(0);
      await expect(page.locator('.feel-banner.quest strong')).toHaveText(here!.title);
      await expect(page.locator('.feel-banner.quest span')).toHaveText('Barrow-Downs · 150 ft');
    }
    await expect(chip).toHaveText(new RegExp(here!.title));
    await chip.click();
    await expect(page.locator('.sheet-quest .sheet-title')).toHaveText(here!.title);
    await expect(page.locator('.sheet-quest')).toContainText(/Slain: 0 of \d+\./);
    await expect(page.locator('.sheet-quest')).toContainText(here!.random!.foe);
    await page.keyboard.press('Escape');
    await expect(page.locator('.sheet-layer')).toBeHidden();

    if (visit === 0) {
      await saveAndQuit(page);
      await waitForEngine(page);
      await continueAs(page, 'Seeker');
      expect(await quest()).toEqual(here);
      await expect(chip).toHaveText(new RegExp(here!.title));
    }
    await jumpToLevel(page, 2);
    await expect(chip).toHaveCount(0);
    await expect(page.locator('.feel-layer')).not.toHaveClass(/\bquest\b/);
    expect(await quest()).toBeNull();
    expect(await keptLevelFiles(page)).not.toContain('Seeker.lvl4_3');
  }
});

test('knowledge lists are native, the manual reads as whole files, help is searchable, links open more, and cards float over the list that opened them', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Reader', { cls: 'Mage' });
  const rowZero = () => page.evaluate(() => window.__tome!.screenText().split('\n')[0]);

  /* Knowledge lists are native: uniques still at large as rows, each opening the hero's recall of it as a card over the list. */
  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Knowledge' }).click();
  await page.locator('.sheet .row-button', { hasText: 'Unique' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Unique creatures');
  const uniques = page.locator('.sheet .sheet-section', { hasText: 'Still at large' }).locator('.race-row');
  expect(await uniques.count()).toBeGreaterThan(40);
  await uniques.nth(3).click();
  await expect(page.locator('.sheet-frame.frame-card .sheet-monster .recall')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-monster')).toBeHidden();
  await expect(uniques.nth(3)).toHaveClass(/is-active/);
  await page.locator('.sheet-back').click();
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Unique');
  /* Notes, newest first: one written there heads the list. */
  await page.locator('.sheet .row-button', { hasText: 'Notes' }).click();
  await page.locator('.sheet [data-action="note"]').click();
  await page.locator('.ask-text input').fill('Found the old road');
  await page.locator('.ask-text .sheet-action.primary').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Notes');
  await expect(page.locator('.sheet .info-row').first()).toContainText('Found the old road');
  await expect(page.locator('.sheet .info-row').first()).toContainText(/Day 1/);
  await expect(page.locator('.sheet .info-row').last()).toContainText('Reader the');
  await page.locator('.sheet .sheet-close').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* Help: a search, a topic, its related topics, and back with the search kept. */
  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Help' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Help');
  await page.locator('.help-search').fill('torch');
  await page.locator('.sheet .row-button', { hasText: 'Light and darkness' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Light and darkness');
  await page.locator('.help-topic .row-button', { hasText: 'Explore and travel' }).click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Explore and travel');
  await page.locator('.sheet-back').click();
  await page.locator('.sheet-back').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Help');
  await expect(page.locator('.help-search')).toHaveValue('torch');

  /* The original manual: a lettered link, a link inside the text, back to where the index was left, and out to Help. */
  await page.locator('.help-search').fill('manual');
  await page.locator('.sheet .row-button', { hasText: 'The original ToME manual' }).click();
  await page.locator('.sheet .sheet-action', { hasText: 'Open the manual' }).click();
  await page.locator('.termview .tv-choice', { hasText: 'Alphabetical index' }).click();
  await expect.poll(rowZero).toMatch(/index\.txt/);
  const link = page.locator('.termview .tv-link', { hasText: /^Abilities$/ }).first();
  await link.scrollIntoViewIfNeeded();
  const scrolled = await page.locator('.termview .tv-body').evaluate((b) => b.scrollTop);
  await link.click();
  await expect.poll(rowZero).toMatch(/ability\.txt/);
  await expect(page.locator('.termview .sheet-back')).toBeVisible();
  await page.locator('.termview .sheet-back').click();
  await expect.poll(rowZero).toMatch(/index\.txt/);
  await expect.poll(() => page.locator('.termview .tv-body').evaluate((b) => b.scrollTop)).toBe(scrolled);
  await page.locator('.termview .sheet-close').click();
  await waitAtCommand(page);
  await expect(page.locator('.sheet .sheet-title')).toHaveText('The original ToME manual');
  await page.locator('.sheet .sheet-close').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* The ? key opens Help rather than tome2's help screens. */
  await page.keyboard.press('?');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Help');
  await waitAtCommand(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* An item's card floats over the inventory; closing it, or tapping outside it, returns to the list. */
  await page.locator('#toolbar [data-action="inventory"]').click();
  const panelHeight = await page.locator('.sheet.sheet-panel').evaluate((n) => n.getBoundingClientRect().height);
  await page.locator('.sheet .item-row').nth(1).click();
  const card = page.locator('.sheet-frame.frame-card .sheet-card');
  await expect(card).toBeVisible();
  expect(await card.evaluate((n) => n.getBoundingClientRect().height)).toBeLessThan(panelHeight - 50);
  await expect(page.locator('.sheet.sheet-panel .sheet-title')).toHaveText('Inventory');
  await card.locator('.sheet-close').click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('.sheet .item-row.is-active')).toHaveCount(1);
  await page.locator('.sheet .item-row').nth(1).click();
  await page.locator('.sheet-frame.frame-card .sheet-backdrop').click({ position: { x: 10, y: 10 } });
  await expect(card).toHaveCount(0);
  await expect(page.locator('.sheet.sheet-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
});

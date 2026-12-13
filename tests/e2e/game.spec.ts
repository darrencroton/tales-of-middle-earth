import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { abandonFromKeyboard, beginNewCharacter, continueAs, createCharacter, expect, inDungeon, jumpToLevel, saveAndQuit, sendText, summonBeside, test, untilVisible, waitAtCommand, waitForEngine, wizardCommand } from './helpers.ts';

test('loads the engine and lays out the opening screen without overflow', { tag: ['@layout', '@smoke'] }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await waitForEngine(page);

  const layout = await page.evaluate(() => {
    const choice = document.querySelector('#title-screen .title-choice')!.getBoundingClientRect();
    return {
      choiceInside: choice.left >= 0 && choice.right <= window.innerWidth && choice.bottom <= window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });
  expect(layout.choiceInside).toBe(true);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth);
  await expect(page.locator('#title-screen .title-choice').first()).toHaveText(/Enter Middle-earth/i);
  expect(errors).toEqual([]);
});

test('creates a character, saves and quits to the title with its music playing on, then continues', { tag: ['@layout', '@smoke'] }, async ({ page }, testInfo) => {
  const name = `T${testInfo.project.name.replace(/[^a-z]/gi, '').slice(0, 10)}`;
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, name);

  const layout = await page.evaluate(() => {
    const stage = document.getElementById('stage')!.getBoundingClientRect();
    const toolbar = document.getElementById('toolbar')!;
    return {
      stageArea: stage.width * stage.height,
      viewportArea: window.innerWidth * window.innerHeight,
      toolbarOverflow: Math.max(toolbar.scrollWidth - toolbar.clientWidth, toolbar.scrollHeight - toolbar.clientHeight),
      toolbarRight: toolbar.getBoundingClientRect().right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(layout.stageArea / layout.viewportArea).toBeGreaterThan(0.35);
  expect(layout.toolbarOverflow).toBeLessThanOrEqual(1);
  expect(layout.toolbarRight).toBeLessThanOrEqual(layout.viewportWidth + 0.5);

  await saveAndQuit(page);
  /* The title theme plays again at once, without another tap, and the page is not reloaded. */
  await expect.poll(() => page.evaluate(() => window.__tome!.audio.status.theme), { timeout: 15_000 }).toBe('title');
  expect(await page.evaluate(() => window.__tome!.audio.status.state)).toBe('running');
  await waitForEngine(page);
  expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);

  const resume = page.locator('#title-screen .title-choice').first();
  await expect(resume).toContainText(`Continue as ${name}`);
  await expect(resume.locator('.title-choice-detail')).toContainText(/^Level 1 \S+ \S+ · \S/);
  await continueAs(page, name);
  await expect.poll(() => inDungeon(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#hud .hud-player .name')).toHaveText(name);
  expect(errors).toEqual([]);
});

test('the run is set up under the hero on the last creation screen, and the game begins with it', async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Planner', {
    beforeBegin: async () => {
      const card = page.locator('.birth-card.run');
      await expect(card).toBeVisible();
      await expect(card.locator('.run-quests .segment.selected')).toHaveText('20');
      expect((await page.evaluate(() => window.__tome!.engine.runOptions()))?.drawn).toBeGreaterThan(10);
      /* A new hero plays Adventure mode with small levels unless the player chooses otherwise. */
      const modes = card.locator('.run-mode');
      await expect(modes.locator('.segment.selected')).toHaveText('Adventure');
      await modes.locator('.segment', { hasText: 'Roguelike' }).click();
      expect((await page.evaluate(() => window.__tome!.engine.runOptions()))?.adventure).toBe(0);
      const small = card.locator('.run-option', { hasText: 'Small levels' });
      await expect(small).toHaveAttribute('aria-checked', 'true');
      await small.click();
      await expect(small).toHaveAttribute('aria-checked', 'false');
      await small.click();
      await expect(small).toHaveAttribute('aria-checked', 'true');
      const quests = card.locator('.run-quests');
      await quests.locator('.segment', { hasText: /^10$/ }).click();
      await expect(quests.locator('.segment.selected')).toHaveText('10');

      /* Unusual rooms leave no random quests; turning them off brings the chosen number back. */
      const unusual = card.locator('.run-option', { hasText: 'Unusual rooms' });
      await unusual.click();
      await expect(quests.locator('.segmented')).toHaveCount(0);
      expect((await page.evaluate(() => window.__tome!.engine.runOptions()))?.drawn).toBe(0);
      await unusual.click();
      await expect(quests.locator('.segment.selected')).toHaveText('10');

      /* Arrows move through the run rather than beginning the game. */
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('.director .is-active')).toHaveCount(1);
      expect(await inDungeon(page)).toBe(false);
    },
  });
  const run = await page.evaluate(() => window.__tome!.engine.runOptions());
  /* tome2 skips a level where it finds no creature to hunt. */
  expect(run?.drawn).toBeGreaterThan(5);
  expect(run?.drawn).toBeLessThanOrEqual(10);
  expect(run?.options.find((o) => o.name === 'smallLevels')?.on).toBe(1);
  expect(run?.options.find((o) => o.name === 'unusualRooms')?.on).toBe(0);
  /* Once the game has begun the run is fixed, and Settings shows it read-only. */
  expect(await page.evaluate(() => window.__tome!.engine.setRandomQuests(5))).toBe(false);
  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Settings' }).click();
  const rules = page.locator('.adventure-rules');
  await expect(rules).toContainText('Chosen when Planner was created');
  expect(run?.adventure).toBe(0);
  expect((await page.evaluate(() => window.__tome!.engine.gameState()?.player))?.deaths).toBe(0);
  await expect(rules.locator('.run-mode .segment.selected')).toHaveText('Roguelike');
  await expect(rules.locator('.run-quests .segment.selected')).toHaveText(String(run?.drawn));
  await expect(rules.locator('.segment:not([disabled])')).toHaveCount(0);
  const small = rules.locator('.run-option', { hasText: 'Small levels' });
  await expect(small).toHaveAttribute('aria-checked', 'true');
  await expect(small).toBeDisabled();
  await small.click({ force: true });
  expect((await page.evaluate(() => window.__tome!.engine.runOptions()))?.options.find((o) => o.name === 'smallLevels')?.on).toBe(1);
});

test('help opens from the title screen, with races and classes from the game itself', async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await page.locator('#title-screen [data-link="help"]').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Help');
  await expect(page.locator('.sheet .row-button', { hasText: 'The original ToME manual' })).toHaveCount(0);

  /* Searching keeps the first result highlighted: the arrows move from it, and Enter in the field opens it. */
  await page.locator('.help-search').fill('stairs');
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Stairs and levels');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.sheet .row-button.is-active')).toContainText('Stairs and levels');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.sheet .row-button.is-active')).not.toContainText('Stairs and levels');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.help-search')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Stairs and levels');
  await page.keyboard.press('Escape');
  await page.locator('.help-search').fill('');
  await page.locator('.sheet .row-button', { hasText: 'Races and classes' }).click();
  const mods = page.locator('.help-topic .sheet-section', { hasText: 'Race modifiers' }).locator('.row-button');
  await expect(mods.first()).toHaveText('Classical');
  await expect(mods.filter({ hasText: /^(x+|\s*)$/ })).toHaveCount(0);
  await page.locator('.help-topic .row-button', { hasText: /^Hobbit$/ }).click();
  const card = page.locator('.sheet-frame.frame-card .birth-card');
  await expect(card.first().locator('h3')).toHaveText('Hobbit');
  await expect(card.first().locator('.birth-stat')).toHaveCount(6);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Races and classes');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
});

test('game data exported from the title screen imports back in place of what is there, and is kept after the restart', async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await page.evaluate(() => {
    const engine = window.__tome!.engine;
    engine.fs!.mkdirTree(`${engine.savePath}/2.4/save`);
    engine.fs!.writeFile(`${engine.savePath}/2.4/save/Exported`, new Uint8Array([1, 2, 3]));
  });

  await page.locator('#title-screen [data-link="backup"]').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('.sheet .row-button', { hasText: 'Export game data' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^tome2-saves-.*\.tome2save\.json$/);
  const bundle = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(bundle.format).toBe('tome2mobile-saves');
  await page.keyboard.press('Escape');

  /* The exported file, renamed in the bundle, so what comes back can only have come from it. */
  const exported = bundle.files.find((f: { path: string }) => f.path === '2.4/save/Exported');
  expect(exported).toBeTruthy();
  exported.path = '2.4/save/Imported';
  await page.evaluate(() => {
    const engine = window.__tome!.engine;
    engine.fs!.writeFile(`${engine.savePath}/2.4/save/Later`, new Uint8Array([4]));
  });
  await page.locator('#import-file').setInputFiles({ name: 'backup.tome2save.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bundle)) });
  const reloaded = page.waitForEvent('load');
  await page.locator('.sheet-action', { hasText: 'Replace' }).click();
  await reloaded;
  await waitForEngine(page);
  const saves = await page.evaluate(() => {
    const engine = window.__tome!.engine;
    return { names: engine.fs!.readdir(`${engine.savePath}/2.4/save`), imported: Array.from(engine.fs!.readFile(`${engine.savePath}/2.4/save/Imported`)) };
  });
  expect(saves.imported).toEqual([1, 2, 3]);
  expect(saves.names).not.toContain('Exported');
  expect(saves.names).not.toContain('Later');
});

test.describe('iOS home-screen app', () => {
  test.use({ viewport: { width: 402, height: 812 }, contextOptions: { screen: { width: 402, height: 874 } } });

  test('drops the bottom inset only when the view ends a status bar short of the screen', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'standalone', { get: () => (window as Window & { standaloneTest?: boolean }).standaloneTest === true });
    });
    await page.goto('./');
    await waitForEngine(page);
    const safeBottom = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom').trim());
    await page.addStyleTag({ content: ':root { --safe-top: 62px; --safe-bottom: 34px; }' });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    expect(await safeBottom()).toBe('34px');

    await page.evaluate(() => {
      (window as Window & { standaloneTest?: boolean }).standaloneTest = true;
      window.dispatchEvent(new Event('resize'));
    });
    expect(await safeBottom()).toBe('0px');
    expect(await page.evaluate(() => document.getElementById('app')!.getBoundingClientRect().bottom)).toBe(812);
  });
});

/** Writes a scores file with two fallen heroes over the one tome2 keeps in browser storage. */
async function seedScores(page: Page): Promise<void> {
  await page.evaluate(() => {
    const fs = window.__tome!.engine.fs!;
    const find = (dir: string, depth: number): string | null => {
      if (depth > 4) return null;
      for (const name of fs.readdir(dir)) {
        if (name === '.' || name === '..') continue;
        const path = `${dir}/${name}`;
        if (name === 'scores.raw') return path;
        if (fs.isDir(fs.stat(path).mode)) {
          const found = find(path, depth + 1);
          if (found) return found;
        }
      }
      return null;
    };
    const path = find(window.__tome!.engine.savePath!, 0);
    if (!path) throw new Error('No scores file');
    const fields: [string, number][] = [['what', 8], ['pts', 10], ['gold', 10], ['turns', 10], ['day', 10], ['who', 16], ['', 8], ['pr', 3], ['ps', 3], ['pc', 3], ['pcs', 3], ['lev', 4], ['dun', 4], ['maxLev', 4], ['maxDun', 4], ['', 4], ['', 4], ['quest', 4], ['', 4], ['how', 32]];
    const heroes: Record<string, string>[] = [
      { what: '2.4.0', pts: '     2210', gold: '      420', turns: '   120400', day: '10/25/26', who: 'Bilbo', pr: ' 0', ps: ' 0', pc: ' 0', pcs: ' 0', lev: '  7', dun: '  3', maxLev: '  8', maxDun: '  3', quest: '  0', how: 'a Cave spider' },
      { what: '2.4.0', pts: '      310', gold: '      100', turns: '    20400', day: '10/27/26', who: 'Grodon', pr: ' 0', ps: ' 0', pc: ' 0', pcs: ' 0', lev: '  2', dun: '  0', maxLev: '  2', maxDun: '  0', quest: '  0', how: 'Grip, Farmer Maggot\'s Dog' },
    ];
    const bytes = new Uint8Array(148 * heroes.length);
    heroes.forEach((hero, i) => {
      let at = i * 148;
      for (const [key, size] of fields) {
        const text = (hero[key] ?? '').slice(0, size - 1);
        for (let c = 0; c < text.length; c++) bytes[at + c] = text.charCodeAt(c);
        at += size;
      }
    });
    fs.writeFile(path, bytes);
  });
}

test('the Hall of Fame follows the end of an adventure and stays on the title screen', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Retiree');
  await seedScores(page);

  await abandonFromKeyboard(page);
  const finish = page.locator('#toolbar [data-action="finish"]');
  await expect(finish).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.termview')).toContainText('Your adventure has ended');
  await expect(page.locator('.termview')).toContainText('Your tale');
  await expect(page.locator('.termview .tale-tip')).toContainText('Next time');
  await expect(page.locator('#hud')).toBeHidden();
  await page.locator('#toolbar [data-action="fallen"]').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Retiree');
  await page.locator('.sheet [data-tab="gear"]').click();
  await expect(page.locator('.sheet .sheet-section h3').first()).toHaveText('Equipment');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await finish.click();

  await expect(page.locator('.termview')).toContainText('Hall of Fame');
  await expect(page.locator('.termview .fame-row')).toHaveCount(3);
  await expect(page.locator('.termview .fame-row').first()).toContainText('Killed by a Cave spider at 150 ft');
  await expect(page.locator('.termview .fame-row').nth(2)).toHaveClass(/current/);
  await expect(page.locator('.termview .fame-row').nth(2)).toContainText('Abandoned in Bree');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.termview .fame-row').nth(1)).toHaveClass(/is-active/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Grodon');
  await expect(page.locator('.sheet-fame-hero .hero-facts')).toContainText("Killed by Grip, Farmer Maggot's Dog on the surface");
  await expect(page.locator('.sheet-fame-hero .sheet-action')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await expect(page.locator('.termview')).toContainText('Hall of Fame');
  await page.keyboard.press('Escape');
  await waitForEngine(page);
  expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);

  await page.locator('#title-screen [data-link="fame"]').click();
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Hall of Fame');
  await expect(page.locator('.sheet .fame-row')).toHaveCount(3);
  await expect(page.locator('.sheet .fame-row').nth(1)).toContainText("Killed by Grip, Farmer Maggot's Dog on the surface");
  await expect(page.locator('.sheet')).toContainText('Career');
  await expect(page.locator('.sheet .deed')).toHaveCount(17);
  await expect(page.locator('.sheet .stat', { hasText: 'Fallen' })).toContainText('0');
  await page.locator('.sheet .fame-row').first().click();
  await expect(page.locator('.sheet-fame-hero .sheet-title')).toHaveText('Bilbo');
  await expect(page.locator('.sheet-fame-hero .sheet-action')).toHaveText(['Remove']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Hall of Fame');
  await page.locator('.sheet .fame-row').first().click();
  await page.locator('.sheet-fame-hero [data-action="remove"]').click();
  await page.locator('.sheet', { hasText: 'Remove Bilbo?' }).locator('.sheet-action.danger').click();
  await expect(page.locator('#toast')).toHaveText('Bilbo was removed from the Hall of Fame.', { timeout: 15_000 });
  await expect(page.locator('.sheet .fame-row')).toHaveCount(2);
  await expect(page.locator('.sheet .fame-row').first()).toContainText('Grodon');
});

/**
 * Fights a Great Wyrm of Chaos (r_info 783) summoned beside the hero until
 * `until` shows. tome2 tries ten cells around the hero, walls included, so
 * in a corridor it can place none: again from elsewhere.
 */
async function fallToWyrm(page: Page, until: string): Promise<void> {
  const nearest = () =>
    page.evaluate(() => {
      const tome = window.__tome!;
      const snap = tome.engine.snapshot()!;
      const reach = (m: { x: number; y: number }) => Math.max(Math.abs(m.x - snap.px), Math.abs(m.y - snap.py));
      const wyrm = (tome.engine.gameState()?.monsters ?? []).filter((m) => m.name === 'Great Wyrm of Chaos').sort((a, b) => reach(a) - reach(b))[0];
      return wyrm ? { reach: reach(wyrm), digit: String(5 + Math.sign(wyrm.x - snap.px) - 3 * Math.sign(wyrm.y - snap.py)) } : null;
    });
  for (let attempt = 0; attempt < 8 && (await nearest())?.reach !== 1; attempt++) {
    if (attempt) await wizardCommand(page, 'p');
    await summonBeside(page, 783);
  }
  expect((await nearest())?.reach, 'no wyrm could be summoned beside the hero').toBe(1);
  await untilVisible(page, page.locator(until), {
    act: async () => {
      /* A step into the wyrm attacks it, whatever the toolbar offers first (the hero arrived on stairs). */
      const wyrm = await nearest();
      if (wyrm?.reach === 1 && (await page.evaluate(() => window.__tome!.engine.snapshot()!.atCommand))) await sendText(page, `\\;${wyrm.digit}`);
    },
  });
}

test('a hero in Adventure mode returns from every death until they accept it, and the end is told and can be looked back on', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Doomed');
  /* Arriving on another level saves the game. */
  const saved = () => page.evaluate(() => (window.__tome!.engine.fs!.stat('/home/web_user/.tome/2.4/save/Doomed') as unknown as { mtime: Date }).mtime.getTime());
  const before = await saved().catch(() => 0);
  await jumpToLevel(page, 1);
  await expect.poll(() => saved().catch(() => 0)).toBeGreaterThan(before);
  /* The hero falls in open ground, so there is somewhere off the wyrm's reach to return to (a staircase can sit in a dead end). */
  const openNeighbours = () =>
    page.evaluate(() => {
      const tome = window.__tome!;
      const snap = tome.engine.snapshot()!;
      const features = tome.engine.features();
      let open = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = snap.px + dx;
          const y = snap.py + dy;
          if ((dx || dy) && x >= 0 && y >= 0 && x < snap.width && y < snap.height && !((features[snap.feat[y * snap.width + x]]?.flags ?? 1) & 1)) open++;
        }
      }
      return open;
    });
  /* A phase door, then a teleport across the level, until such ground is found. */
  for (let attempt = 0; attempt < 12 && (await openNeighbours()) < 5; attempt++) await wizardCommand(page, attempt % 2 ? 't' : 'p');
  expect(await openNeighbours(), 'no open ground could be reached').toBeGreaterThanOrEqual(5);
  const hero = () =>
    page.evaluate(() => {
      const tome = window.__tome!;
      const player = tome.engine.gameState()!.player!;
      return { deaths: player.deaths, dead: player.dead, chp: player.chp, mhp: player.mhp, depth: player.depth, town: tome.engine.place()?.town ?? 0 };
    });

  /* The first fall: the Halls of Waiting, with the Mandos theme behind them. */
  const between = page.locator('.prompt-card.between');
  await fallToWyrm(page, '.prompt-card.between');
  await expect(between).toContainText('Your first time in these halls.');
  await expect(between.locator('.between-choice.primary')).toContainText('Return to the battlefield');
  await expect(between.locator('.between-choice', { hasText: 'Return to safety' })).toContainText('Wake in Bree,');
  await expect(page.locator('#app')).toHaveClass(/between/);
  await expect.poll(() => page.evaluate(() => window.__tome!.audio.status.theme)).toBe('mandos');
  const where = () => page.evaluate(() => {
    const snap = window.__tome!.engine.snapshot()!;
    return { x: snap.px, y: snap.py };
  });
  const fell = await where();

  /* Back where they fell, whole again, and set down off the cell beside the wyrm (which may close in again before the first command): the kept level is as it was. */
  await between.locator('.between-choice.primary').click();
  await waitAtCommand(page);
  expect(await hero()).toMatchObject({ deaths: 1, dead: 0, depth: 1 });
  const back = await hero();
  expect(back.chp).toBe(back.mhp);
  await expect(page.locator('.feel-banner')).toContainText('Returned from death');
  await expect(page.locator('.feel-banner')).toContainText('Sent back once');
  expect(await where()).not.toEqual(fell);
  const wyrmReach = await page.evaluate(() => {
    const tome = window.__tome!;
    const snap = tome.engine.snapshot()!;
    const wyrms = (tome.engine.gameState()?.monsters ?? []).filter((m) => m.name === 'Great Wyrm of Chaos');
    return Math.min(...wyrms.map((m) => Math.max(Math.abs(m.x - snap.px), Math.abs(m.y - snap.py))));
  });
  expect(wyrmReach).toBeLessThan(20);

  /* The second fall: accepting death is asked once more, and going back from it keeps the choice open. */
  await fallToWyrm(page, '.prompt-card.between');
  await expect(between).toContainText('Once before you stood here.');
  await between.locator('.between-choice.danger').click();
  await expect(page.locator('.prompt-card')).toContainText('Accept death?');
  await page.locator('.prompt-card .card-button', { hasText: 'Go back' }).click();
  await between.locator('.between-choice', { hasText: 'Return to safety' }).click();
  await waitAtCommand(page);
  expect(await hero()).toMatchObject({ deaths: 2, dead: 0, depth: 0, town: 1 });
  /* The return is saved at once, with the deaths and the town the hero woke in. */
  await expect
    .poll(() => page.evaluate(() => new TextDecoder().decode(window.__tome!.engine.fs!.readFile('/home/web_user/.tome/2.4/save/Doomed.adventure')).trim()))
    .toBe('1 2 1');

  /* The character sheet and Settings count the deaths. */
  await page.locator('#hud .hud-player .name').click();
  await expect(page.locator('.sheet .stat', { hasText: 'Deaths' })).toContainText('2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Settings' }).click();
  await expect(page.locator('.adventure-rules .run-deaths')).toHaveText('Returned from death twice.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* There is no last life: the third fall asks again, and only accepting death ends the adventure. */
  await fallToWyrm(page, '.prompt-card.between');
  await expect(between).toContainText('Twice before you stood here.');
  /* The wyrm's chaos can leave the hero seeing it as something else: tome2 records the killer as seen. */
  const killer = await page.evaluate(() => window.__tome!.engine.gameState()?.player?.diedFrom ?? '');
  expect(killer).not.toBe('');
  await expect(between).toContainText(killer);
  await between.locator('.between-choice.danger').click();
  await page.locator('.prompt-card .card-button.danger', { hasText: 'Accept death' }).click();
  /* tome2 asked to dump the screen as the hero fell, before the Halls, so the end follows at once (after wizard mode's Die?). */
  const finish = page.locator('#toolbar [data-action="finish"]');
  await untilVisible(page, finish);
  expect(await hero()).toMatchObject({ deaths: 2, dead: 1 });
  await expect(page.locator('.termview')).toContainText('Your tale');
  await expect(page.locator('.termview .stat', { hasText: 'Deaths' })).toContainText('2');
  await page.locator('#toolbar [data-action="fallen"]').click();
  await expect(page.locator('.sheet-fallen .fallen-cause')).toContainText(killer);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();
  /* tome2 keeps no score for a hero in wizard mode, so the title follows at once. */
  await finish.click();
  await waitForEngine(page);
  await expect(page.locator('#title-screen .title-choice').first()).not.toContainText('Continue');
});

test('a hero whose adventure ended can be looked back on and begun anew as a new run, and a new hero can take their name', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Anew');
  const stats = await page.evaluate(() => window.__tome!.engine.character()!.stats.map((s) => s.use));
  /* Three deaths returned from (as kept beside the savefile, which wizard mode would leave unscored) count in the score. */
  await saveAndQuit(page);
  await waitForEngine(page);
  await page.evaluate(() => window.__tome!.engine.fs!.writeFile('/home/web_user/.tome/2.4/save/Anew.adventure', new TextEncoder().encode('1 3 0\n')));
  await continueAs(page, 'Anew');
  expect((await page.evaluate(() => window.__tome!.engine.gameState()?.player))?.deaths).toBe(3);

  await abandonFromKeyboard(page);
  const finish = page.locator('#toolbar [data-action="finish"]');
  await untilVisible(page, finish, { tries: 40, pause: 500 });
  await finish.click();
  await expect(page.locator('.termview .fame-row')).toHaveCount(1);
  await expect(page.locator('.termview .fame-row').first()).toHaveClass(/current/);
  await expect(page.locator('.termview .fame-row').first()).toContainText('Three deaths');
  const [score] = await page.evaluate(() => window.__tome!.engine.scores());
  expect(score).toMatchObject({ deaths: 3, adventure: 1 });
  await page.locator('.termview .fame-row').first().click();
  await expect(page.locator('.sheet-fame-hero .sheet-title')).toHaveText('Anew');
  await expect(page.locator('.sheet-fame-hero .hero-facts')).toContainText('Abandoned in Bree');
  await expect(page.locator('.sheet-fame-hero .hero-facts')).toContainText('Deaths3');
  await expect(page.locator('.sheet-fame-hero .sheet-action')).toHaveText(['Begin anew', 'Look back']);
  await page.locator('.sheet-fame-hero [data-action="look"]').click();
  await expect(page.locator('.sheet-fallen .fallen-cause')).toHaveText('Adventure abandoned');
  await page.keyboard.press('Escape');
  await page.locator('.sheet-fame-hero [data-action="anew"]').click();

  const name = page.locator('.ask-text input');
  await expect(name).toHaveValue('Anew II', { timeout: 60_000 });
  await page.locator('.sheet-action.primary').click();
  await expect(page.locator('#title-screen .title-intro')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(400);
  await page.locator('#title-screen').click({ position: { x: 20, y: 20 } });
  await expect.poll(() => inDungeon(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#title-screen')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#hud .hud-player .name')).toHaveText('Anew II');
  expect(await page.evaluate(() => window.__tome!.engine.character()!.stats.map((s) => s.use))).toEqual(stats);
  /* The new run keeps the mode, with no deaths. */
  expect(await page.evaluate(() => window.__tome!.engine.gameState()?.player)).toMatchObject({ adventure: 1, deaths: 0 });

  await saveAndQuit(page);
  await waitForEngine(page);
  await expect(page.locator('#title-screen .title-choice').first()).toContainText('Continue as Anew II');
  await page.locator('#title-screen [data-link="fame"]').click();
  await page.locator('.sheet .fame-row', { hasText: 'Anew' }).click();
  await expect(page.locator('.sheet-fame-hero [data-action="anew"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* The fallen hero's name is free for a new character. */
  await beginNewCharacter(page, 'Anew');
  await page.waitForTimeout(400);
  await page.locator('#title-screen').click({ position: { x: 20, y: 20 } });
  await expect(page.locator('.director.birth')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.director .birth-summary')).toContainText('Anew');
});

test('the name prompt sits at the top of the screen, clear of the keyboard', { tag: '@layout' }, async ({ page }) => {
  await page.goto('./');
  await waitForEngine(page);
  await page.locator('#title-screen .title-choice', { hasText: /Enter Middle-earth|New character/i }).click();
  const input = page.locator('.ask-text input');
  await expect(input).toBeFocused();
  const box = await page.locator('.sheet.sheet-ask').boundingBox();
  const height = page.viewportSize()!.height;
  expect(box!.y + box!.height).toBeLessThan(height * 0.4);
});

test('saved heroes: Continue plays the last, the Game Roster lists them all, a hero sent to another device arrives there and, played on both, comes back as a journey to choose, an abandoned hero stays in the Hall of Fame until removed, Delete removes only that hero', async ({ page, browser, settings }) => {
  test.setTimeout(420_000);
  const quit = async () => {
    await saveAndQuit(page);
    await waitForEngine(page);
  };
  const savedFiles = () =>
    page.evaluate(() => {
      const engine = window.__tome!.engine;
      const out: string[] = [];
      const walk = (dir: string) => {
        for (const n of engine.fs!.readdir(dir)) {
          if (n === '.' || n === '..') continue;
          const path = `${dir}/${n}`;
          if (engine.fs!.isDir(engine.fs!.stat(path).mode)) walk(path);
          else out.push(n);
        }
      };
      walk(engine.savePath!);
      return out;
    });

  await page.goto('./');
  await waitForEngine(page);
  await createCharacter(page, 'Elder');
  await quit();
  await createCharacter(page, 'Young Sib');
  await quit();
  expect(await savedFiles()).toEqual(expect.arrayContaining(['Elder', 'Young_Sib', 'Young_Sib.nte']));

  const choices = page.locator('#title-screen .title-choice');
  await expect(choices.first()).toContainText('Continue as Young Sib');
  await expect(choices.first().locator('.title-choice-detail')).toContainText(/^Level 1 /);
  await choices.filter({ hasText: 'Game Roster' }).click();
  await expect(page.locator('.adventurer-row')).toHaveText([/Young Sib/, /Elder/]);
  await page.locator('.adventurer-row', { hasText: 'Elder' }).click();
  await expect(page.locator('.sheet-adventurer .sheet-title')).toHaveText('Elder');
  await expect(page.locator('.sheet-adventurer .sheet-action')).toHaveText(['Play', 'Share', 'Delete']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await choices.first().click();
  await expect.poll(() => inDungeon(page), { timeout: 30_000 }).toBe(true);
  await waitAtCommand(page);
  await page.locator('#toolbar [data-action="menu"]').click();
  await expect(page.locator('.sheet .row-button', { hasText: 'Saved games' })).toHaveCount(0);
  await page.locator('.sheet .row-button', { hasText: 'Abandon adventure' }).click();
  await page.locator('.sheet-action.danger', { hasText: 'Abandon' }).click();
  await expect(page.locator('#title-screen')).toBeVisible({ timeout: 60_000 });
  await waitForEngine(page);
  await expect(choices.first()).toContainText('Continue as Elder');
  await expect(choices.filter({ hasText: 'Game Roster' })).toContainText('1 saved hero');
  let files = await savedFiles();
  expect(files).toEqual(expect.arrayContaining(['Elder', 'Young_Sib']));

  /* Elder is sent to another device (a download here; the share sheet on a phone) and arrives there. */
  const send = async (on: Page) => {
    const sent = on.waitForEvent('download');
    await on.locator('#title-screen .title-choice', { hasText: 'Game Roster' }).click();
    await on.locator('.adventurer-row', { hasText: 'Elder' }).click();
    await on.locator('.sheet-adventurer [data-action="share"]').click();
    const download = await sent;
    expect(download.suggestedFilename()).toBe('Elder.tome2hero.json');
    const path = test.info().outputPath(`Elder-${Date.now()}.tome2hero.json`);
    await download.saveAs(path);
    await on.keyboard.press('Escape');
    await on.keyboard.press('Escape');
    return path;
  };
  const receive = async (on: Page, path: string) => {
    const chooser = on.waitForEvent('filechooser');
    await on.locator('#title-screen [data-link="backup"]').click();
    await on.locator('.sheet .row-button', { hasText: 'Receive a hero' }).click();
    await (await chooser).setFiles(path);
  };
  const elder = await send(page);
  const other = await browser.newContext({ ...test.info().project.use });
  await other.addInitScript((stored) => localStorage.setItem('tome2mobile.settings', JSON.stringify(stored)), settings);
  const second = await other.newPage();
  await second.goto('./');
  await waitForEngine(second);
  await receive(second, elder);
  await expect(second.locator('#toast')).toHaveText(/^Elder has arrived from your /, { timeout: 60_000 });
  await expect(second.locator('#title-screen .title-choice').first()).toContainText('Continue as Elder');

  /* Played there and here too, then sent back: the player chooses which journey goes on. */
  await continueAs(second, 'Elder');
  await saveAndQuit(second);
  await waitForEngine(second);
  const played = await send(second);
  await other.close();
  await continueAs(page, 'Elder');
  await quit();
  await receive(page, played);
  await expect(page.locator('.sheet-journey .sheet-title')).toHaveText('Which journey continues?');
  await expect(page.locator('.sheet-journey .journey-side h3')).toHaveText([/^This /, /^Your /]);
  await page.locator('.sheet-journey [data-action="keep-remote"]').click();
  await expect(page.locator('#toast')).toHaveText(/^Elder has arrived from your /, { timeout: 60_000 });
  await expect(choices.first()).toContainText('Continue as Elder');
  await receive(page, played);
  await expect(page.locator('#toast')).toHaveText('Elder is already here, as sent');
  await page.keyboard.press('Escape');

  await page.locator('#title-screen [data-link="fame"]').click();
  await expect(page.locator('.sheet .fame-row')).toHaveCount(1);
  await page.locator('.sheet .fame-row').first().click();
  await expect(page.locator('.sheet-fame-hero .sheet-title')).toHaveText('Young Sib');
  await expect(page.locator('.sheet-fame-hero .hero-facts')).toContainText('Abandoned in Bree');
  await expect(page.locator('.sheet-fame-hero .sheet-action')).toHaveText(['Begin anew', 'Look back', 'Remove']);
  await page.locator('.sheet-fame-hero [data-action="remove"]').click();
  await page.locator('.sheet', { hasText: 'Remove Young Sib?' }).locator('.sheet-action.danger').click();
  await expect(page.locator('#toast')).toHaveText('Young Sib was removed from the Hall of Fame.', { timeout: 15_000 });
  await expect(page.locator('.sheet .fame-row')).toHaveCount(0);
  files = await savedFiles();
  expect(files.filter((f) => f.startsWith('Young_Sib'))).toEqual([]);
  await page.keyboard.press('Escape');

  await choices.filter({ hasText: 'Game Roster' }).click();
  await expect(page.locator('.adventurer-row')).toHaveCount(1);
  await page.locator('.adventurer-row', { hasText: 'Elder' }).click();
  await page.locator('.sheet-adventurer [data-action="delete"]').click();
  await page.locator('.sheet', { hasText: 'Delete Elder?' }).locator('.sheet-action.danger').click();
  await expect(page.locator('#toast')).toHaveText("Elder's adventure was deleted.", { timeout: 15_000 });
  await expect(choices.first()).toContainText(/Enter Middle-earth/i);
  files = await savedFiles();
  expect(files.filter((f) => f.startsWith('Elder'))).toEqual([]);
  await page.reload();
  await waitForEngine(page);
  await expect(choices.first()).toContainText(/Enter Middle-earth/i);
});

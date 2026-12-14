import type { Page } from '@playwright/test';
import { createCharacter, equipSuggested, expect, findFeature, jumpToLevel, sendText, summonBeside, test, waitAtCommand, waitForEngine, waitForScreen, wizardCommand, wizardGive } from './helpers.ts';

/* k_info's Ring of Levitation, r_info's Wild cat (one comes alone) and Crow (it flies), f_info's dark pit and shallow lava. */
const RING_OF_LEVITATION = 142;
const WILD_CAT = 62;
const CROW = 61;
const DARK_PIT = 87;
const SHALLOW_LAVA = 86;

/** The door of a town building, by the glyph and colour tome2 draws it with (st_info.txt). */
async function door(page: Page, glyph: string, colour: number): Promise<{ x: number; y: number }> {
  const cell = await findFeature(page, /^Building$/, { glyph, colour });
  expect(cell, `no building drawn as ${glyph} in colour ${colour}`).not.toBeNull();
  return cell!;
}

/** A building's Exit: beside the tabs of a shop, the panel's action elsewhere. */
const EXIT = '.termview :is([data-tab="exit"], [data-action="exit"])';

/** Walks to a building's door (again whenever townsfolk stop the walk) until its panel shows; the building's name. */
async function walkIn(page: Page, cell: { x: number; y: number }): Promise<string | null> {
  for (let i = 0; i < 120; i++) {
    if (await page.locator(EXIT).isVisible()) break;
    const idle = await page.evaluate(() => !window.__tome!.travelling() && window.__tome!.mode() === 'map' && !!window.__tome!.engine.snapshot()?.atCommand);
    if (idle && i % 8 === 0) await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), cell);
    await page.waitForTimeout(250);
  }
  return page.evaluate(() => window.__tome!.engine.store()?.name ?? null);
}

async function leave(page: Page): Promise<void> {
  await page.locator(EXIT).click();
  await expect(page.locator(EXIT)).toBeHidden();
  await waitAtCommand(page);
}

/** Makes a building of the town the hero's home (tome2's wizard sets the door the hero stands on as the home, as a quest's reward builds one), and goes in. */
async function makeHome(page: Page, cell: { x: number; y: number }): Promise<void> {
  await walkIn(page, cell);
  await leave(page);
  await wizardCommand(page, 'S', 7);
  await enterHome(page);
}

async function enterHome(page: Page): Promise<void> {
  await expect(page.locator('#toolbar [data-action="shop"]')).toContainText('Enter home');
  await page.locator('#toolbar [data-action="shop"]').click();
  await expect(page.locator('.termview .sheet-title')).toHaveText('Your home');
}

/** Settings → Home storage. */
async function homeStorage(page: Page, choice: 'Linked' | 'Separate'): Promise<void> {
  await page.locator('#toolbar [data-action="menu"]').click();
  await page.locator('.sheet .row-button', { hasText: 'Settings' }).click();
  await page.locator('.sheet-settings .segment', { hasText: choice }).click();
  await page.locator('.sheet-settings .sheet-close').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
}

test('shops show their whole stock natively, buy and sell from item cards, the door offers going back in, a service\'s answer is shown, and linked homes hand out what each holds', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Shopper');

  /* Townsfolk sent away, so nothing stops the walks. */
  await wizardCommand(page, 'z');
  /* Belegennon, for its long name. */
  await wizardGive(page, 'C', 22);

  /* A museum that tome2 words differently from a shop is shown the same way, not as tome2's raw screen. */
  expect(await walkIn(page, await door(page, '+', 5))).toBe('The Mathom-house');
  await expect(page.locator('.termview [data-tab="shelf"]')).toHaveText('Collection');
  await expect(page.locator('.termview .empty')).toContainText('display cases stand empty');
  await leave(page);

  expect(await walkIn(page, await door(page, '1', 15))).toBe('General Store');
  const stock = await page.evaluate(() => window.__tome!.engine.store()!.stock.length);
  await expect(page.locator('.termview .shop-row')).toHaveCount(stock);
  await expect(page.locator('.termview [data-action="nextpage"]')).toHaveCount(0);

  /* The stock is the run's: buy two of the cheapest thing there are two or more of. */
  const ware = await page.evaluate(() => {
    const tome = window.__tome!;
    const gold = tome.engine.gameState()!.player!.au;
    const stock = tome.engine.store()!.stock.filter((s) => s.number >= 2 && s.price * 2 <= gold).sort((a, b) => a.price - b.price);
    return stock[0] ? { name: stock[0].name, kind: stock[0].name.replace(/^\d+ /, '') } : null;
  });
  expect(ware, 'nothing in stock two can be bought of').not.toBeNull();
  const held = () =>
    page.evaluate((kind) => window.__tome!.engine.store()!.stock.find((s) => s.name.replace(/^\d+ /, '') === kind)?.number ?? 0, ware!.kind);
  const before = await held();
  const gold = await page.evaluate(() => window.__tome!.engine.store()!.gold);
  /* The list stays where it was after a trade, the highlight on the same item. */
  const list = page.locator('.termview .tv-body');
  await list.evaluate((body) => (body.scrollTop = body.scrollHeight));
  await page.locator('.termview .shop-row', { hasText: ware!.name }).scrollIntoViewIfNeeded();
  const scrolled = await list.evaluate((body) => body.scrollTop);
  await page.locator('.termview .shop-row', { hasText: ware!.name }).click();
  await expect(page.locator('.sheet-item [data-action="take"]')).toHaveText(/^Buy 1 for \d+ gold$/);
  await page.locator('.sheet-item .stepper-button', { hasText: '+' }).click();
  await expect(page.locator('.sheet-item [data-action="take"]')).toHaveText(/^Buy 2 for \d+ gold$/);
  await page.locator('.sheet-item [data-action="take"]').click();
  await expect.poll(held).toBe(before - 2);
  await expect(page.locator('#toast')).toContainText('Bought 2 ×');
  expect(await list.evaluate((body) => body.scrollTop)).toBe(scrolled);
  if (before - 2 >= 2) await expect(page.locator('.termview .shop-row.is-active')).toContainText(ware!.kind);
  expect(await page.evaluate(() => window.__tome!.engine.store()!.gold)).toBeLessThan(gold);

  /* Every hero sets out with rations, which a general store buys. */
  const rations = () => page.evaluate(() => window.__tome!.engine.inventory()!.pack.find((i) => /Rations? of Food/.test(i.name))?.number ?? 0);
  const carried = await rations();
  expect(carried).toBeGreaterThan(0);
  await page.locator('.termview [data-tab="offer"]').click();
  await expect(page.locator('.termview .shop-note')).toContainText('buys food');
  await page.locator('.termview .shop-row', { hasText: /Rations? of Food/ }).click();
  await page.locator('.sheet-item [data-action="offer"]').click();
  await expect.poll(rations).toBe(carried - 1);
  await expect(page.locator('#toast')).toContainText(/Sold .*Rations? of Food/);

  await leave(page);
  const shopDoor = page.locator('#toolbar [data-action="shop"]');
  await expect(shopDoor).toContainText('Enter shop');
  await shopDoor.click();
  await expect(page.locator(EXIT)).toBeVisible();
  await page.keyboard.press('Escape');
  await waitAtCommand(page);

  /* tome2 draws a service's answer over the building's screen and pages long ones: it is shown in a card. */
  expect(await walkIn(page, await door(page, '+', 3))).toBe("Mayor's Office");
  /* Exit, its only action, is the default one. */
  await expect(page.locator('.termview [data-action="exit"]')).toHaveClass(/primary/);
  const quest = page.locator('.termview .row-button', { hasText: 'Get a quest' });
  await quest.click();
  await expect(page.locator('.sheet-service')).toContainText('Thieves!');
  await page.locator('.sheet-service .sheet-action.primary').click();
  for (let i = 0; i < 2; i++) {
    /* The same answer again is shown again. */
    await quest.click();
    await expect(page.locator('.sheet-service')).toContainText('You have not completed your current quest yet!');
    await expect(page.locator('.sheet-service')).not.toContainText('CTRL');
    await page.locator('.sheet-service .sheet-action.primary').click();
  }
  await page.locator('.termview .row-button', { hasText: 'Race legends' }).click();
  await expect(page.locator('.sheet-service')).toContainText('You) Shopper the Human');
  await page.locator('.sheet-service .sheet-action.primary').click();
  await leave(page);

  /* tome2 asks "Sell …? [y/n/RET/ESC]" without shortening the name, so with a long one the [y/n] runs off the screen: still answered. */
  expect(await walkIn(page, await door(page, '2', 2))).toBe('Armoury');
  await page.locator('.termview [data-tab="offer"]').click();
  await page.locator('.termview .shop-row', { hasText: 'Belegennon' }).click();
  await page.locator('.sheet-item [data-action="offer"]').click();
  await expect(page.locator('#toast')).toContainText(/Sold .*Belegennon/);
  await leave(page);

  /* At charisma 3 a black marketeer's offer goes below nothing, which tome2 would take from the hero's gold: not offered. */
  await wizardCommand(page, 'e\r\r\r\r\r3\r\x1b');
  expect(await walkIn(page, await door(page, '7', 8))).toBe('Black Market');
  await page.locator('.termview [data-tab="offer"]').click();
  const refused = await page.evaluate(() => {
    const tome = window.__tome!;
    const offers = tome.engine.store()!.sell;
    const inventory = tome.engine.inventory()!;
    const i = offers.find((o) => o.why === 'nothing')?.i;
    return [...inventory.pack, ...inventory.equip].find((item) => item.i === i)?.name ?? null;
  });
  expect(refused, 'nothing carried that the black market would charge for').not.toBeNull();
  const row = page.locator('.termview .shop-row', { hasText: refused! }).first();
  await expect(row).toContainText('Offers nothing');
  await expect(page.locator('.termview .shop-row', { hasText: /-\d+ gold/ })).toHaveCount(0);
  await row.click();
  await expect(page.locator('.sheet-item')).toContainText(/offers nothing for it\./);
  const sell = page.locator('.sheet-item [data-action="offer"]');
  await expect(sell).toHaveClass(/unavailable/);
  await sell.click();
  await expect(page.locator('#toast')).toContainText('offers nothing for it');
  await page.keyboard.press('Escape');
  await leave(page);

  /* Homes are linked: each shows all of them as one, so what is stored in Bree's is on Gondolin's shelf, stacked with the same there, and taken from both. */
  await makeHome(page, await door(page, '1', 15));
  const home = () => page.evaluate(() => window.__tome!.engine.store()!);
  const pack = () => page.evaluate(() => window.__tome!.engine.inventory()!.pack.map((i) => ({ name: i.name, number: i.number })));
  const store = async (name: string) => {
    await page.locator('.termview [data-tab="offer"]').click();
    await page.locator('.termview .shop-row', { hasText: name }).first().click();
    await page.locator('.sheet-item [data-action="offer"]').click();
    await expect(page.locator('#toast')).toContainText('Stored');
    await page.locator('.termview [data-tab="shelf"]').click();
  };
  await expect(page.locator('.termview .empty')).toContainText('Your home stands bare');
  const onHand = await pack();
  const several = onHand.find((i) => i.number >= 3);
  const other = onHand.find((i) => i !== several);
  expect(several && other, 'a stack of three and something else to store').toBeTruthy();
  await store(several!.name);
  await store(other!.name);
  const stored = (await home()).stock;
  expect(stored).toHaveLength(2);
  await leave(page);

  await wizardCommand(page, 'T', 2);
  await wizardCommand(page, 'z');
  await makeHome(page, await door(page, '1', 15));
  await expect(page.locator('.termview .shop-row')).toHaveCount(2);
  await store(several!.name.replace(/^\d+ /, ''));
  const shelf = await home();
  expect(shelf.linked).toBe(1);
  expect(shelf.stock).toHaveLength(2);
  const both = shelf.stock.find((i) => i.number === 2)!;
  expect(both, 'the same stored in both homes stacks as one').toBeTruthy();
  await expect(page.locator('.termview .sheet-section')).toHaveCount(0);
  await page.locator('.termview .shop-row', { hasText: both.name }).click();
  await expect(page.locator('.sheet-item .sheet-subtitle')).toContainText('In your home · 2 here');
  await expect(page.locator('.sheet-item .item-detail')).not.toBeEmpty();
  const packCount = async () => (await pack()).reduce((n, i) => n + i.number, 0);
  const had = await packCount();
  await page.locator('.sheet-item .stepper-button', { hasText: '+' }).click();
  await page.locator('.sheet-item [data-action="take"]').click();
  await expect(page.locator('#toast')).toContainText('Took 2 ×');
  await expect(page.locator('.sheet-item')).toBeHidden();
  expect(await packCount()).toBe(had + 2);
  expect(await page.evaluate(() => window.__tome!.engine.gameState(1)!.messages!.at(-1)?.text)).toMatch(/^You have .* \([a-w]\)\.$/);
  await expect(page.locator('.termview .shop-row')).toHaveCount(1);
  await leave(page);

  /* Separate, each home shows only its own (Gondolin's gave its one first); linked again, Bree's is back as it was. */
  await homeStorage(page, 'Separate');
  await enterHome(page);
  expect((await home()).linked).toBe(0);
  await expect(page.locator('.termview .empty')).toContainText('Your home stands bare');
  await leave(page);
  await homeStorage(page, 'Linked');
  await enterHome(page);
  expect((await home()).stock).toHaveLength(1);
  await leave(page);
});

test('travel walks through a companion, pushing past it; someone neutral is talked to; companions take orders and a foe is targeted', async ({ page }) => {
  test.setTimeout(200_000);
  await page.goto('./?wizard');
  await waitForEngine(page);
  await createCharacter(page, 'Packleader');
  await jumpToLevel(page, 1);
  /* Lit, so the way is known; travel pushes past a companion that can take the hero's place. */
  await wizardCommand(page, 'w');
  let pushed = false;
  for (let attempt = 0; attempt < 8 && !pushed; attempt++) {
    await summonBeside(page, 35, true);
    /* Two steps away past a companion, where no other way is as short (beside it on a diagonal, or walled on both sides). */
    const goal = await page.evaluate(() => {
      const tome = window.__tome!;
      const snap = tome.engine.snapshot()!;
      const features = tome.engine.features();
      const monsters = tome.engine.gameState()!.monsters!;
      const open = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < snap.width && y < snap.height && !((features[snap.feat[y * snap.width + x]]?.flags ?? 1) & 1) && !monsters.some((m) => m.x === x && m.y === y);
      for (const pet of monsters.filter((m) => m.swap === 2)) {
        const dx = pet.x - snap.px;
        const dy = pet.y - snap.py;
        const x = pet.x + dx;
        const y = pet.y + dy;
        const sides = dx && dy ? [] : dx ? [[pet.x, pet.y - 1], [pet.x, pet.y + 1]] : [[pet.x - 1, pet.y], [pet.x + 1, pet.y]];
        if (open(x, y) && !sides.some(([sx, sy]) => open(sx, sy))) return { x, y };
      }
      return null;
    });
    if (!goal) {
      await wizardCommand(page, 'p');
      continue;
    }
    await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), goal);
    await page.waitForTimeout(1500);
    await waitAtCommand(page);
    pushed = await page.evaluate(() => window.__tome!.engine.gameState(10)!.messages!.some((m) => /You push past/.test(m.text)));
  }
  expect(pushed).toBe(true);

  /* Levitating over a pit: a companion that flies takes the hero's place, one that cannot steps aside, and travel crosses the chasm. */
  await wizardCommand(page, 'z');
  await wizardGive(page, '-', RING_OF_LEVITATION);
  const ring = await page.evaluate(() => window.__tome!.engine.inventory()!.pack.find((i) => /Levitation/.test(i.name))!.i);
  await sendText(page, `\\w${String.fromCharCode(97 + ring)}`);
  await expect.poll(() => page.evaluate(() => window.__tome!.engine.gameState()!.player!.passes)).toContain(DARK_PIT);
  await waitAtCommand(page);
  const here = () => page.evaluate(() => ({ x: window.__tome!.engine.snapshot()!.px, y: window.__tome!.engine.snapshot()!.py }));
  /* Somewhere with open ground round the hero, for tome2 to summon companions onto beside the chasm. */
  const room = () =>
    page.evaluate(() => {
      const tome = window.__tome!;
      const snap = tome.engine.snapshot()!;
      const features = tome.engine.features();
      const monsters = tome.engine.gameState()!.monsters!;
      let open = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = snap.px + dx;
          const y = snap.py + dy;
          const f = features[snap.feat[y * snap.width + x]];
          if ((dx || dy) && f && !(f.flags & 1) && !monsters.some((m) => m.x === x && m.y === y)) open++;
        }
      return open;
    });
  for (let attempt = 0; attempt < 12 && (await room()) < 6; attempt++) await wizardCommand(page, 'p');
  const chasm: { x: number; y: number }[] = [];
  for (let k = 0; k < 3; k++) {
    await wizardCommand(page, 'F', DARK_PIT);
    chasm.push(await here());
    const step = await page.evaluate(() => {
      const tome = window.__tome!;
      const snap = tome.engine.snapshot()!;
      const features = tome.engine.features();
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const f = features[snap.feat[(snap.py + dy) * snap.width + snap.px + dx]];
        if (f && !(f.flags & 1) && !/stair|shaft/.test(f.name)) return String([7, 8, 9, 4, 5, 6, 1, 2, 3][(dy + 1) * 3 + dx + 1]);
      }
      return null;
    });
    if (!step) break;
    await sendText(page, `\\;${step}`);
    await waitAtCommand(page);
  }
  /* tome2 summons only onto open ground beside the hero, trying ten random places: over a chasm, summon until one comes. */
  const companion = async (name: string) => {
    const found = () => page.evaluate((name) => window.__tome!.engine.gameState()!.monsters!.find((m) => m.name === name && m.status > 0), name);
    for (let attempt = 0; attempt < 8 && !(await found()); attempt++) await summonBeside(page, name === 'Crow' ? CROW : WILD_CAT, true);
    const creature = await found();
    expect(creature, `no ${name} could be summoned`).toBeTruthy();
    return creature!;
  };
  const lastWords = () => page.evaluate(() => window.__tome!.engine.gameState(3)!.messages!.map((m) => m.text).join(' '));
  await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), chasm[0]);
  await expect.poll(here).toEqual(chasm[0]);
  await waitAtCommand(page);
  const ground = (m: { x: number; y: number }) =>
    page.evaluate(({ x, y }) => window.__tome!.engine.snapshot()!.feat[y * window.__tome!.engine.snapshot()!.width + x], m);
  /* A companion makes way for the hero stepping into it: to the hero's place where it can stand there, else to one beside it. */
  const pushPast = async (name: string, from: { x: number; y: number }) => {
    const creature = await companion(name);
    expect(creature.swap).toBe(2);
    await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), creature);
    await expect.poll(here).toEqual({ x: creature.x, y: creature.y });
    expect(await lastWords()).toMatch(new RegExp(`You push past your ${name}`));
    await waitAtCommand(page);
    const after = (await page.evaluate((name) => window.__tome!.engine.gameState()!.monsters!.find((m) => m.name === name), name))!;
    await wizardCommand(page, 'z');
    return { took: after.x === from.x && after.y === from.y, ground: await ground(after) };
  };
  const crow = await pushPast('Crow', chasm[0]);
  expect(crow).toEqual({ took: true, ground: DARK_PIT });
  await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), chasm[0]);
  await expect.poll(here).toEqual(chasm[0]);
  await waitAtCommand(page);
  const cat = await pushPast('Wild cat', chasm[0]);
  expect(cat.took).toBe(false);
  expect(cat.ground).not.toBe(DARK_PIT);
  /* Nor is one that cannot stand in lava pushed into it. */
  await wizardCommand(page, 'F', SHALLOW_LAVA);
  const stoic = await pushPast('Wild cat', await here());
  expect(stoic.took).toBe(false);
  expect(stoic.ground).not.toBe(SHALLOW_LAVA);

  /* Someone neutral beside the hero is talked to: from the changing button, a tap on them, or their card, which also offers Give. */
  await equipSuggested(page);
  /* Talk leads the toolbar only where nothing underfoot (stairs, an item, a fountain) comes first: blink until it does. */
  const first = async () => (await page.evaluate(() => window.__tome!.actions()))[0] ?? '';
  for (let attempt = 0; attempt < 6; attempt++) {
    await wizardCommand(page, 'z');
    await summonBeside(page, 1041);
    if ((await first()) === 'talk') break;
    await wizardCommand(page, 'p');
  }
  const melinda = () => page.evaluate(() => window.__tome!.engine.gameState()!.monsters!.find((m) => /Melinda/.test(m.name))!);
  const heard = () => page.evaluate(() => window.__tome!.engine.gameState(20)!.messages!.filter((m) => /poor Merton/.test(m.text)).length);
  const reply = page.locator('.sheet', { hasText: 'poor Merton' });
  await page.locator('#toolbar [data-action="talk"]').click();
  await expect.poll(heard).toBe(1);
  await expect(reply.locator('.sheet-title')).toHaveText('Melinda Proudfoot');
  await page.keyboard.press('Escape');
  await waitAtCommand(page);
  const { x, y } = await melinda();
  await page.evaluate(({ x, y }) => window.__tome!.tapCell(x, y), { x, y });
  await expect.poll(heard).toBe(2);
  expect((await melinda()).hp).toBe((await melinda()).maxhp);
  await expect(reply).toBeVisible();
  await page.keyboard.press('Escape');
  await waitAtCommand(page);

  await page.locator('#toolbar [data-action="commands"]').click();
  await expect(page.locator('.sheet .command', { hasText: 'Talk' })).not.toHaveClass(/unavailable/);
  await page.keyboard.press('Escape');
  await page.locator('[data-hud="monster"].neutral').click();
  await expect(page.locator('.sheet-monster [data-action="talk"]')).toBeVisible();
  await page.locator('.sheet-monster [data-action="give"]').click();
  await waitForScreen(page, /What item do you want to offer/);
  await page.keyboard.press('Escape');
  await waitAtCommand(page);

  /*
   * Companions: tome2's pet command typed opens them; orders change at once, and each creature's card dismisses it.
   * One is dismissed and another sent at a foe, so two are needed: tome2 summons only onto open ground beside the hero.
   */
  const companions = () => page.evaluate(() => window.__tome!.engine.companions()!);
  for (let attempt = 0; attempt < 6 && (await companions()).list.length < 2; attempt++) {
    if (attempt) await wizardCommand(page, 'p');
    await summonBeside(page, 35, true);
  }
  const before = await companions();
  expect(before.list.length, 'two companions could not be summoned').toBeGreaterThan(1);
  await sendText(page, 'P');
  await expect(page.locator('.sheet .sheet-title')).toHaveText('Companions');
  await expect(page.locator('.sheet-companions .race-row')).toHaveCount(before.list.length);
  await page.locator('.sheet-companions .segment', { hasText: 'Stay close' }).click();
  await page.locator('.sheet-companions .run-option', { hasText: 'Open doors' }).click();
  await expect.poll(async () => [(await companions()).follow, (await companions()).doors]).toEqual([1, before.doors ? 0 : 1]);
  await expect(page.locator('.sheet-companions .run-option', { hasText: 'Open doors' })).toHaveAttribute('aria-checked', String(!before.doors));
  await page.locator('.sheet-companions .race-row').first().click();
  await page.locator('.sheet-monster [data-action="dismiss"]').click();
  await page.locator('.sheet-action.danger:not([data-action])', { hasText: 'Dismiss' }).click();
  await expect(page.locator('.sheet-monster')).toBeHidden();
  await expect(page.locator('.sheet-companions .race-row')).toHaveCount(before.list.length - 1);
  expect((await companions()).list.length).toBe(before.list.length - 1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sheet-layer')).toBeHidden();

  /* A foe in view: More's Choose target lists it, and its card sends the companions at it. */
  /* tome2 summons only onto open ground beside the hero: blink until a foe can be aimed at. */
  const targetable = () => page.evaluate(() => window.__tome!.engine.gameState()!.monsters!.find((m) => m.status < 0 && m.target) ?? null);
  for (let attempt = 0; attempt < 6 && !(await targetable()); attempt++) {
    if (attempt) await wizardCommand(page, 'p');
    await summonBeside(page, 60);
  }
  const foe = (await targetable())!;
  expect(foe, 'no foe could be summoned in view').not.toBeNull();
  await page.locator('#toolbar [data-action="commands"]').click();
  await page.locator('.sheet .command', { hasText: 'Choose target' }).click();
  await expect(page.locator('.sheet-targets .sheet-title')).toHaveText('Choose target');
  await page.locator('.sheet-targets .race-row').first().click();
  await expect.poll(() => page.evaluate(() => window.__tome!.engine.gameState(5)!.messages!.some((m) => /Target Selected/.test(m.text)))).toBe(true);
  await waitAtCommand(page);
  await page.locator('[data-hud="monster"].foe').first().click();
  await expect(page.locator('.sheet-monster .sheet-title')).toHaveText(foe.name);
  await page.locator('.sheet-monster [data-action="seton"]').click();
  await expect(page.locator('.sheet-layer')).toBeHidden();
  expect((await companions()).list.filter((c) => c.status >= 3).every((c) => c.target === foe.name)).toBe(true);
});

import { MODE_TEXT, RUN_OPTION_TEXT } from '../flow/runoptions.ts';

/**
 * The game's help: our own topics, grouped for finding things quickly. Text
 * may use *bold* for names of buttons and things to look for.
 */

export type HelpBlock =
  | string
  | { heading: string }
  | { list: string[] }
  | { steps: string[] }
  | { terms: [string, string][] }
  | { tip: string };

/** Topics built from the game's own data rather than written here. */
type HelpSpecial = 'races' | 'gods' | 'manual';

export interface HelpTopic {
  id: string;
  title: string;
  icon: string;
  /** One line under the title in lists. */
  summary: string;
  /** Other words a player might search for. */
  keywords?: string;
  body: HelpBlock[];
  /** Related topics, by id. */
  see?: string[];
  special?: HelpSpecial;
}

interface HelpGroup {
  title: string;
  topics: HelpTopic[];
}

export const HELP: readonly HelpGroup[] = [
  {
    title: 'Start here',
    topics: [
      {
        id: 'welcome',
        title: 'Welcome to Middle-earth',
        icon: '☼',
        summary: 'What the game is, and what you are here to do.',
        keywords: 'goal quest aim win roguelike permadeath sauron morgoth ring',
        body: [
          'Tales of Middle-earth is a roguelike: every dungeon level is made when you first enter it, and no two adventures are alike. In Adventure mode a fallen hero may go back as often as you like, each death written in their tale and dimming their renown; choose *Roguelike* when you make them and their first death ends the tale. It is hard, and that is half the fun: each hero teaches you something for the next.',
          { heading: 'Your quest' },
          'A shadow lies over Mirkwood. Your first great task is to find the Necromancer in the tower of *Dol Guldur* and defeat him. That wakes a greater evil: *Sauron* must be found and beaten, and the *One Ring* cast into the fires of *Mount Doom*, where it was forged. Last of all, *Morgoth* waits in the depths of *Angband*.',
          'It is a long road. Along the way are towns to rest in, people who need help, dozens of dungeons and treasures with stories of their own.',
          { heading: 'How a game goes' },
          {
            list: [
              'Get ready in town: gear, food, light and healing.',
              'Go down into a dungeon: explore, fight and gather what you find.',
              'Come back up to sell, buy and recover.',
              'Grow with every level: spend skill points, learn abilities, find better gear, and go a little deeper each time.',
            ],
          },
        ],
        see: ['first-steps', 'controls', 'survival'],
      },
      {
        id: 'first-steps',
        title: 'Your first adventure',
        icon: '⚑',
        summary: 'A safe way through the first hour.',
        keywords: 'beginner new start begin tutorial guide newbie',
        body: [
          {
            steps: [
              '*Check your gear.* Open *Items* and tap what you started with to wield or wear it.',
              '*Shop in Bree.* Walk into a shop’s door to trade. The General Store has food, torches, a lantern and flasks of oil; the Alchemist has scrolls of *Phase Door* and *Word of Recall*; the Temple has healing potions.',
              '*Find a way down.* Look around Bree and the land beyond it: *Explore* walks it for you, but won’t lead you into a dungeon.',
              '*Discover the Barrow-downs.* Take the road west out of Bree, over the bridge, and where it turns north keep on west through the woods; the stairs down are a little way beyond. If you reach the grasslands you’ve gone too far.',
              '*Fight one at a time.* Stand in a corridor so only one creature can reach you, and press and hold anything new to see what it is first.',
              '*Rest after each fight.* *Rest* brings back health and mana, and stops if anything comes into view.',
              '*Go back up* when you are hurt, out of potions or your pack is full. Sell what you found, restock, and go a little deeper next time.',
            ],
          },
          { tip: 'Your first heroes will fall. That is part of the game: the Hall of Fame keeps their tales, and each one leaves you knowing the world a little better.' },
        ],
        see: ['shops', 'explore', 'fighting', 'new-hero'],
      },
      {
        id: 'controls',
        title: 'Playing by touch',
        icon: '☝',
        summary: 'Tap, hold, drag and pinch.',
        keywords: 'gesture tap touch move walk travel zoom pan look hold swipe close back dig tunnel wall',
        body: [
          {
            terms: [
              ['Tap a place', 'Walk there by the way you know. A tap on somewhere unseen takes one step towards it.'],
              ['Tap next to you', 'One step. A foe there is attacked; someone neutral, such as a worried hobbit in town, is talked to; a closed door is opened. With a shovel or pick in your tool slot, a wall, vein, rubble or tree there is marked; tap it again to dig into it until it gives way. Too hard for your digger, you are told so (*Tunnel*, under More, tries anyway).'],
              ['Tap yourself', 'Wait a turn, to let a creature come to you.'],
              ['Press and hold', 'Look at anything on the map: creatures, items, terrain.'],
              ['Drag', 'Look around without moving. Your next move brings the view back.'],
              ['Pinch', 'Zoom the map.'],
              ['Tap the messages', 'Read the whole message log.'],
              ['Tap your name', 'Your character: tap your name by your health, below the map (beside it with the phone on its side).'],
              ['Tap a creature or item below the map', 'What it is, and what you can do with it.'],
            ],
          },
          'Walking stops by itself when a creature comes into view, when you are hurt, or when your light goes out. A tap on the map while you walk stops you too.',
          { heading: 'Pop-ups' },
          {
            list: [
              'Close a pop-up with ✕, a tap outside it, or a swipe down on its heading. ‹ goes back to the one before.',
              'In a list, the highlighted row follows the arrow keys or your swipes; tap a row, or press Enter, to choose it.',
              'Questions (how many, which way, yes or no) appear as a card over the map.',
            ],
          },
        ],
        see: ['toolbar', 'keyboard'],
      },
      {
        id: 'toolbar',
        title: 'The toolbar',
        icon: '▭',
        summary: 'What each button does, and the one that changes.',
        keywords: 'button bar action descend ascend stairs attack talk pick up wield tunnel dig rubble explore way down way up again cast fire items rest more menu',
        body: [
          'The first button changes with where you are and what is around you. It is the first of these that applies:',
          {
            terms: [
              ['Walk here', 'On the world map: walk into the land beneath you.'],
              ['Descend, Ascend, Enter, Leave', 'You stand on stairs, a path or a gate: take it. On stairs, this button is always those stairs. *Shaft down* and *Shaft up* take a shaft, which can skip levels.'],
              ['Attack', 'A creature stands next to you: strike the weakest. Red brackets on the map show which.'],
              ['Talk', 'Someone neutral stands next to you: hear what they have to say.'],
              ['Pick up, Drink, Sacrifice', 'Something lies at your feet, or you stand at a fountain or an altar.'],
              ['Wield, Light', 'Your weapon hand is empty, or you have no light below ground. *Light* also relights a torch or lantern that has gone out.'],
              ['Tunnel', 'Rubble blocks the way next to you and you have a shovel or pick in your tool slot: dig through it. Beside more than one pile, choose which. To dig into a wall, vein or tree, tap it twice.'],
              ['Explore', 'Walk on to the next place you have not seen, in a town or a dungeon.'],
              ['Way down, Way up', 'This dungeon level is explored: go straight to its stairs.'],
            ],
          },
          { heading: 'Your own buttons' },
          'These keep their places, so your thumb learns them:',
          {
            terms: [
              ['Again', 'Named for what it repeats: your last spell, power, device or activation, or for heroes who do not cast, the last thing you aimed. It aims at the nearest foe.'],
              ['Cast or Powers', 'Your spells and powers.'],
              ['Fire', 'Shoot the nearest foe, while a bow, sling or crossbow is wielded.'],
              ['Items', 'Your pack, your equipment and what lies at your feet.'],
              ['Rest', 'Rest until you have recovered, or until something happens.'],
              ['More', 'Every other command, grouped by what you want to do: get around, fight and use magic or powers, use an item, deal with people and creatures, doors, and your journal. Commands that need something here (a fountain, an altar, someone beside you) brighten when it is.'],
              ['Menu', 'Your character, messages, knowledge, saving, settings and this help.'],
            ],
          },
          'A dimmed button cannot be used just now: tap it to hear why. It takes no time.',
          'While you explore, the toolbar is *Stop*, *Speed* and *Menu*.',
        ],
        see: ['explore', 'stairs', 'magic'],
      },
      {
        id: 'keyboard',
        title: 'Playing with a keyboard',
        icon: '⌨',
        summary: 'Arrow keys, the classic keys, and the on-screen keyboard.',
        keywords: 'keys hardware bluetooth arrow shift run keymap',
        body: [
          'With a keyboard, the arrow keys walk and Shift with an arrow runs. The classic ToME command keys all work; the ones with screens of their own here (*i*, *e*, *~*, *?*) open them.',
          'In lists, the arrow keys move the highlight, Enter chooses and Escape goes back.',
          'When the game wants typed keys, *Keys* (⌨) on the toolbar brings up the on-screen keyboard.',
        ],
        see: ['controls'],
      },
    ],
  },
  {
    title: 'Exploring',
    topics: [
      {
        id: 'explore',
        title: 'Explore and travel',
        icon: '⇢',
        summary: 'Let your hero walk, and stop when it matters.',
        keywords: 'auto explore automatic travel walk stop speed pace relaxed gold spotted companion pet push past swap fly flying levitation pit chasm trees lava hazard',
        body: [
          '*Explore* walks to the places you have not seen yet, filling in the map around where you started before heading further out. It picks up gold on the way, and tells you about any items it passes.',
          'It stops when a creature comes into sight, when you are hurt or robbed, when your light goes out or it is too dark to see, and when a creature blocks the only way. A creature already in view will not stop it again. Your companions do not block it: you push past them, swapping places, unless you are confused, stunned or seeing things. One that cannot stand where you are (over a pit, unless it flies) steps aside instead, and is in your way only with nowhere to go.',
          'Both go where you can: over pits while you levitate, through trees for a tree walker or a flyer. They keep to ordinary ground, and round lava, fire, ice and other ground that would hurt you, unless that saves a long way round; crossing it, they stop at the first hurt, so tap again to go on.',
          'Once a dungeon level is explored, Explore goes straight to the way on: down while you are heading down, up once you have turned back.',
          'On the land, Explore walks towns and quest places only: the wilds are yours to wander. It walks the world map from level 20, when you are ready for what roams there.',
          '*Speed* switches between a normal and a relaxed pace while you explore, without stopping. Settings → Exploring sets the pace for good.',
          { heading: 'Travel' },
          'Tap any place you have seen to walk there. If the way is not known all the way, you walk as close as the map allows.',
        ],
        see: ['stairs', 'toolbar', 'light'],
      },
      {
        id: 'stairs',
        title: 'Stairs and levels',
        icon: '⇵',
        summary: 'Going down, coming back, and levels that stay.',
        keywords: 'staircase descend ascend depth level recall kept persistent way down way up shaft',
        body: [
          'Stand on stairs and the toolbar shows what they do: *Descend* on a way down, *Ascend* on a way up. Each level down is more dangerous, and holds better treasure.',
          'Stairs lead one level on, and you arrive on stairs leading back. Levels stay as you left them (Settings → Dungeon levels), so the way back is the way you came: going back up, you arrive on the stairs you took down. Once a level is explored, step off the stairs and *Way down* or *Way up* takes you straight across it.',
          'A *shaft* can skip levels: one down drops one to three, one up climbs two to four. Its button reads *Shaft down* or *Shaft up*, and *Way down* and *Way up* never take one.',
          'Some levels are always made anew: quest levels and a few special places.',
          { heading: 'Word of Recall' },
          'A scroll of *Word of Recall* takes you from a dungeon up to the land, where you stood before going down (the town, if you came down by recall), and from the land back down to the deepest level you reached there. It takes a while to work, so read it before you need it. Climbing out by the stairs brings you up by the dungeon’s entrance.',
        ],
        see: ['explore', 'dungeons', 'land'],
      },
      {
        id: 'land',
        title: 'Towns, the land and the world map',
        icon: '⌂',
        summary: 'Towns, the wilds and long journeys.',
        keywords: 'town bree gondolin lothlorien minas anor khazad-dum wilderness world map journey travel',
        body: [
          'Every tale begins in *Bree*. Other towns lie far away: *Gondolin*, *Lothlórien*, *Minas Anor* and *Khazad-dûm*, each with shops of its own.',
          'Beyond a town, the land goes on area by area: walk off the edge of one into the next. Explore walks a town for you, but the wilds are yours to wander, and finding dungeon entrances and secret places is up to you.',
          '*World map* (in More) lifts you up to see the whole land, where each step covers a great distance and time flies. *Walk here* sets you down again. The wilds between the towns are perilous: Explore walks the world map only from level 20.',
          'Carry plenty of food and spare light before a long journey.',
        ],
        see: ['dungeons', 'stairs', 'shops'],
      },
      {
        id: 'dungeons',
        title: 'Dungeons of Middle-earth',
        icon: '▼',
        summary: 'Some of the places to go, and how deep they run.',
        keywords: 'dungeon barrow-downs mirkwood moria angband mordor dol guldur mount doom depth hazard lava fire hurt illusory castle',
        body: [
          'A few of the dungeons, and the levels they span:',
          {
            terms: [
              ['Barrow-downs, 1 to 10', 'The gentlest start, near Bree.'],
              ['Orc Cave, 10 to 22', ''],
              ['Mirkwood, 11 to 33', 'The dark forest the Necromancer has poisoned.'],
              ['The Old Forest, 13 to 25', ''],
              ['Cirith Ungol, 25 to 50', ''],
              ['Moria, 30 to 50', ''],
              ['Mordor, 34 to 66', ''],
              ['Dol Guldur, 57 to 70', 'The Necromancer’s tower.'],
              ['Erebor, 60 to 72', ''],
              ['Angband, 67 to 127', 'Morgoth’s fortress.'],
              ['Mount Doom, 85 to 99', 'Where the Ring was forged, and can be unmade.'],
            ],
          },
          'Their entrances are out on the land, waiting to be found; some open only through quests. Press and hold an entrance to see where it leads.',
          'Some places hurt you every few turns while you are in them: the heat of Mount Doom, the illusions of the Illusory Castle, the cold of the Helcaraxë, the darkness of the Void. Lava, fire and ice hurt whoever stands on them. The message log says what hurt you; resisting its element eases it.',
        ],
        see: ['stairs', 'quests'],
      },
    ],
  },
  {
    title: 'Fighting and survival',
    topics: [
      {
        id: 'fighting',
        title: 'Fighting',
        icon: '⚔',
        summary: 'Blows, missiles, and choosing your battles.',
        keywords: 'attack melee combat missile shoot fire throw bow arrow target foe enemy creature monster',
        body: [
          'Walk into a creature, tap it beside you, or tap *Attack* to strike. *Fire* shoots the nearest foe with your launcher; wands, rods and what your gear activates are under *Powers*; throwing and *Choose target* (the foes your spells and missiles can reach, nearest first) are under *More*. *Fire* and the quick spell keep to the target you chose while it is in reach.',
          'Press and hold a creature before you fight it: once you have met its kind, its description tells you what it can do.',
          {
            list: [
              'Fight in corridors, so only one foe can reach you.',
              'Not everything needs fighting: some creatures are better left asleep, or walked away from.',
              'Spellcasters and breathers hurt from afar: close in quickly, or step out of their sight.',
              'Packs of hounds and wolves surround you in the open: back into a corridor.',
            ],
          },
        ],
        see: ['survival', 'ailments', 'magic', 'companions'],
      },
      {
        id: 'companions',
        title: 'Companions',
        icon: '♥',
        summary: 'Creatures that fight at your side, and the orders you give them.',
        keywords: 'companions pets allies friends charm tame dismiss follow seek destroy doors pick up orders command send target',
        body: [
          'Creatures you charm or tame become your *pets*, and some, such as an adventurer whose sword you win back, join you as *companions*. Companions follow you from level to level; pets and other allies stay behind when you leave.',
          'More → *Companions* (also in Menu → Knowledge) lists them with how they fare, and your orders, which take no time: *Stay close*, *Follow me* or *Seek and destroy*, and whether they may open doors and pick things up. Confused, you cannot give orders. Too many pets slow the return of your mana; companions do not.',
          'Tap a creature at your side for its card: *Call off* turns it from the foe it is fighting, free to choose its own again, and *Dismiss* sends it away for good. On a foe\'s card, *Send companions* sets them all on it, until they find another foe.',
          'You walk through your companions, swapping places, unless you are confused, stunned or seeing things.',
        ],
        see: ['fighting', 'knowledge'],
      },
      {
        id: 'survival',
        title: 'Staying alive',
        icon: '♥',
        summary: 'Health, healing, and getting out.',
        keywords: 'hp health hit points heal healing potion escape phase door teleport die death dead',
        body: [
          'Watch your health bar. *Rest* between fights brings it back; healing potions are for emergencies, and *Recent* at the top of your pack keeps them one tap away.',
          { heading: 'Ways out' },
          {
            terms: [
              ['Phase Door', 'A short hop away, to break off a fight.'],
              ['Teleportation', 'Far across the level.'],
              ['Teleport Level', 'Off the level altogether, up or down.'],
              ['Stairs', 'Always a way out, if you can reach them.'],
              ['Word of Recall', 'Up to the land or back down, but only after a while.'],
            ],
          },
          'Leave while you still can: an escape works best before a fight turns bad.',
          'In Adventure mode a hero who falls may go back, but each death is written in their tale and dims their renown. Only accepting death ends the tale; in Roguelike mode the first fall does.',
        ],
        see: ['death', 'ailments', 'fighting', 'deeds'],
      },
      {
        id: 'death',
        title: 'Death and returning',
        icon: '✦',
        summary: 'Adventure or Roguelike, coming back from death, and what it costs your score.',
        keywords: 'lives life death deaths die dead resurrect resurrection return revive adventure roguelike permadeath halls waiting mandos blood ring score',
        body: [
          'When you make a hero you choose how they live, and it cannot be changed afterwards:',
          {
            terms: [
              [MODE_TEXT.adventure.label, MODE_TEXT.adventure.detail],
              [MODE_TEXT.roguelike.label, MODE_TEXT.roguelike.detail],
            ],
          },
          'In Adventure mode, a hero who falls wakes in the *Halls of Waiting*, every time, and chooses:',
          {
            terms: [
              ['Return to the battlefield', 'Back where you fell, whole again. A level kept as you left it is just as it was, your foes still there, so you wake a step or two away from them when there is room. Elsewhere you wake at the same depth on a level made anew; from a quest’s own level, on the surface outside it.'],
              ['Return to safety', 'In the last town you stood in, with the way back down kept for Word of Recall. Not where Word of Recall cannot take you out, nor for an astral being.'],
              ['Accept death', 'The adventure ends for good, and goes into the Hall of Fame.'],
            ],
          },
          'Either way back counts a death. It restores health, mana and sanity, cures ailments (poison, cuts, stunning, fear, blindness, confusion, hallucination, paralysis, slowness, the Black Breath) and hunger, and ends a Word of Recall under way. What lasts stays: drained attributes and experience, curses, corruptions, and quests done or failed. The game is saved at once.',
          { heading: 'Deaths and your renown' },
          'A hero\'s renown, their score in the Hall of Fame, is ToME\'s own (level, experience, depth, gold, quests and foes slain), divided by one plus a tenth for each death they came back from: one death keeps 91% of it, five keep 67%, ten keep half. The death that ends the tale is not counted, so a hero who never came back scores in full, in Adventure and Roguelike alike.',
          'Your deaths are on the character sheet, at the foot of Settings and in the Hall of Fame.',
          'The *Blood of Life* saves you first and counts no death; while the One Ring holds you, it alone decides. Eru may still raise a devoted follower who accepts death, or a Roguelike hero.',
        ],
        see: ['survival', 'new-hero', 'deeds'],
      },
      {
        id: 'ailments',
        title: 'Ailments, blessings and hunger',
        icon: '☠',
        summary: 'Poison, cuts, fear, hunger; shields, haste and other blessings.',
        keywords: 'status effect effects buff buffs debuff duration turns left poison poisoned cut bleeding stun stunned confused blind afraid fear paralysed paralyzed hallucinating slow fast haste hasted hungry hunger weak food eat eating starving drained drain weakened experience restore shield doom blessing blessed heroism resistance song sustained fading',
        body: [
          'Effects on you show as tiles in the strip below your health: ailments in red (bright and glowing when dangerous), blessings such as a shield, haste or resistance in green, and what you keep going (a song, prayer) in blue. With a few they show their names; as more gather, long names shorten (*Doom* for Doom shield, *rFire* for fire resistance), then all go to two letters, so the creatures around you stay in view. The bar under each empties as it runs down, and a blessing breathes gently in its last few turns. Its name floats over your hero as it begins and fades.',
          'Tap a tile for what it does, how strong it is, the turns it has left and what ends it; the character summary lists them all by name. Most ailments wear off with time; potions cure them sooner.',
          'A turn here is a turn at normal speed: hasted, you act more than once in each.',
          {
            terms: [
              ['Poisoned', 'You lose a little health each turn until it passes.'],
              ['Cut', 'You bleed, and do not heal while you do. Small cuts close in time; a mortal wound needs curing.'],
              ['Stunned', 'You fight and think badly. A heavy stun can knock you out.'],
              ['Confused', 'You stagger about and cannot read scrolls.'],
              ['Blind', 'You cannot see or read.'],
              ['Afraid', 'You cannot fight hand to hand. Missiles and magic still work.'],
              ['Paralysed', 'You cannot act at all. Free action protects against it.'],
              ['Hallucinating', 'What you see is not what is there.'],
              ['Weakened', 'Attributes drained below their best. They stay until restored by the attribute’s Restore potion (Restore Strength…) or a mushroom of Restoring, unless the drain was a passing one.'],
              ['Drained experience', 'Experience drained away, perhaps with a level or more. Experience you earn wins some back, and Restore Life Levels all of it; a level won back brings no new skill points.'],
              ['Slow, Fast', 'Fewer or more turns than those around you.'],
              ['Hungry, Weak', 'Eat something: tap it in your pack. Weakness makes you feeble, and starving heroes faint.'],
            ],
          },
        ],
        see: ['survival', 'items'],
      },
      {
        id: 'light',
        title: 'Light and darkness',
        icon: '☀',
        summary: 'Torches, lanterns and fuel.',
        keywords: 'light torch lantern lamp oil flask fuel dark darkness refuel',
        body: [
          'Below ground you need a light to see. A torch burns out in time; a lantern burns three times as long and refills from flasks of oil.',
          'When your light grows faint you are warned. When it goes out, exploring stops and the toolbar offers *Light*: it puts a spare torch to the spent one, refills a lantern from a flask, or lights another light from your pack.',
          'Carry spares. Some rare lights never need fuel.',
          'Explore will not wander in the dark: without a light, it stops and says so.',
        ],
        see: ['explore', 'items'],
      },
    ],
  },
  {
    title: 'Items and shops',
    topics: [
      {
        id: 'items',
        title: 'Your pack and equipment',
        icon: '≡',
        summary: 'Using, wearing and managing what you carry.',
        keywords: 'inventory pack equipment item use wear wield drop destroy throw inscribe weight potion scroll wand staff rod quiver identify',
        body: [
          '*Items* opens your pack, your equipment and what lies at your feet. Tap an item for its description and everything you can do with it.',
          'Items name themselves as soon as you step on them or pick them up.',
          'Carrying too much slows you down: the pack shows your load against what you can carry.',
          { heading: 'Kinds of things' },
          {
            terms: [
              ['Potions', 'Drink them. Healing, cures and stranger things.'],
              ['Scrolls', 'Read them; not while blind or confused.'],
              ['Wands and staffs', 'Aim a wand; use a staff. Both hold charges.'],
              ['Rods', 'Zap them. They recharge by themselves.'],
              ['Food', 'Eat when hungry.'],
              ['Ammunition', 'Arrows, bolts and shots, fired from the quiver by a launcher.'],
              ['Artifacts', 'Unique treasures, often with powers of their own: what one activates is listed under *Powers*, with the wands, staffs and rods you carry.'],
            ],
          },
        ],
        see: ['shops', 'light'],
      },
      {
        id: 'shops',
        title: 'Shops and money',
        icon: '$',
        summary: 'Buying, selling and your home.',
        keywords: 'shop store buy sell gold money price home homes linked storage stash keep museum donate general store armoury weaponsmith temple alchemist magic black market',
        body: [
          'Walk into a shop’s door to trade; standing at the door, *Enter shop* on the toolbar takes you back in. *Buy* lists everything for sale, *Sell* what you carry. Tap an item for its description, then *Buy* or *Sell*, choosing how many. Things you cannot afford, or the shop will not take, are dimmed and say why.',
          'Each shop buys only its own kind of goods, and some specialist shops buy nothing at all. Unless you chose *No selling* when you began, shops pay for what they take. With No selling they pay nothing, but gold found lying about is worth five times as much.',
          'Your *Home* keeps anything you leave there safe: *Inventory* to store what you carry, *Stored* to take it back. Clearing the thieves out of Bree earns you a home there, and other towns have homes to earn too. Your homes are linked: each holds everything you have stored in any of them, ready to take. What you store stays in the home you leave it in (Settings → Home storage: *Separate* keeps each home to its own).',
          'A hero with the Stealing skill can try to *Steal* from a shop’s shelf instead of paying. Caught, they are thrown out for a long while.',
          {
            terms: [
              ['General Store', 'Food, torches, lanterns, oil, cloaks, ammunition, digging tools.'],
              ['Armoury', 'Armour, helms, boots, gloves and shields.'],
              ['Weaponsmith', 'Blades, axes, polearms, bows and slings.'],
              ['Temple', 'Blunt weapons, healing potions, Word of Recall.'],
              ['Alchemist', 'Scrolls: Phase Door, Word of Recall, Satisfy Hunger and more.'],
              ['Magic shop', 'Rings, amulets, wands, staffs and rods.'],
              ['Black market', 'Rare things, at a price.'],
            ],
          },
          'Charisma makes for better prices.',
        ],
        see: ['items', 'first-steps'],
      },
    ],
  },
  {
    title: 'Your hero',
    topics: [
      {
        id: 'character',
        title: 'Your character',
        icon: '@',
        summary: 'Stats, level and the character sheet.',
        keywords: 'character sheet stats strength intelligence wisdom dexterity constitution charisma level experience summary',
        body: [
          'Tap your name by your health, or Menu → Character. *Summary* shows your health, mana, stats and progress; *Skills* and *Abilities* are where you grow; *Full sheet* has your stats, then every bonus, resistance, protection, trait and sense in the game, those you lack dimmed: tap one to see what it does and what gives it to you.',
          {
            terms: [
              ['Strength', 'Harder blows, and more you can carry.'],
              ['Intelligence', 'The power behind most spells.'],
              ['Wisdom', 'The power behind prayers, and resisting magic.'],
              ['Dexterity', 'Hitting, dodging and striking more often.'],
              ['Constitution', 'More health, and faster recovery.'],
              ['Charisma', 'Better prices in shops.'],
            ],
          },
          'Experience comes from defeating creatures. Your race and class change how much each level needs.',
        ],
        see: ['skills', 'races'],
      },
      {
        id: 'skills',
        title: 'Skills and abilities',
        icon: '±',
        summary: 'How your hero grows.',
        keywords: 'skill points ability abilities learn raise lower spend level up',
        body: [
          'Each new level brings *6 skill points*, the first time it is reached: a level lost to drained experience and won back brings none. Spend them on the Skills tab of your character, or tap *skill points to spend* when it shows under your health.',
          'A point raises a skill by an amount your race and class decide: skills your class is good at grow much faster. A skill can be raised to at most your level plus four.',
          'Spend points on what you use: a fighter’s Combat and weapon mastery, a caster’s Magic and their school, and for everyone, skills that keep you alive.',
          'Points can be taken back with *Lower* until you leave the Skills screen, when you are asked to keep them.',
          { heading: 'Abilities' },
          '*Abilities* are lasting talents bought with skill points. Each shows its cost and what it needs first: skill levels, other abilities or stats. Learning one is permanent.',
        ],
        see: ['character', 'magic', 'races'],
      },
      {
        id: 'races',
        title: 'Races and classes',
        icon: '♙',
        summary: 'What each race, modifier and class brings.',
        keywords: 'race class subrace modifier specialisation elf dwarf hobbit human warrior mage priest ranger',
        body: [
          'Your *race* sets your stats and gifts and which skills come easily; a *race modifier* (Barbarian, Vampire and others) adds its own; your *class* decides how you fight and what you learn fastest.',
        ],
        see: ['new-hero', 'skills'],
        special: 'races',
      },
      {
        id: 'magic',
        title: 'Magic and powers',
        icon: '✦',
        summary: 'Spells, books, mana and powers.',
        keywords: 'magic spell cast school book mana fail failure power powers again device wand staff rod activate activation artifact recharge charges golem control release mind steal choose place point genocide erase jumpgate',
        body: [
          'Spells are written in books and belong to schools: Mana, Fire, Water, Air, Earth, Nature, Conveyance, Divination, Temporal, Mind, Meta and more. Your skill in a school decides which of its spells you can cast and how well.',
          '*Cast* opens your magic: what you used recently first, then every spell in the books you carry, then your *magic arts* (Necromancy, Mindcraft, Copy a spell and the like). Tap ⓘ beside a spell to read what it does. *Again* on the toolbar repeats your last spell at the nearest foe.',
          'Each spell costs mana and may fail; both get better as your skill grows. A spell you lack the mana for is refused, unless you choose *Try anyway*, a risky attempt.',
          '*Powers* are gifts of your race, your class, what you wear, a form you have taken or what has changed you, each listed under what grants it. Below them are *techniques* your skills and abilities bring: piercing shots, mimicry, forging ammunition and others. Magic and Powers are the two tabs of one panel, both headed by what you used recently: the toolbar button (*Cast*, or *Powers* for heroes who do not cast) and More → *Magic* or *Powers* open it.',
          'Some classes have magic of their own: songs, mindcraft, necromancy, thaumaturgy and others.',
          'Some spells put another creature under your control: *Fire Golem* makes one from a torch or lantern, and *Mind Steal* takes a foe. While you control it, a tap on the map moves the creature a step that way, and your own actions wait. More offers its powers, its pack and *Release creature*. The toolbar\'s first button, *Release*, lets it go for now: it stays where it is, and you take control of it again when you cast Fire Golem, load the game or come back to its level.',
          'Some magic asks for a place or a creature on the map: a card says what it wants, a tap marks it, and *Choose* (or a second tap on the mark) takes it. You can only choose within the part of the map around you. *Cancel* gives up; some magic, Genocide among it, is spent all the same.',
          '*Genocide* (a scroll, a staff, a spell or an artifact) erases every creature on the level drawn with the same symbol as the one you choose, but uniques and quest foes; *Mass genocide* erases those around you. Each creature erased costs you some health, so a large kind can kill you. Some places forbid it.',
          '*Powers* also lists your *gear*: the powers what you wear grants and what activates, each with what it does and how often, then your *devices*, the wands, staffs and rods you carry, with their charges. A tap uses it; ⓘ opens the item. Something still recharging, out of charges or needing to be worn first is dimmed and says so. Wands, staffs and rods let anyone use magic; skill with magic devices makes them, and activations, work better.',
        ],
        see: ['gods', 'skills'],
      },
      {
        id: 'gods',
        title: 'Gods and piety',
        icon: '☼',
        summary: 'Following one of the Valar.',
        keywords: 'god gods piety pray praying prayer prayers valar eru manwe tulkas yavanna melkor altar worship sacrifice offering kneel tome',
        body: [
          'Most heroes may choose a god when they begin, and priests begin with theirs. A hero without one can follow the god of an altar later: stand on it and *Worship*. A god, once followed, is yours for good: only the One Ring (worn, for every god but Melkor; destroyed, for Melkor) or any skill in Antimagic ends it.',
          "*Piety* is how pleased your god is. It rises and falls with what you do, as each god's card tells. Many gifts come only at a certain piety, and some only while you pray.",
          "*Pray* (under More, or on your god's card) begins praying, and *Stop praying* ends it; each takes a turn. While you pray more of your god's gifts are yours, but for most gods piety fades faster. The HUD shows *Praying* while you do; tap it, or *Faith* on your character's summary, for your god's card, with the gifts that are yours now lit.",
          "*Prayers* are spells your god grants, written in their tome. They are cast with piety rather than mana and grow with your Prayer skill, which also lends levels in the schools of magic your god favours. Only a god's followers can cast their prayers.",
          '*Altars* stand in some dungeon rooms, and Lothlórien has one. Long-press one to see whose it is. Melkor alone takes offerings at his: corpses, books of other magic, or your own life.',
        ],
        special: 'gods',
        see: ['magic', 'skills'],
      },
      {
        id: 'new-hero',
        title: 'Making a new hero',
        icon: '✚',
        summary: 'Race, class, and the choices before you begin.',
        keywords: 'new character creation birth create race class name random back options lives adventure roguelike quests fates small levels',
        body: [
          'Choose a race, a race modifier, a class and its specialisation (and for some, a god), then name your hero. *Back* steps back a choice; *Random* highlights one for you to take or change.',
          'Last comes *Ready to begin?*: the hero you have made, and how your adventure is set up. These can only be chosen now:',
          {
            terms: [
              ['When you fall', `${MODE_TEXT.adventure.label} (return from every death, each one dimming your renown) or ${MODE_TEXT.roguelike.label} (one life).`],
              ['Random quests', 'How many random quests wait in the dungeons: none, 10, 20, 40 or 60.'],
              ...Object.values(RUN_OPTION_TEXT).map(({ label, detail }): [string, string] => [label, detail]),
            ],
          },
          { tip: 'For a first hero, try a Wood-Elf Archer, a Troll Unbeliever or a Half-Ogre Warrior: tough, simple and strong from the start.' },
        ],
        see: ['races', 'death', 'first-steps'],
      },
    ],
  },
  {
    title: 'The game',
    topics: [
      {
        id: 'quests',
        title: 'Quests',
        icon: '⚑',
        summary: 'People who need your help.',
        keywords: 'quest quests random reward task mission princess sword adventurer talk chat speak give offer hobbit merton melinda maggot mushrooms',
        body: [
          'Your great quest is set from the start. Beyond it, people in the towns ask for help: walk into their buildings to hear what they need. Some quests take you to a level of their own.',
          'Some people you meet on the way have something to say: when one stands beside you, *Talk* appears on the toolbar (or tap them). Some want something handed over: tap them among the creatures listed with your hero, or use More → *Give*, and choose what to offer. What they say is shown in a card.',
          '*Random quests* wait at set depths of the main dungeons (the Barrow-Downs, Mirkwood, Mordor and Angband), spread evenly from the top to the bottom: with 20 of them, one about every five levels. Each is a captured princess, guarded by creatures stronger than the depth, or an adventurer whose sword a band of them took.',
          'When you arrive on a quest level a banner names the quest, its music plays, and the edges of the map glow violet for as long as it waits, more strongly while the creatures it is after are in sight. A ⚑ chip below your hero counts the creatures slain when there are several (tap it to read what the quest asks), and those creatures are marked ⚑ among the others. Leave the level and the quest is there on your next visit, begun again.',
          'Save the princess and she offers a choice of rewards; win back the sword and the adventurer offers to join you, or teaches you a skill.',
          'A quest that asks you to clear its level is done only when the last of those creatures falls, wherever it hides: until then the ⚑ chip stays and the edges glow. Whenever a quest ends, on its level, as you leave it or far from it, a card tells you: *Quest complete* or *Quest failed*.',
          'Menu → Knowledge → *Quests* lists the quests under way, then those completed (*Reward waiting* while a reward is still to be claimed from whoever asked it of you) and those failed.',
        ],
        see: ['welcome', 'knowledge'],
      },
      {
        id: 'knowledge',
        title: 'Knowledge and messages',
        icon: '¶',
        summary: 'What you have learnt, and what was said.',
        keywords: 'knowledge artifacts uniques kills recall depths corruptions companions quests fates notes messages log history',
        body: [
          'Menu → *Knowledge* holds what your hero has learnt: artifacts found, unique creatures (those slain, the latest first, then those still at large), kills (mightiest first), recall depths (where Word of Recall takes you first), corruptions, companions, quests, fates, dungeon towns and your notes (newest first, with *Add a note*). Tap a creature for what you know of its kind.',
          'The latest messages show above the map and fade as you play. Tap them, or Menu → *Messages*, for the whole log. Our own notes (why you stopped, deeds earned) are there too, in gold.',
          'Settings → Messages: *Flow past* never waits on a message; *Pause at each* waits for a tap.',
        ],
        see: ['quests', 'companions', 'deeds'],
      },
      {
        id: 'deeds',
        title: 'Deeds and the Hall of Fame',
        icon: '★',
        summary: 'Your tale, remembered.',
        keywords: 'deeds achievements chronicle hall of fame score death fallen tale abandoned begin anew remove',
        body: [
          'Great moments earn *deeds*, shown as they happen. Your chronicle keeps your kills, the legends you have slain, your deepest descent and your closest calls.',
          'When a hero falls, or you abandon their adventure, their tale goes into the *Hall of Fame* (also on the title screen), with their gear, skills and last moments, ranked by score: fewer deaths keep more of it (see *Death and returning*). Tap a hero there for *Begin anew*, *Look back* and, on the title screen, *Remove*.',
          '*Begin anew* starts a new adventure with the same race, class and attributes, under a name of its own: *Elder* begun anew is *Elder II*, then *Elder III*. Each run is a hero of its own, with its own saved game and place in the Hall of Fame.',
        ],
        see: ['survival', 'death'],
      },
      {
        id: 'saving',
        title: 'Saving, sharing and backups',
        icon: '⇩',
        summary: 'Saving, sending a hero to another device, and backups.',
        keywords: 'save saving load continue export import backup device browser quit delete abandon heroes adventurers send receive share airdrop transfer iphone ipad',
        body: [
          'The game saves when you leave the app and each time you arrive on another level: down or up the stairs, into or out of a dungeon, onto or off the world map, or by Word of Recall. Menu → *Save game* saves now; *Save and quit* saves and returns to the title.',
          'On the title screen *Continue* takes you straight back into your last hero\'s game; *Game Roster* lists every saved hero. Tap a hero there for *Play*, *Share* or *Delete*.',
          'Menu → *Abandon adventure* ends the current adventure for good. It is remembered in the Hall of Fame, where you can begin anew with the same hero.',
          'Everything is kept in this browser. To play a hero on another device, tap *Share* on their card in the Game Roster and send the file with AirDrop, Messages or *Save to Files* (where the browser cannot share it, as on Android, it is downloaded instead). On the other device, choose *Share & backup* → *Receive a hero* on the title screen and pick the file. The hero joins any already there, and the Hall of Fame and your deeds are combined. A hero sent back after playing on comes home without a question; if they were played on both devices meanwhile, you choose which journey goes on.',
          '*Share & backup* → *Export game data* saves all of it (every hero, the Hall of Fame, your deeds) as one file. Importing a backup, here or on another device, replaces everything on that device with the backup.',
          'Clearing this site’s data in your browser deletes your games: export them first.',
          'Add the game to your home screen to play full screen, even offline.',
        ],
        see: ['settings'],
      },
      {
        id: 'settings',
        title: 'Settings',
        icon: '⚙',
        summary: 'Text size, sound, animation, pace and more.',
        keywords: 'settings options text size font music sound volume animation messages exploring pace dungeon levels home storage linked map symbols zoom',
        body: [
          'Menu → *Settings*, or Settings on the title screen:',
          {
            terms: [
              ['Text size', 'One size for all the game’s text.'],
              ['Music, Sound effects', 'Each place has its own theme; combat, doors and magic have their sounds.'],
              ['Animation', 'Full, reduced or none: moving creatures, bolts and effects.'],
              ['Messages', 'Let them flow past, or pause at each.'],
              ['Exploring', 'The pace of Explore and travel.'],
              ['Dungeon levels', 'Kept as you left them, or new each visit. Towns and the land are always remembered.'],
              ['Home storage', 'Linked, every home you own holds what all of them hold; separate, each only its own.'],
              ['Map symbols', 'Shaded symbols, or classic letters.'],
              ['Map zoom', 'How close the map is; pinching does the same.'],
            ],
          },
          'The classic ToME options (More → Game options) are there for those who know them.',
        ],
        see: ['saving'],
      },
    ],
  },
  {
    title: 'Reference',
    topics: [
      {
        id: 'manual',
        title: 'The original ToME manual',
        icon: '❡',
        summary: 'The classic reference, in full: spell schools, classes, gods and spoilers.',
        keywords: 'manual reference spoiler classic original tome help files',
        body: [
          'The manual that came with ToME: every spell school, class, race and god in detail, the dungeons, and spoilers. It is written for the original game and its keys, so some of it does not apply here.',
        ],
        special: 'manual',
      },
    ],
  },
];

/** Every topic, in order. */
export const TOPICS: readonly HelpTopic[] = HELP.flatMap((g) => g.topics);

export function findTopic(id: string): HelpTopic | null {
  return TOPICS.find((t) => t.id === id) ?? null;
}

/** Lower case without accents or *markup*, for matching. */
export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[*’]/g, (c) => (c === '’' ? "'" : ''))
    .toLowerCase();
}

function blockText(block: HelpBlock): string {
  if (typeof block === 'string') return block;
  if ('heading' in block) return block.heading;
  if ('tip' in block) return block.tip;
  if ('terms' in block) return block.terms.flat().join(' ');
  return ('list' in block ? block.list : block.steps).join(' ');
}

/* Words a question is made of rather than about. */
const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'can', 'do', 'does', 'for', 'get', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'the', 'to', 'what', 'when', 'where', 'which', 'who', 'why', 'with', 'you', 'your']);

/** Topics with a word starting with each word of the query (but those a question is made of), best first: by title, then keywords and summary, then the text. */
export function searchHelp(query: string): HelpTopic[] {
  const words = plain(query)
    .split(/[^a-z0-9'-]+/)
    .filter((w) => w && !STOP_WORDS.has(w));
  if (!words.length) return [];
  const scored: [HelpTopic, number][] = [];
  for (const topic of TOPICS) {
    const title = plain(topic.title);
    const tags = plain(`${topic.keywords ?? ''} ${topic.summary}`);
    const text = plain(topic.body.map(blockText).join(' '));
    let score = 0;
    for (const word of words) {
      const starts = new RegExp(`(?:^|[^a-z0-9])${word.replace(/[-']/g, '\\$&')}`);
      const s = starts.test(title) ? 4 : starts.test(tags) ? 2 : starts.test(text) ? 1 : 0;
      if (!s) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score) scored.push([topic, score]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([topic]) => topic);
}

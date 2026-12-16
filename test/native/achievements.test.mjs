#!/usr/bin/env node
/*
 * Achievement progress: PROGRESS, GAME_END and the "mon-stoned" NOTE
 * (include/whnote.h). Every signal a client's achievements are read from is
 * produced here the way a player produces it: the hero really takes the
 * stairs, picks up the luckstone, rings the Bell, offers the Amulet. Debug
 * commands only set the scene (go to a level, make an item or a monster).
 *
 *   test/native/build.sh && node test/native/achievements.test.mjs
 */
import { game } from './achlib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const text = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
const ids = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.msgid || e.data.text);
/** Make an item with the debug command; the pack letter it got. */
async function add(g, desc, verb = 'add') {
  const m = text(await g.dbg(`item ${verb} ${desc}`)).map((t) => t.match(/^(\w) - /)).find(Boolean);
  return m && m[1];
}
/** The real Amulet: the name also fits the cheap plastic imitation, and a wish for it gives either. */
async function addAmulet(g) {
  for (let i = 0; i < 40; i++) {
    const L = await add(g, 'Amulet of Yendor');
    if (g.progress().achieve & 32) return L;
  }
  throw new Error('no real Amulet of Yendor in 40 tries');
}
/** An extended command (#pray, #offer ...). */
async function ext(g, cmd) { await g.keys('#'); return g.answer({ text: cmd }); }
/** A floor square next to the hero and the key that points at it. */
async function freeAdj(g) {
  for (let i = 0; i < 20; i++) {
    const m = await g.level();
    const h = g.hero();
    for (const [dx, dy, k] of [[1, 0, 'l'], [-1, 0, 'h'], [0, 1, 'j'], [0, -1, 'k'], [1, 1, 'n'], [-1, 1, 'b'], [1, -1, 'u'], [-1, -1, 'y']])
      if (m.ch(h.x + dx, h.y + dy) === '.') return { x: h.x + dx, y: h.y + dy, k };
    // boxed in (a doorway, things lying around): stand somewhere else
    const c = [...m.cells.values()].filter((x) => x.ch === '.')[i * 7];
    if (c) { await g.dbg(`tp ${c.x} ${c.y}`); await g.clear(); }
  }
  throw new Error('no free square next to the hero');
}
/**
 * Stand on every square showing one of `chars` and pick up what looks like
 * `wanted` there (nothing else: rocks would overload the hero), until `done()`.
 */
async function grab(g, chars, wanted, done, near) {
  const m = await g.level();
  const cells = [...m.cells.values()];
  const spots = cells.filter((x) => chars.includes(x.ch));
  if (near) {
    // nearest to the squares showing `near` first (Sokoban's prize lies by the
    // treasure zoo; the squares along the top are holes that drop the hero)
    const ref = cells.filter((x) => x.ch === near);
    const cx = ref.reduce((a, c) => a + c.x, 0) / (ref.length || 1), cy = ref.reduce((a, c) => a + c.y, 0) / (ref.length || 1);
    spots.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  }
  for (const c of spots) {
    await g.dbg('mon kill all');
    await g.dbg(`trap ${c.x} ${c.y} none`); // a prize can lie on a trap that would take the hero away
    await g.dbg(`tp ${c.x} ${c.y}`);
    await g.clear();
    const here = await g.keys(':');
    const seen = text(here.concat(await g.settle('y'))).join(' ') + ' ' + g.menuItems().map((i) => i.text).join(' ');
    if (!wanted.test(seen)) continue;
    await g.keys(',');
    await g.settle('y', { menu: (items) => items.filter((i) => wanted.test(i.text)) });
    await g.clear();
    if (done()) return true;
  }
  return false;
}
const ACH = { bell: 1, gehennom: 2, candelabrum: 4, book: 8, invoked: 16, amulet: 32, planes: 64, astral: 128,
  ascended: 256, luckstone: 512, sokoban: 1024, medusa: 2048, zen: 4096 };
const CON = { vegetarian: 4, pacifist: 32, illiterate: 64, polypileless: 128, wishless: 512, genocideless: 2048 };

// ---- the role of every character
{
  const roles = { archeologist: 'Arc', barbarian: 'Bar', caveman: 'Cav', healer: 'Hea', knight: 'Kni', monk: 'Mon',
    priest: 'Pri', ranger: 'Ran', rogue: 'Rog', samurai: 'Sam', tourist: 'Tou', valkyrie: 'Val', wizard: 'Wiz' };
  for (const [role, code] of Object.entries(roles)) {
    const g = await game({ WH_ROLE: role });
    const p = g.progress();
    check(`a new ${role} reports role ${code} in a normal game with nothing achieved`,
      p && p.role === code && p.mode === 'normal' && p.achieve === 0 && p.conduct === 4095 && p.deepest === 1, JSON.stringify(p));
    await g.close();
  }
}

// ---- the way down: stairs, the branches, the special levels
{
  // a level whose stairs down show (an object or a monster can lie on them);
  // the game's seed is the clock's second
  let g, st;
  for (let i = 0; i < 20 && !st; i++) {
    if (g) { await g.close(); await new Promise((r) => setTimeout(r, 1100)); }
    g = await game({ WH_ROLE: 'valkyrie' });
    st = [...(await g.level()).cells.values()].find((c) => c.ch === '>');
  }
  await g.dbg(`tp ${st.x} ${st.y}`);
  await g.keys('>');
  check('walking down the stairs: deepest level 2', g.progress().deepest === 2 && g.progress().mode === 'debug', JSON.stringify(g.progress()));
  await g.dbg('level 5');
  check('dungeon level 5: deepest 5', g.progress().deepest === 5);
  await g.dbg('level minetn');
  check('Minetown: in the Gnomish Mines, on "minetn"', g.progress().dungeon === 'The Gnomish Mines' && g.progress().loc === 'minetn');
  await g.dbg('level soko4');
  check('Sokoban: the branch is named', g.progress().dungeon === 'Sokoban');
  await g.dbg('level oracle');
  check('the Oracle: on "oracle"', g.progress().loc === 'oracle' && g.progress().dungeon === 'The Dungeons of Doom');
  await g.dbg('level Val-strt');
  await g.settle('y');
  check('through to the Quest home: the branch is The Quest', g.progress().dungeon === 'The Quest');
  check('Gehennom not entered yet', !(g.progress().achieve & ACH.gehennom));
  await g.dbg('level valley');
  check('the Valley: entered Gehennom', !!(g.progress().achieve & ACH.gehennom) && g.progress().dungeon === 'Gehennom');
  await g.close();
}

// ---- the prizes that are picked up
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char god on');
  await g.dbg('level minend');
  await g.dbg('mon kill all');
  check('Mines\' End: picking up the luckstone', await grab(g, '*', /gray stone|luckstone/, () => g.progress().achieve & ACH.luckstone));
  await g.close();
}
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char god on');
  await g.dbg('level soko1');
  await g.dbg('mon kill all');
  check('the last Sokoban level: picking up the prize', await grab(g, '("?%=!/[)+', /\bbag\b|amulet/, () => g.progress().achieve & ACH.sokoban, '$'));
  await g.close();
}

// ---- the Quest leader assigns the Quest
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char level 14');
  await g.dbg('char align 50');
  await g.dbg('level Val-strt');
  await g.settle('y');
  const line = text(await g.dbg('mon list')).find((t) => /Norn/.test(t));
  const [, x, y] = line.match(/<\s*(\d+),\s*(\d+)>/).map(Number);
  const m = await g.level();
  const spot = [[1, 0, 'h'], [-1, 0, 'l'], [0, 1, 'k'], [0, -1, 'j']].map(([dx, dy, k]) => ({ x: x + dx, y: y + dy, k })).find((s) => m.ch(s.x, s.y) === '.');
  check('not assigned before talking to the leader', g.progress().quest === 0);
  await g.dbg(`tp ${spot.x} ${spot.y}`);
  await ext(g, 'chat');
  await g.answer({ ch: spot.k });
  await g.settle('y');
  check('chatting with the leader at level 14: the Quest is assigned', g.progress().quest === 1);
  await g.close();
}

// ---- Medusa, killed by her own reflected gaze
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('level 3');
  await g.dbg('mon kill all');
  await add(g, 'amulet of reflection', 'equip');
  const a = await freeAdj(g);
  await g.dbg(`mon add medusa at ${a.x} ${a.y}`);
  for (let i = 0; i < 20 && !(g.progress().achieve & ACH.medusa); i++) { await g.keys('s'); await g.settle('n'); }
  check('Medusa dies: killed Medusa', !!(g.progress().achieve & ACH.medusa));
  await g.close();
}

// ---- the three invocation items, the Invocation itself
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char god on');
  await g.dbg('level sanctum');
  await g.dbg('level ' + (g.last('STATUS').dlvl - 1));
  await g.dbg('mon kill all');
  const [, x, y] = text(await g.dbg('level info')).join(' ').match(/square is at <(\d+),(\d+)>/).map(Number);
  await g.dbg(`tp ${x} ${y}`);
  const C = await add(g, 'uncursed Candelabrum of Invocation');
  check('holding the Candelabrum', (g.progress().achieve & (ACH.candelabrum | ACH.bell | ACH.book)) === ACH.candelabrum);
  const W = await add(g, '7 uncursed wax candles');
  const B = await add(g, 'uncursed Bell of Opening');
  check('holding the Bell', (g.progress().achieve & (ACH.bell | ACH.book)) === ACH.bell);
  const K = await add(g, 'uncursed Book of the Dead');
  check('holding the Book', !!(g.progress().achieve & ACH.book) && !(g.progress().achieve & ACH.invoked));
  await g.dbg(`item set ${B} charges 3`);
  for (const [key, letter] of [['a', W], ['a', C], ['a', B], ['r', K]]) {
    await g.keys(key);
    await g.answer({ ch: letter });
    await g.settle('y');
  }
  check('candles lit, Bell rung, Book read on the vibrating square: the Invocation', !!(g.progress().achieve & ACH.invoked), String(g.progress().achieve));
  await g.close();
}

// ---- the Amulet, the Planes, and the altars of the Astral Plane
/** Whose altar the hero stands on: what looking here says ("an altar to Tyr (lawful)"). */
async function altarHere(g) {
  const evs = await g.keys(':');
  const more = await g.settle('y');
  return text(evs.concat(more)).join(' ').toLowerCase();
}
for (const role of ['archeologist', 'barbarian', 'caveman', 'healer', 'knight', 'monk', 'priest', 'ranger', 'rogue', 'samurai', 'tourist', 'valkyrie', 'wizard']) {
  // own altar first, then (for the Valkyrie) another god's
  for (const own of role === 'valkyrie' ? [true, false] : [true]) {
    const g = await game({ WH_ROLE: role });
    await g.dbg('char god on');
    const L = await addAmulet(g);
    if (role === 'valkyrie' && own) {
      check('holding the Amulet of Yendor', (g.progress().achieve & (ACH.amulet | ACH.planes)) === ACH.amulet);
      await g.dbg('level earth');
      await g.settle('y');
      check('the Plane of Earth: in the Elemental Planes, not yet Astral', (g.progress().achieve & (ACH.planes | ACH.astral)) === ACH.planes);
    }
    await g.dbg('level astral');
    await g.settle('y');
    if (role === 'valkyrie' && own) check('the Astral Plane', !!(g.progress().achieve & ACH.astral) && g.progress().loc === 'astral');
    await g.dbg('mon kill all');
    const mine = String(g.last('STATUS').align).toLowerCase();
    const altars = [...(await g.level()).cells.values()].filter((c) => c.ch === '_');
    let altar = null;
    for (const c of altars) {
      await g.dbg(`tp ${c.x} ${c.y}`);
      const isMine = (await altarHere(g)).includes(`(${mine})`);
      if (isMine === own) { altar = c; break; }
    }
    if (!altar) { check(`${role}: found ${own ? 'the own' : 'another'} altar among ${altars.length}`, false, mine); await g.close(); continue; }
    await g.dbg(`tp ${altar.x} ${altar.y}`);
    await g.dbg('mon kill all');
    await ext(g, 'offer');
    await g.settle((r) => (r.data.choices === '' ? L : 'y'), { max: 40 });
    const end = g.last('GAME_END');
    const p = g.progress();
    if (own)
      check(`${role}: the Amulet on the own altar: GAME_END ascended, the ascended bit, every conduct kept`,
        end?.how === 'ascended' && !!(p.achieve & ACH.ascended) && p.conduct === 4095 && end.disgrace === 0 && p.role.toLowerCase() === role.slice(0, 3), JSON.stringify([end, p]));
    else
      check(`${role}: the Amulet on another god's altar: GAME_END escaped in celestial disgrace, not ascended`,
        end?.how === 'escaped' && end.disgrace === 1 && !(p.achieve & ACH.ascended), JSON.stringify(end));
    await g.close();
  }
}

// ---- Zen: the blind option, kept to the ascension
{
  const g = await game({ WH_ROLE: 'samurai', WH_BLIND: '1' });
  check('started with the blind option: the Zen bit', !!(g.progress().achieve & ACH.zen));
  const h = await game({ WH_ROLE: 'samurai' });
  check('without it: no Zen bit', !(h.progress().achieve & ACH.zen));
  await g.close(); await h.close();
}

// ---- conducts broken the ordinary way
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  const T = await add(g, 'tripe ration');
  await g.keys('e');
  await g.settle((r) => (r.data.choices === '' ? T : 'n'));
  for (let i = 0; i < 10 && (g.progress().conduct & CON.vegetarian); i++) { await g.keys('s'); await g.settle('y'); }
  check('eating a tripe ration: no longer vegetarian', !(g.progress().conduct & CON.vegetarian) && !!(g.progress().conduct & CON.illiterate));
  const S = await add(g, 'scroll of light');
  await g.keys('r');
  await g.answer({ ch: S });
  await g.settle('y');
  check('reading a scroll: no longer illiterate', !(g.progress().conduct & CON.illiterate) && !!(g.progress().conduct & CON.pacifist));
  const a = await freeAdj(g);
  await g.dbg(`mon add newt at ${a.x} ${a.y} asleep`);
  await g.dbg('char level 30');
  for (let i = 0; i < 30 && (g.progress().conduct & CON.pacifist); i++) { await g.keys('F' + a.k); await g.settle('y'); }
  check('killing a newt: no longer a pacifist', !(g.progress().conduct & CON.pacifist) && !!(g.progress().conduct & CON.wishless));
  await g.close();
}

// ---- a wish from a wand of wishing
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  const L = await add(g, 'wand of wishing');
  check('making the wand is not a wish', g.progress().wishes === 0 && !!(g.progress().conduct & CON.wishless));
  await g.keys('z');
  await g.answer({ ch: L });
  await g.answer({ text: 'blessed +2 gray dragon scale mail' });
  await g.settle('y');
  check('zapping it and wishing: one wish, no longer wishless, NOTE "wish"',
    g.progress().wishes === 1 && !(g.progress().conduct & CON.wishless) && g.notes().includes('wish'));
  await g.close();
}

// ---- crowning
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char align 200');
  let n = 0;
  for (; n < 200 && !g.progress().crowned && !g.s.exited; n++) {
    await g.dbg('char prayer 0');
    await g.dbg('char luck 10');
    await ext(g, 'pray');
    await g.settle('y');
    for (let k = 0; k < 4; k++) { await g.keys('s'); await g.settle('y'); }
  }
  check('praying in good standing until crowned', g.progress().crowned === 1, `${n} prayers`);
  await g.close();
}

// ---- a gift for a sacrifice
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char align 200');
  await g.dbg('char level 10');
  const a = await freeAdj(g);
  await g.dbg(`terrain ${a.x} ${a.y} altar:own`);
  await g.dbg(`tp ${a.x} ${a.y}`);
  let n = 0;
  for (; n < 400 && !g.progress().gifts && !g.s.exited; n++) {
    await g.dbg('char luck 10');
    await g.dbg('char prayer 0');
    const L = await add(g, 'newt corpse');
    await ext(g, 'offer');
    await g.settle((r) => (r.data.choices === '' ? L : 'y'));
  }
  check('sacrificing at the own altar until the god gives an artifact: gifts 1, NOTE "gift"',
    g.progress().gifts === 1 && g.notes().includes('gift'), `${n} sacrifices`);
  await g.close();
}

// ---- polymorphing a pile
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  const W = await add(g, 'wand of polymorph');
  for (const d of ['dagger', 'apple', 'rock']) {
    const L = await add(g, d);
    await g.keys('d');
    await g.answer({ ch: L });
    await g.settle('y');
  }
  check('nothing polymorphed yet', g.progress().polypiles === 0);
  await g.keys('z');
  await g.answer({ ch: W });
  await g.answer({ ch: '>' });
  await g.settle('y');
  check('zapping the pile underfoot: polypiles counted, conduct broken',
    g.progress().polypiles > 0 && !(g.progress().conduct & CON.polypileless));
  await g.close();
}

// ---- genocide
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  const L = await add(g, 'uncursed scroll of genocide');
  await g.keys('r');
  await g.answer({ ch: L });
  await g.answer({ text: 'newt' });
  await g.settle('y');
  check('reading genocide and naming newts: one genocide', g.progress().genocides === 1 && !(g.progress().conduct & CON.genocideless));
  await g.close();
}

// ---- ten kinds of trap
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await g.dbg('char god on');
  await g.dbg('char hpmax 500');
  const m = await g.level();
  const h = g.hero();
  const floor = [...m.cells.values()].filter((c) => c.ch === '.' && !(c.x === h.x && c.y === h.y));
  const kinds = ['arrow trap', 'dart trap', 'falling rock trap', 'squeaky board', 'bear trap', 'land mine', 'sleeping gas trap',
    'rust trap', 'fire trap', 'pit', 'spiked pit', 'web', 'magic trap', 'anti-magic field'];
  const trapNotes = () => new Set(g.notes().filter((n) => n.startsWith('trap-')));
  for (let i = 0; i < kinds.length; i++) {
    const c = floor[i];
    // a trap the hero has seen is escaped one time in five: step on it until it goes off
    for (let tries = 0; tries < 12; tries++) {
      const before = trapNotes().size;
      await g.dbg('mon kill all');
      await g.dbg(`trap ${c.x} ${c.y} ${kinds[i]}`);
      await g.dbg(`tp ${c.x} ${c.y}`);
      await g.clear();
      // asleep, stuck or held: wait it out before the next command
      for (let k = 0; k < 30; k++) { await g.keys('s'); await g.clear(); }
      await g.dbg(`trap ${c.x} ${c.y} none`);
      await g.dbg('heal');
      await g.dbg(`tp ${h.x} ${h.y}`);
      await g.clear();
      if (trapNotes().size > before) break;
    }
  }
  check('stepping into traps: a NOTE "trap-<kind>" for at least ten kinds', trapNotes().size >= 10, [...trapNotes()].join(' '));
  await g.close();
}

// ---- a monster turned to stone
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await add(g, 'leather gloves', 'equip');
  const L = await add(g, 'cockatrice corpse');
  await g.keys('w');
  await g.answer({ ch: L });
  await g.settle('y');
  const a = await freeAdj(g);
  await g.dbg(`mon add newt at ${a.x} ${a.y} asleep`);
  await g.dbg('char level 30');
  check('no stoning note before', !g.notes().includes('mon-stoned'));
  for (let i = 0; i < 30 && !g.notes().includes('mon-stoned'); i++) { await g.keys('F' + a.k); await g.settle('y'); }
  check('hitting a newt with a cockatrice corpse: NOTE "mon-stoned"', g.notes().includes('mon-stoned'));
  await g.close();
}

// ---- Excalibur (the Lady of the Lake only blesses the sword of a lawful hero)
{
  const g = await game({ WH_ROLE: 'samurai' });
  await g.dbg('char level 10');
  await g.dbg('char god on');
  let L = await add(g, 'long sword');
  const a = await freeAdj(g);
  let got = false, n = 0;
  for (; n < 300 && !got; n++) {
    await g.dbg('mon kill all');
    await g.dbg('char level 10');
    await g.dbg(`terrain ${a.x} ${a.y} fountain`);
    await g.dbg(`tp ${a.x} ${a.y}`);
    await g.clear();
    await ext(g, 'dip');
    await g.answer({ ch: L });
    if (!/long sword into the fountain/.test(g.req()?.data?.q ?? '')) {
      // a water nymph took the sword: another one
      await g.clear();
      L = await add(g, 'long sword');
      continue;
    }
    got = ids(await g.settle('y', { text: () => 'nothing' })).some((id) => /^From the murky depths, a hand reaches up to bless the sword\./.test(id));
    await g.clear();
  }
  check('dipping a long sword into fountains at level 10: the Excalibur message id', got, `${n} dips`);
  await g.close();
}

// ---- dying
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  const a = await freeAdj(g);
  await g.dbg(`mon add soldier ant at ${a.x} ${a.y} hostile`);
  await g.dbg('char hp 1');
  for (let i = 0; i < 60 && !g.s.exited && !g.last('GAME_END'); i++) {
    await g.keys('s');
    await g.settle((r) => (/Die/.test(r.data.q) ? 'y' : 'n'));
  }
  const end = g.last('GAME_END');
  check('killed by a soldier ant: GAME_END died, the killer named', end && end.how === 'died' && /soldier ant/.test(end.killer) && end.disgrace === 0, JSON.stringify(end));
  await g.close();
}
{
  const g = await game({ WH_ROLE: 'valkyrie' });
  await ext(g, 'quit');
  await g.settle((r) => (/Really quit/.test(r.data.q) ? 'y' : 'n'));
  const end = g.last('GAME_END');
  check('quitting an ordinary game: GAME_END quit in normal mode', end && end.how === 'quit' && end.mode === 'normal', JSON.stringify(end));
  await g.close();
}

const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
/*
 * The debug command line (src/whdebug.c): "#debug" asks for a line, and the
 * action {"a":"debug","line":"..."} runs the same line without asking.
 *
 *   test/native/build.sh && node test/native/debug.test.mjs
 */
import { Session, Game } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const bitCount = (rows) => rows.reduce((n, r) => n + [...r].reduce((m, c) => m + [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4][parseInt(c, 16)], 0), 0);

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const hero = () => { const d = last('INTERACT'); return { x: d.hx, y: d.hy }; };
const status = () => last('STATUS');
const msgsOf = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
/** A debug line as an ACTION; answers the "turn on debug mode?" question with `yn` when it comes. */
async function dbg(line, yn = 'y') {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  let all = [...evs];
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = await answer('PROMPT_YN', { ch: yn });
    else if (r.kind === 'TEXT' || r.kind === 'MENU' || r.kind === 'PROMPT_MENU') evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    else break;
    all = all.concat(evs);
  }
  return all;
}
const shownCells = () => new Game(s.events).cells.size;

await s.type('s');
const before = shownCells();

// ---- debug mode is asked for first, and "n" changes nothing
{
  const evs = await dbg('fullmap on', 'n');
  check('the first command in an ordinary game asks whether to turn debug mode on', evs.some((e) => e.type === 'REQ' && e.kind === 'PROMPT_YN' && /debug mode/i.test(JSON.stringify(e))));
  check('answering no leaves the map as it was', shownCells() === before, `${before} -> ${shownCells()}`);
  check('"help" needs no debug mode and prints the list', (await dbg('help')).some((e) => /fullmap/.test(JSON.stringify(e))));
}

// ---- full map vision
{
  const evs = await dbg('fullmap on');
  check('fullmap on: says so', msgsOf(evs).some((m) => /Full map vision on/.test(m)), msgsOf(evs).join(' | '));
  const state = last('DEBUG');
  check('a DEBUG event reports the state', state && state.debug === true && state.fullmap === true, JSON.stringify(state));
  const g = new Game(s.events);
  const shown = [...g.cells.values()].filter((c) => c.ch && c.ch !== ' ').length;
  check('many more squares are shown than the hero has seen', shown > before * 2, `${before} before, ${shown} now`);
  const L = last('MAP_FRAME').light;
  check('the light data marks every square as in sight and lit', bitCount(L.seen) === 79 * 21 && bitCount(L.lit) === 79 * 21, `${bitCount(L.seen)} seen, ${bitCount(L.lit)} lit`);
  // a monster made far out of sight is shown
  const h = hero();
  const cells = [...g.cells.values()].filter((c) => c.ch === '.' && Math.abs(c.x - h.x) + Math.abs(c.y - h.y) > 25);
  if (cells.length) {
    const c = cells[0];
    await dbg(`mon add newt at ${c.x} ${c.y} asleep`);
    await s.type('s');
    check('a monster far out of sight is on the map', new Game(s.events).ch(c.x, c.y) === ':', `<${c.x},${c.y}> shows "${new Game(s.events).ch(c.x, c.y)}"`);
    await dbg(`mon kill ${c.x} ${c.y}`);
    await s.type('s');
    check('and gone once removed', new Game(s.events).ch(c.x, c.y) !== ':');
  } else check('a far floor square to put a monster on', false);
  const off = await dbg('fullmap off');
  check('fullmap off: says so and reports it', msgsOf(off).some((m) => /Full map vision off/.test(m)) && last('DEBUG').fullmap === false);
  await s.type('s');
  check('with it off the light data is the hero\'s own sight again', bitCount(last('MAP_FRAME').light.seen) < 79 * 21);
}

// ---- moving the hero
{
  const g = new Game(s.events), h = hero();
  const far = [...g.cells.values()].filter((c) => c.ch === '.' && Math.abs(c.x - h.x) + Math.abs(c.y - h.y) > 10)[0];
  await dbg(`tp ${far.x} ${far.y}`);
  check('tp x y puts the hero there', hero().x === far.x && hero().y === far.y, JSON.stringify(hero()));
  const evs = await dbg('tp 0 0');
  check('tp off the map is refused', hero().x === far.x && msgsOf(evs).some((m) => /Usage|solid/.test(m)));
}

// ---- the hero's numbers
{
  await dbg('char level 14');
  check('char level 14', status().level === 14 || status().xl === 14 || /14/.test(JSON.stringify(status())), JSON.stringify(status()).slice(0, 200));
  await dbg('char hpmax 300'); await dbg('char hp 250');
  const st = status();
  check('char hp / hpmax', st.hp === 250 && st.hpmax === 300, `hp ${st.hp}/${st.hpmax}`);
  await dbg('char gold 1234');
  check('char gold', status().gold === 1234 || /1234/.test(JSON.stringify(status())), JSON.stringify(status()).slice(0, 200));
  const evs = await dbg('char intrinsic telepathy on');
  check('char intrinsic', msgsOf(evs).some((m) => /telepathy on/.test(m)));
  check('an unknown number is refused with the usage', msgsOf(await dbg('char speed 9')).some((m) => /Unknown|Usage/.test(m)));
}

// ---- monsters
{
  const evs = await dbg('mon add killer bee 3 tame');
  check('mon add <name> <n> tame', msgsOf(evs).some((m) => /3 killer bees made/.test(m)), msgsOf(evs).join(' | '));
  const list = await dbg('mon list');
  check('mon list shows them', /killer bee/.test(JSON.stringify(list)) && /tame/.test(JSON.stringify(list)));
  const k = await dbg('mon kill killer bee');
  check('mon kill <name> removes them all', msgsOf(k).some((m) => /3 monsters removed/.test(m)), msgsOf(k).join(' | '));
  check('an unknown monster name is refused', msgsOf(await dbg('mon add flumph')).some((m) => /No monster is called/.test(m)));
}

// ---- the pack
{
  const evs = await dbg('item add blessed +3 silver saber');
  check('item add: as a wish', /silver saber/.test(JSON.stringify(evs)), msgsOf(evs).join(' | '));
  const e2 = await dbg('item equip +2 dwarvish iron helm');
  check('item equip wears it', /dwarvish iron helm.*being worn|hard hat.*being worn/.test(JSON.stringify(e2)), msgsOf(e2).join(' | '));
  const letter = (JSON.stringify(e2).match(/([a-zA-Z]) - [^"]*(?:dwarvish iron helm|hard hat)/) || [])[1];
  if (letter) {
    const e3 = await dbg(`item set ${letter} enchant 5`);
    check('item set <letter> enchant', /\+5/.test(JSON.stringify(e3)), msgsOf(e3).join(' | '));
    const e4 = await dbg(`item del ${letter}`);
    check('item del takes a worn thing off and removes it', msgsOf(e4).some((m) => /Gone/.test(m)));
  } else check('the helm has an inventory letter', false, JSON.stringify(e2).slice(0, 300));
  check('nonsense is refused', msgsOf(await dbg('item add qqqzzz')).some((m) => /Nothing fits/.test(m)));
}

// ---- the map
{
  const h = hero(), g = new Game(s.events);
  const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: h.x + dx, y: h.y + dy })).find((p) => g.ch(p.x, p.y) === '.');
  if (spot) {
    await dbg(`terrain ${spot.x} ${spot.y} fountain`);
    await s.type('s');
    check('terrain x y fountain', new Game(s.events).ch(spot.x, spot.y) === '{', `shows "${new Game(s.events).ch(spot.x, spot.y)}"`);
    await dbg(`terrain ${spot.x} ${spot.y} lava`);
    await s.type('s');
    check('terrain x y lava', new Game(s.events).ch(spot.x, spot.y) === '}', `shows "${new Game(s.events).ch(spot.x, spot.y)}"`);
    await dbg(`terrain ${spot.x} ${spot.y} floor`);
    const t = await dbg(`trap ${spot.x} ${spot.y} pit`);
    await s.type('s');
    check('trap x y pit', new Game(s.events).ch(spot.x, spot.y) === '^', `shows "${new Game(s.events).ch(spot.x, spot.y)}"; ${msgsOf(t).join(' | ')}`);
    await dbg(`trap ${spot.x} ${spot.y} none`);
    await s.type('s');
    check('trap x y none', new Game(s.events).ch(spot.x, spot.y) === '.');
  } else check('a floor square next to the hero', false);
  check('own square cannot become rock', msgsOf(await dbg('terrain here stone')).some((m) => /own square/.test(m)));
}

// ---- levels
{
  await dbg('level oracle');
  await s.type('s');
  check('level oracle: the Oracle\'s centre is on the map once mapped', (await dbg('map'), await s.type('s'), new Game(s.events).text().includes('{')), '');
  const d1 = JSON.stringify(status());
  await dbg('level Val-goal');
  await s.type('s');
  check('level Val-goal crosses into the quest branch', JSON.stringify(status()) !== d1, JSON.stringify(status()).slice(0, 160));
  check('an unknown level name is refused', msgsOf(await dbg('level nowhere')).some((m) => /No level is called/.test(m)));
}

// ---- "#debug" asks for the line
{
  await s.send('k 35'); // '#'
  // the extended command's name first, then the line
  await answer('GETLIN', { text: 'debug' });
  const r = req();
  const asked = r && r.kind === 'GETLIN' && /Debug command/.test(r.data.prompt);
  check('#debug asks for a command line', !!asked, JSON.stringify(r || {}).slice(0, 200));
  if (asked) {
    const evs = await answer('GETLIN', { text: 'char luck 5' });
    check('and runs it', msgsOf(evs).some((m) => /luck set to 5/.test(m)), msgsOf(evs).join(' | '));
  }
}

// ---- level flags say what they were set to; levels that name things after
// past players (Medusa's statues, the Valley's ghosts and corpses) arrive
// without "Program in disorder!" in a game that has no record of past players
{
  let m = msgsOf(await dbg('level flag noteleport on'));
  check('level flag ... on says on', m.some((t) => /noteleport on\./.test(t)), m.join(' | '));
  m = msgsOf(await dbg('level flag noteleport off'));
  check('level flag ... off says off', m.some((t) => /noteleport off\./.test(t)), m.join(' | '));
  for (const name of ['medusa', 'valley']) {
    m = msgsOf(await dbg('level ' + name));
    check(`level ${name}: no "Program in disorder!"`, !m.some((t) => /disorder|record file|rnd\(0\)/.test(t)), m.slice(-4).join(' | '));
  }
}

// ---- "level" goes where the rules would refuse: the elemental planes without
// the Amulet, and past the quest's first level without the leader's leave
{
  const where = async () => msgsOf(await dbg('level info')).at(-1) || '';
  await dbg('level sanctum'); await dbg('level earth');
  check('level earth from Gehennom arrives on the Plane of Earth', /earth/.test(await where()), await where());
  await dbg('level astral');
  check('level astral arrives on the Astral Plane', /astral/.test(await where()), await where());
  await dbg('level Val-strt'); await dbg('level Val-goal');
  check('level Val-goal from the quest home arrives', /Val-goal/.test(await where()), await where());
  await dbg('level 2');
  check('and back to the main dungeon', /Dungeons of Doom, level 2/.test(await where()), await where());
}

await s.close();
const ok = checks.every(Boolean);
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(ok ? 0 : 1);

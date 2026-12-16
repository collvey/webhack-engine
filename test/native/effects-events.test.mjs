#!/usr/bin/env node
/*
 * MISSILE and REVEAL (include/whnote.h): what the effects of a client are
 * played from (collvey/webhack-client#127, collvey/WebHack-Trailer#36).
 *
 *   test/native/build.sh && node test/native/effects-events.test.mjs
 */
import { Session, Game, ESC } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const hero = () => { const d = last('INTERACT'); return { x: d.hx, y: d.hy }; };
const msgsOf = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  let all = [...evs];
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = await answer('PROMPT_YN', { ch: 'y' });
    else break;
    all = all.concat(evs);
  }
  return all;
}
/** Type keys one by one (each as the answer when a question is open); every event they caused. */
async function type(text) {
  let all = [];
  for (const ch of text) all = all.concat(await s.type(ch));
  // --More-- and other waits
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r || r.kind === 'PROMPT_YN') break;
    all = all.concat(await s.send(ESC));
  }
  return all;
}
const of = (evs, kind) => evs.filter((e) => e.kind === kind).map((e) => e.data);
/** The letter the engine gave the last thing added to the pack ("x - 20 arrows."). */
const letterOf = (evs, re) => { const m = msgsOf(evs).map((t) => re.exec(t)).find(Boolean); return m && m[1]; };

await dbg('char god on');
await dbg('mon kill kitten');
await dbg('mon kill little dog');
await dbg('light on');

// A straight run of floor from the hero: three squares in one of the four directions.
const DIRS = [['l', 1, 0], ['h', -1, 0], ['j', 0, 1], ['k', 0, -1]];
const h0 = hero();
const run = (dx, dy) => { const g = new Game(s.events); let n = 0; while (n < 8 && g.ch(h0.x + dx * (n + 1), h0.y + dy * (n + 1)) === '.') n++; return n; };
const inMap = ([, ax, ay]) => { const x = h0.x + ax * 4, y = h0.y + ay * 4; return x > 1 && x < 78 && y > 1 && y < 20; };
const [key, dx, dy] = DIRS.filter(inMap).map((d) => [...d, run(d[1], d[2])]).sort((a, b) => b[3] - a[3])[0];
// a small room: make the run four squares long (the level is random)
for (let n = run(dx, dy) + 1; n <= 4; n++) {
  const x = h0.x + dx * n, y = h0.y + dy * n;
  if (x > 1 && x < 78 && y > 1 && y < 20) await dbg(`terrain ${x} ${y} floor`);
}
await dbg('light on');
const len = run(dx, dy);
check('a run of at least three squares from the hero', len >= 3, `${len} squares to "${key}"`);

// ---- a thrown dagger that reaches a monster
{
  const tx = h0.x + dx * 3, ty = h0.y + dy * 3;
  await dbg(`mon add yellow mold 1 at ${tx} ${ty} asleep`);
  await dbg(`mon set ${tx} ${ty} hp 500`);
  const evs = await type('tb' + key);
  const m = of(evs, 'MISSILE');
  check('throwing a dagger sends one MISSILE', m.length === 1, JSON.stringify(m));
  const e = m[0] || {};
  check('how is "throw", from the hero\'s square', e.how === 'throw' && e.from?.[0] === h0.x && e.from?.[1] === h0.y, JSON.stringify(e));
  check('the cells run from the square next to the hero to the monster', e.cells?.length === 3 && e.cells[0][0] === h0.x + dx && e.cells[0][1] === h0.y + dy && e.cells[2][0] === tx && e.cells[2][1] === ty, JSON.stringify(e.cells));
  check('hit is 0 or 1 when it reached a monster', e.hit === 0 || e.hit === 1, `hit ${e.hit}; ${msgsOf(evs).join(' | ')}`);
  const missed = msgsOf(evs).some((t) => /misses/.test(t));
  check('hit agrees with the message', (e.hit === 0) === missed, `hit ${e.hit}; ${msgsOf(evs).join(' | ')}`);
  check('the glyph is an object\'s', typeof e.glyph === 'number' && e.glyph > 0, String(e.glyph));
  const order = evs.map((x) => x.kind);
  check('MISSILE comes before the map frame that follows it', order.indexOf('MISSILE') >= 0 && order.indexOf('MISSILE') < order.lastIndexOf('MAP_FRAME'), order.join(','));
}

// ---- a volley from a bow: one MISSILE each, "fire" with the launcher
{
  const add = await dbg('item add 30 +0 arrows');
  const arrows = letterOf(add, /^(\w) - .*arrows/);
  await dbg('item equip +0 bow');
  let seen = [];
  let texts = [];
  for (let i = 0; i < 6; i++) {
    await dbg('mon kill newt'); await dbg('mon kill jackal'); await dbg('mon kill sewer rat'); await dbg('mon kill grid bug');
    const evs = await type('f' + (last('INTERACT') && i === 0 ? arrows : '') + key);
    seen = seen.concat(of(evs, 'MISSILE'));
    if (process.env.TRACE) console.log(i, JSON.stringify(of(evs, 'MISSILE')), msgsOf(evs).join(' / '), evs.filter((e) => e.type === 'REQ').map((e) => e.kind + ':' + (e.data?.prompt || e.prompt || '')).join(','));
    texts = texts.concat(msgsOf(evs));
  }
  check('shooting arrows sends one MISSILE for each arrow', seen.length === texts.filter((t) => /arrow (hits|misses)/.test(t)).length && seen.length >= 6, `${seen.length} in 6 shots (arrows are "${arrows}")`);
  check('each is "fire" with launcher "bow"', seen.length > 0 && seen.every((e) => e.how === 'fire' && e.launcher === 'bow'), JSON.stringify(seen[0]));
  check('each ends on the monster\'s square with hit 0 or 1', seen.every((e) => e.cells.length === 3 && (e.hit === 0 || e.hit === 1)), JSON.stringify(seen.map((e) => [e.cells.length, e.hit])) + ' ' + texts.join(' | '));
  const hits = seen.filter((e) => e.hit === 1).length, misses = seen.filter((e) => e.hit === 0).length;
  const saidMiss = texts.filter((t) => /misses/.test(t)).length;
  check('as many hit 0 as "misses" messages', misses === saidMiss, `${hits} hit, ${misses} missed, ${saidMiss} "misses" lines`);
}

// ---- a missile that meets nobody has no "hit"
{
  const side = DIRS.filter((d) => d[0] !== key && inMap(d)).map((d) => [...d, run(d[1], d[2])]).sort((a, b) => b[3] - a[3])[0];
  for (let n = side[3] + 1; n <= 2; n++) await dbg(`terrain ${h0.x + side[1] * n} ${h0.y + side[2] * n} floor`);
  const evs = await type('f' + side[0]);
  const m = of(evs, 'MISSILE');
  check('an arrow shot at nobody: MISSILE without "hit"', m.length >= 1 && m.every((e) => e.hit === undefined), JSON.stringify(m));
}

// ---- secret door detection
{
  const add = await dbg('item add wand of secret door detection');
  const wand = letterOf(add, /^(\w) - /);
  // whatever the level itself hides near the hero is found first
  let evs = await type('z' + wand);
  let r = of(evs, 'REVEAL');
  check('zapping sends one REVEAL "secret"', r.length === 1 && r[0].kind === 'secret', JSON.stringify(r));
  // a hidden door in the wall at the end of the run, a hidden passage beyond another wall
  const h = hero();
  const gm = new Game(s.events);
  const wallOf = ([, ax, ay]) => { let x = h.x, y = h.y, n = 0; while (gm.ch(x + ax, y + ay) === '.' && n++ < 12) { x += ax; y += ay; } return { x: x + ax, y: y + ay, ch: gm.ch(x + ax, y + ay) }; };
  const wall = DIRS.filter((d) => d[0] !== key).map(wallOf).find((w) => '|-'.includes(w.ch) && Math.max(Math.abs(w.x - h.x), Math.abs(w.y - h.y)) <= 7);
  check('a wall within reach of the wand', !!wall, JSON.stringify(DIRS.map(wallOf)));
  const wx = wall?.x, wy = wall?.y;
  const said = msgsOf(await dbg(`terrain ${wx} ${wy} sdoor`));
  check('the debug line can hide a door in a wall', said.some((t) => /is now sdoor/.test(t)) && !said.some((t) => /disorder|wall_angle/.test(t)), said.join(' | '));
  check('it still looks like the wall', new Game(s.events).ch(wx, wy) === wall.ch, new Game(s.events).ch(wx, wy));
  evs = await type('z' + wand);
  r = of(evs, 'REVEAL');
  check('with a hidden door in range: its square', r.length === 1 && r[0].kind === 'secret' && r[0].cells.length === 1 && r[0].cells[0][0] === wx && r[0].cells[0][1] === wy, JSON.stringify(r) + ` (door at ${wx},${wy}) ` + msgsOf(evs).join(' | '));
  check('the door is shown after it', new Game(s.events).ch(wx, wy) === '+', new Game(s.events).ch(wx, wy));
  r = of(await type('z' + wand), 'REVEAL');
  check('zapping again with nothing left hidden: REVEAL "secret" with no cells', r.length === 1 && r[0].kind === 'secret' && r[0].cells.length === 0, JSON.stringify(r));
}

// ---- object detection
{
  await dbg('level 3');
  const add = await dbg('item add blessed potion of object detection');
  const potion = letterOf(add, /^(\w) - /);
  const evs = await type('q' + potion);
  const r = of(evs, 'REVEAL');
  check('quaffing object detection: REVEAL "objects" with the squares', r.length === 1 && r[0].kind === 'objects' && r[0].cells.length >= 1, JSON.stringify(r).slice(0, 200) + ' ' + msgsOf(evs).join(' | '));
  check('every square it names is on the map', !!r[0] && r[0].cells.every(([x, y]) => x >= 1 && x < 80 && y >= 0 && y < 21), '');
  // the engine then lets the player look over the map: leave that
  for (let i = 0; i < 4 && last('GETPOS')?.active; i++) await s.send(ESC);
  check('the look-over is left', !last('GETPOS')?.active, JSON.stringify(last('GETPOS')));
}

// ---- light
{
  await dbg('light off');
  const add = await dbg('item add uncursed scroll of light');
  const scroll = letterOf(add, /^(\w) - /);
  const evs = await type('r' + scroll);
  const r = of(evs, 'REVEAL');
  const h = hero();
  check('reading light in the dark: REVEAL "light" with squares around the hero', r.length === 1 && r[0].kind === 'light' && r[0].cells.length >= 9 && r[0].cells.some(([x, y]) => x === h.x && y === h.y), JSON.stringify(r).slice(0, 160) + ' ' + msgsOf(evs).join(' | '));
  const again = of(await type('r' + letterOf(await dbg('item add uncursed scroll of light'), /^(\w) - /)), 'REVEAL');
  check('reading it again where it is lit: no squares', again.length === 1 && again[0].cells.length === 0, JSON.stringify(again).slice(0, 120));
}

// ---- an explosion
{
  await dbg('heal');
  let evs;
  const oil = letterOf(await dbg('item add 3 uncursed potions of oil'), /^(\w) - /);
  // a lit potion of oil thrown at a wall explodes where it lands
  evs = await type('a' + oil);
  const lit = msgsOf(evs).join(' | ');
  const flask = letterOf(evs, /^(\w) - .*\(lit\)/) ?? oil;
  evs = await type('t' + flask + key);
  const ex = of(evs, 'EXPLODE');
  check('a lit potion of oil that shatters: EXPLODE "fiery" with its square', ex.length === 1 && ex[0].kind === 'fiery' && typeof ex[0].x === 'number' && typeof ex[0].y === 'number', JSON.stringify(ex) + ' ' + lit + ' || ' + msgsOf(evs).join(' | '));
  const order = evs.map((x) => x.kind);
  check('the missile comes before its explosion', order.indexOf('MISSILE') >= 0 && order.indexOf('MISSILE') < order.indexOf('EXPLODE'), order.join(','));
}

await s.close();
const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
/*
 * collvey/webhack-engine#45: play the compulsory route of the tutorial
 * (stations 1-12 of dat/tut-1.des) on the native engine, with keys only, and
 * check what the tutorial game promises along the way.
 *
 *   test/native/build.sh && node test/native/tutorial-route.test.mjs [role]
 *
 * The route adapts to what the level rolled: doors that are locked half of
 * the time, kicks and searches that take several tries, traps on four of five
 * squares. Exit status 0 = every check passed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session, Game } from './lib.mjs';
const CTRL_D = String.fromCharCode(4), ESC = String.fromCharCode(27);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const role = process.argv[2] || 'valkyrie';
const OFF = 3; // a map coordinate of tut-1.des is level square (x+3, y+3)

const des = fs.readFileSync(path.join(root, 'dat/tut-1.des'), 'utf8');
const MAP = des.slice(des.indexOf('\nMAP\n') + 5, des.indexOf('\nENDMAP')).split('\n');
const DOORS = new Set(['2,6', '5,10', '10,9', '15,10', '18,13', '20,3', '38,6', '46,11', '40,15', '50,16', '35,9', '33,16']);

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const s = new Session({ WH_TUTORIAL: '1', WH_ROLE: role, WH_NAME: 'Tester', WH_GAME_MODE: 'first-time' });
let last = await s.start();
const log = [];
const note = (evs) => { for (const e of evs) if (e.kind === 'MESSAGE') log.push(e.data.text); return evs; };
note(last);
const send = async (line) => { last = note(await s.send(line)); return last; };
/** Type characters one by one (keys, or answers to the engine's questions). */
const type = async (text) => { for (const ch of text) last = note(await s.type(ch)); return last; };
const said = (evs, re) => evs.some((e) => e.kind === 'MESSAGE' && re.test(e.data.text));
const pos = () => { const i = s.events.filter((e) => e.kind === 'INTERACT').at(-1).data; return { x: i.hx - OFF, y: i.hy - OFF }; };
const interact = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
const status = () => s.events.filter((e) => e.kind === 'STATUS').at(-1).data;
const shown = (mx, my) => new Game(s.events).ch(mx + OFF, my + OFF);

const DIRS = { h: [-1, 0], l: [1, 0], k: [0, -1], j: [0, 1], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
const blocked = new Set(); // squares to keep off (found traps)
const opened = new Set(); // secret doors found
function walkable(x, y) {
  const c = (MAP[y] || '')[x];
  if (blocked.has(`${x},${y}`)) return false;
  return c === '.' || c === '#' || c === '+' || (c === 'S' && opened.has(`${x},${y}`));
}
const isDoor = (x, y) => DOORS.has(`${x},${y}`) || (MAP[y] || '')[x] === 'S';
function route(from, to) {
  const key = (p) => `${p.x},${p.y}`;
  const prev = new Map([[key(from), null]]);
  const q = [from];
  while (q.length) {
    const p = q.shift();
    if (p.x === to.x && p.y === to.y) break;
    for (const [d, [dx, dy]] of Object.entries(DIRS)) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (prev.has(key(n))) continue;
      if (!walkable(n.x, n.y) && !(n.x === to.x && n.y === to.y)) continue;
      if (dx && dy && (isDoor(p.x, p.y) || isDoor(n.x, n.y))) continue; // no diagonals through doors
      if (dx && dy && !walkable(p.x + dx, p.y) && !walkable(p.x, p.y + dy) && false) continue;
      prev.set(key(n), { p, d });
      q.push(n);
    }
  }
  const steps = [];
  for (let at = prev.get(key(to)), k = to; at; k = at.p, at = prev.get(key(k))) steps.unshift({ d: at.d, to: k });
  if (!steps.length && !(from.x === to.x && from.y === to.y)) throw new Error(`no route ${key(from)} -> ${key(to)}`);
  return steps;
}
const kicks = { n: 0 };
/** Walk to a map square, opening and kicking doors on the way. */
async function go(x, y) {
  for (let guard = 0; guard < 400; guard++) {
    const p = pos();
    if (p.x === x && p.y === y) return;
    const step = route(p, { x, y })[0];
    await type(step.d);
    if (said(last, /^This door is locked/)) {
      for (let i = 0; i < 80 && !said(last, /crashes open|shatters to pieces/); i++) {
        await type(CTRL_D + step.d);
        kicks.n++;
      }
    }
  }
  throw new Error(`could not reach ${x},${y}; at ${JSON.stringify(pos())}; last messages: ${log.slice(-4).join(' | ')}`);
}

// --- the start -------------------------------------------------------------
check('the hero starts on the "Move around" engraving at map (9,3)', pos().x === 9 && pos().y === 3, JSON.stringify(pos()));
check('station 1 engraving is read on arrival', log.some((m) => /Move around with the arrow keys/.test(m)));
check('the pack is empty', status().wt === 0 && status().gold === 0, `wt ${status().wt}, gold ${status().gold}`);
check('no "Book of ..." intro', !log.some((m) => /It is written in the Book of/.test(m)));
await type('i');
check('inventory command reports nothing carried', said(last, /^Not carrying anything/) || !last.some((e) => e.kind === 'MENU_ITEM'));
await type(ESC);
check('there is no pet next to the hero', !interact().adj.some((a) => a.k === 'pet'));

// --- 2: the diagonal zigzag ---------------------------------------------
await go(5, 2);
check('station 2 engraving', log.some((m) => /Move diagonally with Shift\+arrow keys/.test(m)));
await go(2, 5);
check('the zigzag is passable only diagonally and leads to (2,5)', pos().x === 2 && pos().y === 5);

// --- 3: the door ------------------------------------------------------------
check('station 3 engravings', log.some((m) => /Some actions may require multiple tries/.test(m)) && log.some((m) => /Open the door by moving into it/.test(m)));
await go(2, 7);
check('the closed door at (2,6) opens by walking into it', log.some((m) => /^The door opens\./.test(m)));
check('"Close the door" engraving beyond it', log.some((m) => /Close the door with 'c'/.test(m)));

// --- the early exit is hidden and its portal is already displayed ------------
await go(5, 9);
check('station 4 engraving', log.some((m) => /This door is locked\. Kick it with Ctrl-D/.test(m)));
// --- 4: the locked door -------------------------------------------------------
await go(5, 12);
check('the locked door at (5,10) had to be kicked open', kicks.n > 0 && log.some((m) => /crashes open|shatters to pieces/.test(m)), `${kicks.n} kicks`);
check('station 5 engraving', log.some((m) => /Look around the map with ';'/.test(m)));
// --- 5: farlook at the fountain that replaces 5.0's lava wall --------------------
check('the gallery shows a fountain at (5,15), lava at (7,15), pool at (2,12)', shown(5, 15) === '{' && shown(7, 15) === '}' && shown(2, 12) === '}', `${shown(5, 15)} ${shown(7, 15)} ${shown(2, 12)}`);

// --- 6: searching ---------------------------------------------------------
await go(10, 13);
check('station 6 engraving', log.some((m) => /Use 's' to search for secret doors/.test(m)));
check('no automatic searching: the secret door at (10,12) is still hidden', shown(10, 12) !== '+' && shown(10, 12) !== '|' ? shown(10, 12) === '-' : false, `shows '${shown(10, 12)}'`);
let searches = 0;
for (; searches < 200 && !said(last, /You find a hidden door/); searches++) await type('s');
check('searching finds the hidden door', said(last, /You find a hidden door/) || log.some((m) => /You find a hidden door/.test(m)), `${searches} searches`);
opened.add('10,12');

// --- 7: the dark corridor -----------------------------------------------------
await go(10, 10);
check('station 7 engraving', log.some((m) => /Behind this door is a dark corridor/.test(m)));
await go(15, 11);
check('through the dark corridor to (15,11)', pos().x === 15 && pos().y === 11);

// --- 8: traps -------------------------------------------------------------
check('station 8 engraving', log.some((m) => /There are four traps next to you/.test(m)));
const spots = [[14, 11], [14, 12], [15, 12], [16, 12], [16, 11]];
check('the four traps are not displayed before searching', spots.every(([x, y]) => shown(x, y) !== '^'));
for (let i = 0; i < 300 && spots.filter(([x, y]) => shown(x, y) === '^').length < 4; i++) await type('s');
const traps = spots.filter(([x, y]) => shown(x, y) === '^');
check('searching reveals exactly four traps around (15,11)', traps.length === 4, traps.map((t) => t.join(',')).join(' '));
// kind 4 is a squeaky board (can be disarmed), 8 a sleeping gas trap (cannot)
const adjTraps = interact().adj.filter((a) => a.k === 'trap');
check('INTERACT lists the four as adjacent traps, #untrap on the squeaky boards only', adjTraps.length === 4 && adjTraps.every((a) => [4, 8].includes(a.t) && a.acts.includes('untrap') === (a.t === 4)), JSON.stringify(adjTraps.map((a) => [a.t, a.acts])));
check('they are sleeping gas traps or squeaky boards', log.filter((m) => /^You find an? (sleeping gas trap|squeaky board)/.test(m)).length >= 4 && !log.some((m) => /^You find an? (?!sleeping gas trap|squeaky board|hidden door)/.test(m)), log.filter((m) => /^You find/.test(m)).join(' | '));
for (const [x, y] of traps) blocked.add(`${x},${y}`);
blocked.add('15,16'); // the web

// --- 9: pick up and wear ----------------------------------------------------
await go(19, 14);
check('station 9 engraving', log.some((m) => /Pick up items with ','/.test(m)));
await type(',');
const armour = role === 'monk' ? /leather gloves|pair of .*gloves/ : /leather armor/;
check(`picking up gives item a: ${role === 'monk' ? 'gloves (Monk)' : 'leather armor'}`, said(last, /^a - /) && last.some((e) => e.kind === 'MESSAGE' && armour.test(e.data.text)), log.at(-1));
await type('W');
await type('a');
for (let i = 0; i < 8 && !said(last, /You finish your dressing maneuver|You are now wearing/); i++) await type('s');
check('the armour is worn (AC went down)', status().ac < 10, `AC ${status().ac}`);

// --- 10: wield --------------------------------------------------------------
await go(21, 15);
await type(',');
check('picking up the dagger gives item b', said(last, /^b - .*dagger/), log.at(-1));
await type('w');
await type('b');
check('the dagger is wielded', said(last, /dagger \(weapon in hand\)/), log.at(-1));

// --- 11: melee ---------------------------------------------------------------
await go(23, 14);
check('station 11 engraving', log.some((m) => /Hit monsters by walking into them/.test(m)));
const foe = () => interact().adj.find((a) => a.dx === 0 && a.dy === 1);
check('a jackal waits at (23,15), awake and hostile', /jackal/.test(foe()?.n || '') && foe()?.k === 'hostile', JSON.stringify(interact().adj.filter((a) => a.k !== 'floor' && a.k !== 'wall')));
// collvey/webhack-engine#59: it stands still and does not strike while the hero waits beside it
{
  const hp0 = status().hp, n0 = log.length;
  await type('n50s');
  check('fifty turns beside it: it has not moved and has not attacked', /jackal/.test(foe()?.n || '') && status().hp === hp0 && !log.slice(n0).some((m) => /jackal (bites|misses)|You (dodge|are hit)/i.test(m)), log.slice(n0).join(' | ').slice(-160));
}
// a thrown dagger and a kick do not touch it
{
  const n0 = log.length;
  await type('tbj');
  check('a thrown dagger misses it', log.slice(n0).some((m) => /misses the jackal/.test(m)) && /jackal/.test(foe()?.n || ''), log.slice(n0).join(' | '));
  const n1 = log.length;
  await type(CTRL_D + 'j');
  check('a kick misses it', log.slice(n1).some((m) => /You miss the jackal/.test(m)) && /jackal/.test(foe()?.n || ''), log.slice(n1).join(' | '));
  // the dagger lies on the jackal's square or bounced: fight on with whatever is in hand
}
// the fight goes the same way for everyone: hit, hit, miss, kill
{
  const outcome = [];
  for (let i = 0; i < 4; i++) {
    const n0 = log.length;
    await type('Fj');
    const said = log.slice(n0).join(' | ');
    outcome.push(/You kill the jackal/.test(said) ? 'kill' : /You miss the jackal/.test(said) ? 'miss' : /You (hit|kick|strike|smite|bash|thrust|slash|stab|punch|bludgeon|whack) the jackal|jackal/.test(said) ? 'hit' : `? ${said}`);
  }
  check('four blows: hit, hit, miss, kill', outcome.join(',') === 'hit,hit,miss,kill', outcome.join(',') + (process.env.DBG ? ' <- ' + log.slice(-16).join(' | ') : ''));
  check('the jackal is gone and the way is free', !/jackal/.test(foe()?.n || ''));
}

// --- the tutorial rules over the whole route ---------------------------------
check('no monster other than the jackal was ever met', !log.some((m) => /You (kill|hit|miss) (?!the jackal|it)/.test(m)));
// collvey/webhack-engine#61: a tutorial game can be saved; S asks as in any game ("no" here)
await type('S');
check('S asks whether to save, as in any game', last.some((e) => e.type === 'REQ' && e.kind === 'PROMPT_YN' && /Really save\?/.test(e.data.q)) && !log.some((m) => /nothing to save/i.test(m)), JSON.stringify(last.filter((e) => e.type === 'REQ')));
await type('n');

// --- 12: graduation ------------------------------------------------------------
await go(26, 16);
check('station 12 engravings', log.some((m) => /Now you know the very basics/.test(m)) && log.some((m) => /Step into this portal to leave the tutorial/.test(m)));
check('the exit portal at (27,16) is displayed without searching', shown(27, 16) === '^', `shows '${shown(27, 16)}'`);
// collvey/webhack-client#114: the portal asks first; "no" keeps the hero in the tutorial
await type('l');
const asked = () => last.some((e) => e.type === 'REQ' && e.kind === 'PROMPT_YN' && /Leave the tutorial and start the real game\?/.test(e.data.q));
check('stepping into the portal sends NOTE tutorial-portal and asks whether to leave', asked() && s.events.some((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-portal'), JSON.stringify(last.filter((e) => e.type === 'REQ').map((e) => e.data)));
await type('n');
check('"no": the hero stays in the tutorial, standing on the portal, and is told how to leave later', !s.exited && pos().x === 27 && pos().y === 16 && !s.events.some((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-exit') && log.some((m) => /You stay in the tutorial/.test(m)), JSON.stringify(pos()));
await type('h');
check('the game goes on: the hero can walk off the portal', pos().x === 26 && pos().y === 16, JSON.stringify(pos()));
await type('l');
check('stepping in again asks again', asked());
await type('y');
const code = await s.close();
const exit = s.events.filter((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-exit');
check('"yes" sends NOTE tutorial-exit', exit.length === 1);
check('the engine then exits cleanly, with an EXIT event and status 0', code === 0 && s.events.some((e) => e.kind === 'EXIT'), `status ${code}`);
check('no tombstone and no score were shown', !log.some((m) => /REST IN PEACE|Goodbye|You (died|quit)/i.test(m)));
check('nothing was saved', fs.readdirSync('/nethack_data').every((f) => !/save|record|bon/i.test(f)), fs.readdirSync('/nethack_data').join(' '));

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed (${role}, ${status().turn} turns, ${kicks.n} kicks, ${searches} searches for the door)`);
if (process.env.WH_TRANSCRIPT) fs.writeFileSync(process.env.WH_TRANSCRIPT, log.join('\n') + '\n');
process.exit(failed.length ? 1 : 0);

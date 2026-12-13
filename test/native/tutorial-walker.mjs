/*
 * Shared by the tutorial's native tests: starts a tutorial game, walks the map
 * of dat/tut-1.des with keys, and can play the compulsory route (stations
 * 1-11) quickly so that a test of the later stations starts at (23,16).
 * The same walking code as tutorial-route.test.mjs, which keeps its own copy
 * and checks every station on the way.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session, Game } from './lib.mjs';
export const CTRL_D = String.fromCharCode(4), ESC = String.fromCharCode(27);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OFF = 3; // a map coordinate of tut-1.des is level square (x+3, y+3)

const des = fs.readFileSync(path.join(root, 'dat/tut-1.des'), 'utf8');
export const MAP = des.slice(des.indexOf('\nMAP\n') + 5, des.indexOf('\nENDMAP')).split('\n');
export const DOORS = new Set(['2,6', '5,10', '10,9', '15,10', '18,13', '20,3', '38,6', '46,11', '40,15', '50,16', '35,9', '33,16']);


export async function startWalk(role, env = {}) {
const s = new Session({ WH_TUTORIAL: '1', WH_ROLE: role, WH_NAME: 'Tester', WH_GAME_MODE: 'first-time', ...env });
let last = await s.start();
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}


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


  /** Stations 1-11 without checks: ends at (23,16) with the armour worn and the dagger wielded. */
  async function compulsory() {
    await go(10, 13);
    for (let i = 0; i < 300 && !log.some((m) => /You find a hidden door/.test(m)); i++) await type('s');
    opened.add('10,12');
    await go(15, 11);
    const spots = [[14, 11], [14, 12], [15, 12], [16, 12], [16, 11]];
    for (let i = 0; i < 400 && spots.filter(([x, y]) => shown(x, y) === '^').length < 4; i++) await type('s');
    for (const [x, y] of spots) if (shown(x, y) === '^') blocked.add(`${x},${y}`);
    blocked.add('15,16');
    await go(19, 14);
    await type(',');
    await type('Wa');
    for (let i = 0; i < 8 && !said(last, /You finish your dressing maneuver|You are now wearing/); i++) await type('s');
    await go(21, 15);
    await type(',');
    await type('wb');
    await go(23, 14);
    for (let i = 0; i < 200 && !log.some((m) => /You kill the lichen/.test(m)); i++) await type('Fj');
    await go(23, 16);
  }
  return {
    s, log, checks, check, send, type, said, pos, interact, status, shown, go, kicks, blocked, opened, walkable, compulsory,
    get last() { return last; },
    summary(extra = '') {
      const failed = checks.filter((c) => !c.ok);
      console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed (${role}, ${status().turn} turns${extra})`);
      return failed.length ? 1 : 0;
    },
  };
}

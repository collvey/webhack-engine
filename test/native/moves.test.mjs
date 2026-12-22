#!/usr/bin/env node
/*
 * Monster steps (MOVES) and pet-action notes (collvey/webhack-engine#101).
 *
 *   test/native/build.sh && node test/native/moves.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

const s = new Session({ WH_ROLE: 'valkyrie', WH_RACE: 'human', WH_NAME: 'Tester' });      // human: no infravision, so the dark hides monsters
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const hero = () => { const d = last('INTERACT'); return { x: d.hx, y: d.hy }; };
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  let all = [...evs];
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = await answer('PROMPT_YN', { ch: 'y' });
    else if (r.kind === 'TEXT' || r.kind === 'MENU' || r.kind === 'PROMPT_MENU') evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    else break;
    all = all.concat(evs);
  }
  return all;
}
/** n turns of searching; the events they produced */
async function wait(n) {
  let all = [];
  for (let i = 0; i < n; i++) all = all.concat(await s.type('s'));
  return all;
}
const moves = (evs) => evs.filter((e) => e.kind === 'MOVES').flatMap((e) => e.data.steps);
const notes = (evs, re) => evs.filter((e) => e.kind === 'NOTE' && re.test(e.data.id)).map((e) => e.data);

// ---- steps of the pet walking about in a lit room
{
  const evs = await wait(25);
  const st = moves(evs);
  check('the pet walking about gives steps', st.length >= 5, `${st.length} steps`);
  check('every step is one square', st.every((m) => cheb(m.from, m.to) === 1), JSON.stringify(st.find((m) => cheb(m.from, m.to) !== 1)));
  check('steps carry id, glyph and where it was seen', st.every((m) => m.id > 0 && m.glyph >= 0 && m.seen.length === 2 && (m.seen[0] || m.seen[1])), JSON.stringify(st[0]));
  // MOVES comes before the frame that shows the monster at its new square
  const iMoves = evs.findIndex((e) => e.kind === 'MOVES'), iFrame = evs.findIndex((e, i) => i > iMoves && e.kind === 'MAP_FRAME');
  check('MOVES is sent before the next map frame', iMoves >= 0 && iFrame > iMoves);
  // a step follows on from the one before it for the same monster
  const byId = new Map(); let chained = true;
  for (const m of st) { const p = byId.get(m.id); if (p && (p[0] !== m.from[0] || p[1] !== m.from[1])) chained = false; byId.set(m.id, m.to); }
  check('each monster\'s steps follow on from each other', chained);
}

// ---- a teleport is not a step
{
  const h = hero();
  const evs = await dbg(`tp ${h.x + 3} ${h.y}`);
  check('the hero teleporting gives no monster step longer than one square', moves(evs).every((m) => cheb(m.from, m.to) === 1));
}

// ---- in the dark: steps into and out of sight
{
  await dbg('light off');
  { const h = hero(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) await dbg(`mon add jackal at ${h.x + dx} ${h.y + dy} peaceful`); }      // they wander off into the dark
  let evs = [];
  for (let i = 0; i < 8; i++) {      // until the pet has stepped out of sight and back (it may stay close a while)
    evs = evs.concat(await wait(20));
    const st0 = moves(evs);
    if (st0.some((m) => m.seen[0] && !m.seen[1]) && st0.some((m) => !m.seen[0] && m.seen[1])) break;
  }
  const st = moves(evs);
  const out = st.filter((m) => m.seen[0] && !m.seen[1]), into = st.filter((m) => !m.seen[0] && m.seen[1]);
  check('in a dark room a step out of sight is reported with seen [1,0]', out.length > 0, `${out.length} out, ${into.length} in, ${st.length} in all`);
  check('and one coming into sight with seen [0,1]', into.length > 0);
  check('no step is reported that the hero saw at neither end', st.every((m) => m.seen[0] || m.seen[1]));
  await dbg('light on');
}

// ---- a pet fighting: pet-hit / pet-miss / pet-kill with where the pet stands
{
  await dbg('mon kill all');
  const pets = s.events.filter((e) => e.kind === 'MOVES').flatMap((e) => e.data.steps).filter((m) => m.glyph >= 381);
  const pet = pets.at(-1)?.to;
  let evs = [];
  if (pet) {
    await dbg(`mon add jackal at ${pet[0] + 1} ${pet[1]} hostile`);
    await dbg(`mon add jackal at ${pet[0]} ${pet[1] + 1} hostile`);
    evs = await wait(20);
  }
  const fights = notes(evs, /^pet-(hit|miss|kill)$/);
  check('a pet next to hostile monsters attacks them: pet-hit / pet-miss / pet-kill notes', fights.length > 0, `${fights.length}: ${[...new Set(fights.map((n) => n.id))].join(', ')}`);
  // next to it in melee; a miss is never from a distance (a pet that cannot reach does nothing)
  const odd = fights.find((n) => typeof n.fx !== 'number' || (n.id === 'pet-miss' && cheb([n.fx, n.fy], [n.x, n.y]) > 1));
  check('the note is at the monster attacked, with the pet\'s square', fights.length > 0 && !odd, JSON.stringify(odd ?? fights[0]));
  check('most of them are from the square next to it', fights.filter((n) => cheb([n.fx, n.fy], [n.x, n.y]) <= 1).length >= fights.length / 2);
  check('the note carries the pet\'s glyph', fights.every((n) => n.glyph >= 381));
}

// ---- a pet eating what the hero drops
{
  await dbg('mon kill all');
  const said = (await dbg('item add 3 tripe rations')).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
  const tripe = said.map((t) => /^([a-zA-Z]) - .*tripe/.exec(t)?.[1]).find(Boolean);
  let evs = [];
  if (tripe) {
    evs = evs.concat(await s.send('a ' + JSON.stringify({ a: 'drop', inv: tripe })));
    const h = hero();      // a pet does not eat what lies under the hero: step away from it
    for (const dx of [2, -2, 1, -1]) { const e = await dbg(`tp ${h.x + dx} ${h.y}`); evs = evs.concat(e); if (hero().x !== h.x) break; }
    for (let i = 0; i < 6 && !notes(evs, /^pet-eat$/).length; i++) evs = evs.concat(await wait(15));
  }
  const eat = notes(evs, /^pet-eat$/);
  check('a pet eating gives pet-eat at the food\'s square', eat.length > 0, `${eat.length}${tripe ? '' : ' (no tripe in the pack)'}`);
}

const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
s.close?.();
process.exit(failed ? 1 : 0);

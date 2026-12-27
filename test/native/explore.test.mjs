#!/usr/bin/env node
/*
 * Auto-explore (src/whexplore.c, protocol/explore.md): the action "explore"
 * takes one step, the event EXPLORE says whether to ask for the next one.
 *
 *   test/native/build.sh && node test/native/explore.test.mjs [games]
 *
 * Plays `games` random games (default 25), levels 1 to 4. Foes that stop the
 * walk are removed with the debug command line: this tests the walk, not the
 * fighting.
 */
import { Session } from './lib.mjs';

const GAMES = Number(process.argv[2] || 25);
const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

class Play {
  constructor(env) { this.s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', ...env }); }
  async start() { await this.s.start(); await this.debug('heal'); return this; }
  async act(o) {
    let ev = await this.s.send('a ' + JSON.stringify(o));
    for (let i = 0; i < 8; i++) { // a question on the way (a shopkeeper's, a prompt): Esc
      const req = ev.findLast((e) => e.type === 'REQ');
      if (!this.s.exited && !req && ev.findLast((e) => e.kind === 'GETPOS')?.data.active) { ev = ev.concat(await this.s.send('k 27')); continue; } // debug mode asks where to be teleported
      if (!req || this.s.exited) break;
      ev = ev.concat(await this.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: '\u001b' })));
    }
    return ev;
  }
  async debug(line) {
    const ev = await this.s.send('a ' + JSON.stringify({ a: 'debug', line }));
    const req = ev.findLast((e) => e.type === 'REQ');
    if (req) await this.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req.id, ch: 'y' }));
  }
  explore(o) { return this.act({ a: 'explore', ...o }).then((ev) => ev.findLast((e) => e.kind === 'EXPLORE')?.data); }
  /** Until it stops. */
  async run(mode, o = {}) {
    let x = await this.explore({ mode, fresh: 1, ...o }), steps = 0;
    while (x?.on && steps < 3000) { x = await this.explore({ mode: x.mode, ...o }); steps++; }
    return { ...x, steps, loop: steps >= 3000 };
  }
  /** Explore the level to the end. */
  async level() {
    let steps = 0; const why = {};
    for (let i = 0; i < 80; i++) {
      const r = await this.run('walk');
      steps += r.steps; why[r.why] = (why[r.why] || 0) + 1;
      if (r.loop || r.why === undefined) return { ...r, steps, whys: why };
      if (['done', 'level'].includes(r.why)) return { ...r, steps, whys: why };
      if (r.why === 'blocked') { if (/kitten|dog/.test(r.n)) { await this.act({ a: 'search' }); if (why.blocked > 30) return { ...r, steps, whys: why }; continue; } await this.debug(`mon kill ${r.at?.[0]} ${r.at?.[1]}`); /* the hero believes it when the square is seen empty */ await this.debug(`tp ${r.at?.[0]} ${r.at?.[1]}`); if (why.blocked > 12) return { ...r, steps, whys: why }; continue; }
      if (r.why === 'foe') await this.debug(`mon kill ${r.at[0]} ${r.at[1]}`);
      await this.debug('heal');
    }
    return { why: 'never done', steps, whys: why };
  }
}

// ---- random levels
async function games(env, n) {
  const t = { levels: 0, done: 0, down: 0, loops: 0, dead: 0, steps: 0, presses: 0, other: {} };
  for (let seed = 1; seed <= n; seed++) {
    const p = await new Play({ WH_SEED: String(seed), ...env }).start();
    for (const lv of [1, 2, 3, 4]) {
      // arrive as a player does, by the stairs: a level teleport may land in a closed-off part
      const r = await p.level();
      if (p.s.exited) { t.dead++; console.log(`  seed ${seed} level ${lv}: the engine exited (${p.s.code})`); break; }
      if (r.why === 'level') break; // a trap door: not counted
      t.levels++; t.steps += r.steps;
      t.presses += Object.values(r.whys).reduce((a, b) => a + b, 0);
      if (r.loop) { t.loops++; console.log(`  seed ${seed} level ${lv}: no end`); }
      if (r.why === 'done') t.done++; else { t.other[r.why] = (t.other[r.why] || 0) + 1; console.log(`  seed ${seed} level ${lv}: ${r.why} ${JSON.stringify(r.whys)}`); }
      if (r.down) t.down++; else (t.miss ??= []).push(`${seed}/${lv}`);
      const at = r.next?.find((e) => e.k === 'down');
      if (!at) break;
      await p.debug(`tp ${at.x} ${at.y}`);
      await p.act({ a: 'down', t: 'terrain' });
    }
    await p.s.close();
  }
  return t;
}
const a = await games({}, GAMES);
console.log(`  ${JSON.stringify(a)}`);
check('no game crashes', a.dead === 0);
check('no walk without an end', a.loops === 0);
check('levels are explored to the end', a.done / a.levels > 0.96, `${a.done}/${a.levels}`);
check('the way down is found without searching', a.down / a.levels > 0.97, `${a.down}/${a.levels}`);
const v = await games({ WH_VANILLA_MAPS: '1' }, Math.max(10, Math.round(GAMES / 2)));
console.log(`  original maps: ${JSON.stringify(v)}`);
check('original maps hide it more often', v.down / v.levels < a.down / a.levels - 0.05, `${v.down}/${v.levels}`);

// ---- "find": when the walk is done and the stairs are not there
{
  let stuck = 0, found = 0, loops = 0, none = 0, row = 0, rounds = 0; const rows = [];
  for (let seed = 1; seed <= 60; seed++) {
    const p = await new Play({ WH_SEED: String(seed), WH_VANILLA_MAPS: '1' }).start();
    let r = await p.level();
    if (r.why === 'done' && !r.down) {
      stuck++;
      let last = '', run = 0;
      for (let i = 0; i < 60 && !r.down; i++) {
        const f = await p.run('find');
        rounds++;
        if (f.loop || !f.why) { loops++; break; }
        if (f.why === 'nothing') { none++; break; }
        await p.debug('mon kill all'); // only the searching is measured here
        await p.debug('heal');
        if (f.why === 'level') break;
        if (f.why === 'searched') {
          const h = p.s.events.findLast((e) => e.kind === 'INTERACT').data, at = h.hx + ',' + h.hy;
          run = at === last ? run + 1 : 1; last = at;
          if (run > row) { row = run; rows.push(`${seed}: ${at} x${run}`); }
        }
        r = f.next ? f : r;
      }
      if (r.down) found++;
    }
    await p.s.close();
  }
  check('find: opens a way on in most levels', stuck > 0 && found / stuck >= 0.75 && !loops, `${found} of ${stuck} in ${rounds} rounds, ${none} with nothing left to try, ${loops} without an end`);
  check('find: goes elsewhere when a place gave nothing', row <= 3, `at most ${row} rounds in a row at one place (${rows.at(-1)})`);
}

// ---- the stairs lie under something: "find" looks there before it searches walls
{
  const res = [];
  for (const seed of [2, 72, 205]) { // original maps with a thing on the stairs down
    const p = await new Play({ WH_SEED: String(seed), WH_VANILLA_MAPS: '1' }).start();
    await p.level();
    let turns = 0, things = 0, r;
    for (let i = 0; i < 80; i++) {
      r = await p.run('find'); turns += r.turns || 0;
      if (r.next?.[0]?.k === 'thing') things++;
      if (r.down || !r.why || r.why === 'nothing') break;
      await p.debug('mon kill all'); await p.debug('heal');
    }
    res.push({ seed, down: r.down, why: r.why, turns, things });
    await p.s.close();
  }
  check('find: looks under things for the stairs', res.every((r) => r.down), JSON.stringify(res));
}

// ---- hungry or hurt, with nothing left to walk to: asking again gets past it
{
  const p = await new Play({ WH_SEED: '1' }).start();
  await p.level();
  await p.debug('char hunger 40'); await p.act({ a: 'search' });
  const a = await p.run('walk'), b = await p.run('walk'), c = await p.run('walk');
  check('weak from hunger: said once, then the card', a.why === 'hungry' && b.why === 'done' && c.why === 'done', [a, b, c].map((r) => r.why).join());
  await p.debug('char hp 3');
  const d = await p.run('walk'), e = await p.run('walk'), f = await p.run('walk');
  check('and with few hit points as well', [d, e, f].map((r) => r.why).includes('done') && f.why === 'done', [d, e, f].map((r) => r.why).join());
  await p.s.close();
}

// ---- "find" shut in by something that does not move: says who, once
{
  let told = 0, named = 0; const who = [];
  for (const seed of [58, 69, 76, 232]) {
    const p = await new Play({ WH_SEED: String(seed), WH_VANILLA_MAPS: '1' }).start();
    await p.level();
    for (let i = 0; i < 60; i++) {
      const f = await p.run('find');
      if (f.down || f.why === 'nothing' || !f.why) break;
      if (f.why === 'blocked') { told++; if (f.n) named++; who.push(`${seed}: ${f.n}`); break; }
      if (f.why === 'foe') await p.debug(`mon kill ${f.at[0]} ${f.at[1]}`);
      await p.debug('heal');
    }
    await p.s.close();
  }
  check('find: says who bars the way to the other places', told > 0 && told === named, who.join('; '));
}

// ---- one room, made to order
{
  const p = await new Play({ WH_SEED: '3' }).start();
  const last = (k) => p.s.events.findLast((e) => e.kind === k)?.data;
  await p.debug('mon kill all');
  const x = await p.explore({ mode: 'walk', fresh: 1 });
  check('a step: on, with a goal and the way to it', x.on && Array.isArray(x.goal) && x.path.length > 0 && x.path.at(-1).join() === x.goal.join(), JSON.stringify(x).slice(0, 160));
  const h0 = last('INTERACT');
  const y = await p.explore({ mode: 'walk' });
  const h1 = last('INTERACT');
  check('the next step goes along that way', h1.hx === x.path[0][0] && h1.hy === x.path[0][1], `${h0.hx},${h0.hy} -> ${h1.hx},${h1.hy}`);
  check('the event comes before INTERACT', (() => { const k = p.s.lastBatch.map((e) => e.kind); return k.indexOf('EXPLORE') < k.lastIndexOf('INTERACT'); })());

  // hit points: resting
  await p.debug('char hp 3');
  const low = await p.explore({ mode: 'walk', fresh: 1 });
  check('few hit points: asks first', low.why === 'lowhp' && low.again, JSON.stringify(low));
  const go = await p.explore({ mode: 'walk', fresh: 1 });
  check('asked again: goes on', go.on || !['lowhp'].includes(go.why), JSON.stringify(go).slice(0, 100));
  await p.debug('mon kill all');
  const rest = await p.run('rest');
  check('rest: until healed or something happens', ['healed', 'foe', 'hurt', 'hungry'].includes(rest.why), `${rest.why} after ${rest.steps}`);

  // a foe that does not move
  await p.debug('heal'); await p.debug('mon kill all');
  const h = last('INTERACT');
  const near = []; for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2 && (!dx || !dy || Math.abs(dx) === Math.abs(dy))) near.push([h.hx + dx, h.hy + dy]);
  const spot = near.find(([cx, cy]) => p.s.game.ch(cx, cy) === '.' && p.s.game.ch((cx + h.hx) >> 1, (cy + h.hy) >> 1) === '.');
  if (spot) {
    await p.debug(`mon add goblin at ${spot[0]} ${spot[1]} hostile asleep`);
    const f = await p.explore({ mode: 'walk' });
    check('a foe comes into sight: stops, and says asking again goes on', f.on === false && f.why === 'foe' && f.again === true && f.at.join() === spot.join() && /goblin/.test(f.n), JSON.stringify(f));
    const g = await p.explore({ mode: 'walk', fresh: 1 });
    check('asked again: walks on with it in sight', g.on || g.why !== 'foe', JSON.stringify(g).slice(0, 120));
  } else check('a square for the foe', false);
  await p.s.close();
}
// ---- unlit floor the hero has walked is still known after reading a save and after coming back to a level:
// it used to turn into solid rock, and v said "explored" on the spot (a rogue's game in the Mines)
{
  const env = { WH_SEED: '3', WH_ROLE: 'rogue', WH_RACE: 'human' };
  const DARK = 2379; // S_darkroom
  const dark = (p) => {
    const g = new Map(); let k = '';
    for (const e of p.s.events) {
      if (e.kind !== 'MAP_FRAME' || !e.data.cells) continue;
      const l = e.data.level && JSON.stringify([e.data.level.branch, e.data.level.dlevel]);
      if (l && l !== k) { k = l; g.clear(); }
      for (const c of e.data.cells) g.set(`${c.x},${c.y}`, c.glyph);
    }
    return [...g.values()].filter((v) => v === DARK).length;
  };
  const p = await new Play(env).start();
  const level = () => p.s.events.findLast((e) => e.kind === 'MAP_FRAME' && e.data.level)?.data.level;
  await p.debug('level minetn');
  const mines = level().depth - 1;
  await p.debug(`level ${mines}`);
  await p.debug('char hp 300');
  for (let i = 0, n = 0; i < 12 && n < 120; i++) {
    let r = await p.explore({ mode: 'walk', fresh: 1 });
    while (r?.on && n < 120) { n++; r = await p.explore({ mode: 'walk' }); }
    if (r?.why === 'foe' && !r.again) await p.debug(`mon kill ${r.at[0]} ${r.at[1]}`);
  }
  const before = dark(p);
  await p.debug(`level ${mines + 1}`);
  await p.debug(`level ${mines}`);
  const back = dark(p);
  await p.s.send('k 83');
  await p.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: p.s.events.findLast((e) => e.type === 'REQ')?.id, ch: 'y' }));
  await p.s.close();
  const q = await new Play({ ...env, WH_KEEP_DATA: '1' }).start();
  const loaded = dark(q);
  const r = await q.explore({ mode: 'walk', fresh: 1 });
  check('dark floor is remembered on coming back to a level', before > 50 && back >= before, `${before} squares, ${back} after`);
  check('dark floor is remembered after reading the save', loaded >= before, `${before} squares, ${loaded} after`);
  check('and v goes on where it was, instead of "explored"', r.on || !['done', 'blocked'].includes(r.why), JSON.stringify(r).slice(0, 120));
  await q.s.close();
}

// ---- a pack of more than 600 does not fit through a narrow gap: says so, and how much is too much
{
  const p = await new Play({ WH_SEED: '1', WH_ROLE: 'valkyrie', WH_RACE: 'human' }).start();
  const last = (k) => p.s.events.findLast((e) => e.kind === k)?.data;
  const level = () => p.s.events.findLast((e) => e.kind === 'MAP_FRAME' && e.data.level)?.data.level;
  await p.debug('level minetn');
  await p.debug(`level ${level().depth - 1}`);
  await p.debug('char hp 500'); await p.debug('char str 18'); await p.debug('char con 18');
  await p.debug(`char gold ${(640 - last('STATUS').wt) * 100}`);
  const all = async () => {
    let r;
    for (let i = 0; i < 60; i++) {
      r = await p.run('walk');
      if (['done', 'tight', 'level'].includes(r.why)) break;
      if (r.why === 'foe' && !r.again) await p.debug(`mon kill ${r.at[0]} ${r.at[1]}`);
      await p.debug('heal');
    }
    return r;
  };
  const r = await all();
  check('too loaded for a narrow gap: says so', r.why === 'tight' && r.over === 40 && !r.down, JSON.stringify(r).slice(0, 160));
  await p.debug('char gold 0');
  const q = await all();
  check('with less to carry it goes on, and finds the way down', q.why === 'done' && q.down === true, JSON.stringify(q).slice(0, 160));
  await p.s.close();
}

// ---- the Gnomish Mines, where everybody is hostile to a human: nobody is removed but who stands beside the hero
{
  let steps = 0, idle = 0, presses = 0, ended = 0, n = 0; const odd = [];
  for (let seed = 1; seed <= 6; seed++) {
    const p = await new Play({ WH_SEED: String(seed), WH_ROLE: 'rogue', WH_RACE: 'human' }).start();
    const level = () => p.s.events.findLast((e) => e.kind === 'MAP_FRAME' && e.data.level)?.data.level;
    await p.debug('level minetn');
    await p.debug(`level ${level().depth - 1}`);
    await p.debug('char hp 300');
    n++;
    let end = '';
    for (let i = 0; i < 150 && !end && !p.s.exited; i++) {
      const r = await p.run('walk'), h = p.s.events.findLast((e) => e.kind === 'INTERACT')?.data;
      const beside = r.why === 'foe' && Math.max(Math.abs(r.at[0] - h.hx), Math.abs(r.at[1] - h.hy)) <= 1;
      presses++; steps += r.steps;
      if (!r.steps && !beside) idle++;
      if (r.why === 'foe' && beside === !!r.again) odd.push(`${seed}: again ${r.again} beside ${beside}`);
      if (r.loop) end = 'loop';
      else if (['done', 'level', undefined].includes(r.why)) end = r.why ?? 'level'; // undefined: debug mode asks where a level teleporter leads
      else if (r.why === 'blocked' && !r.again) { end = 'blocked'; if (!r.n) odd.push(`${seed}: blocked by nobody`); }
      if (beside) await p.debug(`mon kill ${r.at[0]} ${r.at[1]}`);
      await p.debug('heal');
    }
    if (end && end !== 'loop') ended++; else odd.push(`${seed}: ${end || 'never done'}`);
    await p.s.close();
  }
  check('the Mines: every level comes to an end with the foes left in', ended === n, `${ended}/${n} ${odd.join('; ')}`);
  check('the Mines: nearly every press gets on', idle / presses < 0.25 && steps / n > 150, `${steps} steps, ${presses} presses, ${idle} without a step`);
  check('the Mines: "again" only for a foe that is not beside the hero, and a name for who bars the way', !odd.some((o) => /again|nobody/.test(o)));
}
// ---- Minetown: a shop whose door belongs to two rooms was walked to again and again
{
  let most = 0, shops = 0;
  for (const seed of ['1', '3', '9']) {
    const p = await new Play({ WH_SEED: seed, WH_ROLE: 'samurai', WH_RACE: 'human' }).start();
    await p.debug('level minetn');
    await p.debug('char hp 300');
    const r = await p.level();
    most = Math.max(most, r.steps); shops += r.whys.shop ?? 0;
    await p.s.close();
  }
  check('Minetown: explored without walking back and forth', most < 1500 && shops > 0, `at most ${most} steps, ${shops} shops`);
}
{
  const p = await new Play({ WH_SEED: '5', WH_BLIND: '1' }).start();
  const b = await p.explore({ mode: 'walk', fresh: 1 });
  check('blind: says so', b.why === 'blind', JSON.stringify(b));
  await p.s.close();
}
{
  const p = await new Play({ WH_SEED: '6' }).start();
  await p.debug('level soko4');
  const b = await p.explore({ mode: 'walk', fresh: 1 });
  check('Sokoban: not here', b.why === 'sokoban' || b.why === 'foe', JSON.stringify(b));
  await p.s.close();
}
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

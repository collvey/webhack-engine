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
  let stuck = 0, found = 0, loops = 0, none = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const p = await new Play({ WH_SEED: String(seed), WH_VANILLA_MAPS: '1' }).start();
    let r = await p.level();
    if (r.why === 'done' && !r.down) {
      stuck++;
      for (let i = 0; i < 60 && !r.down; i++) {
        const f = await p.run('find');
        if (f.loop || !f.why) { loops++; break; }
        if (f.why === 'nothing') { none++; break; }
        if (f.why === 'foe') await p.debug(`mon kill ${f.at[0]} ${f.at[1]}`);
        await p.debug('heal');
        if (f.why === 'level') break;
        r = f.next ? f : r;
      }
      if (r.down) found++;
    }
    await p.s.close();
  }
  check('find: opens a way on in most levels', stuck > 0 && found / stuck >= 0.5 && !loops, `${found} of ${stuck}, ${none} with nothing left to try, ${loops} without an end`);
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
    const f = await p.explore({ mode: 'walk', fresh: 1 });
    check('a foe in sight: does not start', f.on === false && f.why === 'foe' && f.at.join() === spot.join() && /goblin/.test(f.n), JSON.stringify(f));
    const g = await p.explore({ mode: 'walk', fresh: 1 });
    check('it has not moved, asked again: walks around it', g.on || g.why !== 'foe', JSON.stringify(g).slice(0, 120));
  } else check('a square for the foe', false);
  await p.s.close();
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

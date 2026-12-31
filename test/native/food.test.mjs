#!/usr/bin/env node
/*
 * INTERACT foods, here[].eat and self.hunger (protocol/food.md): what eating a thing would do to the hero now.
 *
 *   test/native/build.sh && node test/native/food.test.mjs
 */
import { Session, Game } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

class Play {
  constructor(env = {}) { this.s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '3', ...env }); }
  async start() { await this.s.start(); await this.dbg('char god on'); await this.dbg('char str 18'); return this; }
  async act(o, ch = 'y') {
    let ev = await this.s.send('a ' + JSON.stringify(o)), all = [...ev];
    for (let i = 0; i < 12 && !this.s.exited; i++) {
      const req = ev.findLast((e) => e.type === 'REQ');
      if (!req) break;
      ev = await this.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch }));
      all = all.concat(ev);
    }
    return all;
  }
  dbg(line) { return this.act({ a: 'debug', line }); }
  get data() { return this.s.events.findLast((e) => e.kind === 'INTERACT').data; }
  get turn() { return this.s.events.findLast((e) => e.kind === 'STATUS').data.turn; }
  /** Make a thing; what the engine says of eating it. The thing is dropped from the pack again. */
  async food(what, keep = false) {
    const had = new Map(this.data.foods.map((f) => [f.l, JSON.stringify(f)]));
    await this.dbg(`item add ${what}`);
    const f = this.data.foods.find((e) => had.get(e.l) !== JSON.stringify(e));
    if (f && !keep) await this.dbg(`item del ${f.l}`);
    return f;
  }
  async wait(turns) {
    const to = this.turn + turns;
    await this.dbg('mon kill all');
    for (let i = 0; i < 600 && this.turn < to; i++) { await this.act({ a: 'search' }); await this.dbg('mon kill all'); }
  }
}
const has = (f, k) => f?.fx.find((e) => e[0] === k)?.[1];
const J = JSON.stringify;

{
  const p = await new Play({ WH_RACE: 'human' }).start();
  check('a new Valkyrie carries one food ration: 800, 5 turns, no warning', p.data.foods.length === 1 && p.data.foods[0].nut === 800 && p.data.foods[0].time === 5 && !p.data.foods[0].fx.length, J(p.data.foods));
  check('hunger: not hungry', p.data.self.hunger === 1, J(p.data.self));

  let f = await p.food('shrieker corpse');
  check('a fresh shrieker: 100, its monster, only the usual rotten bite', f?.nut === 100 && f.mon === 160 && f.rot === 14 && !f.fx.some((e) => !e[0].startsWith('+')), J(f));
  f = await p.food('lichen corpse');
  check('a lichen never rots', f?.nut === 200 && f.rot === 0 && !f.fx.length, J(f));
  f = await p.food('cockatrice corpse');
  check('a cockatrice: stone', has(f, 'stone') === 100, J(f));
  f = await p.food('glob of green slime');
  check('a glob of green slime: slime, and acid', has(f, 'slime') === 100 && has(f, 'acid') === 100, J(f));
  f = await p.food('kobold corpse');
  check('a kobold is poisonous four times in five', has(f, 'poison') === 80, J(f));
  f = await p.food('acid blob corpse');
  check('an acid blob: acid', has(f, 'acid') === 100 && !has(f, 'tainted'), J(f));
  f = await p.food('human corpse');
  check('a human: cannibalism', has(f, 'cannibal') === 100, J(f));
  f = await p.food('kitten corpse');
  check('a kitten: angers all monsters', has(f, 'pet') === 100, J(f));
  f = await p.food('bat corpse');
  check('a bat stuns', has(f, 'stun') === 100, J(f));
  f = await p.food('floating eye corpse');
  check('a floating eye: telepathy to gain', f?.gain.includes('telepathy') && !f.fx.length, J(f));
  f = await p.food('winter wolf corpse');
  check('what the hero has already is not offered (cold, a Valkyrie)', f && !f.gain.includes('cold'), J(f));
  f = await p.food('violet fungus corpse');
  check('a violet fungus: hallucination', has(f, 'hallu') === 100, J(f));
  f = await p.food('wraith corpse');
  check('a wraith: a level', has(f, '+wraith') === 100, J(f));

  f = await p.food('cursed apple');
  check('an apple whose curse is not known gives nothing away', f && !has(f, 'sleep') && f.rot === 0, J(f));
  f = await p.food('cursed apple', true);
  await p.dbg('identify');
  f = p.data.foods.find((e) => e.l === f.l);
  check('once it is known: sleep, and surely rotten', has(f, 'sleep') === 100 && f.rot === 100, J(f));
  f = await p.food('tripe ration');
  check('tripe: half the time it comes up again', has(f, 'vomit') === 50, J(f));
  f = await p.food('egg');
  check('an egg of unknown kind says so', has(f, 'eggUnknown') === 100, J(f));

  // a corpse grows old
  f = await p.food('jackal corpse', true);
  const l = f.l, of = () => p.data.foods.find((e) => e.l === l);
  check('a fresh jackal: no warning, one bite in seven rotten', !f.fx.length && f.rot === 14, J(f));
  await p.wait(45);
  check('45 turns: may make sick, not yet deadly', has(of(), 'sick') > 0 && !has(of(), 'tainted'), J(of()));
  await p.wait(45);
  check('90 turns: may be deadly', has(of(), 'tainted') > 0 && has(of(), 'tainted') < 100, J(of()));
  check('90 turns: a rotten bite only when neither tainted nor sick', of().rot === Math.round((100 - has(of(), 'tainted') - has(of(), 'sick')) / 7), J(of()));
  await p.wait(90);
  check('180 turns: surely deadly, so no rotten bite', has(of(), 'tainted') === 100 && of().rot === 0, J(of()));

  await p.dbg('char hunger 100');
  f = p.data.foods.find((e) => e.nut === 800);
  check('hungry, and a ration mends it', p.data.self.hunger === 2 && f?.after === 1, J([p.data.self.hunger, f]));
  await p.dbg('char hunger 40');
  f = await p.food('apple');
  check('weak: an apple is not enough', p.data.self.hunger === 3 && f?.after === 2, J([p.data.self.hunger, f]));
  await p.dbg('char hunger 1500');
  f = p.data.foods.find((e) => e.nut === 800);
  check('satiated: a ration may choke', p.data.self.hunger === 0 && has(f, 'choke') === 100, J([p.data.self.hunger, f]));
  await p.s.close();
}
{ // what a zombie leaves is an old corpse from the start (make_corpse())
  const p = await new Play({ WH_RACE: 'human' }).start();
  await p.dbg('char level 14');
  const { x, y } = new Game(p.s.events).hero;
  let f;
  for (let i = 0; i < 40 && !f; i++) {
    await p.dbg('mon kill all');
    await p.dbg(`terrain ${x + 1} ${y} floor`);
    await p.dbg(`mon add gnome zombie at ${x + 1} ${y} asleep`);
    for (let k = 0; k < 6; k++) { await p.s.type('F'); await p.s.type('l'); }
    await p.dbg('mon kill all');
    await p.dbg(`tp ${x + 1} ${y}`);
    f = p.data.here.find((o) => /gnome corpse/.test(o.n))?.eat;
    await p.dbg(`tp ${x} ${y}`);
  }
  check('a gnome zombie just killed: may be deadly, may make sick, and rotten only otherwise',
    has(f, 'tainted') >= 35 && has(f, 'sick') > 0 && f.rot === Math.round((100 - has(f, 'tainted') - has(f, 'sick')) / 7), J(f));
  await p.s.close();
}
{ // underfoot, and rules of race and role
  const p = await new Play({ WH_ROLE: 'monk', WH_RACE: 'human' }).start();
  let f = await p.food('jackal corpse', true);
  check('a Monk regrets meat', has(f, 'monk') === 100, J(f));
  await p.act({ a: 'cmd', cmd: 'd', item: f.l });
  await p.s.close();
}
{
  const p = await new Play({ WH_ROLE: 'barbarian', WH_RACE: 'orc' }).start();
  const f = await p.food('hill orc corpse');
  check('an orc may eat orcs, and is proof against poison', f && !has(f, 'cannibal') && !has(f, 'poison'), J(f));
  await p.s.close();
}
{ // nothing here draws a random number or changes the game: two runs of one seed stay alike
  const run = async (peek) => {
    const p = await new Play({ WH_SEED: '11' }).start();
    if (peek) for (let i = 0; i < 5; i++) await p.act({ a: 'debug', line: 'help' });
    await p.wait(30);
    const st = p.s.events.findLast((e) => e.kind === 'STATUS').data;
    await p.s.close();
    return J([st.turn, st.hp]);
  };
  check('same seed, same game', (await run(false)) === (await run(true)));
}
const bad = checks.filter((c) => !c).length;
console.log(`${checks.length - bad}/${checks.length} passed`);
process.exit(bad ? 1 : 0);

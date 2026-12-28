#!/usr/bin/env node
/*
 * The end of the free demo (src/whdemo.c, protocol/demo.md).
 *
 *   test/native/build.sh && node test/native/demo.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

class Play {
  constructor(env = {}) { this.s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '1', ...env }); }
  async start() { const ev = await this.s.start(); await this.dbg('char god on'); this.s.firstEvents = ev; return this; }
  async act(o, ch = '\u001b') {
    let ev = await this.s.send('a ' + JSON.stringify(o));
    for (let i = 0; i < 8 && !this.s.exited; i++) {
      const req = ev.findLast((e) => e.type === 'REQ');
      if (!req) break;
      ev = ev.concat(await this.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch })));
    }
    return ev;
  }
  dbg(line) { return this.act({ a: 'debug', line }, 'y'); }
  last(k) { return this.s.events.findLast((e) => e.kind === k)?.data; }
  get at() { return { depth: this.last('STATUS').dlvl, branch: this.last('MAP_FRAME').level.branch, turn: this.last('STATUS').turn }; }
  /** Go down by the stairs that lead to `to`; the DEMO events of that. */
  async down(to) {
    await this.dbg('mon kill all'); await this.dbg('map');
    const st = this.last('INTERACT').stairs.find((e) => !e.up && e.to === to);
    if (!st) return null;
    await this.dbg(`tp ${st.x} ${st.y}`);
    return demo(await this.act({ a: 'down', terrain: true }));
  }
}
const demo = (ev) => ev.filter((e) => e.kind === 'DEMO').map((e) => e.data);
const MAIN = 'The Dungeons of Doom', MINES = 'The Gnomish Mines';

{ // the last level's stairs
  const p = await new Play({ WH_DEMO_LEVELS: '10' }).start();
  await p.dbg('level 9');
  let d = await p.down(MAIN);
  check('9 to 10 is an ordinary way down', d?.length === 0 && p.at.depth === 10, JSON.stringify([d, p.at]));
  const before = p.at;
  d = await p.down(MAIN);
  check('10: the stairs say the demo ends, the hero stays, no time passes', d?.length === 1 && d[0].at === 'stairs' && d[0].levels === 10 && p.at.depth === 10 && p.at.turn === before.turn, JSON.stringify([d, before, p.at]));
  const next = demo(await p.act({ a: 'search' }));
  check('10: said once, the game goes on', next.length === 0 && p.at.turn > before.turn, JSON.stringify([next, p.at]));
  d = await p.down(MAIN);
  check('10: asking again says it again', d?.length === 1, JSON.stringify(d));

  const fell = demo(await p.dbg('level 11'));
  check('below: said on arrival, the hero is there', fell.length === 1 && fell[0].at === 'beyond' && fell[0].depth === 11 && p.at.depth === 11, JSON.stringify([fell, p.at]));
  check('below: once per stay', demo(await p.act({ a: 'search' })).length === 0);
  check('back within: nothing', demo(await p.dbg('level 5')).length === 0 && p.at.depth === 5);
  check('below again: said again', demo(await p.dbg('level 14')).length === 1);
  await p.s.close();
}
{ // the Mines to their end, below level 10
  let n = 0, deep = 0, said = 0;
  for (const seed of ['1', '2', '3', '4', '5', '6']) {
    const p = await new Play({ WH_DEMO_LEVELS: '10', WH_SEED: seed }).start();
    said += demo(await p.dbg('level minetn')).length;
    for (let i = 0; i < 8; i++) { const d = await p.down(MINES); if (!d) break; said += d.length; }
    if (p.last('PROGRESS').loc.startsWith('minend')) n++;
    deep = Math.max(deep, p.at.depth);
    await p.s.close();
  }
  check('the Mines are whole', n === 6 && said === 0 && deep > 10, `${n}/6 at the end, deepest ${deep}, ${said} events`);
}
{ // Sokoban
  const p = await new Play({ WH_DEMO_LEVELS: '10' }).start();
  let said = 0;
  for (const l of ['soko4', 'soko3', 'soko2', 'soko1']) said += demo(await p.dbg('level ' + l)).length;
  check('Sokoban is whole', said === 0 && p.at.branch === 'Sokoban', JSON.stringify(p.at));
  await p.s.close();
}
{ // the whole game
  const p = await new Play().start();
  await p.dbg('level 10');
  const d = await p.down(MAIN);
  check('no limit set: 10 to 11 as always', d?.length === 0 && p.at.depth === 11, JSON.stringify([d, p.at]));
  check('no limit set: nothing further down', demo(await p.dbg('level 20')).length === 0);
  await p.s.close();
}
{ // a save made in the whole game, below the end
  const p = await new Play().start();
  await p.dbg('level 12');
  await p.s.send('k 83'); await p.s.type('y'); await p.s.close();
  const q = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_DEMO_LEVELS: '10', WH_KEEP_DATA: '1' });
  let ev = await q.start();
  for (let i = 0; i < 6 && !ev.some((e) => e.kind === 'INTERACT'); i++) ev = ev.concat(await q.send('k 27'));
  const st = q.events.findLast((e) => e.kind === 'STATUS')?.data;
  check('a save from below: said when it is opened', demo(q.events).some((d) => d.at === 'beyond') && st?.dlvl === 12, JSON.stringify([demo(q.events), st?.dlvl]));
  await q.close();
}
{ // tutorial games are apart
  const p = await new Play({ WH_DEMO_LEVELS: '1', WH_TUTORIAL: '1' }).start();
  check('a tutorial game has no end of its own', demo(p.s.events).length === 0, JSON.stringify(demo(p.s.events)));
  await p.s.close();
}

console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

#!/usr/bin/env node
/*
 * INTERACT "pet" (protocol/pet.md): one pet is followed; out of sight it has a
 * direction; left on another level it has that level, until it is forgotten.
 *
 *   test/native/build.sh && node test/native/pet-avatar.test.mjs
 */
import { Session } from './lib.mjs';

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function game(env = {}) {
  const s = new Session({ WH_ROLE: 'valkyrie', WH_RACE: 'human', WH_NAME: 'Tester', WH_SEED: '1', ...env });
  await s.start();
  const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
  const g = { s };
  g.at = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
  g.pet = () => g.at().pet;
  g.act = async (a) => {
    await s.send('a ' + JSON.stringify(a));
    for (let i = 0; i < 6 && req(); i++) {
      const r = req();
      await s.send(JSON.stringify(r.kind === 'PROMPT_YN' ? { v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' } : { v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    }
  };
  g.dbg = (line) => g.act({ a: 'debug', line });
  g.mons = async () => {
    const n = s.events.length;
    await g.dbg('mon list');
    return [...JSON.stringify(s.events.slice(n)).matchAll(/<\s*(\d+),\s*(\d+)> ([a-z ]+?)\s+hp/g)].map((m) => ({ x: +m[1], y: +m[2], n: m[3] }));
  };
  return g;
}

{ // the pet the game starts with
  const g = await game();
  const p = g.pet();
  check('the starting pet is followed, in sight', p && p.id > 0 && p.hp === p.max && !('dir' in p) && !p.away, JSON.stringify(p));

  await g.dbg('mon add large dog tame');
  check('a stronger pet does not take its place', g.pet().id === p.id, JSON.stringify(g.pet()));

  // out of sight: the eight directions, by moving the blinded hero's pets away
  const { hx, hy } = g.at();
  for (const m of await g.mons()) await g.dbg(`mon kill ${m.x} ${m.y}`);
  await g.dbg('mon list');
  check('no pet left: nothing to show', g.pet() === null, JSON.stringify(g.pet()));
  const want = { '0,-1': 0, '1,-1': 1, '1,0': 2, '1,1': 3, '0,1': 4, '-1,1': 5, '-1,0': 6, '-1,-1': 7 };
  let good = 0, tried = 0, seenThrough = 0;
  for (const [k, dir] of Object.entries(want)) {
    const [dx, dy] = k.split(',').map(Number);
    for (let far = 3; far < 18; far++) {
      const x = hx + dx * far, y = hy + dy * far;
      if (x < 1 || x > 78 || y < 1 || y > 20) break;
      await g.dbg(`terrain ${x} ${y} floor`);
      await g.dbg(`mon add kitten at ${x} ${y} tame asleep`);
      await g.dbg('mon list');
      const q = g.pet();
      const there = (await g.mons()).some((m) => m.x === x && m.y === y);
      if (there && q && 'dir' in q) { tried++; if (q.dir === dir) good++; else console.log('     ', k, far, JSON.stringify(q)); }
      if (there && q && !('dir' in q)) seenThrough++;
      for (const m of await g.mons()) await g.dbg(`mon kill ${m.x} ${m.y}`);
      if (there && q && 'dir' in q) break;
    }
  }
  check('out of sight: the direction it is in', tried >= 4 && good === tried, `${good}/${tried} right, ${seenThrough} in sight`);
}
{ // left behind, forgotten, met again
  const g = await game();
  const p = g.pet();
  await g.act({ a: 'pet', line: 'forget' });
  check('a pet that is here cannot be given up', g.pet()?.id === p.id);
  const { hx, hy } = g.at();
  // out of reach of the stairs: move the hero two squares off, then change level
  const m = (await g.mons()).find((q) => /kitten|little dog|pony/.test(q.n));
  await g.dbg(`mon set ${m.x} ${m.y} asleep`);
  await g.dbg('level 3');
  let q = g.pet();
  if (q && !q.away) { console.log('     it came along; not the case under test'); }
  check('left on another level: that level, and no direction', q?.id === p.id && q.away?.depth === 1 && q.away.branch === false && !('dir' in q), JSON.stringify(q));

  await g.dbg('mon add little dog tame');
  check('another pet does not take its place by itself', g.pet().id === p.id);
  const rec = `restore ${q.id} ${q.g} ${q.hp} ${q.max} ${q.away.dnum} ${q.away.dlevel} ${q.n}`;

  const before = g.s.events.filter((e) => e.kind === 'STATUS').at(-1)?.data.turn;
  await g.act({ a: 'pet', line: 'forget' });
  check('given up: the next pet here is followed', g.pet() && g.pet().id !== p.id && !g.pet().away, JSON.stringify(g.pet()));
  check('giving up takes no time', g.s.events.filter((e) => e.kind === 'STATUS').at(-1)?.data.turn === before);

  await g.act({ a: 'pet', line: rec });
  check('restore brings the record back', JSON.stringify(g.pet()) === JSON.stringify(q), JSON.stringify(g.pet()));
  await g.act({ a: 'pet', line: 'restore 5 0 1 1 99 1 x' });
  check('a bad record is ignored', g.pet().id === p.id);

  await g.dbg('level 1');
  q = g.pet();
  check('back on its level: followed as before', q?.id === p.id && !q.away, JSON.stringify(q));
}
{ // after a load: which of two pets here was followed
  const g = await game();
  const p = g.pet();
  await g.dbg('mon add large dog tame');
  const m = (await g.mons()).find((q) => q.n === 'large dog');
  await g.act({ a: 'pet', line: `restore ${p.id} ${p.g} ${p.hp} ${p.max} 0 0 ${p.n}` });
  check('restore on the hero\'s own level keeps that pet', !!m && g.pet().id === p.id && !g.pet().away, JSON.stringify(g.pet()));
  await g.act({ a: 'pet', line: `restore 999999 ${p.g} 1 1 0 0 x` });
  check('and one that is gone gives way to a pet that is here', g.pet() && g.pet().id !== 999999, JSON.stringify(g.pet()));
}
{ // names in Chinese
  const g = await game({ WH_LANG: 'zh-CN' });
  check('named in the game language', /[\u4e00-\u9fff]/.test(g.pet().n), g.pet().n);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

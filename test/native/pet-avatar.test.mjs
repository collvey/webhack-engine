#!/usr/bin/env node
/*
 * INTERACT "pets" (protocol/pet.md): every pet; out of sight it has a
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

const names = (g) => g.pets().map((q) => q.n).join(',');
async function game(env = {}) {
  const s = new Session({ WH_ROLE: 'valkyrie', WH_RACE: 'human', WH_NAME: 'Tester', WH_SEED: '1', ...env });
  await s.start();
  const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
  const g = { s };
  g.at = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
  g.pets = () => g.at().pets;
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

{ // the pets that are here
  const g = await game();
  const p = g.pets()[0];
  check('the starting pet, in sight', g.pets().length === 1 && p.hp === p.max && !('dir' in p) && !p.away, JSON.stringify(p));
  await g.dbg('mon add large dog tame');
  await g.dbg('mon add pony tame');
  check('every pet, in the order they came', names(g) === 'kitten,large dog,pony' && g.pets()[0].id === p.id, names(g));

  const { hx, hy } = g.at();
  const clear = async () => { for (const m of await g.mons()) await g.dbg(`mon kill ${m.x} ${m.y}`); await g.dbg('mon list'); };
  await clear();
  check('dead: not listed', g.pets().length === 0, JSON.stringify(g.pets()));
  const want = { '0,-1': 0, '1,-1': 1, '1,0': 2, '1,1': 3, '0,1': 4, '-1,1': 5, '-1,0': 6, '-1,-1': 7 };
  let good = 0, tried = 0;
  for (const [k, dir] of Object.entries(want)) {
    const [dx, dy] = k.split(',').map(Number);
    for (let far = 3; far < 18; far++) {
      const x = hx + dx * far, y = hy + dy * far;
      if (x < 1 || x > 78 || y < 1 || y > 20) break;
      await g.dbg(`terrain ${x} ${y} floor`);
      await g.dbg(`mon add kitten at ${x} ${y} tame asleep`);
      const there = (await g.mons()).some((m) => m.x === x && m.y === y), q = g.pets()[0];
      await clear();
      if (there && q && 'dir' in q) { tried++; if (q.dir === dir) good++; else console.log('     ', k, far, JSON.stringify(q)); break; }
    }
  }
  check('out of sight: the direction it is in', tried >= 4 && good === tried, `${good}/${tried}`);
}
{ // two left behind, one taken off the list, both met again
  const g = await game();
  await g.dbg('mon add large dog tame');
  const [a, b] = g.pets();
  await g.act({ a: 'pet', line: `forget ${a.id}` });
  check('a pet that is here stays listed', g.pets().length === 2);
  for (const m of await g.mons()) await g.dbg(`mon set ${m.x} ${m.y} asleep`);
  await g.dbg('level 3');
  await g.dbg('mon add little dog tame');
  const away = g.pets().slice(0, 2);
  check('left behind: their level; the new one after them', names(g) === 'kitten,large dog,little dog' && away.every((q) => q.away?.depth === 1 && !q.away.branch && !('dir' in q)) && !g.pets()[2].away, JSON.stringify(g.pets()));
  const turn = () => g.s.events.filter((e) => e.kind === 'STATUS').at(-1)?.data.turn, before = turn();
  await g.act({ a: 'pet', line: `forget ${a.id}` });
  check('given up: only that one goes', names(g) === 'large dog,little dog' && turn() === before, names(g));
  const rec = (q) => `restore ${q.id} ${q.g} ${q.hp} ${q.max} ${q.away.dnum} ${q.away.dlevel} ${q.n}`;
  await g.act({ a: 'pet', line: rec(away[0]) });
  check('restore brings a record back', JSON.stringify(g.pets().find((q) => q.id === a.id)) === JSON.stringify(away[0]));
  await g.act({ a: 'pet', line: rec(away[0]) });
  await g.act({ a: 'pet', line: 'restore 5 0 1 1 99 1 x' });
  check('twice, or a bad record: ignored', g.pets().length === 3, names(g));
  await g.act({ a: 'pet', line: `forget ${a.id}` });
  await g.dbg('level 1');
  check('met again: listed again', [a.id, b.id].every((id) => g.pets().some((q) => q.id === id && !q.away)), JSON.stringify(g.pets()));
}
{ // more pets than there is room for
  const g = await game();
  for (let i = 0; i < 4; i++) await g.dbg('mon add newt 9 tame');
  check('at most 24', g.pets().length <= 24 && g.pets().length > 8 && new Set(g.pets().map((q) => q.id)).size === g.pets().length, String(g.pets().length));
}
{ // names in Chinese
  const g = await game({ WH_LANG: 'zh-CN' });
  check('named in the game language', /[\u4e00-\u9fff]/.test(g.pets()[0].n), g.pets()[0].n);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);

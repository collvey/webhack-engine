#!/usr/bin/env node
/*
 * HERO, everything about the hero (protocol/hero.md).
 *
 *   test/native/build.sh && node test/native/hero.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const P = { FIRE: 1, COLD: 2, STEALTH: 41, FAST: 63 };

async function play(role, lang, race) {
  const s = new Session({ WH_ROLE: role, WH_NAME: 'Tester', WH_SEED: '3', ...(race ? { WH_RACE: race } : {}), ...(lang ? { WH_LANG: lang } : {}) });
  await s.start();
  const answer = async (ev) => {
    for (let i = 0; i < 8 && !s.exited; i++) {
      const req = ev.findLast((e) => e.type === 'REQ');
      if (!req) break;
      ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: 'y' }));
    }
  };
  const dbg = async (line) => answer(await s.send('a ' + JSON.stringify({ a: 'debug', line })));
  const hero = async () => { await s.send('l {"q":"hero"}'); return s.events.findLast((e) => e.kind === 'HERO')?.data; };
  return { s, dbg, hero };
}
const prop = (d, p) => d.props.find((e) => e.p === p);

{
  const { s, dbg, hero } = await play('samurai');
  const d = await hero();
  check('who', d.name === 'Tester' && d.role === 'Samurai' && d.race === 'human' && d.title === 'Hatamoto', JSON.stringify(d).slice(0, 160));
  check('level and experience', eq([d.xl, d.xp, d.xpfrom, d.xpnext], [1, 0, 0, 20]), JSON.stringify([d.xl, d.xp, d.xpfrom, d.xpnext]));
  check('six attributes with peak and limit', d.attr.length === 6 && d.attr.every((a) => a.n >= 3 && a.peak >= a.base && a.max >= a.base), JSON.stringify(d.attr));
  check('a fresh stomach: 900, a point a turn', d.food >= 895 && d.food <= 900 && d.food20 === 20, `${d.food} ${d.food20}`);
  check('load', d.wt > 0 && d.cap > d.wt && d.load === 0, `${d.wt}/${d.cap}`);
  check('gods and prayer', d.gods.length === 3 && d.gods[0] === 'Amaterasu Omikami' && d.align === 1 && d.pray === 300 && d.anger === 0 && d.luck === 0, JSON.stringify([d.gods, d.align, d.pray, d.luck]));
  check('fast, from the role', eq(prop(d, P.FAST)?.src, ['role']), JSON.stringify(d.props));
  check('stealth comes at level 15', d.innate.some(([, l, r]) => l === 15 && !r), JSON.stringify(d.innate));
  check('asking changes nothing', eq(await hero(), d));

  await dbg('char level 15');
  const e = await hero();
  check('at level 15 the hero is stealthy', eq(prop(e, P.STEALTH)?.src, ['role']), JSON.stringify(e.props));

  await dbg('item equip uncursed ring of fire resistance');
  check('a ring not identified: not told', !prop(await hero(), P.FIRE));
  await dbg('identify');
  const f = await hero();
  const fire = prop(f, P.FIRE);
  check('a known ring: named as the source', fire?.src.join() === 'item' && fire.by?.[0].includes('fire resistance'), JSON.stringify(f.props));
  await s.close();
}
{
  const { s, hero } = await play('valkyrie', 'zh-CN');
  const d = await hero();
  check('names in the game\'s language', /[\u4e00-\u9fff]/.test(d.role + d.race + d.title), `${d.role} ${d.race} ${d.title}`);
  check('cold resistance of the role', d.props.some((x) => x.p === P.COLD && x.src.join() === 'role'));
  await s.close();
}
const ok = checks.every(Boolean);
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(ok ? 0 : 1);

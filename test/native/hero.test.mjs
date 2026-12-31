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
{ // ^X (protocol/hero.md): the game's own window until the interface has asked once, then the page; nothing it says is lost
  const { s, dbg, hero } = await play('knight');
  const ctrlX = async () => { const n = s.events.length; await s.send('k 24'); return s.events.slice(n); };
  let ev = await ctrlX();
  const lines = ev.filter((e) => e.kind === 'MENU_ITEM').map((e) => e.data.text);
  check('^X is the game\'s window for an interface without the page', lines.some((l) => /Current Status/.test(l)), JSON.stringify(ev.map((e) => e.kind)));
  const req = ev.findLast((e) => e.type === 'REQ');
  if (req) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, selected: [] }));
  const d = await hero();
  check('a query does not open the page', d.open === false);
  const status = lines.slice(lines.indexOf('Current Status:') + 1).map((l) => l.trim());
  check('the whole status section', status.length > 2 && status.every((l) => d.now.includes(l)), JSON.stringify([status, d.now]));
  check('where the hero is, and autopickup', lines.some((l) => l.trim() === d.now[0]) && lines.some((l) => l.trim() === d.pickup[0]), JSON.stringify([d.now[0], d.pickup]));
  ev = await ctrlX();
  check('then ^X opens the page, not the window', ev.some((e) => e.kind === 'HERO' && e.data.open === true) && !ev.some((e) => /^MENU/.test(e.kind)), JSON.stringify(ev.map((e) => e.kind)));

  await dbg('char gold 77');
  await dbg('item add luckstone');
  check('gold; a gray stone not identified is not given away', (await hero()).gold === 77 && !(await hero()).more.length, JSON.stringify((await hero()).more));
  await dbg('identify');
  await dbg('char poly vampire bat');
  const e = await hero();
  check('a luckstone the hero knows', e.more.some((l) => /luck does not time out/.test(l)), JSON.stringify(e.more));
  check('another shape: its level, and the state says so', e.hd === 5 && e.now.some((l) => /transformed/.test(l)) && e.now.some((l) => /flying/.test(l)), JSON.stringify([e.hd, e.now]));
  check('as born', e.alignb === 1 && [0, 1].includes(e.female0));
  await s.close();
}
{
  const { s, hero } = await play('knight', 'zh-CN');
  const d = await hero();
  check('the sentences are in the game\'s language', d.now.length > 2 && [...d.now, ...d.pickup].every((l) => /^[\u4e00-\u9fff]/.test(l) && !/[a-z]{3}/i.test(l)), JSON.stringify([d.now, d.pickup]));
  await s.close();
}
const ok = checks.every(Boolean);
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(ok ? 0 : 1);

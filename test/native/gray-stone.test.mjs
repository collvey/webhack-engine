#!/usr/bin/env node
/*
 * Applying a gray stone, i.e. rubbing something on it.
 *
 * - Every gray stone can be applied, identified or not. With only an
 *   identified luckstone, loadstone or flint in the pack the engine used to
 *   say "You don't have anything to use or apply."
 * - The zh-CN lines are whole: the marks and streaks used to put the colour
 *   and the stone in each other's place, or to leave a gap.
 *
 *   test/native/build.sh && node test/native/gray-stone.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

let s;
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const texts = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
const answer = (ch) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req().id, ch }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6 && req()?.kind === 'PROMPT_YN'; i++) evs = evs.concat(await answer('y'));
  return texts(evs);
}
async function add(name) {
  const said = await dbg(`item add ${name}`);
  return said.map((t) => /^([a-zA-Z$]) - /.exec(t)?.[1]).filter(Boolean).at(-1);
}
async function begin(lang) {
  s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: lang });
  await s.start();
  for (const line of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog']) await dbg(line);
}
/** Apply `stone` to `what` (a letter, or "-"): the question and what is said. */
async function rub(stone, what) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'cmd', key: 97, inv: stone }));
  const q = req()?.kind === 'PROMPT_YN' ? req().data.q : '';
  if (q) evs = evs.concat(await answer(what));
  return { q, said: texts(evs).join(' | ') };
}

for (const stone of ['touchstone', 'luckstone', 'loadstone', 'flint stone'])
  for (const identified of [false, true]) {
    await begin('en');
    const st = await add(`uncursed ${stone}`), gem = await add('uncursed ruby');
    if (identified) await dbg('identify');
    const r = await rub(st, gem);
    check(`${identified ? 'identified' : 'unidentified'} ${stone} can be applied`, /rub on the stone\?/.test(r.q) && /You (make red scratch marks|see red streaks) on the stone\./.test(r.said), `${r.q} ${r.said}`);
    await s.close();
  }

// zh-CN: on a touchstone, on another stone
const ZH = [
  ['uncursed ruby', /^你看到石头上留下了红色条痕。$/, /^你在石头上留下了红色划痕。$/],
  ['worthless piece of glass', /^你在石头上留下了划痕。$/, /^你在石头上留下了\S+色划痕。$/],
  ['uncursed long sword', /^“吱吱，吱吱”$/, /^你在石头上留下了划痕。$/],
  ['uncursed silver dagger', /^你在石头上留下了银色的划痕。$/, /^你在石头上留下了银色的划痕。$/],
  ['uncursed quarterstaff', /^你看到石头上留下了木质条痕。$/, /^你看到石头上留下了木质条痕。$/],
  ['uncursed wax candle', /^你看到石头上留下了蜡质的条痕。$/, /^你看到石头上留下了蜡质的条痕。$/],
  ['uncursed cloak of protection', /^灰色石头看起来比刚才光亮了一点。$/, /^灰色石头看起来比刚才光亮了一点。$/],
];
for (const [i, stone] of ['touchstone', 'flint stone'].entries()) {
  await begin('zh-CN');
  const st = await add(`uncursed ${stone}`);
  for (const [name, ...want] of ZH) {
    const l = await add(name);
    const r = await rub(st, l);
    check(`zh-CN, ${name} on a ${stone}`, /^你想在石头上摩擦什么？/.test(r.q) && want[i].test(r.said), r.said);
    await dbg(`item del ${l}`);
  }
  const self = await rub(st, st);
  check(`zh-CN, a ${stone} on itself`, /^你(不能|无法)拿灰色石头摩擦它自己。$/.test(self.said), self.said);
  const hands = await rub(st, '-');
  check(`zh-CN, nothing on a ${stone}`, /^你比划着在石头上摩擦某物。/.test(hands.said) && !/[A-Za-z]/.test(hands.said), hands.said);
  await s.close();
}

// a cursed touchstone shatters a gem of a stack (it resists now and then)
{
  await begin('zh-CN');
  const st = await add('cursed touchstone'), gems = await add('9 uncursed rubies');
  let said = '';
  for (let i = 0; i < 8 && !/震碎/.test(said); i++) said = (await rub(st, gems)).said;
  check('zh-CN, a cursed touchstone shatters one of the gems', /^一声脆响震碎了其中一颗\S*红色宝石。$/.test(said), said);
  await s.close();
}

console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

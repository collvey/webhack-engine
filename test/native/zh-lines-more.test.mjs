#!/usr/bin/env node
/*
 * zh-CN lines that had been corrected but never seen in a game
 * (collvey/webhack-client#104): the genocide scroll's "Wiped out all %s.",
 * the incubus (what it murmurs, and "demands that you pay him"), and the
 * throne's "Thy audience hath been summoned, %s!". Also: the hit and the
 * kill lines, which Chinese puts together by hand, carry their English ids.
 *
 * All three are brought about in a zh-CN session and the line the player
 * gets is checked: no English left in it, no stray space or ASCII full stop.
 * The incubus and the throne are matters of chance, so they are tried until
 * the line comes up (bounded).
 *
 *   test/native/build.sh && node test/native/zh-lines-more.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6; i++) { const r = req(); if (!r || r.kind !== 'PROMPT_YN') break; evs = evs.concat(await answer('PROMPT_YN', { ch: 'y' })); }
  return evs;
}
/** Answer whatever the game asks until it asks nothing: yes, "none", an empty pick. */
async function settle(evs) {
  for (let i = 0; i < 12; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = evs.concat(await answer('PROMPT_YN', { ch: 'y' }));
    else if (r.kind === 'GETLIN') evs = evs.concat(await answer('GETLIN', { text: 'none' }));
    else if (r.kind === 'MENU_SELECT') evs = evs.concat(await answer('MENU_SELECT', { items: [] }));
    else evs = evs.concat(await s.send('k 27'));
  }
  return evs;
}
const msgs = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data);
const byId = (evs, id) => msgs(evs).filter((m) => m.msgid === id).map((m) => m.text);
const english = (t) => /[A-Za-z]/.test(t.replace(/Tester/g, ''));

for (const line of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog']) await dbg(line);
const d = last('INTERACT');
const h = { x: d.hx, y: d.hy };
const dx = h.x < 60 ? 1 : -1;
await dbg(`terrain ${h.x + dx} ${h.y} floor`);

// ---- the scroll of genocide
{
  let evs = await dbg('item add uncursed scroll of genocide');
  const L = msgs(evs).map((m) => /^([a-zA-Z]) - /.exec(m.text)?.[1]).filter(Boolean).at(-1);
  evs = await s.type('r');
  if (req()?.kind === 'PROMPT_YN') evs = evs.concat(await answer('PROMPT_YN', { ch: L }));
  if (req()?.kind === 'GETLIN') evs = evs.concat(await answer('GETLIN', { text: 'soldier' }));
  evs = await settle(evs);
  const wiped = byId(evs, 'Wiped out all %s.');
  check('"Wiped out all soldiers." is all Chinese', wiped.length === 1 && /^所有的.+都灭绝了。$/.test(wiped[0]) && !english(wiped[0]), wiped.join(' | ') || msgs(evs).map((m) => m.text).slice(-4).join(' | '));
}

// ---- a hit and a kill carry the id of their English format (the client knows a blow by it, #127)
{
  for (const line of ['char level 14', 'char luck 10']) await dbg(line);
  await dbg(`mon add sewer rat 1 at ${h.x + dx} ${h.y} asleep`);
  await dbg(`mon set ${h.x + dx} ${h.y} hp 60`);
  let all = [];
  for (let i = 0; i < 40 && !all.some((m) => m.msgid === 'You %s %s!'); i++) {
    let evs = await s.type('F');
    evs = evs.concat(await s.type(dx > 0 ? 'l' : 'h'));
    all = all.concat(msgs(await settle(evs)));
  }
  const hit = all.find((m) => m.msgid === 'You %s %s%s'), kill = all.find((m) => m.msgid === 'You %s %s!');
  check('a hit in Chinese carries the id "You %s %s%s"', !!hit && /^你.+[。！]$/.test(hit.text) && !english(hit.text), hit ? hit.text : all.map((m) => `${m.msgid ?? '-'}|${m.text}`).slice(0, 4).join(' ; '));
  check('the kill in Chinese carries the id "You %s %s!"', !!kill && /^你.+了.+！$/.test(kill.text), kill ? kill.text : '');
}

// ---- the incubus (a new game for each meeting: whether it asks to be paid is decided once per meeting)
{
  let murmur = [], pay = [], meetings = 0;
  for (let game = 0; game < 40 && !(murmur.length && pay.length); game++) {
    const t = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
    await t.start();
    const treq = () => t.lastBatch.findLast((e) => e.type === 'REQ');
    const tans = (kind, extra) => t.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: treq().id, ...extra }));
    const tdbg = async (line) => { await t.send('a ' + JSON.stringify({ a: 'debug', line })); for (let i = 0; i < 6 && treq()?.kind === 'PROMPT_YN'; i++) await tans('PROMPT_YN', { ch: 'y' }); };
    for (const line of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog']) await tdbg(line);
    for (let w = 0; w < game % 13; w++) await t.type('s'); // games started in the same second roll the same dice
    const at = t.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
    const side = at.hx < 60 ? 1 : -1;
    await tdbg(`terrain ${at.hx + side} ${at.hy} floor`);
    await tdbg(`mon add incubus 1 at ${at.hx + side} ${at.hy} hostile`);
    for (let i = 0; i < 40; i++) {
      let evs = await t.type('s');
      for (let k = 0; k < 12 && treq(); k++) evs = evs.concat(treq().kind === 'PROMPT_YN' ? await tans('PROMPT_YN', { ch: 'y' }) : await t.send('k 27'));
      const m = byId(evs, '%s %s%s.');
      const p = byId(evs, '%s demands that you pay %s, but you refuse...');
      if (p.length && !pay.length) pay = p;
      if (m.length) { meetings++; if (!murmur.length) murmur = m; }
      if (m.length || p.length) { // the rest of the meeting comes with the next turns
        for (let k = 0; k < 3 && !p.length; k++) { const more = byId(await t.type('s'), '%s demands that you pay %s, but you refuse...'); if (more.length && !pay.length) pay = more; }
        break;
      }
    }
    await t.close?.();
  }
  console.log(`    (incubus: ${meetings} meetings)`);
  check('what the incubus murmurs: no space after its name, a Chinese full stop, no English', murmur.length === 1 && !/ /.test(murmur[0]) && /。$/.test(murmur[0]) && !/\.$/.test(murmur[0]) && !english(murmur[0]), murmur.join(' | '));
  check('"demands that you pay him": no English pronoun left', pay.length === 1 && !english(pay[0]) && /付钱/.test(pay[0]), pay.join(' | '));
}

// ---- the throne (a new game every 20 sits: what the throne summons and throws about soon buries it)
{
  let heard = [], sits = 0;
  for (let game = 0; game < 40 && !heard.length; game++) {
    const t = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
    await t.start();
    const treq = () => t.lastBatch.findLast((e) => e.type === 'REQ');
    const tans = (kind, extra) => t.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: treq().id, ...extra }));
    const tdbg = async (line) => { await t.send('a ' + JSON.stringify({ a: 'debug', line })); for (let i = 0; i < 6 && treq()?.kind === 'PROMPT_YN'; i++) await tans('PROMPT_YN', { ch: 'y' }); };
    await tdbg('char god on');
    for (let w = 0; w < game % 13; w++) await t.type('s'); // games started in the same second roll the same dice
    const at = t.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
    for (let i = 0; i < 20 && !heard.length; i++, sits++) {
      await tdbg('mon kill all');
      await tdbg(`terrain ${at.hx} ${at.hy} throne`);
      let evs = await t.send('a ' + JSON.stringify({ a: 'sit' }));
      for (let k = 0; k < 8 && treq(); k++) {
        const r = treq();
        evs = evs.concat(r.kind === 'PROMPT_YN' ? await tans('PROMPT_YN', { ch: 'y' }) : r.kind === 'GETLIN' ? await tans('GETLIN', { text: 'none' }) : r.kind === 'MENU_SELECT' ? await tans('MENU_SELECT', { items: [] }) : await t.send('k 27'));
      }
      heard = msgs(evs).map((m) => m.text).filter((x) => /觐见|audience/.test(x));
    }
    await t.close?.();
  }
  console.log(`    (throne: ${sits} sits)`);
  check('"Thy audience hath been summoned": the courtiers, and no English', heard.length === 1 && /汝之觐见者已奉召而来，.+！/.test(heard[0]) && !english(heard[0]), heard.join(' | '));
}

const failed = checks.filter((ok) => !ok).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
await s.close?.();
process.exit(failed ? 1 : 0);

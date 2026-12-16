#!/usr/bin/env node
/*
 * collvey/webhack-engine#61: a tutorial game can be saved and read back, and
 * is still a tutorial game afterwards.
 *
 *  A. Saved early (the hidden door of station 6 found), read back by an
 *     engine that is NOT told this is a tutorial: same square, same turn,
 *     same pack; the rest of the compulsory route plays as before (the first
 *     fight is still hit, hit, miss, kill); the portal still asks whether to
 *     leave the tutorial, and leaving leaves nothing behind.
 *  B. Saved in the middle of the first fight, after the blow that misses:
 *     read back, the next blow kills (the miss is remembered).
 *  C. Saved late (station 18: the box opened, the wand in the pack), read
 *     back: pack and square as saved; nobody dies and the hungry hero is fed
 *     once, as before the save.
 *  D. A real game saved and read back is not a tutorial game.
 *
 *   test/native/build.sh && node test/native/tutorial-save.test.mjs
 */
import fs from 'node:fs';
import { Session } from './lib.mjs';
import { startWalk, CTRL_D } from './tutorial-walker.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const files = () => fs.readdirSync('/nethack_data');
/** The pack as the inventory menu lists it. */
async function pack(w) {
  await w.type('i');
  const items = w.last.filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable !== false && /^\w/.test(e.data.text || '')).map((e) => e.data.text);
  const req = w.last.findLast((e) => e.type === 'REQ');
  if (req) await w.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, items: [] }));
  return items.join(' / ');
}
const notes = (w, id) => w.s.events.filter((e) => e.kind === 'NOTE' && e.data.id === id).length;
/** Save: S, yes; the engine exits. What it was like just before. */
async function save(w) {
  const was = { inv: await pack(w), pos: w.pos(), turn: w.status().turn, hp: w.status().hp };
  await w.type('S');
  const asked = w.last.some((e) => e.type === 'REQ' && e.kind === 'PROMPT_YN' && /Really save\?/.test(e.data.q));
  await w.type('y');
  const code = await w.s.close();
  return { ...was, asked, code };
}
/** Read the save back: no WH_TUTORIAL, so "tutorial" can only come from the save. */
const resume = (role) => startWalk(role, { WH_TUTORIAL: '', WH_KEEP_DATA: '1' });

// --- A ---------------------------------------------------------------------------
{
  const w = await startWalk('valkyrie');
  await w.go(10, 13);
  for (let i = 0; i < 300 && !w.log.some((m) => /You find a hidden door/.test(m)); i++) await w.type('s');
  const was = await save(w);
  check('A: S asks, the engine exits cleanly and a save file is left', was.asked && was.code === 0 && files().some((f) => /save/i.test(f)), `${was.code} ${files().join(' ')}`);
  check('A: no tombstone, no score', !w.log.some((m) => /REST IN PEACE|You (died|quit)/i.test(m)) && files().every((f) => !/record|bon/i.test(f)));

  const r = await resume('valkyrie');
  check('A: read back on the same square, at the same turn, with the same hit points', JSON.stringify(r.pos()) === JSON.stringify(was.pos) && r.status().turn === was.turn && r.status().hp === was.hp, `${JSON.stringify(r.pos())} turn ${r.status().turn} vs ${JSON.stringify(was.pos)} turn ${was.turn}`);
  check('A: the engine says it is a tutorial game again (NOTE tutorial-resume)', notes(r, 'tutorial-resume') === 1);
  check('A: the save file is used up', files().every((f) => !/save/i.test(f)), files().join(' '));
  // the rest of the compulsory route
  r.opened.add('10,12');
  await r.go(15, 11);
  const spots = [[14, 11], [14, 12], [15, 12], [16, 12], [16, 11]];
  for (let i = 0; i < 400 && spots.filter(([x, y]) => r.shown(x, y) === '^').length < 4; i++) await r.type('s');
  for (const [x, y] of spots) if (r.shown(x, y) === '^') r.blocked.add(`${x},${y}`);
  r.blocked.add('15,16');
  await r.go(19, 14); await r.type(','); await r.type('Wa');
  for (let i = 0; i < 8 && !r.said(r.last, /You finish your dressing maneuver|You are now wearing/); i++) await r.type('s');
  await r.go(21, 15); await r.type(','); await r.type('wb');
  await r.go(23, 14);
  const outcome = [];
  for (let i = 0; i < 6 && !r.log.some((m) => /You kill the jackal/.test(m)); i++) {
    const n = r.log.length;
    await r.type('Fj');
    const said = r.log.slice(n).join(' ');
    outcome.push(/You kill/.test(said) ? 'kill' : /You miss/.test(said) ? 'miss' : /You hit/.test(said) ? 'hit' : '?');
  }
  check('A: after the save the first fight is still hit, hit, miss, kill', outcome.join(',') === 'hit,hit,miss,kill', outcome.join(','));
  await r.go(23, 16); await r.go(26, 16);
  await r.type('l');
  check('A: the portal still asks whether to leave the tutorial', r.last.some((e) => e.type === 'REQ' && e.kind === 'PROMPT_YN' && /Leave the tutorial and start the real game\?/.test(e.data.q)));
  await r.type('y');
  const code = await r.s.close();
  check('A: leaving ends the game cleanly and leaves no save, no score', code === 0 && notes(r, 'tutorial-exit') === 1 && files().every((f) => !/save|record|bon/i.test(f)), `${code} ${files().join(' ')}`);
}

// --- B ---------------------------------------------------------------------------
{
  const w = await startWalk('samurai');
  await w.compulsoryUntilFight?.();
  if (!w.compulsoryUntilFight) {
    // the compulsory route up to the foe, then three blows: hit, hit, miss
    await w.go(10, 13);
    for (let i = 0; i < 300 && !w.log.some((m) => /You find a hidden door/.test(m)); i++) await w.type('s');
    w.opened.add('10,12');
    await w.go(15, 11);
    const spots = [[14, 11], [14, 12], [15, 12], [16, 12], [16, 11]];
    for (let i = 0; i < 400 && spots.filter(([x, y]) => w.shown(x, y) === '^').length < 4; i++) await w.type('s');
    for (const [x, y] of spots) if (w.shown(x, y) === '^') w.blocked.add(`${x},${y}`);
    w.blocked.add('15,16');
    await w.go(23, 14);
  }
  for (let i = 0; i < 3; i++) await w.type('Fj');
  check('B: three blows before the save: the third misses', /You miss/.test(w.log.slice(-3).join(' ')) && !w.log.some((m) => /You kill the jackal/.test(m)), w.log.slice(-3).join(' | '));
  await save(w);
  const r = await resume('samurai');
  await r.type('Fj');
  check('B: read back, the fourth blow kills: the miss was remembered', r.log.some((m) => /You kill the jackal/.test(m)), r.log.slice(-3).join(' | '));
  await r.s.close();
}

// --- C ---------------------------------------------------------------------------
{
  const w = await startWalk('wizard');
  await w.compulsory();
  // station 18: loot the box at (41,6) and take the wand out (as tutorial-advanced.test.mjs)
  const pending = (kind) => w.last.some((e) => e.type === 'REQ' && (!kind || e.kind === kind));
  const resp = (kind, extra) => w.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: w.last.findLast((e) => e.type === 'REQ').id, ...extra }));
  const pick = (re) => resp('MENU_SELECT', { items: w.last.filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable && re.test(e.data.text)).map((e) => ({ item_id: e.data.item_id, count: -1 })) });
  await w.go(39, 6); await w.go(41, 6);
  await w.send('k 35'); await resp('GETLIN', { text: 'loot' });
  await w.type('y');
  await pick(/take something out/);
  await pick(/wand/);
  check('C: at station 18 with the wand in the pack', w.log.some((m) => /^[a-zA-Z] - .*wand/.test(m)) && !pending(), w.log.slice(-3).join(' | '));
  const was = await save(w);
  check('C: saved', was.asked && was.code === 0 && files().some((f) => /save/i.test(f)), files().join(' '));
  const r = await resume('wizard');
  check('C: read back at station 18 on the same square, at the same turn', JSON.stringify(r.pos()) === JSON.stringify(was.pos) && r.status().turn === was.turn, `${JSON.stringify(r.pos())} turn ${r.status().turn}`);
  { const now = await pack(r); check('C: the pack is what it was', now === was.inv && /wand/.test(now) && notes(r, 'tutorial-resume') === 1, `${now} vs ${was.inv}`); }
  // the rules: fed once when hungry, and nobody dies
  for (let i = 0; i < 60 && !r.log.some((m) => /Looks like you're getting hungry/.test(m)); i++) await r.type('n20s');
  check('C: the hungry hero is still fed in a game read back', r.log.some((m) => /Looks like you're getting hungry/.test(m)), `turn ${r.status().turn}`);
  for (let i = 0; i < 200 && !r.log.some((m) => /In the tutorial you get back up/.test(m)) && !r.s.exited; i++) await r.type('n20s');
  check('C: starving does not kill in a game read back', r.log.some((m) => /In the tutorial you get back up/.test(m)) && !r.s.exited, `turn ${r.status().turn}; ${r.log.slice(-2).join(' | ')}`);
  await r.s.close();
}

// --- D ---------------------------------------------------------------------------
{
  const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
  await s.start();
  await s.type('s'); await s.type('S'); await s.type('y');
  await s.close();
  const r = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_KEEP_DATA: '1' });
  await r.start();
  check('D: a real game read back is not a tutorial game', !r.events.some((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-resume') && r.events.some((e) => e.kind === 'INTERACT'));
  await r.type('S');
  await r.type('y');
  await r.close();
}

console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

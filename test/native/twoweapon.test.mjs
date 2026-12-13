#!/usr/bin/env node
/*
 * collvey/webhack-engine#46: #twoweapon and the weapon swap as actions on the
 * hero, for the right-click menu (design: 需要新增的鼠标互动).
 *
 *   test/native/build.sh && node test/native/twoweapon.test.mjs
 *
 * Ordinary games, not tutorial games. A Samurai starts with a katana wielded
 * and a short sword (a "wakizashi" to a Samurai) as the alternate weapon and can fight with both; a Wizard
 * cannot fight with two weapons at all.
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
async function game(role) {
  const s = new Session({ WH_ROLE: role, WH_NAME: 'Tester' });
  const log = [];
  const note = (evs) => { for (const e of evs) if (e.kind === 'MESSAGE') log.push(e.data.text); return evs; };
  note(await s.start());
  const self = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data.self;
  const act = async (a) => note(await s.send('a ' + JSON.stringify({ a })));
  const type = async (text) => { for (const ch of text) note(await s.type(ch)); };
  return { s, log, self, act, type };
}

{
  const g = await game('samurai');
  check('Samurai: self actions include twoweapon and swap', g.self().acts.includes('twoweapon') && g.self().acts.includes('swap'), g.self().acts.join(' '));
  check('Samurai at the start: both hands hold a weapon, not fighting with two yet', g.self().hands === true && g.self().twoweap === false, JSON.stringify({ hands: g.self().hands, twoweap: g.self().twoweap }));
  await g.act('twoweapon');
  check('ACTION twoweapon starts two-weapon combat', g.log.some((m) => /You begin two-weapon combat/.test(m)) && g.self().twoweap === true, g.log.at(-1));
  check('twoweapon stays offered while fighting with two weapons', g.self().acts.includes('twoweapon'));
  await g.act('twoweapon');
  check('ACTION twoweapon again stops it', g.log.some((m) => /You switch to your primary weapon/.test(m)) && g.self().twoweap === false, g.log.at(-1));
  await g.act('swap');
  check('ACTION swap exchanges the two weapons', g.log.some((m) => /wakizashi \(weapon in hand\)/.test(m)) && g.log.some((m) => /katana \(alternate weapon; not wielded\)/.test(m)), g.log.slice(-2).join(' | '));
  check('still both hands after the swap', g.self().hands === true);
  // the same through the keys, to show the actions are the commands
  await g.type('X');
  check("the 'X' key does the same as the action", g.self().twoweap === true);
  await g.s.close();
}
{
  const g = await game('wizard');
  check('Wizard: twoweapon is not offered, swap is', !g.self().acts.includes('twoweapon') && g.self().acts.includes('swap'), g.self().acts.join(' '));
  check('Wizard: one weapon, so hands is false', g.self().hands === false && g.self().twoweap === false);
  await g.type('X');
  check("the engine's own answer to 'X' confirms a Wizard cannot", g.log.some((m) => /aren't able to use two weapons at once/.test(m)), g.log.at(-1));
  await g.act('swap');
  check('Wizard: swap leaves the hands empty and the staff as the alternate', g.log.some((m) => /You are empty handed/.test(m)) && g.self().hands === false, g.log.slice(-2).join(' | '));
  await g.s.close();
}
for (const [role, can] of [['archeologist', true], ['barbarian', true], ['caveman', false], ['healer', false], ['knight', true], ['monk', false], ['priest', false], ['ranger', false], ['rogue', true], ['tourist', true], ['valkyrie', true]]) {
  const g = await game(role);
  check(`${role}: twoweapon ${can ? 'offered' : 'not offered'}`, g.self().acts.includes('twoweapon') === can);
  await g.s.close();
}
console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

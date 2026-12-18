#!/usr/bin/env node
/*
 * WebHack-Steam#196: NAMES, the names the game shows for every object type
 * once identified, every monster, map feature and trap, and every monster
 * and object class, in the game's language, once per language. The symbol
 * codex (符号图鉴) uses them so that its words are the game's.
 *
 *   test/native/build.sh && node test/native/names.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function names(env) {
  const s = new Session({ WH_ROLE: 'wizard', WH_NAME: 'Tester', ...env });
  await s.start();
  const all = s.events.filter((e) => e.kind === 'NAMES');
  const first = s.events.findIndex((e) => e.kind === 'NAMES');
  const firstInteract = s.events.findIndex((e) => e.kind === 'INTERACT');
  await s.send('k ' + 's'.charCodeAt(0));
  const again = s.events.filter((e) => e.kind === 'NAMES').length;
  await s.close();
  return { data: all[0]?.data, count: all.length, again, first, firstInteract };
}
const row = (rows, i) => rows?.find((r) => r[0] === i);

const en = await names({});
check('NAMES comes before the first INTERACT', en.first >= 0 && en.first < en.firstInteract, `${en.first} / ${en.firstInteract}`);
check('NAMES is sent once', en.count === 1 && en.again === 1, `${en.count}, then ${en.again}`);
const d = en.data;
check('every object type, by its identified name', d?.o.length > 400 && row(d.o, 400)?.[1] === 'wand of digging' && row(d.o, 284)?.[1] === 'potion of gain level',
  JSON.stringify([row(d?.o, 400), row(d?.o, 284)]));
check('unidentified for the hero, named anyway; the knowledge is not changed', /glass/.test(row(d?.o, 433)?.[1] ?? ''), JSON.stringify(row(d?.o, 433)));
check('types that need a monster or a fruit: their own name', row(d?.o, 0)?.[1] === 'strange object' && row(d?.o, 240)?.[1] === 'corpse', JSON.stringify([row(d?.o, 0), row(d?.o, 240)]));
check('every monster', d?.m.length === 381 && row(d.m, 0)?.[1] === 'giant ant', JSON.stringify(row(d?.m, 0)));
check('map features and traps', row(d?.c, 12)?.[1] === 'doorway' && row(d?.c, 46)?.[1] === 'bear trap', JSON.stringify([row(d?.c, 12), row(d?.c, 46)]));
check('classes with their symbol', JSON.stringify(row(d?.mc, 1)) === '[1,"a","ant or other insect"]' && JSON.stringify(row(d?.oc, 11)) === '[11,"/","wand"]',
  JSON.stringify([row(d?.mc, 1), row(d?.oc, 11)]));

const zh = await names({ WH_LANG: 'zh-CN' });
const z = zh.data;
check('in Chinese: the game\'s words', row(z?.m, 0)?.[1] === '巨蚁' && row(z?.o, 400)?.[1] === '挖掘魔杖' && row(z?.c, 46)?.[1] === '捕熊夹',
  JSON.stringify([row(z?.m, 0), row(z?.o, 400), row(z?.c, 46)]));

console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

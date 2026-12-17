#!/usr/bin/env node
/*
 * WebHack-Steam#189: OBJECTS, what the hero knows of object types with looks
 * of their own. The interface draws each type with the tile of this game's
 * look and must not name a type the hero has not identified.
 *
 *   test/native/build.sh && node test/native/objects.test.mjs
 *
 * An ordinary Wizard game: the cloak of magic resistance it starts with is
 * known, most potions are not.
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const s = new Session({ WH_ROLE: 'wizard', WH_NAME: 'Tester' });
await s.start();
const first = s.events.findIndex((e) => e.kind === 'OBJECTS');
const firstInteract = s.events.findIndex((e) => e.kind === 'INTERACT');
check('OBJECTS comes before the first INTERACT', first >= 0 && first < firstInteract, `${first} / ${firstInteract}`);
const rows = s.events[first]?.data?.t ?? [];
check('every type with a description is listed', rows.length > 200, `${rows.length} rows`);
const byName = (re) => rows.find((r) => re.test(r[4]));

// looks: no two types share one this game; some type has another's
const shared = rows.filter((r) => r[3] === 1);
const looks = new Set(rows.map((r) => r[1]));
check('no two types have the same look', looks.size === rows.length, `${looks.size} looks, ${rows.length} rows`);
check('some type has another look this game', shared.some((r) => r[1] !== r[0]), `${shared.length} with shared looks`);
const potions = rows.filter((r) => / potion$|^potion of /.test(r[4]));
check('a potion\'s look is a potion\'s', potions.every((r) => potions.some((p) => p[0] === r[1])), `${potions.length} potions`);

// known: the hero's own cloak; not known: a potion named by its looks
const cloak = byName(/magic resistance/);
check('the starting cloak is known and named', !!cloak && cloak[2] === 1 && cloak[3] === 1, JSON.stringify(cloak));
const potion = rows.find((r) => r[2] === 0 && / potion$/.test(r[4]));
check('an unknown potion is named by its looks', !!potion && !/ of /.test(potion[4]), JSON.stringify(potion));
check('no unknown type is named by its type', rows.filter((r) => r[2] === 0).every((r) => !/ of (healing|gain level|teleportation|genocide|digging|wishing)\b/.test(r[4])));

// nothing changed: no second OBJECTS
await s.send('k ' + 's'.charCodeAt(0));
check('a turn that discovers nothing sends no OBJECTS', s.events.filter((e) => e.kind === 'OBJECTS').length === 1);

await s.close();
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

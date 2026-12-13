#!/usr/bin/env node
/*
 * collvey/webhack-client#87: running, for the mouse. The action "run" with a
 * direction does what "G" and a direction key do.
 *
 *   test/native/build.sh && node test/native/run-action.test.mjs
 *
 * The first room of the tutorial: the hero starts at its east end.
 */
import { startWalk } from './tutorial-walker.mjs';

const w = await startWalk('valkyrie');
const a = w.pos();
await w.send('a ' + JSON.stringify({ a: 'run', dx: -1, dy: 0 }));
const b = w.pos();
w.check('run west: more than one square in one action, along the row', a.y === b.y && a.x - b.x > 1, `${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
await w.type('Gl');
const c = w.pos();
w.check('"G" and "l" run back the same way', c.x === a.x && c.y === a.y, JSON.stringify(c));
await w.send('a ' + JSON.stringify({ a: 'run', dx: 0, dy: 0 }));
w.check('no direction: nothing happens', w.pos().x === c.x && w.pos().y === c.y);
await w.s.close();
const ok = w.checks.every((k) => k.ok);
console.log(`\n${w.checks.filter((k) => k.ok).length}/${w.checks.length} checks passed`);
process.exit(ok ? 0 : 1);

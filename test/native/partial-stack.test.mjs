#!/usr/bin/env node
/*
 * collvey/webhack-client#87: part of a stack, for the mouse. An action on an
 * item may carry "n": that many of the stack are dropped or picked up, as
 * "d3d" and the count in the pick-up menu do for the keyboard.
 *
 *   test/native/build.sh && node test/native/partial-stack.test.mjs
 *
 * An ordinary Samurai game: d is a stack of ya (arrows).
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const s = new Session({ WH_ROLE: 'samurai', WH_NAME: 'Tester' });
const log = [];
const note = (evs) => { for (const e of evs) if (e.kind === 'MESSAGE') log.push(e.data.text); return evs; };
note(await s.start());
const act = async (a) => note(await s.send('a ' + JSON.stringify(a)));
const here = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data.here;

await act({ a: 'cmd', key: 'd'.charCodeAt(0), inv: 'd', n: 3 });
check('drop with n=3 drops three of the stack', log.some((m) => /^You drop 3 ((blessed|uncursed|cursed) )?(\+0 )?ya\b/.test(m)), log.at(-1));
const ya = here().find((o) => o.k === 'obj' && /ya/.test(o.n));
check('three ya lie here', !!ya && /^3 ((blessed|uncursed|cursed) )?(\+0 )?ya/.test(ya.n), JSON.stringify(here()).slice(0, 200));

const b1 = log.length;
await act({ a: 'pickup', ids: [ya.id], n: 2 });
check('pickup with n=2 takes two of the three', log.slice(b1).some((m) => /^d - 2 ((blessed|uncursed|cursed) )?(\+0 )?ya/.test(m)) && /^(an? )?((blessed|uncursed|cursed) )?(\+0 )?ya\b/.test(here().find((o) => o.k === 'obj' && /ya/.test(o.n))?.n ?? ''), `${log.at(-1)} | ${JSON.stringify(here()).slice(0, 160)}`);

await act({ a: 'cmd', key: 'd'.charCodeAt(0), inv: 'd', n: 5 });
const five = here().filter((o) => o.k === 'obj' && /ya/.test(o.n));
const b0 = log.length;
await act({ a: 'pickup', ids: [five[0].id], n: 1 });
check('pickup with n=1 takes one', log.slice(b0).some((m) => /^d - (an? )?((blessed|uncursed|cursed) )?(\+0 )?ya/.test(m)), log.slice(b0).join(' | '));

const before = log.length;
await act({ a: 'cmd', key: 'd'.charCodeAt(0), inv: 'd', n: 9999 });
check('a count as large as the stack drops all of it', log.slice(before).some((m) => /^You drop \d+ ((blessed|uncursed|cursed) )?(\+0 )?ya\b/.test(m)), log.at(-1));
const b2 = log.length;
await act({ a: 'cmd', key: 'd'.charCodeAt(0), inv: 'c' });
check('no count: the item goes whole, as before', log.slice(b2).some((m) => /^You drop .*yumi/.test(m)), log.slice(b2).join(' | '));
await s.close();
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

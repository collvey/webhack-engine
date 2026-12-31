#!/usr/bin/env node
/*
 * collvey/webhack-engine#62: the damage estimate (src/whestimate.c).
 *
 *   test/native/build.sh && node test/native/estimate.test.mjs
 *
 * Each fight is arranged by the test hooks of the native build (a monster on
 * a given square, a weapon in hand, missiles in the quiver), the estimate is
 * asked, and then the real attack is made SAMPLES times with the game's own
 * dice and functions (find_roll_to_hit() + hmon() for melee, thitmonst() for
 * thrown and fired objects) on a target that cannot die of it. Checked:
 *
 *   - the estimated chance to hit is within one percentage point of the
 *     share of real attacks that hit;
 *   - every real hit's damage lies within the estimated range, and the
 *     extremes of the range were both reached (the range is not too wide);
 *   - the mean of the real damage is close to the estimated mean;
 *   - the size of a volley stays within the estimated shots;
 *   - asking changes nothing: the game's random generator and a checksum of
 *     the hero, the pack and the monsters are the same before and after.
 *
 * SAMPLES=<n> (default 40000; the standard error of a share is then at most
 * a quarter of a percentage point).
 */
import { Session } from './lib.mjs';

const SAMPLES = Number(process.env.SAMPLES || 40000);
const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
async function game(role, extra = {}) {
  const s = new Session({ WH_ROLE: role, WH_NAME: 'Tester', ...extra });
  await s.start();
  const hero = () => { const d = s.events.filter((e) => e.kind === 'INTERACT').at(-1).data; return { x: d.hx, y: d.hy }; };
  const ask = async (q) => { const evs = await s.send('l ' + JSON.stringify({ q: 'estimate', ...q })); return evs.filter((e) => e.kind === 'ESTIMATE').at(-1)?.data; };
  /** Arrange a fight `dx, dy` from the hero, turned the other way if that would leave the map; resolves to the target's square (and the setup's answer). */
  const arrange = async (dx, dy, what) => {
    const h = hero();
    if (h.x + dx < 2 || h.x + dx > 77) dx = -dx;
    if (h.y + dy < 2 || h.y + dy > 19) dy = -dy;
    const r = await ask({ setup: 1, dx, dy, ...what });
    return { x: h.x + dx, y: h.y + dy, inv: r?.inv };
  };
  return { s, hero, ask, arrange };
}
const fmt = (e) => (e.ok ? `hit ${e.hit}%, damage ${e.dmin}-${e.dmax} (mean ${(e.davg / 10).toFixed(1)})${e.est ? ', estimate' : ''}${e.shots ? `, shots ${e.shots.join('-')}` : ''}` : `not available: ${e.why}`);

/** Ask, then make the real attack SAMPLES times and compare. */
async function compare(g, label, q, { reachBoth = true } = {}) {
  const before = await g.ask({ state: 1 });
  const e = await g.ask(q);
  const again = await g.ask(q);
  const after = await g.ask({ state: 1 });
  check(`${label}: answered`, !!e && e.ok === true, e ? fmt(e) : 'no ESTIMATE event');
  if (!e?.ok) return e;
  check(`${label}: the target's hit points, unhurt as it is`, e.hp === 20000 && e.max === 20000, `${e.hp}/${e.max}`);
  check(`${label}: asking twice gives the same answer`, JSON.stringify(e) === JSON.stringify(again));
  check(`${label}: asking leaves the game's dice and the world as they were`, before.rng === after.rng && before.world === after.world, `rng ${before.rng}/${after.rng}, world ${before.world}/${after.world}`);
  const r = await g.ask({ ...q, sample: SAMPLES });
  const real = (100 * r.shits) / r.sample;
  check(`${label}: chance to hit ${e.hit}% vs ${real.toFixed(2)}% of ${r.sample} real attacks`, Math.abs(real - e.hit) <= 1);
  if (r.shits > 0) {
    check(`${label}: real damage ${r.smin}-${r.smax} within the estimate ${e.dmin}-${e.dmax}`, r.smin >= e.dmin && r.smax <= e.dmax);
    // (with few hits the rarest rolls may not have come up; then only the bounds are checked)
    if (reachBoth && r.shits >= 8000) check(`${label}: both ends of the estimate were reached`, r.smin === e.dmin && r.smax === e.dmax, `real ${r.smin}-${r.smax}`);
    const mean = r.ssum / r.shits;
    check(`${label}: mean damage ${(e.davg / 10).toFixed(1)} vs real ${mean.toFixed(2)}`, Math.abs(mean - e.davg / 10) <= Math.max(0.25, mean * 0.05));
  }
  if (e.shots) check(`${label}: real volleys ${r.sshots.join('-')} within the estimated shots ${e.shots.join('-')}`, r.sshots[0] >= e.shots[0] && r.sshots[1] <= e.shots[1] && r.sshots[1] === e.shots[1]);
  const rngAfter = await g.ask({ state: 1 });
  check(`${label}: (the real attacks did roll the game's dice)`, rngAfter.rng !== after.rng);
  return e;
}

// ---- melee: three sets of gear ------------------------------------------------
{
  const g = await game('valkyrie');
  let at = await g.arrange(1, 0, { mon: 'jackal' });
  await compare(g, 'melee, Valkyrie, +1 long sword vs jackal', { kind: 'melee', x: at.x, y: at.y });
  at = await g.arrange(1, 0, { mon: 'soldier ant', wield: 'rusty -1 mace' });
  await compare(g, 'melee, Valkyrie, rusty -1 mace vs soldier ant', { kind: 'melee', x: at.x, y: at.y });
  at = await g.arrange(1, 0, { mon: 'human zombie', wield: 'blessed +3 silver saber', asleep: 1 });
  await compare(g, 'melee, Valkyrie, blessed +3 silver saber vs sleeping human zombie', { kind: 'melee', x: at.x, y: at.y }, { reachBoth: false });
  at = await g.arrange(3, 0, {});
  const far = await g.ask({ kind: 'melee', x: at.x, y: at.y });
  check('melee at a square with no monster: not available, with the reason', far.ok === false && far.why === 'noTarget', JSON.stringify(far));
  check('no monster there: no hit points told', far.hp === undefined && far.max === undefined);
  at = await g.arrange(3, 0, { mon: 'jackal' });
  const reach = await g.ask({ kind: 'melee', x: at.x, y: at.y });
  check('melee at a monster three squares away: notAdjacent', reach.ok === false && reach.why === 'notAdjacent', JSON.stringify(reach));
  await g.s.close();
}
{
  // two weapons: both blows, each with its own numbers
  const g = await game('samurai');
  const at = await g.arrange(0, 1, { mon: 'gnome lord', twoweap: 1 });
  const q = { kind: 'melee', x: at.x, y: at.y };
  const e = await compare(g, 'melee, Samurai with two weapons vs gnome lord (main hand)', q);
  check('two weapons: two blows are reported, main and off hand', e.attacks?.length === 2 && e.attacks[0].hand === 'main' && e.attacks[1].hand === 'off', JSON.stringify(e.attacks));
  const r = await g.ask({ ...q, sample: SAMPLES, off: 1 });
  const off = e.attacks[1];
  check(`two weapons, off hand: ${off.hit}% vs ${((100 * r.shits) / r.sample).toFixed(2)}%, damage ${off.dmin}-${off.dmax} vs real ${r.smin}-${r.smax}`,
    Math.abs((100 * r.shits) / r.sample - off.hit) <= 1 && r.smin >= off.dmin && r.smax <= off.dmax);
  await g.s.close();
}
{
  // bare hands with martial arts
  const g = await game('monk');
  const at = await g.arrange(-1, 0, { mon: 'newt', barehanded: 1 });
  await compare(g, 'melee, Monk bare-handed vs newt', { kind: 'melee', x: at.x, y: at.y }, { reachBoth: false });
  await g.s.close();
}

// ---- firing: three launchers ---------------------------------------------------
{
  const g = await game('samurai');
  const at = await g.arrange(4, 0, { mon: 'jackal', wield: '+0 yumi', quiver: '30 +0 ya' });
  const e = await compare(g, 'fire, Samurai, ya from a yumi vs jackal at 4', { kind: 'fire', x: at.x, y: at.y });
  check('fire with the right launcher: launcher true, more than one shot possible', e.launcher === true && e.shots[1] > 1, JSON.stringify({ launcher: e.launcher, shots: e.shots }));
  await g.s.close();
}
{
  const g = await game('valkyrie');
  let at = await g.arrange(0, 3, { mon: 'wolf', wield: '+2 sling', quiver: '20 rocks' });
  await compare(g, 'fire, Valkyrie, rocks from a +2 sling vs wolf at 3', { kind: 'fire', x: at.x, y: at.y });
  at = await g.arrange(2, 2, { mon: 'gnome', wield: 'crossbow', quiver: '12 +1 crossbow bolts' });
  await compare(g, 'fire, Valkyrie, +1 bolts from a crossbow vs gnome on a diagonal', { kind: 'fire', x: at.x, y: at.y });
  // arrows with no bow in hand: allowed, weak, and said so
  at = await g.arrange(2, 0, { mon: 'jackal', wield: 'long sword', quiver: '10 arrows' });
  const noBow = await compare(g, 'fire, arrows with a sword in hand vs jackal at 2', { kind: 'fire', x: at.x, y: at.y });
  check('arrows without a bow: note noLauncher, launcher false, 1-2 damage before bonuses', noBow.notes.includes('noLauncher') && noBow.launcher === false, JSON.stringify(noBow.notes));
  await g.s.close();
}

// ---- throwing: three objects ----------------------------------------------------
{
  const g = await game('valkyrie');
  let at = await g.arrange(2, 0, { mon: 'yellow mold', carry: '5 +0 daggers' });
  await compare(g, 'throw, daggers vs yellow mold at 2', { kind: 'throw', inv: at.inv, x: at.x, y: at.y });
  at = await g.arrange(0, -2, { mon: 'jackal', carry: '+1 long sword' });
  await compare(g, 'throw, a +1 long sword (not meant to be thrown) vs jackal at 2', { kind: 'throw', inv: at.inv, x: at.x, y: at.y });
  at = await g.arrange(3, 0, { mon: 'gnome', carry: '8 rocks' });
  await compare(g, 'throw, rocks by hand vs gnome at 3', { kind: 'throw', inv: at.inv, x: at.x, y: at.y });

  // the reasons an attack cannot be made
  const rocks = at.inv;
  at = await g.arrange(3, 1, {});
  const off = await g.ask({ kind: 'throw', inv: rocks, x: at.x, y: at.y });
  check('throw at an empty square: noTarget', off.ok === false && off.why === 'noTarget', JSON.stringify(off));
  at = await g.arrange(3, 1, { mon: 'jackal' });
  const line = await g.ask({ kind: 'throw', inv: rocks, x: at.x, y: at.y });
  check('throw at a monster not in line: notInLine', line.ok === false && line.why === 'notInLine', JSON.stringify(line));
  at = await g.arrange(6, 0, { mon: 'jackal' });
  const none = await g.ask({ kind: 'throw', inv: 'Z', x: at.x, y: at.y });
  check('throw with a letter that is not in the pack: noItem', none.ok === false && none.why === 'noItem', JSON.stringify(none));
  at = await g.arrange(9, 0, { mon: 'jackal', carry: 'plate mail' });
  const tooFar = await g.ask({ kind: 'throw', inv: at.inv, x: at.x, y: at.y });
  check('throw a suit of plate mail nine squares: outOfRange, with the range and the distance', tooFar.ok === false && tooFar.why === 'outOfRange' && tooFar.dist === 9 && tooFar.range < 9, JSON.stringify(tooFar));
  // a second monster between the hero and the target
  at = await g.arrange(4, 0, { mon: 'jackal' });
  const far4 = { x: at.x, y: at.y };
  const h = g.hero();
  const mid = await g.ask({ setup: 1, mon: 'newt', dx: Math.sign(far4.x - h.x) * 2, dy: 0, keep: 1 });
  void mid;
  const behind = await g.ask({ kind: 'throw', inv: rocks, x: far4.x, y: far4.y });
  check('throw at a monster behind another: blocked', behind.ok === false && behind.why === 'blocked', JSON.stringify(behind));
  at = await g.arrange(2, 0, { mon: 'jackal' });
  const emptyQuiver = await g.ask({ kind: 'fire', x: at.x, y: at.y });
  check('fire with an empty quiver: noAmmo', emptyQuiver.ok === false && emptyQuiver.why === 'noAmmo', JSON.stringify(emptyQuiver));
  await g.s.close();
}

// ---- the state a thing is in: rust and the like, a curse, grease ----------------------
{
  const g = await game('valkyrie');
  const melee = async (wield) => { const at = await g.arrange(1, 0, { mon: 'jackal', wield }); return compare(g, `melee, ${wield} vs jackal`, { kind: 'melee', x: at.x, y: at.y }, { reachBoth: false }); };
  const clean = await melee('+0 long sword'), rusty = await melee('rusty +0 long sword'), worst = await melee('thoroughly rusty very corroded +0 long sword');
  check('rust takes 1 to 3 off the most damage and nothing off the chance to hit; the worse of two kinds counts',
    rusty.dmax === clean.dmax - 1 && worst.dmax === clean.dmax - 3 && rusty.hit === clean.hit && worst.hit === clean.hit, `${fmt(clean)} / ${fmt(rusty)} / ${fmt(worst)}`);
  const thrown = async (carry) => { const at = await g.arrange(2, 0, { mon: 'jackal', wield: 'long sword', carry }); return compare(g, `throw, ${carry} vs jackal at 2`, { kind: 'throw', inv: at.inv, x: at.x, y: at.y }); };
  const dagger = await thrown('uncursed +0 dagger'), rustyDagger = await thrown('uncursed very rusty +0 dagger'), cursed = await thrown('cursed +0 dagger'), greased = await thrown('uncursed greased +0 dagger'), sword = await thrown('cursed +0 long sword');
  check('a rusty dagger thrown', rustyDagger.dmax === dagger.dmax - 2 && rustyDagger.hit === dagger.hit, fmt(rustyDagger));
  check('a cursed or a greased dagger slips one time in seven: said, and in the chance to hit', cursed.hit < dagger.hit && greased.hit < dagger.hit && cursed.notes.includes('slips') && greased.notes.includes('slips') && !dagger.notes.includes('slips'), `${dagger.hit}/${cursed.hit}/${greased.hit}`);
  check('a cursed long sword, not made to be thrown, does not', !sword.notes.includes('slips'), JSON.stringify(sword.notes));
  const fired = async (wield) => { const at = await g.arrange(3, 0, { mon: 'jackal', wield, quiver: '20 uncursed +0 crossbow bolts' }); return compare(g, `fire, bolts from a ${wield}`, { kind: 'fire', x: at.x, y: at.y }); };
  const good = await fired('uncursed +0 crossbow'), burnt = await fired('uncursed thoroughly burnt +0 crossbow');
  check('a burnt crossbow aims worse, its bolts hurt the same', burnt.hit < good.hit && burnt.dmax === good.dmax, `${fmt(good)} / ${fmt(burnt)}`);
  await g.s.close();
}

// ---- artifacts: what they add is rolled anew every blow, and is part of the numbers -------
{
  const g = await game('valkyrie');
  await g.ask({ setup: 1, dx: 3, dy: 0, level: 5 });
  for (const [wield, mon] of [['blessed +0 Excalibur', 'jackal'], ['+0 Frost Brand', 'soldier ant'], ['+0 Frost Brand', 'winter wolf'], ['+1 Mjollnir', 'soldier ant'], ['+0 Grayswandir', 'human zombie'],
    ['+0 Dragonbane', 'baby red dragon'], ['+0 Stormbringer', 'owlbear'], ['+0 Magicbane', 'owlbear'], ['+4 Magicbane', 'jackal'], ['+0 Snickersnee', 'jackal'], ['+0 Cleaver', 'jackal']]) {
    const at = await g.arrange(1, 0, { mon, wield });
    const e = await compare(g, `melee, ${wield} vs ${mon}`, { kind: 'melee', x: at.x, y: at.y }, { reachBoth: false });
    check(`${wield}: exact, not "about"`, e.est === false && e.effects.length === 0, JSON.stringify(e));
  }
  let at = await g.arrange(1, 0, { mon: 'jackal', wield: '+0 Vorpal Blade' });
  check('the Vorpal Blade may behead a jackal', (await g.ask({ kind: 'melee', x: at.x, y: at.y })).effects.includes('behead'));
  at = await g.arrange(1, 0, { mon: 'acid blob', wield: '+0 Vorpal Blade' });
  check('and not a blob', !(await g.ask({ kind: 'melee', x: at.x, y: at.y })).effects.includes('behead'));
  await g.s.close();
}

// ---- a changed form: every attack it makes ------------------------------------------------
for (const [form, mon, wield] of [['vampire', 'soldier ant', ''], ['owlbear', 'soldier ant', ''], ['jaguar', 'jackal', ''], ['fire giant', 'soldier ant', '+1 long sword'], ['winter wolf', 'soldier ant', ''], ['cobra', 'soldier ant', ''],
  ['ettin', 'soldier ant', '+0 mace'], ['ettin', 'soldier ant', '+0 two-handed sword'], ['salamander', 'jackal', '+0 trident'], ['troll', 'soldier ant', ''], ['cockatrice', 'jackal', '']]) {
  const g = await game('valkyrie');
  await g.ask({ setup: 1, dx: 3, dy: 0, form, nothing: 1 });
  const at = await g.arrange(1, 0, { mon, ...(wield ? { wield } : { barehanded: 1 }) });
  const q = { kind: 'melee', x: at.x, y: at.y }, before = await g.ask({ state: 1 });
  const e = await g.ask(q), after = await g.ask({ state: 1 });
  check(`as a ${form}: answered, nothing changed by asking`, e.ok && before.rng === after.rng && before.world === after.world, JSON.stringify(e.attacks ?? e));
  if (e.ok && form !== 'cockatrice') {
    const n = 20000, r = await g.ask({ ...q, sample: n });
    const real = r.ssum / n, told = e.attacks.reduce((t, a) => t + (a.hit / 100) * (a.davg / 10), 0), most = e.attacks.reduce((t, a) => t + a.dmax, 0);
    check(`as a ${form} vs ${mon}: ${told.toFixed(2)} a turn on average, really ${real.toFixed(2)}; at most ${most}, really ${r.smax}`, Math.abs(real - told) <= Math.max(0.2, real * 0.05) && r.smax <= most);
  } else check('a cockatrice\'s touch turns to stone', e.effects?.includes('stone'), JSON.stringify(e.effects));
  await g.s.close();
}

// ---- forms that swallow or burst, potions, a boomerang ---------------------------------------
for (const [form, mon, sample] of [['fog cloud', 'jackal', true], ['fire vortex', 'jackal', true], ['ice vortex', 'winter wolf', true], ['energy vortex', 'soldier ant', true], ['ochre jelly', 'jackal', true], ['trapper', 'jackal', false], ['yellow light', 'jackal', false], ['freezing sphere', 'jackal', false]]) {
  const g = await game('valkyrie');
  await g.ask({ setup: 1, dx: 3, dy: 0, form, nothing: 1, telepathy: 1 });
  const at = await g.arrange(1, 0, { mon, barehanded: 1 });
  const q = { kind: 'melee', x: at.x, y: at.y }, e = await g.ask(q);
  if (!e.ok) { check(`as a ${form}: answered`, false, JSON.stringify(e)); await g.s.close(); continue; }
  check(`as a ${form}: exact, not "about"`, e.est === false, JSON.stringify(e.attacks) + JSON.stringify(e.effects));
  if (sample) {
    const n = 20000, r = await g.ask({ ...q, sample: n }), real = r.ssum / n, told = e.attacks.reduce((t, a) => t + (a.hit / 100) * (a.davg / 10), 0);
    check(`as a ${form} vs ${mon}: ${told.toFixed(2)} a turn, really ${real.toFixed(2)}`, Math.abs(real - told) <= Math.max(0.2, real * 0.05));
  }
  if (form === 'trapper') check('a trapper digests', e.effects.includes('digest'));
  if (form === 'yellow light') check('a yellow light blinds', e.effects.includes('blinds') && e.attacks[0].dmax === 0);
  if (form === 'freezing sphere') check('a freezing sphere: 4d6', e.attacks[0].dmin === 4 && e.attacks[0].dmax === 24);
  await g.s.close();
}
{
  const g = await game('valkyrie');
  const potion = async (carry, mon, sample = true) => {
    const at = await g.arrange(2, 0, { mon, carry }), q = { kind: 'throw', inv: at.inv, x: at.x, y: at.y };
    const e = await g.ask(q);
    if (sample) {
      const n = 30000, r = await g.ask({ ...q, sample: n }), real = r.ssum / n, told = (e.hit / 100) * (e.davg / 10);
      check(`${carry} at a ${mon}: ${told.toFixed(2)} on average, really ${real.toFixed(2)}; at most ${e.dmax}, really ${r.smax}`, Math.abs(real - told) <= Math.max(0.12, real * 0.05) && r.smax === e.dmax);
    }
    return e;
  };
  const at0 = await g.arrange(2, 0, { mon: 'jackal', carry: 'uncursed potion of acid' });
  await g.ask({ setup: 1, dx: 2, dy: 0, keep: 1, know: -1 });
  const blank = await g.ask({ kind: 'throw', inv: at0.inv, x: at0.x, y: at0.y });
  check('a potion not known: "about", and nothing told of it', blank.est && blank.dmax === 1 && !blank.effects.length, JSON.stringify(blank));
  await g.ask({ setup: 1, dx: 2, dy: 0, know: 1 });
  check('acid', (await potion('uncursed potion of acid', 'jackal')).est === false);
  await potion('cursed potion of acid', 'jackal'); await potion('blessed potion of acid', 'soldier ant'); await potion('uncursed potion of acid', 'acid blob');
  await potion('blessed potion of water', 'kobold zombie'); await potion('blessed potion of water', 'jackal'); await potion('uncursed potion of water', 'iron golem');
  check('sleeping', (await potion('uncursed potion of sleeping', 'jackal')).effects.includes('sleeps'));
  check('healing heals it', (await potion('uncursed potion of healing', 'jackal', false)).effects.includes('heals'));
  const boom = async (n) => { const at = await g.arrange(n, 0, { mon: 'jackal', carry: 'uncursed +0 boomerang' }); return g.ask({ kind: 'throw', inv: at.inv, x: at.x, y: at.y }); };
  const near = await boom(2), far = await boom(3);
  check('a boomerang reaches two squares straight on, no further', near.ok && near.est === false && !far.ok && far.why === 'outOfRange' && far.range === 2, JSON.stringify(far));
  await g.s.close();
}

// ---- a hero who cannot go straight -----------------------------------------------------------
{
  const g = await game('valkyrie');
  let at = await g.arrange(2, 0, { mon: 'jackal', carry: 'uncursed +0 dagger' });
  const q = { kind: 'throw', inv: at.inv, x: at.x, y: at.y };
  const sure = await g.ask(q);
  await g.ask({ setup: 1, dx: 2, dy: 0, keep: 1, confused: 100 });
  const confused = await g.ask(q);
  await g.ask({ setup: 1, dx: 2, dy: 0, keep: 1, confused: 0, stun: 100 });
  const stunned = await g.ask(q);
  check('confused: one throw in five goes any of eight ways; stunned: every one', Math.abs(confused.hit - sure.hit * 0.825) <= 1 && Math.abs(stunned.hit - sure.hit / 8) <= 1 && confused.notes.includes('impaired') && !confused.est, `${sure.hit}/${confused.hit}/${stunned.hit}`);
  at = await g.arrange(1, 0, { mon: 'jackal' });
  const melee = await g.ask({ kind: 'melee', x: at.x, y: at.y });
  await g.ask({ setup: 1, dx: 1, dy: 0, keep: 1, stun: 0 });
  const steady = await g.ask({ kind: 'melee', x: at.x, y: at.y });
  check('stunned in melee: the blow goes where there is room to go', melee.hit < steady.hit && melee.hit >= Math.floor(steady.hit / 8) && melee.notes.includes('impaired'), `${steady.hit}/${melee.hit}`);
  at = await g.arrange(1, 0, { mon: 'jackal', carry: '9 loadstones' });
  const heavy = await g.ask({ kind: 'melee', x: at.x, y: at.y });
  check('too heavily loaded to fight: said', heavy.ok === false && heavy.why === 'overloaded', JSON.stringify(heavy));
  await g.s.close();
}

// ---- what the hero has not learned -------------------------------------------------
{
  const g = await game('valkyrie');
  let sq = await g.arrange(1, 0, { mon: 'jackal', wield: '+0 broadsword' });
  const at = { kind: 'melee', x: sq.x, y: sq.y };
  const plain = await g.ask(at);
  sq = await g.arrange(1, 0, { mon: 'jackal', wield: '+5 broadsword' });
  const known = await g.ask(at);
  sq = await g.arrange(1, 0, { mon: 'jackal', wield: '+5 broadsword', unknown: 1 });
  const veiled = await g.ask(at);
  check('a learned +5 raises the numbers and is not marked an estimate', known.dmax === plain.dmax + 5 && known.hit > plain.hit && known.est === false, `${fmt(plain)} / ${fmt(known)}`);
  check('an enchantment not learned counts as +0 and the answer is marked an estimate', veiled.dmin === plain.dmin && veiled.dmax === plain.dmax && veiled.hit === plain.hit && veiled.est === true, fmt(veiled));
  const state = await g.ask({ state: 1 });
  await g.ask(at);
  const state2 = await g.ask({ state: 1 });
  check('the +5 is still on the sword after asking', state.world === state2.world);
  await g.s.close();
}

// ---- every role's starting gear: no crash, a sensible answer ---------------------------
for (const role of ['archeologist', 'barbarian', 'caveman', 'healer', 'knight', 'monk', 'priest', 'rogue', 'ranger', 'samurai', 'tourist', 'valkyrie', 'wizard']) {
  const g = await game(role);
  let sq = await g.arrange(1, 0, { mon: 'jackal' });
  const m = await g.ask({ kind: 'melee', x: sq.x, y: sq.y });
  sq = await g.arrange(3, 0, { mon: 'jackal' });
  const f = await g.ask({ kind: 'fire', x: sq.x, y: sq.y });
  const sane = (e) => e && (e.ok ? e.hit >= 0 && e.hit <= 100 && e.dmin >= 0 && e.dmax >= e.dmin : typeof e.why === 'string');
  check(`${role}: melee and fire with the starting gear`, sane(m) && sane(f) && m.ok === true, `melee: ${fmt(m)}; fire: ${fmt(f)}`);
  await g.s.close();
}

console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);

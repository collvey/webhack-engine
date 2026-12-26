// Helpers for tests that drive the native engine (test/native/build.sh).
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The options as they are in the browser: nothing turns "color" on there, while here TERM might. */
const WEB = { NETHACKOPTIONS: '!color' };

/** Run one game: `input` is the script for native_lib.c, `env` the WH_* options. */
export function play(input, env = {}, outDir = process.env.WH_NATIVE_OUT || 'build/native') {
  const r = spawnSync('bash', [path.join(here, 'run.sh'), outDir], {
    input: Array.isArray(input) ? input.join('\n') + '\n' : input,
    env: { ...process.env, ...WEB, ...env },
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const events = [];
  for (const line of r.stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    try { events.push(JSON.parse(line)); } catch { /* not an event line */ }
  }
  return { events, status: r.status, stderr: r.stderr, game: new Game(events) };
}

/**
 * A game driven turn by turn: send() writes one input line and resolves with
 * the events up to the engine's next wait (or its exit).
 */
export class Session {
  constructor(env = {}, outDir = process.env.WH_NATIVE_OUT || 'build/native') {
    this.proc = spawn('bash', [path.join(here, 'run.sh'), outDir], { env: { ...process.env, ...WEB, ...env } });
    this.events = [];
    this.buf = '';
    this.exited = false;
    this.waiters = [];
    this.batch = [];
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => this.feed(d));
    this.proc.stderr.resume();
    this.done = new Promise((res) => this.proc.on('close', (code) => { this.exited = true; this.code = code; this.flush(); res(code); }));
  }
  feed(d) {
    this.buf += d;
    let nl;
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl);
      this.buf = this.buf.slice(nl + 1);
      if (!line.startsWith('{')) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (e.kind === 'NATIVE_WAIT') { this.flush(); continue; }
      this.events.push(e);
      this.batch.push(e);
    }
  }
  flush() {
    const w = this.waiters.shift();
    if (w) { const b = this.batch; this.batch = []; w(b); } else this.ready = true;
  }
  next() {
    if (this.ready) { this.ready = false; const b = this.batch; this.batch = []; return Promise.resolve(b); }
    if (this.exited) return Promise.resolve([]);
    return new Promise((res) => this.waiters.push(res));
  }
  /** Events of the start-up, up to the first wait. */
  async start() { this.lastBatch = await this.next(); return this.lastBatch; }
  async send(line) {
    if (this.exited) return [];
    this.proc.stdin.write(line + '\n');
    this.lastBatch = await this.next();
    return this.lastBatch;
  }
  /**
   * Type a character: as the answer when the engine's last output was a
   * question (a PROMPT_YN request: yes/no, a direction, "which item?"),
   * else as a key.
   */
  async type(ch) {
    const req = this.lastBatch?.findLast((e) => e.type === 'REQ');
    const line = req && req.kind === 'PROMPT_YN'
      ? JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req.id, ch })
      : `k ${ch.charCodeAt(0)}`;
    return this.send(line);
  }
  get game() { return new Game(this.events); }
  async close() { if (!this.exited) this.proc.stdin.end(); return this.done; }
}

/** What the events add up to: the map as shown, the messages, the last status. */
export class Game {
  constructor(events) {
    this.events = events;
    this.cells = new Map();
    this.hero = null;
    for (const e of events) {
      if (e.kind !== 'MAP_FRAME') continue;
      for (const c of e.data.cells || []) this.cells.set(`${c.x},${c.y}`, c);
      if (e.data.hero) this.hero = e.data.hero;
    }
  }
  of(kind) { return this.events.filter((e) => e.kind === kind).map((e) => e.data); }
  last(kind) { return this.of(kind).at(-1); }
  get messages() { return this.of('MESSAGE').map((m) => m.text); }
  said(re) { return this.messages.some((m) => re.test(m)); }
  ch(x, y) { return this.cells.get(`${x},${y}`)?.ch ?? ' '; }
  /** The map as text, rows y0..y1. */
  text(x0 = 0, y0 = 1, x1 = 79, y1 = 20) {
    const rows = [];
    for (let y = y0; y <= y1; y++) {
      let row = '';
      for (let x = x0; x <= x1; x++) row += this.ch(x, y);
      rows.push(row.replace(/\s+$/, ''));
    }
    return rows.join('\n');
  }
}

/** Keys as an input line. */
export const keys = (text) => `t ${text}`;
export const key = (code) => `k ${code}`;
export const ctrl = (letter) => `k ${letter.toUpperCase().charCodeAt(0) & 0x1f}`;
export const ESC = 'k 27';

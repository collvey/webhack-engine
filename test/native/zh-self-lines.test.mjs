#!/usr/bin/env node
/*
 * Two lines about the hero in Chinese, each put together from words that need
 * a form of their own there: the welcome ("守序阵营的…") and what a new shape
 * can do, which names the commands as the client's menu does.
 *
 *   test/native/build.sh && node test/native/zh-self-lines.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await s.start();
const texts = (from = 0) => s.events.slice(from).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' ');
const hello = texts();
check('the welcome names the alignment as a side', /你是一位(守序|中立)阵营的/.test(hello), hello.slice(-60));

const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const n = s.events.length;
await s.send('a ' + JSON.stringify({ a: 'debug', line: 'char poly red dragon' }));
for (let i = 0; i < 6 && req()?.kind === 'PROMPT_YN'; i++) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req().id, ch: 'y' }));
const poly = texts(n);
check('the breath', poly.includes('用命令“使用变形能力”可以喷吐攻击。'), poly);
check('the eggs', poly.includes('用命令“坐下”可以下蛋。'));

const bad = checks.filter((ok) => !ok).length;
console.log(bad ? `${bad} FAILED` : 'all passed');
await s.close();
process.exit(bad ? 1 : 0);

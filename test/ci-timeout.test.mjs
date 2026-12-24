// K7: a CI run with no timeout hung and needed a hand cancel. Guard that the
// test job, and any step that can hang (the playwright install), carry a cap.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const yml = fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');

test('test.yml: the gate job has a timeout-minutes cap', () => {
  const jobMatch = yml.match(/jobs:\s*\n\s*gate:\n([\s\S]*)/);
  assert.ok(jobMatch, 'gate job block not found');
  assert.match(jobMatch[1], /^\s*timeout-minutes:\s*\d+/m, 'gate job missing timeout-minutes');
});

const steps = yml.split(/^      - /m), install = steps.find(s => /playwright install/.test(s));
test('test.yml: the playwright install step has a timeout-minutes cap, and a slow mirror gets a second try inside it', () => {
  assert.ok(install, 'playwright install step not found');
  assert.match(install, /^timeout-minutes: \d+$/m, 'playwright install step missing timeout-minutes');
  const tries = install.match(/for limit in ([\d ]+); do/)[1].trim().split(' ').map(Number);
  assert.ok(tries.length >= 2 && tries.reduce((a, b) => a + b) < 60 * +install.match(/timeout-minutes: (\d+)/)[1], `${tries} seconds fit the step's own cap`);
  assert.match(install, /exit 1\s*$/, 'an install that never lands fails here, not in the tests');
});

test('test.yml and npm test end on their own: every test command loads the helper that ends a file with something left open', () => {
  const runs = [...yml.matchAll(/node [^\n]*--test\b.*/g), ...fs.readFileSync(path.join(root, 'package.json'), 'utf8').matchAll(/node [^"&]*--test\b[^"]*/g)].map(m => m[0]);
  assert.equal(runs.length, 3); for (const run of runs) assert.match(run, /--import \.\/test\/helpers\/end\.mjs --test test\//, run);
});

test('a file that leaves something open ends and fails with every result in the report, and one that is still working is left alone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-end-')), wait = ms => `await new Promise(ok => setTimeout(ok, ${ms}));`;
  const start = `import {test, after} from 'node:test'; import http from 'node:http'; const open = async () => { const s = http.createServer(() => {}); await new Promise(ok => s.listen(0, ok)); return s; };\n`;
  const files = {
    fails: `test('fails with a server open', async () => { await open(); throw new Error('the failure'); });\n${wait(300)} test('registered late', () => {});`,
    leaves: `test('passes with a server open', async () => { await open(); });`,
    stuck: `await open(); await new Promise(() => {}); test('is never reached', () => {});`,
    closes: `test('closes its server', async () => { (await open()).close(); });`,
    slow: `test('a quick one', () => {});\n${wait(300)} test('a slow one', async () => { ${wait(6500)} throw new Error('the slow failure'); });`,
    todo: `test('a known gap', {todo: true}, () => { throw new Error('known'); });\n${wait(300)} await open(); ${wait(7000)} test('is never reached', () => {});`,
    skips: `test('skips itself', t => { t.skip(); }); await open();`,
    late: `test('passes', () => {}); setTimeout(() => { throw new Error('thrown after the last test'); }, 300);`};
  const run = name => new Promise(ok => { const f = path.join(dir, name + '.test.mjs'); fs.writeFileSync(f, start + files[name]); const env = {...process.env, QUIET_LIMIT: '3'}; delete env.NODE_TEST_CONTEXT;
    const c = spawn(process.execPath, ['--import', path.join(root, 'test/helpers/end.mjs'), '--test', '--test-reporter=tap', f], {env}), t = setTimeout(() => c.kill('SIGKILL'), 40000); let text = ''; for (const s of [c.stdout, c.stderr]) s.on('data', d => { text += d; }); c.on('close', code => { clearTimeout(t); ok({code, text}); }); });
  const names = Object.keys(files), got = Object.fromEntries((await Promise.all(names.map(run))).map((r, k) => [names[k], r])); fs.rmSync(dir, {recursive: true, force: true});
  const all = names.map(n => `== ${n}\n${got[n].text}`).join('\n');
  assert.deepEqual(names.map(n => [n, got[n].code]), names.map(n => [n, n === 'closes' ? 0 : 1]), all);
  for (const re of [/not ok \d+ - fails with a server open/, /ok \d+ - registered late/, /keeps it from ending/]) assert.match(got.fails.text, re);
  for (const n of ['leaves', 'stuck', 'todo', 'skips']) assert.match(got[n].text, /keeps it from ending/, n);
  for (const n of ['closes', 'slow', 'late']) assert.doesNotMatch(got[n].text, /keeps it from ending/, n);
  assert.match(got.slow.text, /the slow failure/); assert.match(got.late.text, /thrown after the last test/);
});

test('test.yml: a new push to a pull request cancels the run it replaces, and main runs finish', () => {
  assert.match(yml, /^concurrency:\n  group: test-\$\{\{ github\.ref \}\}\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
});

test('archify.yml: the weekly job has a timeout-minutes cap', () => {
  assert.match(fs.readFileSync(path.join(root, '.github/workflows/archify.yml'), 'utf8'), /^    timeout-minutes: \d+$/m);
});

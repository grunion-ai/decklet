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

test('test.yml and npm test end on their own: every test command loads the helper that ends a file whose tests are done', () => {
  const runs = [...yml.matchAll(/node [^\n]*--test\b.*/g), ...fs.readFileSync(path.join(root, 'package.json'), 'utf8').matchAll(/node [^"&]*--test\b[^"]*/g)].map(m => m[0]);
  assert.equal(runs.length, 3); for (const run of runs) assert.match(run, /--import \.\/test\/helpers\/end\.mjs --test test\//, run);
});

test('a file that leaves a server open ends by itself, with every result in the report, and an error after its last test still fails it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-end-')), server = `import {test} from 'node:test'; import http from 'node:http'; const open = async () => { const s = http.createServer(() => {}); await new Promise(ok => s.listen(0, ok)); };\n`;
  const files = {
    fails: server + `test('fails with a server open', async () => { await open(); throw new Error('the failure'); });\nawait new Promise(ok => setTimeout(ok, 300)); test('registered late', () => {});`,
    late: server + `test('passes with a server open', open); setTimeout(() => { throw new Error('thrown after the last test'); }, 300);`,
    fine: server + `test('is fine with a server open', open);`};
  const run = name => new Promise(ok => { const f = path.join(dir, name + '.test.mjs'); fs.writeFileSync(f, files[name]); const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
    const c = spawn(process.execPath, ['--import', path.join(root, 'test/helpers/end.mjs'), '--test', '--test-reporter=tap', f], {env}), t = setTimeout(() => c.kill('SIGKILL'), 40000); let text = ''; for (const s of [c.stdout, c.stderr]) s.on('data', d => { text += d; }); c.on('close', code => { clearTimeout(t); ok({code, text}); }); });
  const [fails, late, fine] = await Promise.all(['fails', 'late', 'fine'].map(run)); fs.rmSync(dir, {recursive: true, force: true});
  assert.deepEqual([fails.code, late.code, fine.code], [1, 1, 0], [fails, late, fine].map(r => r.text).join('\n'));
  for (const re of [/not ok \d+ - fails with a server open/, /ok \d+ - registered late/, /# tests 2/]) assert.match(fails.text, re);
  assert.match(late.text, /thrown after the last test/);
});

test('test.yml: a new push to a pull request cancels the run it replaces, and main runs finish', () => {
  assert.match(yml, /^concurrency:\n  group: test-\$\{\{ github\.ref \}\}\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
});

test('archify.yml: the weekly job has a timeout-minutes cap', () => {
  assert.match(fs.readFileSync(path.join(root, '.github/workflows/archify.yml'), 'utf8'), /^    timeout-minutes: \d+$/m);
});

// K7: a CI run with no timeout hung and needed a hand cancel. Guard that the
// test job, and any step that can hang (the playwright install), carry a cap.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

test('test.yml and npm test end on their own: a failed test that leaves a browser open cannot hold the run', () => {
  const runs = [...yml.matchAll(/node --test.*/g), ...fs.readFileSync(path.join(root, 'package.json'), 'utf8').matchAll(/node --test[^"]*/g)].map(m => m[0]);
  assert.equal(runs.length, 3); for (const run of runs) assert.match(run, /--test-force-exit/, run);
});

test('test.yml: a new push to a pull request cancels the run it replaces, and main runs finish', () => {
  assert.match(yml, /^concurrency:\n  group: test-\$\{\{ github\.ref \}\}\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
});

test('archify.yml: the weekly job has a timeout-minutes cap', () => {
  assert.match(fs.readFileSync(path.join(root, '.github/workflows/archify.yml'), 'utf8'), /^    timeout-minutes: \d+$/m);
});

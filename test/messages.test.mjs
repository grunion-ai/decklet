import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {finalize} from '../bin/finalize.mjs';
import {FORMATS, validateModel} from '../bin/validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-messages-'));
const say = (bin, ...args) => { const r = spawnSync(process.execPath, [path.join(root, 'bin', bin + '.mjs'), ...args], {cwd: dir, encoding: 'utf8', env: {...process.env, DECKLET_NO_UPDATE_CHECK: '1'}}); return {code: r.status, text: (r.stdout + r.stderr).trim()}; };
fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify({format: 'slides', title: 'x', slides: [{els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'One'}]}]}));
fs.writeFileSync(path.join(dir, 'half.json'), '{"slides": [\n');
fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><title>x</title>');
fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify({format: 'slides', title: 'x', slides: [{els: [{x: 60, y: 80, w: 800, role: 'Nope', text: 'One'}]}]}));
test.after(() => fs.rmSync(dir, {recursive: true, force: true}));

test('a command that cannot read a file says which one and why in one line (harness#1139)', () => {
  const NONE = 'style.json: no such file. Leave --style out for the built-in look, or copy a kit from examples/styles/';
  for (const [want, bin, ...args] of [
    ['nope.json: no such file', 'validate', 'nope.json'],
    [NONE, 'validate', 'model.json', '--style', 'style.json', '--strict'],
    ['nope.json: no such file', 'create', '--model', 'nope.json', '--out', 'z.html'],
    [NONE, 'create', '--model', 'model.json', '--style', 'style.json', '--out', 'z.html'],
    ['prev.html: no such file', 'create', '--model', 'model.json', '--from', 'prev.html', '--out', 'z.html'],
    ['nope.json: no such file', 'finalize', 'nope.json', '--out', 'z.html'],
    [NONE, 'finalize', 'model.json', '--style', 'style.json', '--out', 'z.html'],
    ['nope.html: no such file', 'verify', 'nope.html'],
    ['nope.html: no such file', 'edits', 'nope.html'],
    ['.: a folder, not a file', 'validate', '.'],
    ['model.json/x.json: no such file', 'validate', 'model.json/x.json'],
    ['page.html: not a decklet file', 'verify', 'page.html'],
    ['page.html: not a decklet file', 'edits', 'page.html'],
    ['page.html: not a decklet file', 'create', '--model', 'model.json', '--from', 'page.html', '--out', 'z.html'],
    ['page.html: not a decklet file', 'finalize', 'model.json', '--from', 'page.html', '--out', 'z.html'],
    ['--style names no file. Leave --style out for the built-in look, or copy a kit from examples/styles/', 'validate', 'model.json', '--style'],
    ['--style names no file. Leave --style out for the built-in look, or copy a kit from examples/styles/', 'create', '--model', 'model.json', '--out', 'z.html', '--style'],
    ['--style names no file. Leave --style out for the built-in look, or copy a kit from examples/styles/', 'finalize', 'model.json', '--out', 'z.html', '--style'],
  ]) assert.deepEqual(say(bin, ...args), {code: 2, text: want}, [bin, ...args].join(' '));
  for (const [bin, ...args] of [['validate', 'half.json'], ['create', '--model', 'half.json', '--out', 'z.html'], ['finalize', 'model.json', '--style', 'half.json', '--out', 'z.html']]) {
    const r = say(bin, ...args); assert.equal(r.code, 2, r.text); assert.match(r.text, /^half\.json: not valid JSON\. [^\n]+$/, [bin, ...args].join(' '));
  }
  assert.equal(fs.existsSync(path.join(dir, 'z.html')), false);
});

test('finalize as a library throws the same message and leaves the process alone (harness#1139)', async () => {
  await assert.rejects(finalize(path.join(dir, 'nope.json'), {out: path.join(dir, 'z.html'), log: () => {}}), /nope\.json: no such file/);
});

test('new.mjs refuses an option it does not know, and names where another format starts (harness#1139)', () => {
  const odd = say('new', '--out', 'a.json', '--slide', '3'); assert.equal(odd.code, 2); assert.match(odd.text, /^--slide is not an option of new\.mjs\nusage: /);
  for (const format of FORMATS.filter(f => f !== 'slides')) {
    const r = say('new', '--out', 'a.json', '--format', format); assert.equal(r.code, 2, r.text);
    const example = /copy (examples\/[\w-]+\/model\.json)/.exec(r.text)?.[1]; assert.ok(example && r.text.includes(`"format": "${format}"`), r.text);
    const [model, style] = [example, example.replace('model', 'style')].map(f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')));
    assert.deepEqual(validateModel({...model, format}, style).errors, [], `${example} as ${format}`);
  }
  assert.match(say('new', '--out', 'a.json', '--format', 'postcard').text, /"postcard" is not a format/);
  assert.equal(fs.existsSync(path.join(dir, 'a.json')), false, 'nothing is written');
  const ok = say('new', '--out', 'q3/deck/model.json', '--slides', '3', '--format', 'slides'); assert.equal(ok.code, 0, ok.text); assert.ok(fs.existsSync(path.join(dir, 'q3/deck/model.json')), 'the folder is made');
  const made = say('create', '--model', 'model.json', '--out', 'q4/deck.html'); assert.equal(made.code, 0, made.text); assert.ok(fs.existsSync(path.join(dir, 'q4/deck.html')), 'and so is the deck\'s own');
  const bad = say('finalize', 'bad.json', '--out', 'q5/deck.html'); assert.equal(bad.code, 1); assert.match(bad.text, /ERROR .*Nope/); assert.match(bad.text, /FINALIZE FAIL$/); assert.ok(fs.existsSync(path.join(dir, 'q5/deck.finalize.json')), 'a model with errors still gets its receipt');
});

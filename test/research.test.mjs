import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateModel} from '../bin/validate.mjs';
import {create} from '../bin/create.mjs';
import {finalize} from '../bin/finalize.mjs';
import {figures, researchReport, researchOf} from '../lib/research.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-research-'));
const deck = (els, more = {}) => ({format: 'slides', title: 'r', research: 'research.md', slides: [{textOnly: true, els: els.map((r, k) => ({x: 60, y: 60 + k * 60, w: 800, role: 'Body', ...r}))}], ...more});
const FILE = `# Research
| Figure | What it is | Document | Where | Retrieved |
| --- | --- | --- | --- | --- |
| 40% | fuel price, Q1 to Q3 | Weekly diesel prices | https://example.com/diesel | 2026-12-20 |
| 1.2 million | parcels in Q3 | Q3 operations report, page 14 | https://example.com/q3 | 2026-12-20 |
| 1,240 | sites | Client brief | brief | |
| 17.15 | 0.65 × 14 + 0.35 × 23 | derived | | |
| 9 | regions served | Network map | | |
`;
const report = (els, text = FILE, more) => researchReport({model: deck(els, more), name: 'research.md', text});

test('research: a figure is a number with a unit, a decimal, a separator or a size; dates, years, ratios, small counts and names are not (#151)', () => {
  const said = t => researchReport({model: deck([{text: t}]), name: 'r', text: ''}).unlisted.map(m => m.match(/^slides\[0\]: (.*) is not in/)[1]);
  assert.deepEqual(said('Revenue rose 12% to $1.2M across 1,240 sites, 4.6 stars, 40 people'), ['12%', '$1.2M', '1,240', '4.6', '40']);
  assert.deepEqual(said('In Q3 2026, 3 steps, 24/7, 16:9, v2, 3D, 14 December 2026, 2026-12-20, 9:30, #7'), []);
  assert.deepEqual(figures('2.5x and 30 bps').map(f => f.n), [2.5, 30]);
  assert.equal(figures('$1.2M')[0].value, figures('1.2 million')[0].value);
});

test('research: a listed figure passes in any spelling, an unlisted one names its slide, and an entry needs a link and a date (#151)', () => {
  assert.deepEqual(report([{text: 'Fuel rose 40% while 1.2M parcels left 1,240 sites'}, {html: 'A blended rate of <b>17.15</b>'}]), {missing: [], unlisted: [], incomplete: [], category: []});
  assert.match(report([{text: 'Fuel rose 41%'}]).unlisted[0], /^slides\[0\]: 41% is not in research\.md/);
  assert.match(report([{text: 'Costs of 40 a day'}]).unlisted[0], /40 is not in/, '40 is not 40%');
  const chart = {slot: 'chart', chart: {mark: 'bar', data: [{label: 'North', value: 9}, {label: 'South', value: 40, text: '40%'}, {label: 'West', value: 77}]}};
  const r = report([chart]);
  assert.deepEqual(r.unlisted.map(m => m.split(' is ')[0]), ['slides[0]: 77'], 'chart data counts, small or not');
  assert.match(r.incomplete[0], /^slides\[0\]: 9 has no link and retrieval date in research\.md \(line 8\)/);
});

test('research: a template\'s words and data are read, its positions are not; a source line names a document (#151)', () => {
  const m = {research: 'research.md', slides: [{template: 'chart-column', fill: {t2: 'Up 88%', v1: 55, data: [{label: 'a', value: 63}]}}, {els: [{slot: 'source', text: 'Source: company announcements'}, {slot: 'source', text: 'Q3 operations report, 2026-10-04, page 14'}]}]};
  const r = researchReport({model: m, name: 'research.md', text: FILE});
  assert.deepEqual(r.unlisted.map(x => x.split(' is ')[0]), ['slides[0]: 88%', 'slides[0]: 63']);
  assert.equal(r.category.length, 1); assert.match(r.category[0], /^slides\[1\]: source "Source: company announcements" names a kind of source/);
});

test('research: validate and finalize read the file beside the model, a missing file is an error, and the deck never carries the key (#151)', async () => {
  const dir = path.join(tmp, 'cli'); fs.mkdirSync(dir); const f = path.join(dir, 'model.json'), cli = () => spawnSync(process.execPath, [path.join(root, 'bin/validate.mjs'), f, '--strict'], {encoding: 'utf8'});
  const m = deck([{text: 'Fuel rose 40%'}]); fs.writeFileSync(f, JSON.stringify(m));
  let r = cli(); assert.equal(r.status, 1); assert.match(r.stderr, /ERROR   research "research\.md" is not beside the model/);
  fs.writeFileSync(path.join(dir, 'research.md'), FILE); r = cli(); assert.equal(r.status, 0, r.stderr);
  fs.writeFileSync(f, JSON.stringify(deck([{text: 'Fuel rose 41%'}]))); r = cli(); assert.equal(r.status, 1); assert.match(r.stderr, /warning slides\[0\]: 41% is not in research\.md/);
  const done = await finalize(f, {out: path.join(dir, 'deck.html'), verifyFn: async () => ({ok: true, errors: [], warnings: [], skipped: [], parity: [], diagnostics: []})});
  assert.equal(done.ok, false, 'finalize stops at validate'); assert.ok(JSON.stringify(done).includes('source/unlisted'));
  assert.deepEqual(validateModel(m, null, researchOf(f, m)).diagnostics, []);
  assert.equal(create(m).deck.research, undefined);
  const {research, ...without} = deck([{text: 'Fuel rose 41%'}]); assert.deepEqual(validateModel(without).warnings, [], 'no research key, no check');
});

test('research: SKILL.md asks for the file and links the guide, which names every finding (#151)', () => {
  const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8'), guide = fs.readFileSync(path.join(root, 'docs/research.md'), 'utf8');
  assert.match(skill.slice(skill.indexOf('## INPUTS'), skill.indexOf('## PROCESS')), /research\.md[\s\S]*\(docs\/research\.md\)/);
  for (const code of ['source/file-missing', 'source/unlisted', 'source/entry-incomplete', 'source/category']) assert.ok(guide.includes(code), code);
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

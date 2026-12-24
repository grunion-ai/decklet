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
const asked = (texts, more) => report([].concat(texts).map(text => ({text})), '', more).unlisted.map(m => m.match(/^slides\[0\]: (.*) is not in/)[1]);
const CLEAN = {missing: [], unlisted: [], incomplete: [], category: []};
const row = (figure, rest = 'what | a report | https://example.com/a | 2026-12-20') => `| ${figure} | ${rest} |\n`;

test('research: every number a reader could check is a figure (#151)', () => {
  for (const [text, want] of [
    ['Revenue rose 12% to $1.2M across 1,240 sites, 4.6 stars, 40 people', ['12%', '$1.2M', '1,240', '4.6', '40']],
    ['Gross margin 47% and rising', ['47%']], ['Fuel cost declined 31%', ['31%']], ['We sell in 63 markets', ['63']], ['Marketing 35% of spend', ['35%']], ['25 decision makers', ['25']],
    ['In March 40% of orders were late', ['40%']], ['Q3 40% up on Q2', ['40%']], ['Top 40% of accounts', ['40%']],
    ['Payroll 5pp lower, 22.5MW, 1.5GW, 16TB, $1.2MM', ['5pp', '22.5MW', '1.5GW', '16TB', '$1.2MM']],
    ['$10-15M a year', ['$10M', '$15M']], ['between 20 and 35%', ['20%', '35%']], ['3.8 to 5.6 billion', ['3.8 billion', '5.6 billion']],
    ['Volume fell −3.2% and costs -1.1%', ['3.2%', '1.1%']], ['2.5x and 30 bps', ['2.5x', '30 bps']], ['12 steps, 13 steps', ['13']],
    ['In Q3 120 nurses left', ['120']], ['25 may close', ['25']], ['Discharges release 40 beds', ['40']], ['The top 25 cm of soil', ['25']], ['Won in 9.58s', ['9.58s']], ['1.4e6 cells', ['1.4e6']], ['First answer in 2h10m, then 2 h 24 min', ['2h10m', '2 h 24 min']],
    ['Phase 2 – 40% done', ['40%']], ['Gate 4 – £2.1m', ['£2.1m']], ['20–35% of plants', ['20%', '35%']],
  ]) assert.deepEqual(asked(text), want, text);
  assert.equal(figures('$1.2M')[0].value, figures('1.2 million')[0].value);
});

test('research: dates, periods, page references, ratios, phone numbers and names with a number in them are not figures (#151)', () => {
  for (const text of ['In Q3 2026, 3 steps, 24/7, 16:9, v2, 3D, 5G, #7', "Pricing goes live in Q4'26", 'The board meets 14–16 December 2026', 'The pilot runs Jan 5-23, 2027', 'The plan covers FY2026–28, H1 2027 and FY26', '14 December 2026, 2026-12-20, 9:30, 5pm, 2024–26',
    'Q3 operations report, pages 14-16, table 13', 'Dana Pruitt, +1 (415) 555-0100, dana40@example.com', 'Half of the Fortune 500, ISO 27001, version 2.1, SOC 2, top 50', 'COVID-19, a 1200x800 screen, build 1.2.3, the 1990s, a 21st century firm', 'https://example.com/40000', 'Founded in 1886', 'Call 0161 496 0000', '1H 2026, 3Q 2026 and 4Q results', 'A 2 × 2 design'])
    assert.deepEqual(asked(text), [], text);
  assert.deepEqual(asked('3M and Studio 54 renewed'), ['3M', '54']);
  assert.deepEqual(asked('3M and Studio 54 renewed', {entities: ['3M', ['Studio 54', 'S54']]}), [], 'a company in deck.entities is a name');
  assert.deepEqual(report([{text: 'We trade in Area 51'}], '| Area 51 | name |\n'), CLEAN, 'the word name in the file settles any other');
});

test('research: a listed figure passes in any spelling; an unlisted one names its slide (#151)', () => {
  assert.deepEqual(report([{text: 'Fuel rose 40% while 1.2M parcels left 1,240 sites'}, {html: 'A blended rate of <b>17.15</b>'}]), CLEAN);
  assert.deepEqual(report([{text: 'Spend runs $10-15M, a pilot is $250K, rated 4.8 stars'}], row('$10M to $15M') + row('$250,000') + row('4.8/5')), CLEAN);
  assert.match(report([{text: 'Fuel rose 41%'}]).unlisted[0], /^slides\[0\]: 41% is not in research\.md/);
  assert.match(report([{html: 'Fuel rose <b>41%</b>'}]).unlisted[0], /41% is not in/);
  assert.match(report([{text: 'Costs of 40 a day'}]).unlisted[0], /40 is not in/, '40 is not 40%');
  const two = deck([{text: 'Fuel rose 40%'}]); two.slides.push({els: [{text: 'Fuel rose 41%'}]});
  assert.deepEqual(researchReport({model: two, name: 'r', text: FILE}).unlisted.map(m => m.split(' ')[0]), ['slides[1]:']);
});

test('research: a row needs a link and a date outside the link, or the cell brief, derived or name (#151)', () => {
  const told = rest => report([{text: 'Fuel rose 41%'}], row('41%', rest));
  for (const rest of ['fuel | Weekly prices | https://example.com/a | 2026-12-20', 'fuel | Client | brief | ', '0.2 + 0.21 | derived | | ', 'fuel | Weekly prices, https://example.com/a, 2026-12-20']) assert.deepEqual(told(rest), CLEAN, rest);
  for (const rest of ['fuel | Weekly prices | https://example.com/a | ', 'fuel | Weekly prices | | 2026-12-20', 'fuel | Pew issue brief | | ', 'fuel | Weekly prices | https://example.com/2026-12-20/a | ', 'fuel | derived demand study | | '])
    assert.deepEqual(told(rest), {...CLEAN, incomplete: ['slides[0]: 41% has no link and retrieval date in research.md (line 1): add them, or put brief (the person gave it) or derived (you worked it out) in a cell of its own']}, rest);
});

test('research: a chart is read by its values, compare series, labels and annotations, and a falling value matches its row (#151)', () => {
  const chart = {slot: 'chart', chart: {mark: 'bar', data: [{label: 'North', value: 9}, {label: 'South', value: 40, text: '40%'}, {label: 'West', value: 77, compare: 78}], annotations: [{at: 1, text: 'a $75M contract'}], source: 'company filings, 2026'}};
  const r = report([chart]);
  assert.deepEqual(r.unlisted.map(m => m.split(' is ')[0]), ['slides[0]: 77', 'slides[0]: 78', 'slides[0]: $75M'], 'chart data counts, small or not');
  assert.match(r.incomplete[0], /^slides\[0\]: 9 has no link and retrieval date in research\.md \(line 8\)/); assert.equal(r.category.length, 1);
  const down = {chart: {mark: 'line', data: [{label: 'Q1', value: -3.2}, {label: 'Q2', value: 2.4}]}};
  for (const spelt of ['-3.2%', '3.2', '−3.2%', '(3.2)']) assert.deepEqual(report([down], row(spelt) + row('2.4%')), CLEAN, spelt);
  assert.match(report([{logo: '', name: 'Vizcom raised $52M'}]).unlisted[0], /\$52M is not in/, 'a logo row prints its name');
});

test('research: a template is read as it prints: its words, sample text left in, and the numbers its graphic writes; ticks and positions are not read (#151)', () => {
  const said = (template, fill, text = '') => researchReport({model: {slides: [{template, fill}]}, name: 'r', text}).unlisted.map(m => m.match(/^slides\[0\]: (.*) is not in/)[1]);
  assert.deepEqual(said('waffle', {t1: 'Latency', t2: 'Most land on time', t3: 'Share on time', t4: 'on time', t5: 'The rest wait', t6: 'Source · Telemetry export, 2026-09-30', pct: 83}), ['83%']);
  const bars = {t1: 'Volume', t2: 'Up every quarter', data: [{label: 'Q1', value: 21}, {label: 'Q2', value: 43}]};
  assert.deepEqual(said('chart-column', bars, row('21') + row('43')), [], 'the axis is not a claim');
  assert.deepEqual(said('chart-column', bars, row('21')), ['43']);
  assert.ok(said('kpi-scorecard', undefined).includes('99.93%'), 'sample text that ships is read');
  const ring = {t1: 'Concentration', t2: 'A few accounts', t4: 'None under contract', t5: 'Exposure', v1: 52}; assert.deepEqual(said('chart-donut', ring), ['52%']);
  assert.deepEqual(said('chart-donut', {...ring, t3: '87%'}), ['87%'], 'a number typed over the graphic is the author\'s, whatever the graphic draws');
  assert.deepEqual(said('two-by-two', {t1: 'Position', x1: 17, y1: 23, x2: 38, y2: 71, x3: 80, y3: 84}).filter(x => /^(?:17|23|38|71|80|84)$/.test(x)), []);
});

test('research: a source line names a document; a kind of source does not, with a year or without (#151)', () => {
  const lines = (...els) => report(els, FILE, {w: 960, h: 540}).category.map(m => m.match(/source "(.*)" names a kind/)[1]);
  assert.deepEqual(lines({slot: 'source', text: 'Source: company announcements'}, {slot: 'source', text: 'Company filings, 2026'}, {text: 'Source · industry reports'}, {role: 'Caption', y: 500, text: 'Analyst estimates'}), ['Source: company announcements', 'Company filings, 2026', 'Source · industry reports', 'Analyst estimates']);
  assert.deepEqual(lines({slot: 'source', text: 'Q3 operations report, 2026-10-04, page 14'}, {role: 'H1', text: 'Sources'}, {role: 'H2', text: 'Source'}), []);
  assert.deepEqual(report([{text: 'Sources of growth: 61% new logos'}]).unlisted.length, 1, 'a claim that starts with the word is still a claim');
  assert.deepEqual(report([{role: 'Caption', y: 800, text: 'Industry reports'}], FILE, {w: 1600, h: 900}).category.length, 1, 'the foot band scales with the canvas');
});

test('research: a picture pasted into the file, or a line of twenty thousand numbers, takes no time (#151)', () => {
  const t = performance.now(), long = Array.from({length: 20000}, (_, k) => k + 13).join(' ');
  report([{text: 'Fuel rose 41%'}], `![x](data:image/png;base64,${'iVBORw0KGgoAAAANSUhEUgAA'.repeat(20000)})\n${long}\n` + row('41%'));
  assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)}ms`);
});

test('research: a key that names no readable file is an error, never a crash and never a silent pass (#151)', () => {
  const f = path.join(tmp, 'odd.json'); fs.mkdirSync(path.join(tmp, 'folder'));
  for (const research of [true, 7, ['research.md'], {file: 'research.md'}, '', 'folder', 'none.md']) {
    const m = {...deck([{text: 'Fuel rose 41%'}]), research}, d = validateModel(m, null, researchOf(f, m)).diagnostics.filter(x => /^source\//.test(x.code));
    assert.deepEqual(d.map(x => x.code), ['source/file-missing'], JSON.stringify(research));
  }
  assert.equal(researchOf(f, deck([], {research: undefined})), null); assert.equal(researchOf(f, null), null);
  for (const slides of [undefined, {}, [null], [{els: {}}], [{els: [null, 3, {}]}], [{template: 'none'}]]) assert.deepEqual(researchReport({model: {slides}, name: 'r', text: ''}), CLEAN, JSON.stringify(slides));
});

test('research: validate and finalize read the file beside the model, and the deck never carries the key (#151)', async () => {
  const dir = path.join(tmp, 'cli'); fs.mkdirSync(dir); const f = path.join(dir, 'model.json'), cli = () => spawnSync(process.execPath, [path.join(root, 'bin/validate.mjs'), f, '--strict'], {encoding: 'utf8'});
  const m = deck([{text: 'Fuel rose 40%'}]); fs.writeFileSync(f, JSON.stringify(m));
  let r = cli(); assert.equal(r.status, 1); assert.match(r.stderr, /ERROR   research "research\.md" is not a file beside the model/);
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

test('research: the table in the guide passes its own rules (#151)', () => {
  const guide = fs.readFileSync(path.join(root, 'docs/research.md'), 'utf8'), rows = guide.split('\n').filter(l => /^\| (?!Figure|---|code|`)/.test(l));
  assert.ok(rows.length >= 5);
  for (const line of rows) assert.deepEqual(report([{text: line.split('|')[1]}], guide), CLEAN, line);
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {check, score, semanticMisses} from '../benchmarks/authoring/benchmark.mjs';
import {newModel as starter} from '../bin/new.mjs';
import {raceOrExit} from './helpers/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = path.join(root, 'benchmarks/authoring');
const manifest = JSON.parse(fs.readFileSync(path.join(B, 'manifest.json'), 'utf8'));
let pw = null; try { pw = await import('playwright'); } catch {}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-bench-'));
const passVerify = async () => ({ok: true, errors: [], warnings: [], skipped: [], parity: [{slide: 1, pass: true}], diagnostics: []});
const copyRun = name => { const d = path.join(tmp, name); fs.cpSync(path.join(B, 'reference'), d, {recursive: true}); return d; };

test('benchmark: the shipped manifest passes check, with five cases and every prompt present (#208)', () => {
  const r = check(manifest, B);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(manifest.cases.map(c => c.id), ['pitch', 'qbr', 'one-pager', 'carousel', 'landscape']);
  assert.equal(spawnSync(process.execPath, [path.join(B, 'benchmark.mjs'), 'check'], {encoding: 'utf8'}).status, 0);
});

test('benchmark: check fails a case missing its semantic keys, a bad format, or a missing prompt (#208)', () => {
  const bad = {...manifest, cases: [{id: 'x', prompt: 'prompts/none.md', format: 'slidez', density: 'speaker'}]};
  const p = check(bad, B).problems.join('\n');
  assert.match(p, /x: prompt prompts\/none\.md not found/);
  assert.match(p, /x: format "slidez"/);
  assert.match(p, /x: slides must be \[min, max\]/);
  assert.match(p, /x: entities must be an array/);
  assert.match(p, /x: counts must be an object/);
  assert.match(p, /x: says must be a list of patterns/);
  assert.match(check({cases: [{...manifest.cases[0], says: ['(']}]}, B).problems.join(), /says "\(" is not a pattern/);
});

test('benchmark: semantic checks name what a candidate missed (#208)', () => {
  const land = manifest.cases.find(c => c.id === 'landscape');
  const m = JSON.parse(fs.readFileSync(path.join(B, 'reference/landscape/model.json'), 'utf8'));
  assert.deepEqual(semanticMisses(land, m), []);
  const short = {...m, format: 'carousel', entities: m.entities.slice(1), slides: [m.slides[0]]};
  assert.deepEqual(semanticMisses(land, short), ['format carousel, wanted slides', 'slides 1, wanted 2-4', 'entities missing Northwind', `no slide shows ${land.entities.slice(1).join(', ')}`, 'logo 0, wanted at least 12']);
});

const caseOf = id => manifest.cases.find(c => c.id === id), reference = id => JSON.parse(fs.readFileSync(path.join(B, 'reference', id, 'model.json'), 'utf8'));

test('benchmark: a logo counts wherever a deck can carry it, a monogram never does, and a vendor on no slide is a miss (#208)', () => {
  const land = caseOf('landscape'), names = land.entities;
  const deck = (...slides) => ({format: 'slides', density: 'speaker', entities: names, slides: [...slides, {els: []}]}), marks = f => names.map((n, i) => f({logo: '#v' + i, alt: n}, n));
  assert.deepEqual(semanticMisses(land, deck({template: 'x', fill: {logos: marks(m => m)}})), [], 'a logo group');
  assert.deepEqual(semanticMisses(land, deck({els: [{chart: {mark: 'hbar', data: marks((m, label) => ({...m, label, value: 1}))}}]})), [], 'the bars of a chart');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, name) => ({...m, name}))})), [], 'logo rows');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, alt) => ({img: '#v', alt}))})), [], 'pictures named for the company');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, text) => ({text})).concat(marks(() => ({img: '#photo', alt: 'a warehouse'})))})), ['logo 0, wanted at least 12'], 'any other picture');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, name) => ({logo: '', name}))})), ['logo 0, wanted at least 12'], 'monograms');
  assert.deepEqual(semanticMisses(land, deck({els: [...marks((m, name) => ({...m, name})).slice(1), {logo: '#v1', name: 'Bluefin'}]})), ['no slide shows Northwind']);
});

test('benchmark: a chart is any graphic drawn from numbers, and words alone are not one (#208)', () => {
  const pitch = caseOf('pitch'), swap = slide => { const m = reference('pitch'), at = m.slides.findIndex(s => s.name === 'revenue'); m.slides = m.slides.filter(s => !['wait', 'reach'].includes(s.name)).concat({els: []}, {els: []}); m.slides[at - 1] = slide; return semanticMisses(pitch, m).filter(x => x.startsWith('chart')); };
  const data = [{label: 'January', value: 41}, {label: 'September', value: 186}];
  for (const slide of [{template: 'stat-plus-chart', fill: {data}}, {template: 'dashboard-composite', fill: {data}}, {template: 'delta-pair', fill: {was: 41, now: 186}}, {els: [{chart: {mark: 'line', data}}]}, {els: [{donut: 62}]}])
    assert.deepEqual(swap(slide), [], JSON.stringify(slide).slice(0, 60));
  assert.deepEqual(swap({template: 'delta-pair', fill: {t3: '$41k', t6: '$186k'}}), ['chart 0, wanted at least 1']);
});

test('benchmark: a deck that says nothing from its prompt fails, and so does a starter nobody filled (#208)', () => {
  for (const [id, args] of [['pitch', {slides: 10, density: 'speaker'}], ['qbr', {slides: 8, density: 'reading'}]]) {
    const misses = semanticMisses(caseOf(id), starter(args));
    assert.ok(misses.some(m => /^starter text/.test(m)), id + ': ' + misses); assert.ok(misses.some(m => /^nothing says/.test(m)), id + ': ' + misses);
    assert.deepEqual(semanticMisses(caseOf(id), reference(id)), [], id);
  }
  const m = reference('pitch'); for (const s of m.slides) for (const r of s.els || []) if (r.text) r.text = r.text.replace('$310,000', '$300,000');
  assert.deepEqual(semanticMisses(caseOf('pitch'), m), ['nothing says 310(,000|k) from the prompt']);
  assert.deepEqual(semanticMisses(caseOf('pitch'), {...reference('pitch'), density: undefined}), ['density not set, wanted speaker']);
  assert.deepEqual(semanticMisses(caseOf('qbr'), {...reference('qbr'), density: 'speaker'}), ['density speaker, wanted reading']);
});

test('benchmark: score marks every reference row passing with a stubbed verify, labelled as no evidence (#208)', async () => {
  const r = await score(copyRun('stub'), {verifyFn: passVerify});
  assert.equal(r.evidence, false);
  assert.deepEqual(r.rows.map(x => [x.case, x.pass, x.misses.length]), manifest.cases.map(c => [c.id, true, 0]));
  assert.deepEqual(r.summary, {passed: 5, total: 5});
  assert.equal(r.rows.find(x => x.case === 'one-pager').repairs, 1);
});

test('benchmark: a missing candidate and a broken one fail with their reasons and top codes (#208)', async () => {
  const d = copyRun('broken');
  fs.rmSync(path.join(d, 'carousel'), {recursive: true});
  const m = JSON.parse(fs.readFileSync(path.join(d, 'qbr/model.json'), 'utf8')); m.slides[0].els.push({x: 60, y: 300, w: 40, role: 'Body', nowrap: 1, text: 'A line much too long for forty pixels'});
  fs.writeFileSync(path.join(d, 'qbr/model.json'), JSON.stringify(m));
  const r = await score(d, {verifyFn: passVerify});
  const row = id => r.rows.find(x => x.case === id);
  assert.deepEqual([row('carousel').pass, row('carousel').status], [false, 'missing']);
  assert.equal(row('qbr').pass, false);
  assert.equal(row('qbr').finalize, false);
  assert.ok(row('qbr').topCodes.includes('fit/nowrap-width'), JSON.stringify(row('qbr').topCodes));
  assert.deepEqual(r.summary, {passed: 3, total: 5});
});

test('benchmark: a candidate that is not readable JSON, or has no slide list, is a failed row and the other cases still score (#208)', async () => {
  const d = copyRun('unreadable');
  fs.writeFileSync(path.join(d, 'qbr/model.json'), '{"slides": [');
  fs.writeFileSync(path.join(d, 'pitch/model.json'), '{"slides": {}}');
  const r = await score(d, {verifyFn: passVerify}), row = id => r.rows.find(x => x.case === id);
  for (const [id, why] of [['qbr', /JSON/], ['pitch', /slides/]]) {
    assert.deepEqual([row(id).status, row(id).pass, row(id).finalize, row(id).failedStage], ['failed', false, false, 'read'], id);
    assert.match(row(id).misses.join(), why, id);
  }
  assert.deepEqual(r.summary, {passed: 3, total: 5});
});

test('benchmark: a deck that finalizes and still drops what the prompt asked for fails (#208)', async () => {
  const d = copyRun('dropped'), f = path.join(d, 'landscape/model.json'), m = JSON.parse(fs.readFileSync(f, 'utf8'));
  m.entities = m.entities.filter(e => [e].flat()[0] !== 'Lumen'); fs.writeFileSync(f, JSON.stringify(m));
  const row = (await score(d, {verifyFn: passVerify})).rows.find(x => x.case === 'landscape');
  assert.deepEqual([row.finalize, row.status, row.pass, row.misses], [true, 'finalized', false, ['entities missing Lumen']]);
});

test('benchmark: a run folder without run.json is a mistake, not a result (#208)', async () => {
  const out = path.join(tmp, 'none.json'), r = spawnSync(process.execPath, [path.join(B, 'benchmark.mjs'), 'score', path.join(tmp, 'no-such-run'), '--out', out], {encoding: 'utf8'});
  assert.equal(r.status, 2); assert.match(r.stderr, /no run\.json in .*no-such-run/); assert.equal(fs.existsSync(out), false);
  await assert.rejects(score(path.join(tmp, 'no-such-run')), /no run\.json/);
});

test('benchmark: score --out writes the result file the CLI prints (#208)', () => {
  const d = copyRun('cli'), out = path.join(tmp, 'result.json');
  const r = spawnSync(process.execPath, [path.join(B, 'benchmark.mjs'), 'score', d, '--out', out, '--no-verify'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.rows.length, 5);
  assert.match(r.stdout, /0\/5 passed/, 'with --no-verify every finalize is skipped, so nothing passes');
});

test('live: every reference candidate reaches FINALIZE PASS and its semantic keys (#208)', {skip: !pw && 'Playwright not installed'}, async () => {
  const r = await raceOrExit(score(copyRun('live'), {webkit: false}), 240000, 'benchmark live');
  assert.deepEqual(r.rows.filter(x => !x.pass).map(x => [x.case, x.misses, x.topCodes]), []);
});

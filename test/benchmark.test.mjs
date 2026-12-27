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
  assert.match(p, /x: says must be a list of facts/);
  const odd = more => check({cases: [{...manifest.cases[0], ...more}]}, B).problems.join();
  assert.match(odd({says: [['a name', '(']]}), /says "\(" is not a pattern/); assert.match(odd({says: ['Tidewater']}), /must be \[what, pattern…\]/); assert.match(odd({says: [{what: 'a refund', about: 'refunds', as: ['310']}]}), /about names no measure "refunds"/); assert.match(odd({about: {wait: '('}}), /about "\(" is not a pattern/); assert.match(odd({draws: [{from: 41}]}), /draws must be a list/); assert.match(odd({logos: 'twelve'}), /logos must be a whole number/);
});

test('benchmark: semantic checks name what a candidate missed (#208)', () => {
  const land = manifest.cases.find(c => c.id === 'landscape');
  const m = JSON.parse(fs.readFileSync(path.join(B, 'reference/landscape/model.json'), 'utf8'));
  assert.deepEqual(semanticMisses(land, m), []);
  const short = {...m, format: 'carousel', entities: m.entities.slice(1), slides: [m.slides[0]]};
  assert.deepEqual(semanticMisses(land, short), ['format carousel, wanted slides', 'slides 1, wanted 2-4', 'entities missing Northwind', `no slide shows ${land.entities.slice(1).join(', ')}`, '0 different logos, wanted 12']);
});

const caseOf = id => manifest.cases.find(c => c.id === id), reference = id => JSON.parse(fs.readFileSync(path.join(B, 'reference', id, 'model.json'), 'utf8'));

test('benchmark: a logo counts wherever a deck can carry it, a monogram never does, and a vendor on no slide is a miss (#208)', () => {
  const land = caseOf('landscape'), names = land.entities;
  const deck = (...slides) => ({format: 'slides', density: 'speaker', entities: names, slides: [...slides, {els: []}]}), marks = f => names.map((n, i) => f({logo: '#v' + i, alt: n}, n));
  assert.deepEqual(semanticMisses(land, deck({template: 'x', fill: {logos: marks(m => m)}})), [], 'a logo group');
  assert.deepEqual(semanticMisses(land, deck({els: [{chart: {mark: 'hbar', data: marks((m, label) => ({...m, label, value: 1}))}}]})), [], 'the bars of a chart');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, name) => ({...m, name}))})), [], 'logo rows');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, alt) => ({img: m.logo, alt: alt + ' logo'}))})), [], 'pictures named for the company');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, text) => ({text})).concat(marks(() => ({img: '#photo', alt: 'a warehouse'})))})), ['0 different logos, wanted 12'], 'any other picture');
  assert.deepEqual(semanticMisses(land, deck({els: marks((m, name) => ({logo: '', name}))})), ['0 different logos, wanted 12'], 'monograms');
  assert.deepEqual(semanticMisses(land, deck({els: [...marks((m, name) => ({...m, name})).slice(1), {logo: '#v1', name: 'Bluefin'}]})), ['no slide shows Northwind', '11 different logos, wanted 12']);
});

test('benchmark: the numbers of the prompt count as drawn on a chart, in a template or as bars, in any unit, and never in a sentence or backwards (#208)', () => {
  const pitch = caseOf('pitch'), swap = slide => { const m = reference('pitch'), at = m.slides.findIndex(s => s.name === 'revenue'); m.slides[at] = slide; return semanticMisses(pitch, m); };
  const data = k => [{label: 'January', value: 41 * k}, {label: 'May', value: 98 * k}, {label: 'September', value: 186 * k}], bars = [{x: 60, y: 200, w: 80, h: 40, bar: 1}, {x: 160, y: 100, w: 80, h: 140, bar: 1}];
  for (const slide of [{template: 'stat-plus-chart', fill: {data: data(1)}}, {template: 'delta-pair', fill: {was: 41, now: 186}}, {els: [{chart: {mark: 'line', data: data(1000)}}]}, {els: [...bars, {text: '$41k'}, {text: '$186k'}]}])
    assert.deepEqual(swap(slide), [], JSON.stringify(slide).slice(0, 60));
  for (const slide of [{els: [{text: 'From $41k to $186k'}]}, {els: [...bars, {text: 'Up a lot'}]}, {els: [{chart: {mark: 'bar', data: data(1).reverse()}}]}])
    assert.deepEqual(swap(slide), ['no slide draws 41 to 186'], JSON.stringify(slide).slice(0, 60));
});

test('benchmark: a deck that says nothing from its prompt fails, and so does a starter nobody filled (#208)', () => {
  for (const [id, args] of [['pitch', {slides: 10, density: 'speaker'}], ['qbr', {slides: 8, density: 'reading'}]]) {
    const misses = semanticMisses(caseOf(id), starter(args));
    assert.ok(misses.some(m => /^starter text/.test(m)), id + ': ' + misses); assert.ok(misses.some(m => /^no slide says/.test(m)), id + ': ' + misses);
    assert.deepEqual(semanticMisses(caseOf(id), reference(id)), [], id);
  }
  const m = reference('pitch'); for (const s of m.slides) for (const r of s.els || []) if (r.text) r.text = r.text.replace('$310,000', '$300,000');
  assert.deepEqual(semanticMisses(caseOf('pitch'), m), ['no slide says detention fees cost $310,000']);
  assert.deepEqual(semanticMisses(caseOf('pitch'), {...reference('pitch'), density: undefined}), ['density not set, wanted speaker']);
  assert.deepEqual(semanticMisses(caseOf('qbr'), {...reference('qbr'), density: 'speaker'}), ['density speaker, wanted reading']);
});

const edited = (id, f) => { const m = reference(id); return f(m) || m; };
const slot = o => Object.entries(o).map(([k, text]) => ({slot: k, text}));
const card = (head, unit, line, graphic = [{x: 90, y: 700, w: 900, h: 60, bar: 1, bg: 'var(--accent)'}]) => ({els: [{x: 90, y: 160, w: 900, role: 'Title', text: head}, {x: 90, y: 300, w: 900, role: 'H1', text: unit}, {x: 90, y: 400, w: 900, role: 'Body', text: line}, ...graphic]});
const carousel = (...slides) => ({format: 'carousel-4x5', density: 'speaker', slides});

test('benchmark: faithful decks pass in other words, with a big number over its unit, a grid for a share and logos as pictures (#208)', () => {
  const decks = {
    'carousel': carousel(card('Three habits', 'of fast teams', 'Swipe.'), card('200', 'lines or fewer per merge', 'Twice as often.'), card('4 h', 'to the first review', 'Half the cycle.'), card('1 day', 'saved every week', 'Green main.'), card('30 days', 'one habit', 'Measure it.')),
    'pitch': edited('pitch', m => { m.slides.find(s => s.name === 'wait').fill.t3 = '2 h 24 min'; m.slides.find(s => s.name === 'cost').els.find(r => r.slot === 'stat').text = '$0.31M'; }),
    'qbr': edited('qbr', m => { m.slides.splice(2, 1, {template: 'waffle', fill: {t1: 'Satisfaction', t2: 'Most were satisfied.', t3: 'Good or better in Q3.', t4: 'satisfied, 88% in Q2', t5: 'First answers took 2 hours 10 minutes.', t6: 'Source · Support team', pct: 91}}); }),
    'landscape': edited('landscape', m => { for (const s of m.slides) for (const r of s.els || []) if (r.logo) { Object.assign(r, {img: r.logo, alt: r.name + ' logo'}); delete r.logo; delete r.name; } }),
  };
  for (const [id, m] of Object.entries(decks)) assert.deepEqual(semanticMisses(caseOf(id), m), [], id);
});

test('benchmark: decks a person would call wrong fail: false statements, words where a chart was asked for, one logo for twelve vendors, facts only in alt text (#208)', () => {
  const misses = (id, f) => semanticMisses(caseOf(id), edited(id, f));
  assert.deepEqual(misses('pitch', m => { const by = n => m.slides.find(s => s.name === n); by('wait').fill.t3 = '38 hours'; by('cost').els.find(r => r.slot === 'stat').text = '$6M'; by('ask').els.find(r => r.slot === 'stat').text = '$310,000'; by('close').els[1].text = 'Tidewater is raising $310,000.'; by('revenue').fill.data.reverse(); }),
    ['no slide says a truck waits 2.4 hours', 'no slide says detention fees cost $310,000', 'no slide says the ask is $6M', 'no slide draws 41 to 186']);
  assert.deepEqual(misses('pitch', m => { m.slides[m.slides.findIndex(s => s.name === 'revenue')] = {layout: 'bullets', textOnly: true, els: slot({title: 'Revenue grew.', b1: 'From $41k a month in January', b2: 'To $186k a month in September'})}; }), ['no slide draws 41 to 186']);
  assert.match(misses('qbr', m => { for (const s of m.slides) for (const r of s.els) if (r.chart) r.chart.data = r.chart.data.slice(1).concat({label: 'Now', value: 1}); }).join(), /no slide draws 16900 to 18400 or /);
  assert.deepEqual(semanticMisses(caseOf('carousel'), carousel(card('Three habits', 'of fast teams', 'Swipe.', []), card('Small changes', 'under 200 lines', 'Twice as often.'), card('Fast review', 'inside four hours', 'Half the cycle.', []), card('Green main', 'saves a day a week', 'Every week.'), card('One habit', 'for a month', 'Measure it.'))), ['no graphic on slide 1, 3']);
  assert.deepEqual(misses('landscape', m => { for (const s of m.slides) for (const r of s.els || []) if (r.logo) r.logo = '#l0'; }), ['1 different logos, wanted 12']);
  const alt = 'Tidewater, a 2.4 hour wait for a dock, $310,000 in detention fees, 38 warehouses live, raising $6M to reach 250 warehouses';
  assert.equal(semanticMisses(caseOf('pitch'), {format: 'slides', density: 'speaker', slides: Array.from({length: 8}, () => ({els: [{role: 'H1', text: 'A day at the harbour'}, {img: '#pic', alt}]}))}).length, 7);
});

test('benchmark: honest decks pass however they put it: two series in one chart, the new result first, a unit spelled another way (#208)', () => {
  const qbr = (...slides) => ({format: 'slides', density: 'reading', slides: [{els: slot({kpi1: '18,400', 'kpi1-delta': '+1,500', 'kpi1-label': 'Tickets', kpi2: '2h 10m', 'kpi2-delta': '−55 min', 'kpi2-label': 'Median first response', kpi3: '91%', 'kpi3-label': 'CSAT', kpi4: '640', 'kpi4-label': 'Backlog at quarter end'})}, {els: slot({title: 'Q4', b1: 'CSAT at 92%.', b2: 'Chat live for enterprise accounts.', b3: 'Deflection held at 27% or better.'})}, ...slides, ...Array.from({length: 3}, () => ({els: []}))]});
  const two = {els: [{text: 'Satisfaction and self-serve both rose from Q2 to Q3.'}, {chart: {mark: 'bar', data: [{label: 'CSAT', value: 91, compare: 88}, {label: 'Self-serve', value: 27, compare: 18}]}}]};
  assert.deepEqual(semanticMisses(caseOf('qbr'), qbr(two)), [], 'two series');
  const page = (mark, data, text = 'Everyone hired in August and September, 40 engineers in all, worked through a guided checklist. The median first change shipped on working day 4. Before the pilot it was day 9.') => ({format: 'document-letter', density: 'reading', slides: [{els: [{text}, {chart: {mark, data}}, {text: 'The support team gets it in November. Source: onboarding tracker'}]}]});
  const with4 = {label: 'With the checklist', value: 4}, before9 = {label: 'Before the pilot', value: 9}, none9 = {label: 'No checklist', value: 9};
  for (const [mark, ...data] of [['hbar', with4, before9], ['bar', before9, with4], ['bar', none9, with4], ['bar', with4, none9]]) assert.deepEqual(semanticMisses(caseOf('one-pager'), page(mark, data)), [], JSON.stringify(data));
  assert.deepEqual(semanticMisses(caseOf('one-pager'), page('bar', [{label: 'With', value: 9}, {label: 'Without', value: 4}], 'The checklist slowed 40 engineers down: 4 days before, 9 days after.')), ['no slide draws 9 to 4'], 'a pilot that failed');
  const say = (id, from, to) => semanticMisses(caseOf(id), JSON.parse(JSON.stringify(reference(id)).replaceAll(from, to)));
  for (const t of ['2.4-hour wait', '2.4 hrs', '2 hrs 24 min', '144 minutes']) assert.deepEqual(say('pitch', '"t3":"2.4 hours"', `"t3":"${t}"`), [], t);
  const line = (id, name, text) => { const m = reference(id), at = m.slides.findIndex(s => s.name === name); m.slides[at] = {els: [{role: 'Body', text}]}; return semanticMisses(caseOf(id), m); };
  for (const [name, ...lines] of [['wait', 'Trucks sit idle for 2.4 hours before unloading', 'Every truck loses 2.4 hours at the gate', 'Average delay per truck: 2.4 hours'], ['cost', 'Late trucks cost a mid-size warehouse $310,000 a year', 'Penalties of $310k a year per warehouse', 'Every site loses $310,000 a year'], ['ask', '$6M to reach 250 warehouses in 18 months', '$6M gets us to 250 warehouses', 'The ask: six million dollars, for two hundred and fifty warehouses']])
    for (const text of lines) assert.deepEqual(line('pitch', name, text).filter(m => !/250/.test(m)), [], text);
  for (const t of ['2 hrs 10 min', '2 h 10 min', '2h 10m', '2 hours, 10 minutes', '130 minutes']) assert.deepEqual(say('qbr', '2h10m', t), [], t);
  const cards = (o = {}) => carousel(card('Three habits', 'of fast teams', 'Swipe.'), card('Small changes', 'under 200 lines', 'Twice as often.'), card('Fast review', o.review || 'inside four hours', 'Half the cycle.'), card('Green main', o.main || 'saves a day a week', 'Main stays green.'), card('One habit', o.turn || 'for a month', 'Measure it.'));
  for (const review of ['4 hrs', 'within 4h', 'under 240 minutes']) assert.deepEqual(semanticMisses(caseOf('carousel'), cards({review})), [], review);
  for (const main of ['an extra day back every week', 'one working day a week', 'a whole day back, every week', 'about a workday each week', 'every week, a day back']) assert.deepEqual(semanticMisses(caseOf('carousel'), cards({main})), [], main);
  const flow = [{id: 'a', x: 90, y: 700, w: 300, h: 100, box: 1, text: 'Small changes'}, {id: 'b', x: 600, y: 700, w: 300, h: 100, box: 1, text: 'Fast delivery'}, {from: 'a', to: 'b', style: 'arrow'}], drawnFlow = cards(); drawnFlow.slides[0] = card('Three habits', 'of fast teams', 'Swipe.', flow);
  assert.deepEqual(semanticMisses(caseOf('carousel'), drawnFlow), [], 'boxes joined by arrows are a graphic');
  for (const turn of ['for four weeks', 'for 30 days', 'until next month']) assert.deepEqual(semanticMisses(caseOf('carousel'), cards({turn})), [], turn);
});

test('benchmark: a number counts only for the measure it is written beside (#208)', () => {
  const lie = {format: 'slides', density: 'reading', slides: [
    {els: [{text: 'Support in Q3'}]}, {els: [{text: 'Backlog at quarter end: 18,400. Tickets handled: 640.'}]}, {els: [{text: 'CSAT fell to 27%. Self-serve deflection fell to 91%.'}]},
    {els: [{chart: {mark: 'bar', data: [{label: 'CSAT, Q2', value: 18}, {label: 'CSAT, Q3', value: 27}]}}]}, {els: [{text: 'First response'}, {text: '2h10m'}]}, {els: slot({stat: '92%', caption: 'of enterprise accounts leave'})}]};
  assert.deepEqual(semanticMisses(caseOf('qbr'), lie), ['no slide says 18,400 tickets', 'no slide says CSAT at 91%', 'no slide says a backlog of 640', 'no slide says self-serve at 27%', 'no slide draws 16900 to 18400 or 185 to 130 or 88 to 91 or 1120 to 640 or 18 to 27']);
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

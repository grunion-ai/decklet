import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {validateModel} from '../bin/validate.mjs';
import {create} from '../bin/create.mjs';
import {verify} from '../bin/verify.mjs';
import {expandTemplates, fillErrors, MEDIA_TEMPLATES, templateCatalogue, templateMedia, templateVals, WORDMARK, WORDMARK_MIN} from '../lib/templates.mjs';
import {logoGeom, padOf, plateOf} from '../lib/logo.mjs';
import {MEDIA_MIN} from '../lib/layouts.mjs';
import {route} from '../lib/connector.mjs';
import {KITS} from '../examples/styles/index.mjs';
import {raceOrExit, withBrowser} from './helpers/browser.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-pairs-'));
const ID = 'timeline-horizontal';

const picture = aspect => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${aspect * 100} 100"><rect width="${aspect * 100}" height="100" fill="#2563EB"/></svg>`).toString('base64');
const MARKS = {
  Arvex: [4.4, 'light'], Belno: [1, 'light'], Corvu: [3.6, 'dark'], Dunmo: [1.5, 'none'], Elvet: [5, 'light'], Fenna: [2, 'light'],
  Garro: [3.2, 'none'], Hovik: [1, 'dark'], Imbra: [2.4, 'light'], Jorum: [1, 'light'],
  Longa: [8, 'light'], Talto: [0.3, 'light'], Widra: [7, 'light'], Broda: [12, 'light'], Stilo: [0.25, 'none'],
};
const NAMES = Object.keys(MARKS);
const assets = Object.fromEntries(NAMES.map((name, i) => ['mark' + (i + 1), picture(MARKS[name][0])]));
const side = name => ({logo: '#mark' + (NAMES.indexOf(name) + 1), aspect: MARKS[name][0], plate: MARKS[name][1], alt: name});
const pair = (from, to) => ({from: side(from), to: side(to)});
const buys = m => `${m.from.alt} buys ${m.to.alt}`;
const EVENT = templateMedia(ID).map(e => e.on);

const deals = (title, media, texts = {}) => ({
  template: ID, name: title.split(' ')[0].toLowerCase(), els: [{slot: 'source', text: 'Source · made-up deals'}],
  fill: {t1: 'Company deals', t2: title, ...Object.fromEntries(Object.entries(media).filter(([, m]) => m.from && m.to).map(([k, m]) => [EVENT[k.slice(1) - 1], buys(m)])), ...texts, ...media},
});
const FIVE = {m1: pair('Arvex', 'Belno'), m2: pair('Corvu', 'Dunmo'), m3: pair('Elvet', 'Fenna'), m4: pair('Garro', 'Hovik'), m5: pair('Imbra', 'Jorum')};
const MIXED = {m1: pair('Arvex', 'Belno'), m2: side('Corvu'), m4: pair('Hovik', 'Dunmo'), m5: side('Jorum')};
const EXTREME = {m1: pair('Longa', 'Talto'), m2: pair('Talto', 'Broda'), m3: pair('Widra', 'Widra'), m4: pair('Stilo', 'Talto'), m5: pair('Broda', 'Belno')};
const DECK = {
  w: 960, h: 540, title: 'Company deals', assets, entities: NAMES,
  slides: [
    deals('Five deals by Arvex, Corvu and three more', FIVE),
    deals('Mixed events', MIXED, {t6: 'Corvu lists', t8: 'Rates rise', t12: 'Jorum lists'}),
    deals('Wide and tall logos', EXTREME),
  ],
};
const expand = (media, extra = {}) => {
  const deck = {w: 960, h: 540, slides: [{template: ID, fill: media}], ...extra};
  expandTemplates(deck);
  return deck.slides[0].els;
};
const drawn = els => els.filter(r => r.style === 'arrow').map(arrow => ({arrow, from: els.find(r => r.id === arrow.from), to: els.find(r => r.id === arrow.to)}));
const box = r => ({x: r.x, y: r.y, w: r.col, h: r.h});
const SLOT = expand({}).filter(r => r.text != null && r.role === 'Body').map(({x, w}) => ({x, w}));

test('pair: five pairs, pairs beside single logos and bare events, and very wide and very tall logos all pass validate --strict', () => {
  const file = path.join(tmp, 'model.json');
  fs.writeFileSync(file, JSON.stringify(DECK));
  const out = spawnSync(process.execPath, [path.join(root, 'bin/validate.mjs'), file, '--strict'], {encoding: 'utf8'});
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /0 errors, 0 warnings/);
});

test('pair: both companies own a logo through alt, so the entity check asks for no extra row', () => {
  const heading = (media, title) => validateModel({w: 960, h: 540, assets: {mark1: assets.mark1, mark2: assets.mark2}, entities: ['Arvex', 'Belno'], slides: [deals(title, media)]});
  const said = v => v.warnings.filter(w => /no logo|monogram/.test(w));
  assert.deepEqual(said(heading({m1: pair('Arvex', 'Belno')}, 'Arvex buys Belno')), []);
  assert.match(said(heading({m1: side('Arvex')}, 'Arvex buys Belno')).join(' '), /names Belno in prose with no logo/);
  const chips = {m1: {from: {logo: '', alt: 'Arvex'}, to: {logo: '', alt: 'Belno'}}};
  assert.match(said(heading(chips, 'Two companies join')).join(' '), /monogram for Arvex.*monogram for Belno/);
});

test('pair: the buyer, a small arrow and the target sit on one line inside the event\'s own slot, clear of every other row', () => {
  for (const media of [FIVE, MIXED, EXTREME]) {
    const els = expand(media), pairs = drawn(els), wanted = Object.entries(media).filter(([, m]) => m.from);
    assert.equal(pairs.length, wanted.length);
    pairs.forEach(({arrow, from, to}, i) => {
      const [key, m] = wanted[i], slot = SLOT[key.slice(1) - 1], tag = `${key} ${m.from.alt} → ${m.to.alt}`;
      assert.deepEqual([from.alt, to.alt, from.logo, to.logo], [m.from.alt, m.to.alt, m.from.logo, m.to.logo], tag);
      assert.ok(from.x >= slot.x && to.x + to.col <= slot.x + slot.w, `${tag}: ${from.x}..${to.x + to.col} inside ${slot.x}..${slot.x + slot.w}`);
      assert.ok(Math.abs((from.x + to.x + to.col) / 2 - (slot.x + slot.w / 2)) <= 0.5, `${tag}: centred on the event`);
      assert.equal(from.y + from.h / 2, to.y + to.h / 2, `${tag}: one centre line`);
      const run = route(box(from), box(to), arrow.gap);
      assert.ok(run.len >= 10 && run.len <= 24, `${tag}: a small arrow, ${run.len}px`);
      const rest = els.filter(r => ![arrow, from, to].includes(r) && typeof r.y === 'number');
      const span = r => ({x0: Math.min(r.x, r.line ? r.line[0] : r.x), x1: r.line ? Math.max(r.x, r.line[0]) : r.x + (r.w ?? r.col), y0: r.y, y1: r.line ? r.line[1] : r.y + (r.h ?? (r.role === 'Label' ? 14 : 24))});
      for (const o of rest.map(span)) for (const l of [from, to])
        assert.ok(o.x1 <= l.x - 4 || o.x0 >= l.x + l.col + 4 || o.y1 <= l.y - 4 || o.y0 >= l.y + l.h + 4, `${tag}: ${l.alt} at ${l.x},${l.y} clears the row at ${o.x0},${o.y0}`);
    });
  }
});

test('pair: each logo keeps its size limit at its whole height, and only a pair that cannot fit at the limits is refused', () => {
  let refused = 0, stepped = 0;
  const shapes = [0.2, 0.5, 1, 2, 2.9, 3, 4.4, 5, 6.8, 9, 14];
  for (const plate of ['light', 'none']) for (const a of shapes) for (const b of shapes) {
    const media = {m3: {from: {logo: '#a', aspect: a, plate, alt: 'Arvex'}, to: {logo: '#b', aspect: b, plate, alt: 'Belno'}}};
    const tag = `${a}:1 → ${b}:1 on ${plate}`, why = fillErrors(ID, media);
    if (why.length) {
      assert.equal(why.length, 1, tag);
      assert.ok(+/need (\d+)px/.exec(why[0])[1] > 180, `${tag}: ${why[0]}`);
      assert.ok(Math.max(a, b) >= WORDMARK, `${tag}: two marks always fit`);
      refused++;
      continue;
    }
    const [{from, to}] = drawn(expand(media));
    assert.ok(to.x + to.col - from.x <= 180, tag);
    for (const r of [from, to]) {
      assert.ok(r.h >= (r.aspect >= WORDMARK ? WORDMARK_MIN : MEDIA_MIN) && r.h <= 24, `${tag}: ${r.h}px tall`);
      assert.ok(logoGeom(r).img.h >= r.h - 2 * padOf(r.h, plateOf(r.plate)) - 0.01, `${tag}: the column never shrinks the mark`);
      if (r.h < 24) stepped++;
    }
  }
  assert.ok(refused > 0 && stepped > 0, `${refused} refused, ${stepped} stepped down`);
});

test('pair: a pair that cannot fit is refused by name, shape and width, and nothing is drawn under the limit', () => {
  const deck = {w: 960, h: 540, assets, slides: [deals('Two very wide logos', {m2: pair('Broda', 'Longa')})]};
  const {errors} = validateModel(deck);
  assert.equal(errors.length, 1, errors.join(' | '));
  for (const re of [/^slides\[0\]: fill media "m2"/, /the Broda logo \(12:1 wordmark\)/, /the Longa logo \(8:1 wordmark\)/, /need \d+px/, /14px tall/, /180px wide/, /narrower logo/]) assert.match(errors[0], re);
  const mixed = fillErrors(ID, {m1: {from: {logo: '#a', aspect: 14, plate: 'light', alt: 'Arvex'}, to: {logo: '#b', aspect: 2.9, plate: 'light', alt: 'Belno'}}});
  assert.match(mixed.join(' '), /14px and 20px tall/);
});

test('pair: a malformed pair gets one fill error that names the side and the fix', () => {
  const from = side('Arvex'), to = side('Belno'), {alt, ...unnamed} = to;
  const bad = [
    [{from}, /fill media "m1" is a pair with no "to"/],
    [{to}, /fill media "m1" is a pair with no "from"/],
    [{from, to: null}, /fill media "m1" is a pair with no "to"/],
    [{from, to: unnamed}, /fill media "m1\.to" needs alt/],
    [{from, to: {...to, alt: ' '}}, /fill media "m1\.to" needs alt/],
    [{from, to, head: 'dot'}, /fill media "m1" is a pair and takes only from and to, not "head"/],
    [{from: {...from, h: 30}, to}, /fill media "m1\.from" .*takes logo · aspect · plate · alt.*"h"/],
    [{from: {icon: 'factory', alt}, to}, /fill media "m1\.from" takes \{logo, aspect\?, plate\?, alt\}/],
    [{from: '#mark1', to}, /fill media "m1\.from" takes \{logo, aspect\?, plate\?, alt\}/],
    [{from: {...from, logo: 'https://example.com/a.svg'}, to}, /fill media "m1\.from" logo must be a data: URI/],
    [{from: {...from, plate: 'pink'}, to}, /fill media "m1\.from" plate "pink"/],
    [{from: {...from, aspect: -1}, to}, /fill media "m1\.from" aspect must be a positive number/],
  ];
  for (const [m1, re] of bad) {
    const {errors} = validateModel({w: 960, h: 540, assets, slides: [{template: ID, fill: {m1}}]});
    const said = errors.filter(e => /fill media/.test(e));
    assert.equal(said.length, 1, JSON.stringify(m1).slice(0, 80) + ' → ' + errors.join(' | '));
    assert.match(said[0], re);
  }
  assert.match(fillErrors(ID, {m1: 'Arvex'}).join(' '), /\{from, to\}/, 'a value of no known shape hears about the pair too');
});

test('pair: only the timeline takes one; every other media key still asks for one logo, picture or icon', () => {
  for (const id of MEDIA_TEMPLATES.filter(t => t !== ID)) {
    const values = Object.fromEntries(templateVals(id).map(v => [v.key, v.sample]));
    assert.match(fillErrors(id, {...values, m1: pair('Arvex', 'Belno')}).join(' '), /takes one of \{logo\}, \{img\} or \{icon\}/, id);
    assert.doesNotMatch(fillErrors(id, {...values, m1: 'Arvex'}).join(' '), /\{from, to\}/, id);
  }
});

test('pair: the catalogue and the docs name the key that takes a pair and its shape', () => {
  const catalogue = templateCatalogue(), entry = id => catalogue.slice(catalogue.indexOf(`\n  ${id} `) + 1).split(/\n {2}\S/)[0];
  assert.equal(entry(ID).match(/^ {4}m\d +media +logo · img · icon beside t\d+.*\{from, to\}.*\{logo, aspect, plate, alt\}/gm)?.length, 5);
  for (const id of MEDIA_TEMPLATES.filter(t => t !== ID)) assert.doesNotMatch(entry(id), /\{from, to\}/, id);
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  for (const f of ['SKILL.md', 'llms.txt']) assert.match(read(f), /`?timeline-horizontal`?[^.]*\{from, to\}/, f);
  for (const re of [/^## .*pair/m, /`timeline-horizontal`/, /"from": \{"logo"/, /"to": \{"logo"/, /14px/, /20px/, /180px/, /`alt`/]) assert.match(read('docs/logo.md'), re);
});

test('pair: the rest of the timeline keeps the rows it has without the pair', () => {
  const words = {[EVENT[0]]: buys(MIXED.m1), [EVENT[3]]: buys(MIXED.m4)}, {m1, m4, ...singles} = MIXED;
  const own = els => { const ids = new Set(drawn(els).flatMap(p => [p.from.id, p.to.id])); return els.filter(r => r.style !== 'arrow' && !ids.has(r.id)); };
  assert.deepEqual(own(expand({...words, ...MIXED})), expand({...words, ...singles}));
  assert.equal(expand({...words, ...singles}).filter(r => r.id || r.style).length, 0);
});

test('pair: a side with an empty logo draws the initials of its alt, and a side with no aspect takes a box twice its height', () => {
  const [{from, to}] = drawn(expand({m1: {from: {logo: '', alt: 'Jorum Tools'}, to: {logo: '#a', alt: 'Belno'}}}));
  assert.deepEqual([from.logo, from.monogram, from.col, from.h], ['', 'JT', 24, 24]);
  assert.deepEqual([to.col, to.h], [48, 24]);
});

test('pair: on every canvas each column hugs its painted logo and every arrow has one length', () => {
  for (const [w, h] of [[960, 540], [1600, 900], [1280, 720]]) {
    const runs = [FIVE, MIXED, EXTREME].flatMap(media => drawn(expand(media, {w, h}))).map(({arrow, from, to}) => {
      for (const r of [from, to]) { const {img} = logoGeom(r); assert.ok(r.col - (img.w + 2 * padOf(r.h, plateOf(r.plate))) < 1, `${w}: ${r.alt} paints ${img.w.toFixed(1)}px of a ${r.col}px column`); }
      return route(box(from), box(to), arrow.gap).len;
    });
    assert.equal(new Set(runs).size, 1, `${w}: ${runs}`);
  }
});

test('pair: it scales to 1600×900, and under every style kit it adds no finding to the same timeline without pairs', () => {
  const big = validateModel({...DECK, w: 1600, h: 900});
  assert.deepEqual([...big.errors, ...big.warnings], []);
  const bare = {...DECK, entities: [], slides: DECK.slides.map(s => ({...s, fill: Object.fromEntries(Object.entries(s.fill).filter(([, m]) => !m.from))}))};
  const codes = (model, style) => validateModel(model, style).diagnostics.map(d => d.code).filter(c => c !== 'assets/unused').sort();
  for (const kit of KITS) {
    const style = JSON.parse(fs.readFileSync(path.join(root, 'examples/styles', kit, 'style.json'), 'utf8'));
    assert.deepEqual(codes(DECK, style), codes(bare, style), kit);
  }
});

live('pair: verify --strict passes in both engines, and the drawn arrow keeps equal air between two whole logos', {timeout: 150000}, async () => {
  const file = path.join(tmp, 'deals.html');
  fs.writeFileSync(file, create(DECK).html);
  const res = await raceOrExit(verify(file, {out: path.join(tmp, 'verify'), strict: true, log: () => {}}), 120000, 'verify: timeline pairs');
  assert.deepEqual(res.errors, [], JSON.stringify(res.parity));
  const wide = path.join(tmp, 'deals-1600.html');
  fs.writeFileSync(wide, create({...DECK, w: 1600, h: 900}).html);
  await withBrowser(pw.chromium, async b => {
    for (const [f, scale] of [[file, 1], [wide, 1600 / 960]]) {
      const p = await b.newPage(); await p.goto(pathToFileURL(f).href);
      const slides = await p.evaluate(async () => {
        const out = [];
        for (const [k, s] of deck.slides.entries()) {
          i = k; render(); canvas.style.transform = 'none';
          await Promise.all([...canvas.querySelectorAll('img')].map(im => im.decode()));
          const span = d => { const r = d.getBoundingClientRect(); return {l: r.left, r: r.right, w: r.width, h: r.height}; };
          const row = id => canvas.querySelector(`[data-n="${s.els.findIndex(e => e.id === id)}"]`);
          out.push(s.els.filter(e => e.style === 'arrow').map(e => ({
            tail: span(row(e.id)).l, tip: span(row(e.id).querySelector('svg.ar')).r,
            logos: [e.from, e.to].map(id => ({paint: span(row(id).querySelector('.lplate') || row(id).querySelector('img')), img: span(row(id).querySelector('img'))})),
          })));
        }
        return out;
      });
      slides.forEach((arrows, n) => {
        const wanted = Object.values([FIVE, MIXED, EXTREME][n]).filter(m => m.from);
        assert.equal(arrows.length, wanted.length);
        arrows.forEach(({tail, tip, logos: [from, to]}, j) => {
          const tag = `${Math.round(960 * scale)} slide ${n + 1} ${buys(wanted[j])}`, before = tail - from.paint.r, after = to.paint.l - tip;
          assert.ok(before > 4 && Math.abs(before - after) <= 1.5, `${tag}: ${before.toFixed(1)}px before the arrow, ${after.toFixed(1)}px after`);
          [[from, wanted[j].from], [to, wanted[j].to]].forEach(([{paint, img}, m]) => {
            assert.ok(Math.abs(img.w / img.h - m.aspect) / m.aspect < 0.03, `${tag}: ${m.alt} keeps its shape`);
            assert.ok(paint.h >= (m.aspect >= WORDMARK ? WORDMARK_MIN : MEDIA_MIN) * scale - 0.5, `${tag}: ${m.alt} is ${paint.h}px tall`);
          });
        });
      });
    }
  }, {timeout: 25000});
});

// examples/styles — five style kits a user copies whole. Each is a complete STYLE CONTRACT (SKILL.md): the eight tokens,
// the eight roles as full treatments with a measured `cw`, fonts that are system stacks (one file, zero network), pad,
// margin and gap. The gate builds the explainer under every kit and refuses a kit the validator would.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {KITS} from '../examples/styles/index.mjs';
import {create} from '../bin/create.mjs';
import {newModel} from '../bin/new.mjs';
import {validate, validateModel, mergeStyle} from '../bin/validate.mjs';
import {modelOf, fontWarnings} from '../bin/verify.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export { KITS } from '../examples/styles/index.mjs';   // the shelf itself names its kits; this file gates them
const TOKENS = ['bg', 'fg', 'muted', 'accent', 'card', 'line', 'sel', 'box'];
const ROLES = ['Title', 'Supertitle', 'H1', 'H2', 'Body', 'Caption', 'Label', 'Stat'];
const kit = (n) => JSON.parse(fs.readFileSync(path.join(root, 'examples/styles', n, 'style.json'), 'utf8'));
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

// #157: the kits on the shelf kept the ui-monospace lead the engine default dropped in K26, so a deck in any of them failed
// verify --strict on the font-stack warning. Every style under examples/styles leads with a named family.
test('styles: no shipped style trips the font-stack warning', () => {
  const dirs = fs.readdirSync(path.join(root, 'examples/styles')).filter(n => fs.existsSync(path.join(root, 'examples/styles', n, 'style.json')));
  assert.deepEqual([...dirs].sort(), [...KITS].sort(), 'every style directory is on the shelf');
  for (const n of dirs) assert.deepEqual(fontWarnings({styles: kit(n)}).map(w => w.msg), [], `examples/styles/${n}`);
});
test('styles: every kit exists and each is a complete STYLE CONTRACT', () => {
  for (const n of KITS) {
    const s = kit(n), where = `examples/styles/${n}`;
    assert.deepEqual(Object.keys(s.tokens).sort(), [...TOKENS].sort(), `${where}: the eight tokens, no more`);
    for (const [k, v] of Object.entries(s.tokens)) assert.match(v, /^#[0-9a-f]{6}$/i, `${where}: token ${k} is a hex colour`);
    const roles = Object.keys(s.roles).filter(r => r !== 'Stat2');
    assert.deepEqual(roles.sort(), [...ROLES].sort(), `${where}: exactly the eight roles (Stat2 optional)`);
    for (const [r, t] of Object.entries(s.roles)) {
      for (const k of ['size', 'weight', 'lh', 'ls', 'cw']) assert.equal(typeof t[k], 'number', `${where}: role ${r} carries ${k}`);
      assert.ok(t.cw > 0.3 && t.cw < 0.9, `${where}: role ${r} cw ${t.cw} is a measured glyph width in em`);
      assert.match(t.color, /^var\(--(fg|muted|accent)\)$/, `${where}: role ${r} colours through a token`);
      assert.match(t.font, /,\s*(serif|sans-serif|monospace)$/, `${where}: role ${r} font "${t.font}" ends in a generic family`);
      assert.ok(t.font.split(',').length >= 2, `${where}: role ${r} font has a fallback stack`);
    }
    assert.match(s.roles.Label.font, /mono/i, `${where}: Label is the mono role`);
    assert.equal(typeof s.pad.chip, 'string'); assert.equal(typeof s.pad.pill, 'string');
    assert.equal(typeof s.margin, 'number'); assert.equal(typeof s.gap, 'number');
    const raw = fs.readFileSync(path.join(root, 'examples/styles', n, 'style.json'), 'utf8');
    assert.doesNotMatch(raw, /url\(|https?:|@import|@font-face/i, `${where}: a kit loads nothing — fonts are system stacks`);
  }
});

test('styles: the kits differ — face, scale, ground and inset all vary', () => {
  const kits = KITS.map(kit), n = kits.length;
  const spread = (f) => new Set(kits.map(f)).size;
  assert.ok(spread(s => s.roles.Title.font) >= Math.ceil(n * 2 / 3), `distinct display faces across ${n} kits`);
  assert.ok(spread(s => s.roles.Body.font) >= 5, 'at least five distinct body faces');
  // the 2026-09-13 complaint: five kits that changed the ink and the face but wore ONE scale — Title 56–66, Stat 40,
  // margin 60 on every one. A kit is a scale as much as a palette, so the spread is gated.
  assert.ok(spread(s => s.roles.Title.size) >= 8, 'at least eight distinct Title sizes');
  assert.ok(spread(s => s.roles.Stat.size) >= 6, 'at least six distinct Stat sizes');
  assert.ok(spread(s => s.margin) >= 5, 'at least five distinct content insets');
  assert.ok(spread(s => s.gap) >= 2, 'the air between rows varies');
  assert.equal(spread(s => JSON.stringify(s.tokens)), n, 'no two kits share a palette');
  assert.ok(spread(s => s.tokens.accent) === n, 'every kit has its own accent');
  const dark = kits.filter(s => lum(s.tokens.card) < 0.3).length;
  assert.ok(dark >= n / 3 && dark <= n * 2 / 3, `dark and light grounds both represented (${dark} dark of ${n})`);
});

test('styles: the explainer validates with zero errors and builds under every kit', () => {
  const model = JSON.parse(fs.readFileSync(path.join(root, 'examples/explainer/model.json'), 'utf8'));
  for (const n of KITS) {
    const s = kit(n);
    const v = validate(mergeStyle(structuredClone(model), s));
    assert.deepEqual(v.errors, [], `examples/styles/${n}: explainer validates`);
    const {html, deck} = create(model, {style: s, title: `explainer · ${n}`});
    for (const k of TOKENS) assert.ok(html.includes(`--${k}:${s.tokens[k]}`), `examples/styles/${n}: token ${k} reaches the file`);
    assert.equal(deck.styles.roles.Title.font, s.roles.Title.font, `examples/styles/${n}: the kit's roles are the deck's`);
    assert.doesNotMatch(html, /@import|<link[^>]+stylesheet|fonts\.googleapis/i, `examples/styles/${n}: no webfont`);
  }
});

test('styles: a kit\'s margin reaches the deck, and a margin the model sets itself wins', () => {
  const model = {w: 960, h: 540, slides: [{els: [{x: 60, y: 60, w: 600, role: 'H1', text: 'One'}]}]};
  for (const n of KITS) {
    const s = kit(n), where = `examples/styles/${n}`;
    assert.equal(create(model, {style: s}).deck.styles.margin, s.margin, `${where}: the deck carries the kit's margin`);
    assert.equal(create({...model, styles: {margin: 40}}, {style: s}).deck.styles.margin, 40, `${where}: the model's own margin wins`);
  }
});

test('styles: a margin smaller than the one the library is drawn on fails no shipped template for its size', () => {
  const said = margin => validate(create({w: 960, h: 540, density: 'reading', slides: [{template: 'status-columns', els: [{slot: 'source', text: 'Source: tracker, 27 Dec'}]}]}, {style: {...kit('cyan-charcoal'), margin}}).deck).warnings.filter(m => /text only/.test(m));
  assert.deepEqual([said(60), said(48), said(20)], [[], [], []]);
});
test('styles: a margin that is no size is left out, as it was before a margin reached the deck', () => {
  const model = {w: 960, h: 540, slides: [{els: [{x: 60, y: 60, w: 600, role: 'H1', text: 'One'}]}]}, bare = create(model, {style: {roles: kit('warm').roles}}).deck.styles.margin;
  for (const margin of ['72px', -20, NaN]) assert.equal(create(model, {style: {roles: kit('warm').roles, margin}}).deck.styles.margin, bare, String(margin));
});
test('styles: under every kit the starter and the explainer take its margin, and every problem they have there they also have at a margin of 60', () => {
  const problems = (m, s) => { const v = validateModel(m, s); return [...v.errors, ...v.warnings]; };
  const decks = {explainer: JSON.parse(fs.readFileSync(path.join(root, 'examples/explainer/model.json'), 'utf8')),
    ...Object.fromEntries(['reading', 'speaker'].map(density => [`the ${density} starter`, newModel({slides: 12, density})]))};
  for (const n of KITS) for (const [name, m] of Object.entries(decks)) {
    const s = kit(n), where = `examples/styles/${n}: ${name}`, at60 = problems({...m, styles: {margin: 60}}, s);
    assert.equal(create(m, {style: s}).deck.styles.margin, s.margin, where);
    assert.deepEqual(problems(m, s).filter(p => !at60.includes(p)), [], where);
  }
});

// K26: the engine's own default roles (unbranded — no style kit) used to lead Supertitle and Label with ui-monospace,
// which trips verify's font-stack warning (Safari resolves it to SF Mono, Chromium falls through) on every deck that
// never names a style. A named family up front — this repo settled on Menlo — measures the same in both engines.
test('styles: the engine default carries no font-stack warning, and Supertitle/Label lead with a named family', () => {
  const deck = modelOf(fs.readFileSync(path.join(root, 'template.html'), 'utf8'));
  assert.deepEqual(fontWarnings(deck), [], 'the engine default styles.roles trips no engine-family warning');
  for (const role of ['Supertitle', 'Label']) {
    const first = deck.styles.roles[role].font.split(',')[0].trim();
    assert.doesNotMatch(first, /^(ui-monospace|ui-sans-serif|ui-serif|ui-rounded|system-ui)$/, `role ${role} leads with a named family, not an engine keyword`);
  }
});

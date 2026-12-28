// decklet links — live proofs (Playwright, skipped when absent). One `href` model, two surfaces (a row's inset anchor and an
// inline <a> run), three modes: presenting = a click opens the link in a new tab; editing = a click selects, ⌘-click (Ctrl-click
// off Mac) opens the link in a new tab and the hover hint says so; print + ⤓ PDF = the link survives as an anchor / an annotation.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-links-'));
const BOX = 'https://example.com/box', RUN = 'https://example.com/run';
const model = () => ({w: 960, h: 540, title: 'links', slides: [{els: [
  {x: 60, y: 80, w: 800, role: 'H1', text: 'Links'},
  {x: 60, y: 200, w: 240, h: 56, bg: 'var(--accent)', radius: 8, href: BOX},                       // a painted CTA box…
  {x: 60, y: 200, w: 240, h: 56, role: 'Body', align: 'center', valign: 'middle', text: 'Open the box', href: BOX}, // …and its label
  {x: 60, y: 320, w: 800, role: 'Body', html: 'Read the <a href="' + RUN + '">linked run</a> here'},   // an inline link mark
  {x: 60, y: 400, w: 300, role: 'Body', text: 'plain row, no link'},
  {x: 60, y: 460, w: 240, h: 40, bg: 'var(--accent)', href: '#3'},                                          // in-deck: by slide number…
  {x: 400, y: 460, w: 400, role: 'Body', html: 'see <a href="#s2">slide two</a>'},                          // …and by slide id, as a run
]}, {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two'}]}, {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Three'}]}]});
const deck = () => { const f = path.join(tmp, 'links.html'); fs.writeFileSync(f, create(model()).html); return f; };
// a context that never reaches the network: every https navigation is answered locally, so the popup's URL is still the deck's href
const launch = async () => {
  const b = await pw.chromium.launch(); const ctx = await b.newContext({viewport: {width: 1280, height: 800}});
  await ctx.route('https://**', r => r.fulfill({status: 200, contentType: 'text/html', body: 'ok'}));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.errs = errs;
  await p.goto(pathToFileURL(deck()).href); await p.waitForTimeout(150); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(150);
  return {b, ctx, p};
};
const centre = async (p, q) => p.$eval(q, d => { const r = d.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
// click at a point and report the popup it opened (or null after a short wait)
const clickFor = async (ctx, p, [x, y], opts = {}) => {
  const popup = ctx.waitForEvent('page', {timeout: opts.opens ? 10000 : 800}).catch(() => null);
  for (const k of opts.modifiers || []) await p.keyboard.down(k); // page.mouse.click has no modifiers option: hold the key around the click
  await p.mouse.click(x, y); for (const k of opts.modifiers || []) await p.keyboard.up(k);
  const np = await popup; if (np) await np.waitForLoadState({timeout: 3000}).catch(() => {});
  return np ? np.url() : null;
};

live('presenting: a click on a linked box, or on a linked run, opens the link in a new tab and leaves the deck where it was', async () => {
  const {b, ctx, p} = await launch(); await p.evaluate(() => setPresent(true, true));
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="2"]'), {opens: true}), BOX, 'the label row over the CTA box opens the box href');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="3"] a'), {opens: true}), RUN, 'the inline run opens its own href');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="4"]')), null, 'an unlinked row opens nothing');
  assert.match(p.url(), /links\.html/, 'the deck tab never navigates');
  assert.equal(await p.evaluate(() => present()), true, 'still presenting');
  assert.deepEqual(p.errs, []); await b.close();
});

live('editing: a click selects a linked row; ⌘-click opens its link in a new tab without touching the selection; ⌘-click elsewhere still multi-selects', async () => {
  const {b, ctx, p} = await launch();
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="2"]')), null, 'a plain click on a linked row opens nothing…');
  assert.deepEqual(await p.evaluate(() => [...sel]), [2], '…it selects the row');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="3"] a')), null, 'a plain click on an inline run opens nothing');
  await p.evaluate(() => { sel.clear(); render(); });
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="2"]'), {opens: true, modifiers: ['Meta']}), BOX, '⌘-click on the linked row opens it');
  assert.deepEqual(await p.evaluate(() => [...sel]), [], 'the selection is untouched');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="3"] a'), {opens: true, modifiers: ['Meta']}), RUN, '⌘-click on the inline run opens it');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="3"] a'), {opens: true, modifiers: ['Control']}), RUN, 'Ctrl-click too (Windows / Linux)');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="4"]'), {modifiers: ['Meta']}), null, '⌘-click on an unlinked row opens nothing…');
  assert.deepEqual(await p.evaluate(() => [...sel]), [4], '…it toggles the row into the selection, as before');
  assert.match(p.url(), /links\.html/, 'the deck tab never navigates');
  assert.deepEqual(p.errs, []); await b.close();
});

live('hover hint: while editing, a linked row and a linked run say "⌘-click opens <url>"; while presenting the hint is the url alone', async () => {
  const {b, p} = await launch();
  const mod = await p.evaluate(() => /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl');
  assert.equal(await p.$eval('.el[data-n="1"]', d => d.title), `${mod}-click opens ${BOX}`, 'the painted box carries the hint');
  assert.equal(await p.$eval('.el[data-n="2"]', d => d.title), `${mod}-click opens ${BOX}`, 'so does its label row');
  assert.equal(await p.$eval('.el[data-n="3"] a', d => d.title), `${mod}-click opens ${RUN}`, 'and the inline run');
  assert.equal(await p.$eval('.el[data-n="4"]', d => d.title), '', 'an unlinked row has none');
  await p.evaluate(() => setPresent(true, true));
  assert.equal(await p.$eval('.el[data-n="2"]', d => d.title), BOX, 'presenting: the url alone, a click is the whole gesture');
  assert.equal(await p.$eval('.el[data-n="3"] a', d => d.title), RUN);
  assert.deepEqual(p.errs, []); await b.close();
});

live('print + ⤓ PDF: both link surfaces reach the print pages as anchors and the in-file PDF as /Link annotations', async () => {
  const {b, p} = await launch();
  await p.evaluate(() => dispatchEvent(new Event('beforeprint')));
  const printed = await p.$$eval('#print a[href]', as => as.map(a => [a.getAttribute('href'), a.target]));
  assert.deepEqual(printed.sort(), [[BOX, '_blank'], [BOX, '_blank'], [RUN, '_blank'], ['#3', ''], ['#2', '']].sort(), 'print pages carry the anchors ⌘P → Save as PDF follows; in-deck targets ride along without a target');
  const dl = p.waitForEvent('download', {timeout: 8000}); await p.evaluate(() => exportPdf()); const file = await (await dl).path();
  const pdf = fs.readFileSync(file, 'latin1');
  assert.equal((pdf.match(/\/Subtype \/Link/g) || []).length, 3, 'three annotations: box, label, run');
  assert.match(pdf, new RegExp('/URI \\(' + BOX.replace(/[/.]/g, '\\$&') + '\\)'));
  assert.match(pdf, new RegExp('/URI \\(' + RUN.replace(/[/.]/g, '\\$&') + '\\)'));
  assert.deepEqual(p.errs, []); await b.close();
});

// ROADMAP V3.1: an href into the deck. Presenting, a click jumps to the slide and the URL hash follows; editing, ⌘-click jumps;
// nothing opens a tab. The anchor is written as '#<n>' whatever the model said, so the browser's own hash navigation does the work.
live('in-deck targets: "#3" and "#s2" jump to the slide when presenting (hash follows) and on ⌘-click while editing; no new tab, no target', async () => {
  const {b, ctx, p} = await launch();
  const mod = await p.evaluate(() => /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl');
  assert.deepEqual(await p.$$eval('.el[data-n="5"] a.lk, .el[data-n="6"] a', as => as.map(a => [a.getAttribute('href'), a.target])), [['#3', ''], ['#2', '']], 'resolved to slide numbers, no _blank');
  assert.equal(await p.$eval('.el[data-n="5"]', d => d.title), `${mod}-click goes to slide 3`, 'the row hint says where');
  assert.equal(await p.$eval('.el[data-n="6"] a', a => a.title), `${mod}-click goes to slide 2`, 'so does the run');
  await p.evaluate(() => setPresent(true, true));
  assert.equal(await p.$eval('.el[data-n="5"]', d => d.title), 'slide 3', 'presenting: the hint is the destination alone');
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="5"]')), null, 'no popup');
  assert.equal(await p.evaluate(() => i), 2, 'slide 3 is shown'); assert.match(p.url(), /#3$/, 'the hash follows');
  await p.evaluate(() => { location.hash = '#1'; }); await p.waitForTimeout(100); assert.equal(await p.evaluate(() => i), 0);
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="6"] a')), null, 'no popup from the run either');
  assert.equal(await p.evaluate(() => i), 1, 'slide 2 is shown'); assert.match(p.url(), /#2$/);
  await p.evaluate(() => { setPresent(false); location.hash = '#1'; }); await p.waitForTimeout(100);
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="5"]')), null, 'editing: a plain click opens nothing…');
  assert.deepEqual(await p.evaluate(() => [...sel]), [5], '…it selects the row'); assert.equal(await p.evaluate(() => i), 0, 'and stays');
  await p.evaluate(() => { sel.clear(); render(); });
  assert.equal(await clickFor(ctx, p, await centre(p, '.el[data-n="5"]'), {modifiers: ['Meta']}), null, '⌘-click opens no tab…');
  assert.equal(await p.evaluate(() => i), 2, '…it jumps to slide 3'); assert.match(p.url(), /#3$/);
  assert.equal(await p.evaluate(() => present()), false, 'still editing');
  assert.deepEqual(p.errs, []); await b.close();
});

// ROADMAP V3.2: a human sets a link without touching the model. ⌘K, or the toolbar's link button, is one field for every
// selected row at once — a painted button and its label — http, https, mailto or #slide; empty clears; anything else is refused.
live('⌘K / the toolbar link button: one field sets or clears href on every selected row; the gate refuses the rest; the log and undo carry it', async () => {
  const {b, p} = await launch();
  let answer = 'https://example.com/new'; p.on('dialog', d => d.accept(answer));
  await p.evaluate(() => { sel.clear(); sel.add(4); render(); }); await p.keyboard.press('Meta+k');
  assert.equal(await p.evaluate(() => deck.slides[0].els[4].href), 'https://example.com/new', 'the plain row is linked');
  assert.equal(await p.$eval('.el[data-n="4"] a.lk', a => a.getAttribute('href')), 'https://example.com/new', '…and rendered');
  answer = '#s3'; await p.evaluate(() => { sel.clear(); sel.add(1); sel.add(2); render(); }); await p.keyboard.press('Meta+k');
  assert.deepEqual(await p.evaluate(() => [deck.slides[0].els[1].href, deck.slides[0].els[2].href]), ['#s3', '#s3'], 'the box and its label, together, to a slide by id');
  assert.equal(await p.$eval('.el[data-n="2"] a.lk', a => a.getAttribute('href')), '#3', 'resolved at render');
  answer = 'javascript:alert(1)'; await p.keyboard.press('Meta+k');
  assert.deepEqual(await p.evaluate(() => [deck.slides[0].els[1].href, deck.slides[0].els[2].href]), ['#s3', '#s3'], 'refused: untouched');
  answer = '#9'; await p.keyboard.press('Meta+k');
  assert.deepEqual(await p.evaluate(() => [deck.slides[0].els[1].href, deck.slides[0].els[2].href]), ['#s3', '#s3'], 'a target that names no slide is refused too');
  answer = ''; await p.keyboard.press('Meta+k');
  assert.deepEqual(await p.evaluate(() => [deck.slides[0].els[1].href, deck.slides[0].els[2].href]), [undefined, undefined], 'empty clears both');
  assert.equal(await p.$('.el[data-n="2"] a.lk'), null, 'no anchor left');
  await p.keyboard.press('Meta+z');
  assert.deepEqual(await p.evaluate(() => [deck.slides[0].els[1].href, deck.slides[0].els[2].href]), ['#s3', '#s3'], '⌘Z undoes the clear');
  // the toolbar button, on a painted row selected alone (no text segment, so the link button must show on its own)
  answer = 'mailto:hello@example.com'; await p.evaluate(() => { sel.clear(); sel.add(1); render(); placeTb(); });
  assert.equal(await p.$eval('#tb', t => t.hidden), false, 'the toolbar shows for a painted row');
  assert.equal(await p.$eval('#tb [data-link]', b => b.offsetParent !== null), true, 'with the link button');
  assert.equal(await p.$eval('#tb [data-cmd="bold"]', b => b.offsetParent !== null), false, 'but no text marks');
  await p.click('#tb [data-link]');
  assert.equal(await p.evaluate(() => deck.slides[0].els[1].href), 'mailto:hello@example.com', 'the button is the same field');
  assert.ok(await p.evaluate(() => log.some(e => e.r === deck.slides[0].els[1].id && e.k && e.k.href)), 'the edit log carries the change');
  assert.deepEqual(p.errs, []); await b.close();
});

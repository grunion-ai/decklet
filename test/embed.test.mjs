// decklet embedded — live proofs (Playwright, skipped when absent) for a deck hosted inside another page. A node:http server
// inside the test serves the built deck and three hosts: an iframe on the same origin, an iframe from a second site
// (localhost hosting 127.0.0.1 — a cross-site frame, where browsers partition or refuse storage), and a srcdoc frame.
// Same origin and srcdoc: an edit survives a reload of the host. Cross-site: the deck lands on a tier that persists or on the
// tab route ("Not saving") — never an error, in every project of the browser matrix (test/helpers/projects.mjs).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {create} from '../bin/create.mjs';
import {projects, withProject} from './helpers/projects.mjs';

let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const model = () => ({w: 960, h: 540, title: 'embedded', slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'One'}, {x: 60, y: 200, w: 400, role: 'Body', text: 'body one'}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two'}]},
]});
const deck = create(model()).html;
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const host = src => `<!DOCTYPE html><title>host</title><style>iframe{width:900px;height:600px;border:1px solid #888}</style><h1>host page</h1><iframe id="deck" src="${src}"></iframe>`;
const LENT = `<script>{const kept=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>{kept.set(String(k),String(v))},removeItem:k=>{kept.delete(k)}}})}</script>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/deck.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(deck); }
  if (u.pathname === '/host.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(host(u.searchParams.get('src'))); }
  if (u.pathname === '/srcdoc.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(`<!DOCTYPE html><title>host</title><iframe id="deck" style="width:900px;height:600px" srcdoc="${esc(deck)}"></iframe>`); }
  if (u.pathname.startsWith('/files/')) { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(u.searchParams.has('lent') ? deck.replace('<head>', '<head>' + LENT) : deck); }
  if (u.pathname === '/viewer.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(host(u.searchParams.get('src')).replace('<iframe ', '<iframe sandbox="allow-scripts allow-popups" ')); }
  res.statusCode = 404; res.end('no');
});
await new Promise(r => server.listen(0, r)); const port = server.address().port; // no host → dual-stack where the OS has it, so localhost and 127.0.0.1 both reach it
test.after(() => server.close());
const at = (h, p) => `http://${h}:${port}${p}`;
const watch = p => { p.errs = []; p.on('pageerror', e => p.errs.push(String(e))); p.on('console', m => { if (m.type() === 'error') p.errs.push('console: ' + m.text()); }); return p; };
const frameOf = async p => { const el = await p.waitForSelector('#deck'); const fr = await el.contentFrame(); await fr.waitForSelector('#canvas .el'); await fr.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy', null, {timeout: 4000}); return fr; };
const state = fr => fr.evaluate(() => [document.getElementById('autosave').dataset.state, TIER, document.body.classList.contains('nostore')]);

for (const bn of projects()) live(`same-origin iframe (${bn}): an edit inside the frame survives a reload of the host`, async () => withProject(pw, bn, async ({context}) => {
  const p = watch(await (await context({viewport: {width: 1200, height: 800}})).newPage());
  await p.goto(at('127.0.0.1', '/host.html?src=/deck.html')); let fr = await frameOf(p);
  await fr.evaluate(() => { try { localStorage.clear(); } catch {} }); await p.reload(); fr = await frameOf(p);
  assert.deepEqual(await state(fr), ['ok', 'local', false], 'localStorage works in a same-origin frame');
  await fr.evaluate(() => { snap(); slide().els[1].x = 222; save(); }); await p.waitForTimeout(150);
  await p.reload(); fr = await frameOf(p);
  assert.deepEqual(await fr.evaluate(() => [slide().els[1].x, log.length]), [222, 1], 'the edit came back inside the frame');
  assert.deepEqual(p.errs, []);
}));

for (const bn of projects()) live(`cross-site iframe (${bn}): localhost hosting 127.0.0.1 — a tier that persists, or the honest tab state; never an error`, async () => withProject(pw, bn, async ({context}) => {
  const p = watch(await (await context({viewport: {width: 1200, height: 800}})).newPage());
  await p.goto(at('localhost', '/host.html?src=' + encodeURIComponent(at('127.0.0.1', '/deck.html')))); let fr = await frameOf(p);
  assert.notEqual(await fr.evaluate(() => location.hostname), await p.evaluate(() => location.hostname), 'fixture: two sites');
  const s0 = await state(fr); assert.ok(['ok', 'tab'].includes(s0[0]), `settled: ${s0}`);
  await fr.evaluate(() => { snap(); slide().els[1].x = 333; save(); }); await p.waitForTimeout(300);
  await p.reload(); fr = await frameOf(p);
  const s1 = await state(fr), x = await fr.evaluate(() => slide().els[1].x);
  if (s1[1] === 'mem') assert.deepEqual([s1[0], s1[2]], ['tab', true], `the deck says so: ${s1}`);
  else assert.deepEqual([x, ['ok', 'local'].includes(s1[0])], [333, true], `the ${s1[1]} tier kept the edit (${s1})`);
  assert.deepEqual(p.errs, []);
}));

for (const bn of projects()) live(`srcdoc iframe (${bn}): the deck inlined in the host's own markup keeps its edits across a reload`, async () => withProject(pw, bn, async ({context}) => {
  const p = watch(await (await context({viewport: {width: 1200, height: 800}})).newPage());
  await p.goto(at('127.0.0.1', '/srcdoc.html')); let fr = await frameOf(p);
  await fr.evaluate(() => { try { localStorage.clear(); } catch {} }); await p.reload(); fr = await frameOf(p);
  const s0 = await state(fr); assert.notEqual(s0[1], 'mem', `srcdoc inherits the host's origin, so a tier persists: ${s0}`);
  await fr.evaluate(() => { snap(); slide().els[1].x = 444; save(); }); await p.waitForTimeout(300);
  await p.reload(); fr = await frameOf(p);
  assert.equal(await fr.evaluate(() => slide().els[1].x), 444, 'the edit came back');
  assert.deepEqual(p.errs, []);
}));

const said = t => t.evaluate(() => { const a = document.getElementById('autosave'), nb = document.getElementById('nosave'); return {route: route(), tip: a.dataset.tip, label: a.getAttribute('aria-label'), notice: nb.hidden ? null : nb.querySelector('span').textContent}; });
const move = t => t.evaluate(() => { snap(); slide().els[1].x = 555; save(); });
const quiet = async (t, tag) => { for (const [k, v] of Object.entries(await said(t))) assert.doesNotMatch(String(v), /serve\.mjs/, `${tag}: ${k} names no command`); assert.doesNotMatch(await t.getAttribute('#spell', 'data-tip'), /serve\.mjs/, `${tag}: the spellcheck tip`); };
const NOSAVE = 'This browser cannot save here. Edits survive reload in this tab only. ⌘S downloads a copy.';

for (const bn of projects()) live(`viewer frame (${bn}): a page that lends the deck its own storage keeps the edits, and the save button says so with no command to run (Tasks#506)`, async () => withProject(pw, bn, async ({context}) => {
  const p = watch(await (await context({viewport: {width: 1200, height: 800}})).newPage());
  await p.goto(at('127.0.0.1', '/viewer.html?src=' + encodeURIComponent('/files/d6991dff-a803-45eb-bde1-54cc804f3c59?lent'))); const fr = await frameOf(p);
  const rest = await said(fr); assert.deepEqual([rest.route, rest.notice], ['store', null]);
  assert.match(rest.tip, /^Kept by the page around this deck · \d\d:\d\d:\d\d$/); assert.equal(rest.label, rest.tip); await quiet(fr, 'at rest');
  await move(fr); await fr.waitForFunction(() => document.getElementById('autosave').dataset.state === 'local');
  const edited = await said(fr); assert.equal(edited.tip, 'Kept by the page around this deck · 1 not in the file'); assert.equal(edited.label, 'Kept by the page around this deck · 1 edit not in the file yet');
  assert.deepEqual(p.errs, []);
}));

for (const bn of projects()) live(`viewer frame (${bn}): a sandbox with no storage says the edits last in this tab, with no command to run (Tasks#506)`, async () => withProject(pw, bn, async ({context}) => {
  const p = watch(await (await context({viewport: {width: 1200, height: 800}})).newPage());
  await p.goto(at('127.0.0.1', '/viewer.html?src=' + encodeURIComponent('/files/d6991dff-a803-45eb-bde1-54cc804f3c59'))); const fr = await frameOf(p);
  assert.deepEqual(await said(fr), {route: 'tab', tip: NOSAVE, label: NOSAVE, notice: NOSAVE}); await quiet(fr, 'no storage');
  assert.deepEqual(p.errs, []);
}));

for (const bn of projects()) live(`save words (${bn}): only a reader who has the file is told how to host it: a framed deck, an address with no file name and a public site are not (Tasks#506)`, async () => withProject(pw, bn, async ({context}) => {
  const ctx = await context({viewport: {width: 1200, height: 800}}); await ctx.route('https://decks.example/**', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: deck}));
  const p = watch(await ctx.newPage());
  const open = async url => { await p.goto(url); await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy', null, {timeout: 4000}); return (await said(p)).tip; };
  assert.match(await open(at('127.0.0.1', '/deck.html')), /^Saved in this browser only · \d\d:\d\d:\d\d · ⌘S downloads a copy · host it: node bin\/serve\.mjs deck\.html$/, 'this machine, a file name');
  for (const url of [at('127.0.0.1', '/files/d6991dff'), 'https://decks.example/deck.html']) { assert.match(await open(url), /^Saved in this browser only · \d\d:\d\d:\d\d · ⌘S downloads a copy$/, url); await quiet(p, url); }
  await p.goto(at('127.0.0.1', '/host.html?src=/deck.html')); const fr = await frameOf(p);
  assert.match((await said(fr)).tip, /^Saved in this browser only · \d\d:\d\d:\d\d · ⌘S downloads a copy$/, 'a frame'); await quiet(fr, 'a frame');
  assert.deepEqual(p.errs, []);
}));

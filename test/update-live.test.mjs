import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {create} from '../bin/create.mjs';
import {engineVersion} from '../lib/update/engine.mjs';
import {blockOf} from '../lib/edits.mjs';
import {engineOf} from '../lib/bug.mjs';
import {projects, withProject} from './helpers/projects.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-update-live-'));
const OLD = engineVersion(), NEW = OLD.replace(/^(\d+)\.(\d+)\..*$/, (_, a, b) => `${a}.${+b + 1}.0`);
const model = () => ({w: 960, h: 540, title: 'update', slides: ['One', 'Two'].map(text => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text}]}))});

const newer = path.join(tmp, 'decklet-' + NEW);
for (const d of ['bin', 'lib', 'template.html']) fs.cpSync(path.join(root, d), path.join(newer, d), {recursive: true});
fs.writeFileSync(path.join(newer, 'package.json'), JSON.stringify({...JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), version: NEW}));

let n = 0;
async function host({from = newer, viewOnly = false, file = null, port = 0} = {}) {
  const dir = file ? path.dirname(file) : path.join(tmp, 'd' + ++n);
  if (!file) { file = path.join(dir, 'deck.html'); fs.mkdirSync(dir); fs.writeFileSync(file, create(model(), {viewOnly}).html); }
  const child = spawn(process.execPath, [path.join(from, 'bin', 'serve.mjs'), file, '--port', String(port)], {stdio: ['ignore', 'pipe', 'inherit']});
  const url = await new Promise(ok => { let out = ''; child.stdout.on('data', c => { out += c; if (out.includes('\n')) ok(out.trim()); }); });
  return {file, url, html: () => fs.readFileSync(file, 'utf8'), history: () => { const h = path.join(dir, '.decklet-history'); return fs.existsSync(h) ? fs.readdirSync(h).map(f => fs.readFileSync(path.join(h, f), 'utf8')) : []; }, stop: () => child.kill()};
}
const words = p => p.evaluate(() => document.querySelector('#update .update-btn')?.textContent ?? null);
const reads = (p, label, timeout = 8000) => p.waitForFunction(want => (document.querySelector('#update .update-btn')?.textContent ?? null) === want, label, {timeout});
const press = p => p.click('#update .update-btn');
const edit = (p, slide, text) => p.evaluate(([k, text]) => { snap(); deck.slides[k].els[0].text = text; save(); }, [slide, text]);
const texts = html => blockOf(html, 'DECK').slides.map(s => s.els[0].text);
const engine = p => p.evaluate(() => ENGINE);
const open = async (ctx, s) => { const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e))); await p.goto(s.url); return p; };

for (const project of projects()) live(`update (${project}): one press saves, installs and comes back on the same slide with the edits kept`, {timeout: 90000}, async () => {
  const s = await host();
  try { await withProject(pw, project, async ({context}) => {
    const p = await open(await context({viewport: {width: 1280, height: 800}}), s);
    await reads(p, 'Update'); assert.equal(await engine(p), OLD);
    const box = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), b = r('#update .update-btn'), save = r('#autosave'); const el = document.querySelector('#update .update-btn'); el.hidden = true; el.style.display = 'none'; const alone = r('#autosave').left; el.style.display = ''; el.hidden = false; return {h: b.height, before: b.right <= save.left, moved: save.left - alone, tip: el.dataset.tip}; });
    assert.deepEqual(box, {h: 26, before: true, moved: 0, tip: `Update to ${NEW}`}, 'it opens in the empty middle, so no control moves');
    await p.click('#next'); await edit(p, 1, 'Kept'); await press(p);
    await p.waitForFunction(v => typeof ENGINE !== 'undefined' && ENGINE === v, NEW, {timeout: 15000}); await reads(p, 'Updated');
    assert.equal(await p.evaluate(() => i), 1, 'the slide you were on');
    assert.deepEqual(await p.evaluate(() => deck.slides.map(x => x.els[0].text)), ['One', 'Kept']);
    assert.deepEqual([engineOf(s.html()), texts(s.html())], [NEW, ['One', 'Kept']]);
    assert.ok(s.history().some(h => engineOf(h) === OLD && texts(h)[1] === 'Kept'), 'the file it replaced is in the history, with the edit saved first');
    await reads(p, null); assert.deepEqual(p.errs, []);
  }, {timeout: 80000}); } finally { s.stop(); }
});

for (const project of projects(['chromium', 'webkit'])) {
  live(`update (${project}): two tabs, pressed one after the other and then both at once, keep every edit`, {timeout: 90000}, async () => {
    for (const together of [false, true]) {
      const s = await host();
      try { await withProject(pw, project, async ({context}) => {
        const ctx = await context(), a = await open(ctx, s), b = await open(ctx, s);
        await Promise.all([reads(a, 'Update'), reads(b, 'Update')]);
        await edit(a, 0, 'From A'); await b.waitForFunction(() => deck.slides[0].els[0].text === 'From A');
        const done = p => p.waitForFunction(v => typeof ENGINE !== 'undefined' && ENGINE === v, NEW, {timeout: 15000});
        if (together) await Promise.all([press(a), press(b)]);
        else { await press(a); await done(a); assert.equal(await words(b), 'Update', 'the other tab still runs the old one'); await edit(b, 1, 'From B'); await press(b); }
        await Promise.all([done(a), done(b)]);
        assert.deepEqual([engineOf(s.html()), texts(s.html())], [NEW, together ? ['From A', 'Two'] : ['From A', 'From B']]);
        assert.deepEqual([...a.errs, ...b.errs], []);
      }, {timeout: 40000}); } finally { s.stop(); }
    }
  });

  live(`update (${project}): a refused save stops it, and Retry finishes the job`, {timeout: 60000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), s); await reads(p, 'Update');
      await p.route('**/__decklet/file', r => r.fulfill({status: 500, body: '{}'}));
      await edit(p, 0, 'Waiting'); await press(p); await reads(p, 'Retry', 15000);
      assert.equal(await p.evaluate(() => document.querySelector('.update-note').textContent), '1 change isn’t saved. Nothing was updated.');
      assert.deepEqual([await engine(p), engineOf(s.html()), texts(s.html())[0]], [OLD, OLD, 'One']);
      await p.unroute('**/__decklet/file'); await press(p);
      await p.waitForFunction(v => typeof ENGINE !== 'undefined' && ENGINE === v, NEW, {timeout: 15000});
      assert.equal(texts(s.html())[0], 'Waiting');
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): a deck an agent holds, and a server that stops part way, leave the old deck running`, {timeout: 60000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), s); await reads(p, 'Update');
      await p.route('**/__decklet/update', r => r.fulfill({status: 423, contentType: 'application/json', body: JSON.stringify({ok: false, lease: {by: 'Claude'}})}));
      await press(p); await reads(p, 'Retry');
      assert.equal(await p.evaluate(() => document.querySelector('.update-note').textContent), 'Claude has this deck checked out. Nothing was updated.');
      await p.unroute('**/__decklet/update'); await p.route('**/__decklet/update', r => r.fulfill({status: 500, body: '{}'}));
      await press(p); await p.waitForFunction(() => document.querySelector('.update-note')?.textContent.startsWith('Didn’t'));
      assert.equal(await p.evaluate(() => document.querySelector('.update-note').textContent), `Didn’t update. Still on ${OLD}.`);
      assert.equal(engineOf(s.html()), OLD);
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): nothing appears while a row is being typed in or a deck is presenting`, {timeout: 60000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const ctx = await context(); let answer; const held = new Promise(r => { answer = r; }); let asked = 0;
      await ctx.route('**/__decklet', async r => { if (++asked > 1) await held; await r.continue(); });
      const p = await open(ctx, s); await p.waitForFunction(() => HOST && HOST.on);
      await p.dblclick('#canvas .el'); assert.equal(await p.evaluate(() => document.activeElement.isContentEditable), true);
      answer(); await p.waitForTimeout(1200); assert.equal(await words(p), null);
      await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement.blur()); await reads(p, 'Update');
      await p.evaluate(() => setPresent(true, true)); assert.equal(await p.evaluate(() => document.querySelector('#update .update-btn').getClientRects().length), 0);
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): typing that starts while it updates is kept, because the reload waits for it`, {timeout: 60000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), s); await reads(p, 'Update');
      let go; const held = new Promise(r => { go = r; }); await p.route('**/__decklet/update', async r => { await held; await r.continue(); });
      await press(p); await reads(p, 'Updating'); await p.dblclick('#canvas .el'); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Typed late');
      go(); await p.waitForTimeout(1500); assert.deepEqual([await engine(p), engineOf(s.html())], [OLD, NEW], 'the file is renewed and the page waits');
      await p.evaluate(() => document.activeElement.blur());
      await p.waitForFunction(v => typeof ENGINE !== 'undefined' && ENGINE === v, NEW, {timeout: 15000}); await reads(p, 'Updated');
      assert.equal(await p.evaluate(() => deck.slides[0].els[0].text), 'Typed late'); assert.equal(texts(s.html())[0], 'Typed late');
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): Check for updates in the shortcuts panel answers Up to date, then goes quiet`, {timeout: 60000}, async () => {
    const s = await host({from: root});
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), s); await p.waitForFunction(() => HOST && HOST.on); assert.equal(await words(p), null);
      await p.click('#help'); assert.equal(await p.textContent('#versionrow span'), 'decklet ' + OLD);
      await p.click('#ask-update'); await reads(p, 'Up to date'); await reads(p, null);
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): an agent's rewrite of the open deck reads Updating, then Updated, and the save button only reports saves`, {timeout: 60000}, async () => {
    const s = await host({from: root});
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), s); await p.waitForFunction(() => HOST && HOST.on && document.getElementById('autosave').dataset.state === 'ok');
      await p.evaluate(() => { window.said = []; new MutationObserver(() => { const t = document.querySelector('#update .update-btn')?.textContent, a = document.getElementById('autosave').dataset.state; if (t && said.at(-1) !== t) said.push(t); if (a === 'rebase') said.push('save button'); }).observe(document.getElementById('hud'), {subtree: true, childList: true, characterData: true, attributes: true}); });
      const next = model(); next.slides[0].els[0].text = 'Rewritten';
      fs.writeFileSync(s.file, create(next, {from: s.file}).html); await reads(p, 'Updated');
      assert.deepEqual(await p.evaluate(() => [window.said, deck.slides[0].els[0].text]), [['Updating', 'Updated'], 'Rewritten']);
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): a view-only deck and a deck on a phone never check and show nothing`, {timeout: 60000}, async () => {
    for (const [viewOnly, screen] of [[true, {viewport: {width: 1280, height: 800}}], [false, {viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true}]]) {
      const s = await host({viewOnly});
      try { await withProject(pw, project, async ({context}) => {
        const ctx = await context(screen), asked = []; ctx.on('request', r => { const u = new URL(r.url()).pathname; if (u === '/__decklet' || u === '/__decklet/update') asked.push(u); });
        const p = await open(ctx, s); await p.waitForFunction(() => HOST && HOST.on); await p.waitForTimeout(1200);
        assert.deepEqual([asked, await words(p)], [['/__decklet'], null], 'one probe, for saving');
        assert.equal(await p.evaluate(() => document.body.innerText.includes('Update')), false); assert.deepEqual(p.errs, []);
      }, {timeout: 50000}); } finally { s.stop(); }
    }
  });
}

live('update (chromium): a lost connection shows Offline while an update waits, and Update again when it returns', {timeout: 60000, skip: !projects(['chromium']).length}, async () => {
  const s = await host();
  try { await withProject(pw, 'chromium', async ({context}) => {
    const ctx = await context(), p = await open(ctx, s); await reads(p, 'Update');
    await p.evaluate(() => UPD.lost()); assert.equal(await words(p), 'Offline');
    assert.equal(await p.getAttribute('#update .update-btn', 'aria-disabled'), 'true');
    await p.evaluate(() => UPD.back()); await reads(p, 'Update');
  }, {timeout: 50000}); } finally { s.stop(); }
});

const now = p => p.evaluate(() => deck.slides.map(x => x.els[0].text));
const until = async (get, want) => { for (let n = 0; n < 60; n++) { if (JSON.stringify(get()) === JSON.stringify(want)) return; await new Promise(r => setTimeout(r, 100)); } assert.deepEqual(get(), want); };
const done = p => p.waitForFunction(v => typeof ENGINE !== 'undefined' && ENGINE === v, NEW, {timeout: 15000});

for (const project of projects(['chromium', 'webkit'])) {
  live(`update (${project}): two browsers on one deck see each other's saves, and a press or a reload keeps both`, {timeout: 90000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const one = await context(), a = await open(one, s), b = await open(await context(), s);
      await Promise.all([reads(a, 'Update'), reads(b, 'Update')]);
      await edit(b, 1, 'From B'); await until(() => texts(s.html()), ['One', 'From B']);
      await a.waitForFunction(() => deck.slides[1].els[0].text === 'From B', null, {timeout: 5000});
      await press(a); await done(a); await a.waitForTimeout(600);
      assert.deepEqual([texts(s.html()), await now(a)], [['One', 'From B'], ['One', 'From B']], 'a press in the browser that changed nothing');
      await edit(a, 0, 'From A'); await b.waitForFunction(() => deck.slides[0].els[0].text === 'From A', null, {timeout: 5000});
      await until(() => texts(s.html()), ['From A', 'From B']); await a.close();
      await edit(b, 1, 'While A was closed'); await until(() => texts(s.html()), ['From A', 'While A was closed']);
      const again = await open(one, s); await again.waitForFunction(() => HOST && HOST.on); await again.waitForTimeout(1200);
      assert.deepEqual([texts(s.html()), await now(again)], [['From A', 'While A was closed'], ['From A', 'While A was closed']], 'a page that was closed takes the file');
    }, {timeout: 80000}); } finally { s.stop(); }
  });

  live(`update (${project}): an edit one browser has not saved yet survives a save from another`, {timeout: 60000}, async () => {
    const s = await host();
    try { await withProject(pw, project, async ({context}) => {
      const a = await open(await context(), s), b = await open(await context(), s); await Promise.all([reads(a, 'Update'), reads(b, 'Update')]);
      let go; const held = new Promise(r => { go = r; }); await a.route('**/__decklet/file', async r => { await held; await r.abort(); });
      await edit(a, 0, 'Waiting in A'); await edit(b, 1, 'Saved by B');
      await a.waitForFunction(() => deck.slides[1].els[0].text === 'Saved by B', null, {timeout: 8000});
      assert.deepEqual(await now(a), ['Waiting in A', 'Saved by B']);
      go(); await a.waitForTimeout(500); await a.unroute('**/__decklet/file'); await a.evaluate(() => writeBack());
      await until(() => texts(s.html()), ['Waiting in A', 'Saved by B']);
    }, {timeout: 50000}); } finally { s.stop(); }
  });

  live(`update (${project}): a server that comes back newer on the same port finds its page again, with the edits made meanwhile`, {timeout: 90000}, async () => {
    const first = await host({from: root}), port = +new URL(first.url).port; let s = first;
    try { await withProject(pw, project, async ({context}) => {
      const p = await open(await context(), first); await p.waitForFunction(() => HOST && HOST.on); assert.equal(await words(p), null);
      first.stop(); await p.waitForTimeout(400); await edit(p, 0, 'While it was away'); await p.waitForTimeout(1200);
      s = await host({file: first.file, port});
      await until(() => texts(s.html()), ['While it was away', 'Two']);
      await p.click('#help'); await p.click('#ask-update'); await reads(p, 'Update'); await press(p); await done(p); await reads(p, 'Updated');
      assert.deepEqual([engineOf(s.html()), texts(s.html())], [NEW, ['While it was away', 'Two']]);
    }, {timeout: 80000}); } finally { first.stop(); s.stop(); }
  });
}

live('update (chromium): in a narrow window the toolbar keeps one row, the reason moves to the tooltip, and each failure is announced', {timeout: 60000, skip: !projects(['chromium']).length}, async () => {
  const s = await host();
  try { await withProject(pw, 'chromium', async ({context}) => {
    const p = await open(await context({viewport: {width: 1000, height: 700}}), s); await reads(p, 'Update');
    const tall = () => p.evaluate(() => Math.round(document.getElementById('hud').getBoundingClientRect().height));
    const bare = await p.evaluate(() => { const u = document.getElementById('update'); u.style.display = 'none'; const h = Math.round(document.getElementById('hud').getBoundingClientRect().height); u.style.display = ''; return h; });
    await p.setViewportSize({width: 780, height: 700}); assert.equal(await tall(), bare, 'Update at 780 px');
    await p.setViewportSize({width: 1000, height: 700});
    await p.evaluate(() => { window.said = []; const n = document.querySelector('.update-say'); new MutationObserver(() => said.push(n.textContent)).observe(n, {childList: true, characterData: true, subtree: true}); });
    await p.route('**/__decklet/update', r => r.fulfill({status: 423, contentType: 'application/json', body: JSON.stringify({ok: false, lease: {by: 'Claude'}})}));
    const why = 'Claude has this deck checked out. Nothing was updated.';
    for (let n = 0; n < 2; n++) { await press(p); await p.waitForFunction(k => said.filter(Boolean).length === k, n + 1, {timeout: 5000}); }
    assert.deepEqual(await p.evaluate(() => said.filter(Boolean)), [why, why]); assert.equal(await tall(), bare, 'Retry at 1000 px');
    assert.ok((await p.evaluate(() => { const b = document.querySelector('#update .update-btn'); return b.title || b.dataset.tip; })).startsWith(why));
  }, {timeout: 50000}); } finally { s.stop(); }
});

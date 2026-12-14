import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {projects, withProject} from './helpers/projects.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-undo-budget-'));
const PIXEL = 'data:image/png;base64,' + 'A'.repeat(450000);
const heavy = () => ({w: 960, h: 540, title: 'heavy', assets: {pic: PIXEL}, slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Start'}, {img: '#pic', x: 600, y: 200, w: 200, h: 120}]},
]});

test('the undo history kept in storage is the newest steps that fit a 2 MB budget; the in-memory stack keeps all 50', () => {
  assert.match(tpl, /const HBUDGET=2e6,hkept=\(\)=>/);
  assert.match(tpl, /const hsave=\(\)=>\{store\.set\(HKEY,JSON\.stringify\(hkept\(\)\)\);hudEd\(\)\};/);
  assert.match(tpl, /history\.push\(JSON\.stringify\(deck\)\);if\(history\.length>50\)history\.shift\(\)/);
});

for (const name of projects(['chromium'])) {
  live(`${name}: a 450 KB deck edited fifteen times keeps its storage under 5 MB, so the model and log still save and a reload keeps the last edit and one undo`, () => withProject(pw, name, async ({context}) => {
    const f = path.join(tmp, `${name}.html`);
    fs.writeFileSync(f, create(heavy()).html);
    const c = await context(), p = await c.newPage();
    try {
      await p.goto(pathToFileURL(f).href);
      await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy', null, {timeout: 4000});
      const tier = await p.evaluate(() => TIER);
      if (tier !== 'local') return;
      const sizes = await p.evaluate(() => {
        for (let k = 0; k < 15; k++) { snap(); deck.slides[0].els[0].text = 'Edit ' + k; save(); }
        const mine = Object.keys(localStorage).filter(k => k.startsWith(NS + ':'));
        return {memory: history.length, hist: localStorage.getItem(HKEY).length, total: mine.reduce((n, k) => n + k.length + localStorage.getItem(k).length, 0), kept: JSON.parse(localStorage.getItem(HKEY)).length};
      });
      assert.equal(sizes.memory, 15, 'every step stays undoable in this tab');
      assert.ok(sizes.hist <= 2e6, `stored history is ${sizes.hist} chars`);
      assert.ok(sizes.kept >= 1, 'at least the newest step survives a reload');
      assert.ok(sizes.total < 5e6, `the deck holds ${sizes.total} chars of storage`);
      await p.reload();
      await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy', null, {timeout: 4000});
      assert.equal(await p.evaluate(() => deck.slides[0].els[0].text), 'Edit 14', 'the last edit survives the reload');
      assert.equal(await p.evaluate(() => { undo(); return deck.slides[0].els[0].text; }), 'Edit 13', 'undo after the reload steps back once');
    } finally { await c.close(); }
  }));
}

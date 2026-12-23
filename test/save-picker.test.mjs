import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {blockOf} from '../lib/edits.mjs';
import {projects, withProject} from './helpers/projects.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-save-picker-'));
const model = () => ({w: 960, h: 540, title: 'Gym plan', slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'One'}, {x: 60, y: 200, w: 400, role: 'Body', text: 'body one'}]},
]});
const settled = p => p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy', null, {timeout: 4000});

const pickers = existing => {
  window.__picks = []; window.__writes = []; let mod = 1;
  const h = {kind: 'file', name: 'gym.html', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => ({lastModified: mod, text: async () => window.__writes.at(-1) ?? (existing ? document.documentElement.outerHTML : '')}),
    createWritable: async () => ({write: async s => { window.__writes.push(s); }, close: async () => { mod++; }})};
  window.showOpenFilePicker = async o => { window.__picks.push(['open', o]); return [h]; };
  window.showSaveFilePicker = async o => { window.__picks.push(['save', o]); return h; };
  window.showDirectoryPicker = async o => { window.__picks.push(['directory', o]); return h; };
};

test('the first save asks where to save the deck under its own name and never opens an Open dialog', () => {
  assert.match(tpl, /const FSA=!!window\.showSaveFilePicker&&location\.protocol==='file:';/);
  assert.doesNotMatch(tpl, /showOpenFilePicker\(/);
  assert.doesNotMatch(tpl, /showDirectoryPicker\(/);
});

test('the Save dialog opens in the deck\'s own folder when that folder is Downloads, Desktop or Documents', () => {
  assert.match(tpl, /const homeFolder=p=>/);
  assert.match(tpl, /h=await showSaveFilePicker\(saveOpts\(\)\)/);
});

for (const name of projects(['chromium'])) {
  for (const existing of [true, false]) live(`${name}: on file:// the save button opens a Save dialog named for the deck and writes the edit (${existing ? 'over the deck' : 'to a new file'})`, () => withProject(pw, name, async ({context}) => {
    const f = path.join(tmp, `gym-${existing}.html`); fs.writeFileSync(f, create(model()).html);
    const c = await context(); await c.addInitScript(pickers, existing);
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(pathToFileURL(f).href); await p.evaluate(() => localStorage.clear()); await p.reload(); await settled(p);
    await p.evaluate(() => { snap(); slide().els[1].text = 'saved edit'; save(); });
    await p.click('#autosave'); await p.waitForFunction(() => window.__writes.length > 0, null, {timeout: 4000});
    const picks = await p.evaluate(() => window.__picks);
    assert.deepEqual(picks.map(x => x[0]), ['save'], 'one Save dialog, no Open or folder dialog');
    assert.equal(picks[0][1].suggestedName, `gym-${existing}.html`, 'the dialog is filled in with the deck file name');
    assert.equal(blockOf(await p.evaluate(() => window.__writes.at(-1)), 'DECK').slides[0].els[1].text, 'saved edit', 'the written file carries the edit');
    assert.equal(await p.evaluate(() => [document.getElementById('autosave').dataset.state, unsynced].join()), 'ok,0');
    await p.click('#autosave'); await p.waitForTimeout(300);
    assert.equal((await p.evaluate(() => window.__picks)).length, 1, 'the second save writes without asking again');
    assert.deepEqual(errs, []);
  }));

  live(`${name}: the Save dialog starts in Downloads, Desktop or Documents when the deck sits directly in it, and keeps the file name either way`, () => withProject(pw, name, async ({context}) => {
    const f = path.join(tmp, 'gym-folder.html'); fs.writeFileSync(f, create(model()).html);
    const c = await context(); const p = await c.newPage(); await p.goto(pathToFileURL(f).href);
    const r = await p.evaluate(() => ['/Users/kyle/Downloads/gym.html', '/Users/kyle/Desktop/gym%20plan.html', '/Users/kyle/Documents/gym.html', '/home/kyle/Downloads/gym.html', '/C:/Users/kyle/Downloads/gym.html',
      '/Users/kyle/Documents/decks/gym.html', '/tmp/Downloads/gym.html', '/Users/kyle/gym.html'].map(x => { const o = saveOpts(x); return [o.startIn || null, o.id || null, o.suggestedName]; }));
    assert.deepEqual(r, [['downloads', null, 'gym-folder.html'], ['desktop', null, 'gym-folder.html'], ['documents', null, 'gym-folder.html'], ['downloads', null, 'gym-folder.html'], ['downloads', null, 'gym-folder.html'],
      [null, 'decklet', 'gym-folder.html'], [null, 'decklet', 'gym-folder.html'], [null, 'decklet', 'gym-folder.html']]);
  }));

  live(`${name}: a deck served over http with no decklet host downloads a copy on save and opens no file dialog`, () => withProject(pw, name, async ({context}) => {
    const html = create(model()).html;
    const s = http.createServer((q, r) => { r.writeHead(200, {'content-type': 'text/html'}); r.end(html); });
    await new Promise(ok => s.listen(0, '127.0.0.1', ok));
    try {
      const c = await context({acceptDownloads: true}); await c.addInitScript(pickers, true);
      const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
      await p.goto(`http://127.0.0.1:${s.address().port}/gym.html`); await settled(p);
      await p.evaluate(() => { snap(); slide().els[1].text = 'web edit'; save(); });
      const dl = p.waitForEvent('download', {timeout: 4000});
      await p.click('#autosave');
      const d = await dl;
      assert.match(d.suggestedFilename(), /^Gym plan \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.html$/, 'the copy says when it was made');
      assert.equal(blockOf(fs.readFileSync(await d.path(), 'utf8'), 'DECK').slides[0].els[1].text, 'web edit', 'the copy carries the edit');
      assert.deepEqual(await p.evaluate(() => window.__picks), [], 'no file dialog on a web page');
      assert.deepEqual(errs, []);
    } finally { s.close(); }
  }));
}

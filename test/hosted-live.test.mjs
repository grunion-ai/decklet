import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {create} from '../bin/create.mjs';
import {blockOf} from '../lib/edits.mjs';
import {serve} from '../bin/serve.mjs';
import {projects, withProject} from './helpers/projects.mjs';

let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-hosted-live-'));
const EDIT = 'edit-' + 'e'.repeat(40), VIEW = 'view-' + 'v'.repeat(40);
const model = (...more) => ({w: 960, h: 540, title: 'hosted', slides: ['One', 'Two', ...more].map(text => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text}]}))});
const disk = f => blockOf(fs.readFileSync(f, 'utf8'), 'DECK');
const firsts = d => d.slides.map(s => s.els[0].text);
async function diskHas(f, pred, ms = 3000) {
  const t0 = Date.now(); for (;;) { try { if (pred(firsts(disk(f)))) return; } catch {} if (Date.now() - t0 > ms) assert.fail('file never took the edit: ' + JSON.stringify(firsts(disk(f)))); await new Promise(r => setTimeout(r, 50)); }
}
const hostOn = p => p.waitForFunction(() => typeof HOST !== 'undefined' && HOST && HOST.on, null, {timeout: 4000});
const editRow = (p, n, text) => p.evaluate(([n, text]) => { snap(); deck.slides[n].els[0].text = text; save(); }, [n, text]);
const texts = p => p.evaluate(() => deck.slides.map(s => s.els[0].text));
const shows = (p, want) => p.waitForFunction(w => JSON.stringify(deck.slides.map(s => s.els[0].text)) === w && [...document.querySelectorAll('#canvas .el')].some(e => e.textContent.includes(JSON.parse(w)[i])), JSON.stringify(want), {timeout: 4000});

for (const engine of projects()) live(`${engine}: the edit link saves into the hosted file, the view link follows it and cannot change it, and an agent's version reaches both`, async () => {
  const dir = path.join(tmp, engine); fs.mkdirSync(dir); const f = path.join(dir, 'deck.html'); fs.writeFileSync(f, create(model()).html);
  const s = await serve(f, {edit: EDIT, view: VIEW, spell: false}), origin = `http://127.0.0.1:${s.port}`;
  try { await withProject(pw, engine, async ({context}) => { const ctx = await context();
    const ed = await ctx.newPage(); await ed.goto(`${origin}/e/${EDIT}`); await hostOn(ed);
    assert.equal(await ed.evaluate(() => route()), 'host');
    assert.equal(await ed.evaluate(() => document.body.classList.contains('view')), false, 'the edit link opens the editor');
    await editRow(ed, 0, 'Edit one'); await diskHas(f, t => t[0] === 'Edit one');

    const vw = await ctx.newPage(), writes = [];
    vw.on('request', r => { if (r.method() !== 'GET') writes.push(r.method() + ' ' + new URL(r.url()).pathname); });
    await vw.goto(`${origin}/v/${VIEW}`); await hostOn(vw);
    assert.deepEqual(await texts(vw), ['Edit one', 'Two'], 'the view link opens on the latest file');
    assert.deepEqual(await vw.evaluate(() => [document.body.classList.contains('view'), document.body.classList.contains('present')]), [true, true]);
    assert.equal(await vw.evaluate(() => !!document.querySelector('meta[name="decklet-host"],meta[name="decklet-view"]')), false);
    for (const id of ['hud', 'tb', 'addbtn', 'dup', 'undobtn', 'delbtn', 'autosave', 'grid-btn', 'snap', 'spell', 'bug'])
      assert.equal(await vw.evaluate(id => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; }, id), false, id + ' is not on the view page');

    const row = vw.locator('#canvas [data-n="0"]');
    await row.dblclick({force: true});
    assert.equal(await vw.evaluate(() => !!document.querySelector('[contenteditable="true"]')), false, 'a double-click opens no row for typing');
    await vw.keyboard.type('typed by a viewer');
    await vw.keyboard.press('Escape'); await vw.keyboard.press('c');
    await vw.mouse.move(400, 715); await vw.mouse.move(402, 716);
    assert.equal(await vw.evaluate(() => !!document.querySelector('[contenteditable="true"]')), false, 'no row turns editable');
    assert.equal(await vw.evaluate(() => document.getElementById('canvas').textContent.includes('viewer')), false, 'nothing a viewer types reaches the slide');
    assert.equal(await vw.evaluate(() => document.getElementById('sheet').hidden), true, 'the contact sheet stays shut');
    assert.equal(await vw.evaluate(() => document.body.classList.contains('present')), true, 'Esc does not leave the view');
    for (const id of ['addbtn', 'dup', 'undobtn', 'delbtn', 'autosave', 'grid-btn', 'snap', 'spell', 'bug'])
      assert.equal(await vw.evaluate(id => document.getElementById(id).getClientRects().length > 0, id), false, id + ' stays hidden when the bar peeks');
    await vw.evaluate(() => { deck.slides[0].els[0].text = 'Forced through the console'; save(); });
    assert.deepEqual(await texts(vw), ['Edit one', 'Two'], 'a change forced into the model is undone');
    const direct = await vw.evaluate(async () => (await fetch('/__decklet/file', {method: 'PUT', headers: {'content-type': 'application/json', 'X-Decklet-Token': HOST.t, 'If-Match': HOST.rev}, body: JSON.stringify({model: {...deck, title: 'taken over'}, log: []})})).status);
    assert.equal(direct, 403, 'the server refuses a write that carries the view token');
    await new Promise(r => setTimeout(r, 1200));
    assert.deepEqual(writes, ['PUT /__decklet/file'], 'the only write the view page ever sent is the one this test forced');
    assert.deepEqual(firsts(disk(f)), ['Edit one', 'Two']); assert.notEqual(disk(f).title, 'taken over');

    await editRow(ed, 1, 'Edit two'); await diskHas(f, t => t[1] === 'Edit two');
    await shows(vw, ['Edit one', 'Edit two']);

    const got = await fetch(`${origin}/__decklet/file`, {headers: {'x-decklet-token': EDIT}}), copy = path.join(dir, 'agent-copy.html');
    fs.writeFileSync(copy, await got.text());
    assert.deepEqual(firsts(blockOf(fs.readFileSync(copy, 'utf8'), 'DECK')), ['Edit one', 'Edit two'], 'the agent reads the edits the person made');
    const next = create(model('Three, by the agent'), {from: copy}).html;
    const sent = await fetch(`${origin}/__decklet/file`, {method: 'PUT', headers: {'x-decklet-token': EDIT, 'content-type': 'text/html', 'if-match': got.headers.get('etag')}, body: next});
    assert.equal(sent.status, 200);
    const all = ['Edit one', 'Edit two', 'Three, by the agent'];
    await ed.waitForFunction(w => JSON.stringify(deck.slides.map(s => s.els[0].text)) === w, JSON.stringify(all), {timeout: 4000});
    await vw.waitForFunction(w => JSON.stringify(deck.slides.map(s => s.els[0].text)) === w, JSON.stringify(all), {timeout: 4000});
    assert.deepEqual(firsts(disk(f)), all);

    await editRow(ed, 2, 'Three, edited after the agent'); await diskHas(f, t => t[2] === 'Three, edited after the agent');
    assert.equal(disk(f).rev, blockOf(next, 'DECK').rev, 'the person keeps editing on the agent\'s version');
    await vw.reload(); await hostOn(vw);
    assert.deepEqual(await texts(vw), ['Edit one', 'Edit two', 'Three, edited after the agent']);
    assert.equal(await vw.evaluate(() => document.body.classList.contains('present')), true);
  }, {timeout: 90000}); } finally { await s.close(); }
});

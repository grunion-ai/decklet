import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import * as pw from 'playwright';
const rounds = +process.argv[2] || 30, engine = process.argv[3] || 'webkit';
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ramp-')), 'deck.html');
fs.writeFileSync(f, create({w: 960, h: 540, title: 'scroll', slides: Array.from({length: 40}, (_, n) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Slide ' + (n + 1)}]}))}).html);
let bad = 0; const ends = [];
for (let k = 0; k < rounds; k++) {
  const b = await pw[engine].launch(), p = await (await b.newContext({viewport: {width: 1280, height: 800}})).newPage();
  try {
    await p.goto(pathToFileURL(f).href); await p.evaluate(() => localStorage.clear()); await p.reload();
    await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy');
    await p.evaluate(() => sheetOpen()); await p.waitForTimeout(80);
    await p.evaluate(() => {
      const d = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'); window.LOG = [];
      window.say = (k, v) => LOG.push([Math.round(performance.now() * 10) / 10, k, v]);
      Object.defineProperty(sheet, 'scrollTop', {configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); say('set', [v, d.get.call(this)]); }});
      sheet.addEventListener('scroll', () => say('scroll', d.get.call(sheet)));
      addEventListener('keydown', e => say('key', [e.key, d.get.call(sheet), !!(pd && pd.on), asId]), true);
      addEventListener('keydown', e => say('key done', [d.get.call(sheet), !!(pd && pd.on), asId]));
      for (const t of ['pointermove', 'pointerup', 'pointercancel', 'pointerdown', 'wheel']) addEventListener(t, e => say(t, [Math.round(e.clientX), Math.round(e.clientY)]), true);
      let last = null; const f = () => { const t = d.get.call(sheet); if (t !== last) { say('frame', t); last = t; } requestAnimationFrame(f); }; f();
    });
    const span = () => p.evaluate(() => new Promise(res => { const s0 = sheet.scrollTop; let n = 0; const f = () => ++n < 12 ? requestAnimationFrame(f) : res(sheet.scrollTop - s0); requestAnimationFrame(f); }));
    const step = () => p.evaluate(() => new Promise(res => { const d = []; let last = sheet.scrollTop; const f = () => { const t = sheet.scrollTop; d.push(Math.abs(t - last)); last = t; if (d.length < 11) requestAnimationFrame(f); else { d.shift(); d.sort((a, b) => a - b); res(d[5]); } }; requestAnimationFrame(f); }));
    const c = await p.evaluate(() => { const r = grid.children[0].getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
    await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 10, c.y + 10, {steps: 2});
    const bot = await p.evaluate(() => Math.min(sheet.getBoundingClientRect().bottom, document.getElementById('hud').getBoundingClientRect().top));
    await p.mouse.move(c.x, bot - 64 + 6, {steps: 4}); await p.waitForTimeout(60); const shallow = await span();
    await p.mouse.move(c.x, bot + 20, {steps: 2}); await p.waitForTimeout(60); const deep = await span(); const s = await step();
    await p.mouse.move(c.x, 400, {steps: 3}); await p.waitForTimeout(60);
    const h0 = await p.evaluate(() => sheet.scrollTop); await p.waitForTimeout(200); const h1 = await p.evaluate(() => sheet.scrollTop);
    await p.mouse.move(c.x, bot - 2, {steps: 2});
    await p.evaluate(() => new Promise(res => { const s0 = sheet.scrollTop, t0 = Date.now(), f = () => { const d = sheet.scrollTop - s0; d > 0 || Date.now() - t0 > 5000 ? res(d) : setTimeout(f, 20); }; f(); }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(40);
    const a = await p.evaluate(() => { say('read a', sheet.scrollTop); return sheet.scrollTop; }); await p.waitForTimeout(200);
    const z = await p.evaluate(() => { say('read z', sheet.scrollTop); return sheet.scrollTop; });
    const max = await p.evaluate(() => sheet.scrollHeight - sheet.clientHeight), log = await p.evaluate(() => LOG.slice());
    ends.push(max - z);
    if (z !== a || h0 !== h1) { bad++; console.log(`round ${k}: ${a} -> ${z}, held ${h0} -> ${h1}, max ${max}, shallow ${shallow}, deep ${deep}, step ${s}`); const at = log.findIndex(x => x[1] === 'key'); for (const x of log.slice(Math.max(0, at - 20))) console.log('  ', JSON.stringify(x)); }
  } finally { await b.close(); }
}
console.log(`${engine}: ${bad} of ${rounds} rounds moved after Escape; nearest to the end ${Math.min(...ends)}px, farthest ${Math.max(...ends)}px`);

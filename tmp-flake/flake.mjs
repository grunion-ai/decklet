import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import * as pw from 'playwright';
const rounds = +process.argv[2] || 60, engine = process.argv[3] || 'webkit';
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flake-')), 'deck.html');
fs.writeFileSync(f, create({w: 960, h: 540, title: 'scroll', slides: Array.from({length: 40}, (_, n) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Slide ' + (n + 1)}]}))}).html);
const b = await pw[engine].launch(), p = await (await b.newContext({viewport: {width: 1280, height: 800}})).newPage();
await p.goto(pathToFileURL(f).href); await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy');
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
let bad = 0;
for (let k = 0; k < rounds; k++) {
  await p.evaluate(() => { sheet.scrollTop = 0; LOG.length = 0; }); await p.waitForTimeout(30);
  const c = await p.evaluate(() => { const r = grid.children[0].getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
  const bot = await p.evaluate(() => Math.min(sheet.getBoundingClientRect().bottom, document.getElementById('hud').getBoundingClientRect().top));
  await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + 10, c.y + 10, {steps: 2});
  await p.mouse.move(c.x, bot - 2, {steps: 2});
  await p.evaluate(() => new Promise(res => { const s0 = sheet.scrollTop, t0 = Date.now(), f = () => { const d = sheet.scrollTop - s0; d > 0 || Date.now() - t0 > 5000 ? res(d) : setTimeout(f, 20); }; f(); }));
  await p.keyboard.press('Escape'); await p.waitForTimeout(40);
  const a = await p.evaluate(() => { say('read a', sheet.scrollTop); return sheet.scrollTop; }); await p.waitForTimeout(200);
  const z = await p.evaluate(() => { say('read z', sheet.scrollTop); return sheet.scrollTop; });
  const log = await p.evaluate(() => LOG.slice());
  if (z !== a) { bad++; console.log(`round ${k}: ${a} -> ${z}`); const at = log.findIndex(x => x[1] === 'key'); for (const x of log.slice(Math.max(0, at - 14))) console.log('  ', JSON.stringify(x)); }
  await p.mouse.up(); await p.waitForTimeout(20);
}
console.log(`${engine}: ${bad} of ${rounds} rounds moved after Escape`);
await b.close();

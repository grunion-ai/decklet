import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {create} from '../../bin/create.mjs';
import {projects} from './projects.mjs';

export let pw = null; try { pw = await import('playwright'); } catch {}
export const live = pw ? test : test.skip;
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-viewer-'));
export const tpl = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template.html'), 'utf8');
export const NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const model = (n = 5) => ({w: 960, h: 540, title: 'viewer', slides: NAMES.slice(0, n).map((t, k) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: t}, ...(k ? [] : [{x: 380, y: 300, w: 200, h: 80, bg: 'var(--accent)', radius: 8, href: '#3'}])]}))});
export const TOUCH = [['chromium', 'Pixel 7'], ['chromium', 'Pixel 7 landscape'], ['chromium', 'Galaxy Tab S4'], ['chromium', 'Galaxy Tab S4 landscape'], ['webkit', 'iPhone 14'], ['webkit', 'iPhone 14 landscape'], ['webkit', 'iPad Mini'], ['webkit', 'iPad Mini landscape']].filter(([e]) => projects([e]).length);
export const PHONES = TOUCH.filter(([, d]) => d === 'Pixel 7' || d === 'iPhone 14');

export const open = async (eng, ctxOpts, m = model(), name = 'viewer.html') => {
  const b = await pw[eng].launch(); const ctx = await b.newContext({acceptDownloads: true, ...ctxOpts}); const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(String(e))); p.on('console', x => { if (x.type() === 'error') p.errs.push('console: ' + x.text()); });
  const f = path.join(tmp, eng + '-' + name); fs.writeFileSync(f, create(m).html);
  await p.goto(pathToFileURL(f).href); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(250);
  return {b, ctx, p};
};
export const onDevice = (eng, dev, m, name) => open(eng, pw.devices[dev], m, name);
export const at = p => p.evaluate(() => [i, Math.round(vstrip.scrollLeft / vstrip.clientWidth)]);
export const rest = async (p, want) => { await p.waitForFunction(w => i === w && Math.abs(vstrip.scrollLeft - w * vstrip.clientWidth) < 2, want, {timeout: 5000}).catch(() => {}); await p.waitForTimeout(160); return at(p); };
export const box = (p, s) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom}; }, s);
export const tapOn = async (p, s) => { const r = await box(p, s); await p.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); await p.waitForTimeout(120); };
export const tapStrip = async (p, fx, fy = .25) => { const r = await box(p, '#vstrip'); await p.touchscreen.tap(r.x + r.w * fx, r.y + r.h * fy); };
export const shown = (p, ids) => p.evaluate(ids => ids.filter(id => { const e = document.getElementById(id); return e && e.getClientRects().length > 0; }), ids);
export const HUD = ['hud', 'prev', 'next', 'autosave', 'addbtn', 'dup', 'undobtn', 'delbtn', 'snap', 'spell', 'pdf', 'grid-btn', 'fs', 'help', 'bug', 'tb'];

#!/usr/bin/env node
// decklet pdf — a built deck.html → one VECTOR PDF, one page per slide at the slide's own size (Playwright, Chromium).
//   node bin/pdf.mjs deck.html [out.pdf]
// Why not screenshots: a rasterised page blurs on every rescale (a LinkedIn document post, a viewer's zoom), carries no text
// and no links, and once shipped the editor's HUD inside the frame. This drives the deck's OWN print pipeline — `beforeprint`
// builds #print (one .pg per slide, its own bg, HUD/wrap/toolbar hidden by the deck's @media print) — through Chromium's print
// engine with a pixel @page, which Chromium honours (Safari does not; that is why the paper path stays Letter). Text stays
// text, every href is a /Link annotation, fonts embed. 1 model px = 0.75 pt.
// Gate (exit 1): pages == slides · MediaBox ratio == W/H · #hud computed display is none under print media · links == href rows.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {isMain} from '../lib/is-main.mjs';

// what the bytes say: Chromium's Skia backend writes page dictionaries in the clear, so no PDF parser is needed
export function inspect(buf) {
  const s = buf.toString('latin1');
  const pages = (s.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  const m = s.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  const box = m ? [+m[3] - +m[1], +m[4] - +m[2]] : null;
  const links = (s.match(/\/Subtype\s*\/Link\b/g) || []).length;
  return {pages, box, links, scale: scale(buf)};
}

export function scale(buf) {
  const s = buf.toString('latin1');
  for (const m of s.matchAll(/\/Length (\d+)[^>]*>>\s*stream\r?\n/g)) {
    const at = m.index + m[0].length;
    let t; try { t = zlib.inflateSync(buf.subarray(at, at + +m[1])).toString('latin1'); } catch { continue; }
    const c = t.match(/^([\d.]+) 0 0 -\1 0 [\d.]+ cm\s+q\s+(?:[^\n]*\n)*?([\d.]+) 0 0 \2 0 0 cm/);
    if (c) return Math.round(c[1] * c[2] * 1e4) / 1e4;
  }
  return null;
}

export async function toPdf(file, out = file.replace(/\.html?$/, '') + '.pdf') {
  const {chromium} = await import('playwright');
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    const errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.goto(pathToFileURL(path.resolve(file)).href);
    await p.evaluate(() => document.fonts.ready);
    const {W, H, slides, hrefs} = await p.evaluate(() => ({W, H, slides: deck.slides.length,
      hrefs: deck.slides.reduce((n, s) => n + s.els.filter(e => e.href && !/^\s*#/.test(e.href) && !e.hide).length, 0) + deck.slides.reduce((n, s) => n + s.els.filter(e => e.html).reduce((k, e) => k + (e.html.match(/<a\s[^>]*href=["'](?!#)/g) || []).length, 0), 0)})); // outward links only: an in-deck '#' target is no /URI annotation
    await p.addStyleTag({content: `@page{size:${W}px ${H}px;margin:0}#print .pg{zoom:1!important}`});
    await p.emulateMedia({media: 'print'});
    await p.evaluate(() => dispatchEvent(new Event('beforeprint')));
    const hud = await p.evaluate(() => getComputedStyle(document.getElementById('hud')).display);
    const built = await p.evaluate(() => document.querySelectorAll('#print .pg').length);
    const running = await p.evaluate(() => { const pr = document.getElementById('print'); return document.getAnimations().filter(a => pr.contains(a.effect && a.effect.target) && a.playState === 'running').length; });
    if (hud !== 'none') throw new Error(`gate: HUD is visible under print media (display ${hud})`);
    if (built !== slides) throw new Error(`gate: print built ${built} pages for ${slides} slides`);
    if (running) throw new Error(`gate: ${running} animations still running on the print pages, so a slide would print part way through its build`);
    if (errors.length) throw new Error(`gate: page errors\n${errors.join('\n')}`);
    await p.pdf({path: out, width: `${W}px`, height: `${H}px`, printBackground: true, preferCSSPageSize: true});
    const r = {...inspect(fs.readFileSync(out)), hud, running, out, W, H};
    if (r.pages !== slides) throw new Error(`gate: PDF has ${r.pages} pages for ${slides} slides`);
    if (!r.box || Math.abs(r.box[0] / r.box[1] - W / H) > 0.005) throw new Error(`gate: page box ${r.box} is not ${W}×${H}`);
    if (Math.abs(r.scale - 0.75) > 0.005) throw new Error(`gate: slides printed at ${r.scale} pt per px, not 0.75, so each page shows a shrunken slide`);
    if (r.links < hrefs) throw new Error(`gate: ${r.links} link annotations for ${hrefs} linked rows`);
    return r;
  } finally { await b.close(); }
}

if (isMain(import.meta.url)) {
  const [file, out] = process.argv.slice(2);
  if (!file) { console.error('usage: node bin/pdf.mjs deck.html [out.pdf]'); process.exit(2); }
  toPdf(file, out).then(r => console.log(`PASS ${r.out} · ${r.pages} pages · ${r.box[0]}×${r.box[1]} pt · ${r.links} links · ${fs.statSync(r.out).size} bytes`))
    .catch(e => { console.error('FAIL', e.message); process.exit(1); });
}

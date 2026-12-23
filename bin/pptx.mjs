#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {isMain} from '../lib/is-main.mjs';

const USAGE = 'usage: node bin/pptx.mjs deck.html out.pptx [--pictures]';
const EMU = 9525, SCALE = 3;
const emu = v => Math.round(v * EMU);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';
const GENERIC = /^(-apple-system|system-ui|blinkmacsystemfont|ui-[a-z-]+|sans-serif|serif|monospace|cursive|fantasy|emoji|math)$/i;

export function zip(entries) {
  const parts = [], central = []; let offset = 0;
  for (const {name, data} of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'), stored = /\.png$/.test(name);
    const body = stored ? raw : zlib.deflateRawSync(raw, {level: 9}), file = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(stored ? 0 : 8, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(33, 8);
    head.writeUInt32LE(zlib.crc32(raw), 10); head.writeUInt32LE(body.length, 14); head.writeUInt32LE(raw.length, 18); head.writeUInt16LE(file.length, 22); head.writeUInt16LE(0, 24);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), head, file, body]);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from([0x50, 0x4b, 0x01, 0x02, 20, 0]), head, tail, file]));
    parts.push(local); offset += local.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

function readSlide() {
  const canvas = document.getElementById('canvas'), c0 = canvas.getBoundingClientRect();
  const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const rgba = css => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data; return {hex: [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(), a: +(a / 255).toFixed(3)}; };
  const px = v => parseFloat(v) || 0, same = v => v.every(x => x === v[0]);
  const HEADS = {'M0 0L10 5L0 10Z': 'triangle', 'M1.5 0.5L9 5L1.5 9.5': 'arrow', 'M0 5A5 5 0 1 0 10 5A5 5 0 1 0 0 5Z': 'oval'};
  const fonts = [];
  for (const e of document.querySelectorAll('[data-pptx-font],[data-pptx-pic]')) { e.removeAttribute('data-pptx-font'); e.removeAttribute('data-pptx-pic'); }
  const textOf = (e, cs) => {
    const lines = []; let cur = null;
    const start = para => { cur = {para, top: null, bottom: null, left: Infinity, right: -Infinity, runs: []}; lines.push(cur); };
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === 1) { if (n.tagName === 'BR') start(true); continue; }
      const host = n.parentElement, ps = getComputedStyle(host);
      if (ps.display === 'none' || ps.visibility !== 'visible') continue;
      const pre = /^(pre|break-spaces)/.test(ps.whiteSpace), tt = ps.textTransform;
      const key = [ps.fontFamily, ps.fontWeight, ps.fontStyle].join('|');
      if (!fonts.some(f => f.key === key)) { host.setAttribute('data-pptx-font', fonts.length); fonts.push({key, stack: ps.fontFamily, id: fonts.length}); }
      const style = {font: key, size: px(ps.fontSize), bold: +ps.fontWeight >= 600, italic: ps.fontStyle !== 'normal', color: rgba(ps.color), spc: ps.letterSpacing === 'normal' ? 0 : px(ps.letterSpacing), cap: tt === 'uppercase', u: ps.textDecorationLine.includes('underline'), strike: ps.textDecorationLine.includes('line-through'), base: ps.verticalAlign === 'super' ? 30 : ps.verticalAlign === 'sub' ? -25 : 0};
      const sig = JSON.stringify(style);
      let at = 0;
      for (const raw of n.data) {
        const from = at; at += raw.length;
        if (raw === '\n' && pre) { start(true); continue; }
        range.setStart(n, from); range.setEnd(n, at);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        if (!cur) start(true); else if (cur.top !== null && rect.top >= (cur.top + cur.bottom) / 2) start(false);
        const space = !pre && /\s/.test(raw), last = cur.runs[cur.runs.length - 1];
        if (space && (!last || last.text.endsWith(' '))) continue;
        const ch = space ? ' ' : tt === 'lowercase' ? raw.toLowerCase() : raw;
        cur.top = cur.top === null ? rect.top : Math.min(cur.top, rect.top); cur.bottom = cur.bottom === null ? rect.bottom : Math.max(cur.bottom, rect.bottom); cur.left = Math.min(cur.left, rect.left); cur.right = Math.max(cur.right, rect.right);
        if (last && last.sig === sig) last.text += ch; else cur.runs.push({sig, style, text: ch});
      }
    }
    for (const l of lines) { const last = l.runs[l.runs.length - 1]; if (last) { last.text = last.text.replace(/ +$/, ''); if (!last.text) l.runs.pop(); } }
    while (lines.length && !lines[lines.length - 1].runs.length) lines.pop();
    const first = lines.findIndex(l => l.top !== null);
    if (first < 0) return null;
    const r = e.getBoundingClientRect(), fixed = cs.lineHeight === 'normal' ? null : px(cs.lineHeight);
    const lh = fixed || lines[first].bottom - lines[first].top;
    const bl = px(cs.borderLeftWidth) + px(cs.paddingLeft), br = px(cs.borderRightWidth) + px(cs.paddingRight);
    const align = {center: 'ctr', right: 'r', end: 'r', justify: 'just'}[cs.textAlign] || 'l';
    const inner = r.width - bl - br, ink = Math.max(...lines.map(l => l.right - l.left)), slack = ink > inner * 0.9 ? Math.max(8, inner * 0.15) : 0;
    return {lines: lines.map(l => ({para: l.para, runs: l.runs.map(u => ({text: u.text, ...u.style}))})), align, lh, x: r.x - c0.x + bl - (align === 'r' ? slack : align === 'ctr' ? slack / 2 : 0), w: inner + slack, y: lines[first].bottom - c0.y - lh * (first + 1), h: lh * lines.length};
  };
  const rows = [];
  for (const e of canvas.children) {
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility !== 'visible' || +cs.opacity === 0) continue;
    const name = e.dataset.m ? `Master ${e.dataset.m}` : e.dataset.n != null ? `Row ${+e.dataset.n + 1}` : e.classList.contains('num') ? 'Page counter' : 'Row';
    const box = {x: r.x - c0.x, y: r.y - c0.y, w: r.width, h: r.height};
    const sides = ['Top', 'Right', 'Bottom', 'Left'], bw = sides.map(s => px(cs[`border${s}Width`])), bs = sides.map(s => cs[`border${s}Style`]), bc = sides.map(s => cs[`border${s}Color`]);
    const rad = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(s => cs[`border${s}Radius`]);
    const seg = e.dataset.seg ? e.dataset.seg.split(',').map(Number) : null;
    const headPath = e.querySelector(':scope > svg.ar path'), head = headPath ? HEADS[headPath.getAttribute('d')] : null;
    if (seg && cs.backgroundImage === 'none' && (!e.dataset.head || head)) {
      const sw = seg[4] || r.height, on = e.dataset.head || '';
      rows.push({kind: 'line', name, x1: seg[0], y1: seg[1] + sw / 2, x2: seg[2], y2: seg[3] + sw / 2, sw, color: rgba(cs.backgroundColor), head, start: on === 'start' || on === 'both', end: on === 'end' || on === 'both'});
      continue;
    }
    const pseudo = ['::before', '::after'].some(q => { const s = getComputedStyle(e, q); return !seg && s.content !== 'none' && s.content !== 'normal'; });
    const plain = cs.transform === 'none' || cs.transform === 'matrix(1, 0, 0, 1, 0, 0)';
    const mask = [cs.maskImage, cs.webkitMaskImage].some(v => v && v !== 'none');
    const ring = bw[0] > 0 && bs[0] !== 'none';
    const round = rad[0].endsWith('%') ? (px(rad[0]) >= 50 ? 'ellipse' : null) : Math.min(px(rad[0]), Math.min(r.width, r.height) / 2);
    const inner = e.querySelector('svg,img,canvas,video,picture,iframe');
    const why = seg ? 'line with a dash or an unknown head' : inner ? (inner.tagName !== 'svg' ? 'image' : cs.overflow === 'hidden' ? 'svg' : 'curve') : mask ? 'masked gradient' : cs.backgroundImage !== 'none' ? 'gradient' : !plain ? 'transform' : cs.boxShadow !== 'none' ? 'shadow' : cs.filter !== 'none' || cs.clipPath !== 'none' || +cs.opacity < 1 ? 'filter, clip or opacity' : pseudo ? 'bullet or pseudo-element' : !same(bw) || !same(bs) || !same(bc) || (ring && bs[0] !== 'solid') ? 'uneven or dashed border' : !same(rad) || rad[0].includes(' ') || round === null ? 'uneven corners' : '';
    const picture = !!why;
    if (picture) {
      let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
      if (cs.overflow !== 'hidden') for (const d of e.querySelectorAll('*')) { const q = d.getBoundingClientRect(); if (q.width && q.height) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); } }
      const pad = pseudo ? px(cs.fontSize) * 1.5 : 0;
      x0 = Math.max(c0.left, Math.floor(x0 - pad)); y0 = Math.max(c0.top, Math.floor(y0 - pad)); x1 = Math.min(c0.right, Math.ceil(x1 + pad)); y1 = Math.min(c0.bottom, Math.ceil(y1 + pad));
      if (x1 <= x0 || y1 <= y0) continue;
      const id = rows.length; e.setAttribute('data-pptx-pic', id);
      const label = e.querySelector('[aria-label]'), img = e.querySelector('img[alt]');
      rows.push({kind: 'pic', name, id, why, alt: (label && label.getAttribute('aria-label')) || (img && img.alt) || '', clip: {x: x0, y: y0, width: x1 - x0, height: y1 - y0}, box: {x: x0 - c0.x, y: y0 - c0.y, w: x1 - x0, h: y1 - y0}});
      continue;
    }
    const fill = rgba(cs.backgroundColor), line = ring ? rgba(bc[0]) : null;
    if (fill.a > 0 || (line && line.a > 0)) rows.push({kind: 'rect', name, box, round, fill: fill.a > 0 ? fill : null, line: line && line.a > 0 ? {w: bw[0], color: line} : null});
    const text = textOf(e, cs);
    if (text) rows.push({kind: 'text', name, ...text});
  }
  const bs = getComputedStyle(canvas);
  return {rows, fonts, bg: rgba(bs.backgroundColor), bgImage: bs.backgroundImage !== 'none', clip: {x: c0.x, y: c0.y, width: c0.width, height: c0.height}};
}

const fillXml = c => c ? `<a:solidFill><a:srgbClr val="${c.hex}"${c.a < 1 ? `><a:alpha val="${Math.round(c.a * 100000)}"/></a:srgbClr>` : '/>'}</a:solidFill>` : '<a:noFill/>';
const xfrm = (b, flip = '') => `<a:xfrm${flip}><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm>`;
const nv = (id, name, descr = '') => `<p:cNvPr id="${id}" name="${esc(name)}"${descr ? ` descr="${esc(descr)}"` : ''}/>`;

function rectXml(id, row) {
  const half = row.line ? row.line.w / 2 : 0, b = {x: row.box.x + half, y: row.box.y + half, w: row.box.w - half * 2, h: row.box.h - half * 2};
  const rad = row.round === 'ellipse' ? 0 : Math.max(0, row.round - half), short = Math.min(b.w, b.h);
  const geom = row.round === 'ellipse' ? '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>' : rad > 0 && short > 0 ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round(rad / short * 100000))}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const ln = row.line ? `<a:ln w="${emu(row.line.w)}">${fillXml(row.line.color)}</a:ln>` : '<a:ln><a:noFill/></a:ln>';
  return `<p:sp><p:nvSpPr>${nv(id, `${row.name} box`)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(b)}${geom}${fillXml(row.fill)}${ln}</p:spPr></p:sp>`;
}

function lineXml(id, row) {
  const b = {x: Math.min(row.x1, row.x2), y: Math.min(row.y1, row.y2), w: Math.abs(row.x2 - row.x1), h: Math.abs(row.y2 - row.y1)};
  const flip = (row.x2 < row.x1 ? ' flipH="1"' : '') + (row.y2 < row.y1 ? ' flipV="1"' : '');
  const tip = on => on ? ` type="${row.head}" w="med" len="med"` : ' type="none"';
  return `<p:cxnSp><p:nvCxnSpPr>${nv(id, `${row.name} line`)}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(b, flip)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${emu(row.sw)}" cap="flat">${fillXml(row.color)}<a:headEnd${tip(row.start)}/><a:tailEnd${tip(row.end)}/></a:ln></p:spPr></p:cxnSp>`;
}

function textXml(id, row, face) {
  const rpr = (u, tag = 'a:rPr') => { const f = esc(face(u.font)); return `<${tag} lang="en-US" sz="${Math.round(u.size * 75)}" b="${u.bold ? 1 : 0}" i="${u.italic ? 1 : 0}"${u.u ? ' u="sng"' : ''}${u.strike ? ' strike="sngStrike"' : ''}${u.cap ? ' cap="all"' : ''}${u.spc ? ` spc="${Math.round(u.spc * 75)}"` : ''}${u.base ? ` baseline="${u.base * 1000}"` : ''} dirty="0">${fillXml(u.color)}<a:latin typeface="${f}"/><a:ea typeface="${f}"/><a:cs typeface="${f}"/></${tag}>`; };
  const ppr = `<a:pPr algn="${row.align}"><a:lnSpc><a:spcPts val="${Math.round(row.lh * 75)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>`;
  let last = row.lines.flatMap(l => l.runs)[0], body = '';
  row.lines.forEach((l, k) => {
    if (l.para || !k) body += `${k ? `${rpr(last, 'a:endParaRPr')}</a:p>` : ''}<a:p>${ppr}`; else body += `<a:br>${rpr(last)}</a:br>`;
    for (const u of l.runs) { body += `<a:r>${rpr(u)}<a:t>${esc(u.text)}</a:t></a:r>`; last = u; }
  });
  body += `${rpr(last, 'a:endParaRPr')}</a:p>`;
  return `<p:sp><p:nvSpPr>${nv(id, `${row.name} text`)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(row)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="t" vertOverflow="overflow" horzOverflow="overflow"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
}

const picXml = (id, row, rid) => `<p:pic><p:nvPicPr>${nv(id, `${row.name} picture`, row.alt)}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(row.box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const rels = list => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type.includes(':') ? type : `${REL}/${type}`}" Target="${target}"/>`).join('')}</Relationships>`;
const THEME = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="decklet"><a:themeElements><a:clrScheme name="decklet"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="decklet"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="decklet"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

export function build({W, H, title, slides}) {
  const files = [], media = [];
  const types = [['/ppt/presentation.xml', 'presentationml.presentation.main'], ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'], ['/ppt/theme/theme1.xml', 'theme'], ...slides.map((s, n) => [`/ppt/slides/slide${n + 1}.xml`, 'presentationml.slide'])];
  files.push({name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${types.map(([part, kind]) => `<Override PartName="${part}" ContentType="${CT}.${kind}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`});
  files.push({name: '_rels/.rels', data: rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']])});
  files.push({name: 'docProps/core.xml', data: `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title || '')}</dc:title><dc:creator>decklet</dc:creator></cp:coreProperties>`});
  files.push({name: 'ppt/presentation.xml', data: `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((s, n) => `<p:sldId id="${256 + n}" r:id="rId${n + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(W)}" cy="${emu(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`});
  files.push({name: 'ppt/_rels/presentation.xml.rels', data: rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((s, n) => [`rId${n + 2}`, 'slide', `slides/slide${n + 1}.xml`]), [`rId${slides.length + 2}`, 'theme', 'theme/theme1.xml']])});
  files.push({name: 'ppt/theme/theme1.xml', data: THEME});
  files.push({name: 'ppt/slideMasters/slideMaster1.xml', data: `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`});
  files.push({name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])});
  files.push({name: 'ppt/slideLayouts/slideLayout1.xml', data: `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`});
  files.push({name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])});
  slides.forEach((s, n) => {
    const links = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]; let id = 1;
    const body = s.rows.map(row => {
      id += 1;
      if (row.kind === 'rect') return rectXml(id, row);
      if (row.kind === 'line') return lineXml(id, row);
      if (row.kind === 'text') return textXml(id, row, s.face);
      const file = `image${media.length + 1}.png`, rid = `rId${links.length + 1}`;
      media.push({name: `ppt/media/${file}`, data: row.png}); links.push([rid, 'image', `../media/${file}`]);
      return picXml(id, row, rid);
    }).join('');
    files.push({name: `ppt/slides/slide${n + 1}.xml`, data: `${XML}<p:sld ${NS}><p:cSld name="${esc(s.name)}"><p:bg><p:bgPr>${fillXml({hex: s.bg.a > 0 ? s.bg.hex : 'FFFFFF', a: 1})}<a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`});
    files.push({name: `ppt/slides/_rels/slide${n + 1}.xml.rels`, data: rels(links)});
  });
  return zip([...files, ...media]);
}

export async function toPptx(file, out, {pictures = false, systemFont = null} = {}) {
  const {chromium} = await import('playwright');
  const b = await chromium.launch();
  try {
    const p = await b.newPage({viewport: {width: 4000, height: 4000}, deviceScaleFactor: SCALE});
    const errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => { self.deckletTool = 1; });
    await p.goto(pathToFileURL(path.resolve(file)).href); await p.waitForTimeout(300);
    await p.evaluate(() => { localStorage.clear(); }); await p.reload(); await p.waitForTimeout(300);
    const {W, H, names, title} = await p.evaluate(() => ({W, H, title: deck.title || document.title, names: deck.slides.map((s, n) => s.name || `slide-${n + 1}`)}));
    await p.setViewportSize({width: W + 100, height: H + 100});
    await p.addStyleTag({content: '#canvas{transform:none!important;border:0!important;border-radius:0!important;position:absolute!important;left:0;top:0} .el{animation:none!important} #hud,#tb{display:none!important} html.pptx-solo #canvas>*:not(.pptx-keep){visibility:hidden!important} html.pptx-solo,html.pptx-solo body,html.pptx-solo body *:not(#canvas,#canvas *){background:transparent!important} html.pptx-solo:not(.pptx-bg) #canvas{background:transparent!important}'});
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => { if (typeof setSpell === 'function') setSpell(false); });
    const cdp = await p.context().newCDPSession(p); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const faces = new Map(), report = {};
    const solo = async (sel, clip, bg = false) => {
      await p.evaluate(([s, keepBg]) => { const h = document.documentElement; h.classList.add('pptx-solo'); h.classList.toggle('pptx-bg', keepBg); const e = s && document.querySelector(s); if (e) e.classList.add('pptx-keep'); }, [sel, bg]);
      const png = await p.screenshot({clip, omitBackground: true});
      await p.evaluate(() => { document.documentElement.classList.remove('pptx-solo', 'pptx-bg'); for (const e of document.querySelectorAll('.pptx-keep')) e.classList.remove('pptx-keep'); });
      return png;
    };
    const slides = []; let shapes = 0, pics = 0;
    for (let n = 0; n < names.length; n++) {
      await p.evaluate(k => { i = k; sel.clear(); render(); }, n); await p.waitForTimeout(150);
      if (pictures) { slides.push({name: names[n], bg: {hex: 'FFFFFF', a: 1}, rows: [{kind: 'pic', name: 'Slide', alt: names[n], box: {x: 0, y: 0, w: W, h: H}, png: await p.locator('#canvas').screenshot()}]}); pics += 1; continue; }
      const s = await p.evaluate(readSlide);
      for (const f of s.fonts) {
        if (faces.has(f.key)) continue;
        const {root} = await cdp.send('DOM.getDocument', {depth: 0}), {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: `[data-pptx-font="${f.id}"]`});
        const {fonts} = nodeId ? await cdp.send('CSS.getPlatformFontsForNode', {nodeId}) : {fonts: []};
        const rendered = fonts.sort((x, y) => y.glyphCount - x.glyphCount)[0]?.familyName || '';
        const named = f.stack.split(',').map(v => v.trim().replace(/^["']|["']$/g, '')).find(v => !GENERIC.test(v));
        const written = rendered && !rendered.startsWith('.') ? rendered : systemFont || named || 'Arial';
        faces.set(f.key, written); report[f.key] = {stack: f.stack, rendered, written};
      }
      const rows = [];
      if (s.bgImage) rows.push({kind: 'pic', name: 'Background', alt: '', box: {x: 0, y: 0, w: W, h: H}, png: await solo(null, s.clip, true)});
      for (const row of s.rows) { if (row.kind === 'pic') { row.png = await solo(`[data-pptx-pic="${row.id}"]`, row.clip); pics += 1; } else shapes += 1; rows.push(row); }
      slides.push({name: names[n], bg: s.bg, rows, face: key => faces.get(key) || 'Arial'});
    }
    if (errors.length) throw new Error(`page errors\n${errors.join('\n')}`);
    fs.mkdirSync(path.dirname(path.resolve(out)), {recursive: true});
    fs.writeFileSync(out, build({W, H, title, slides}));
    return {out, slides: slides.length, shapes, pictures: pics, W, H, fonts: report, rows: slides.map(s => s.rows.map(r => ({kind: r.kind, name: r.name, ...(r.why ? {why: r.why} : {}), box: r.box || (r.kind === 'text' ? {x: r.x, y: r.y, w: r.w, h: r.h} : {x: Math.min(r.x1, r.x2), y: Math.min(r.y1, r.y2), w: Math.abs(r.x2 - r.x1), h: Math.abs(r.y2 - r.y1)}), ...(r.kind === 'text' ? {fonts: [...new Set(r.lines.flatMap(l => l.runs.map(u => u.font)))].map(k => report[k])} : {})})))};
  } finally { await b.close(); }
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), o = {}, pos = [];
  for (let k = 0; k < a.length; k++) if (a[k] === '--system-font') o.systemFont = a[++k]; else if (a[k].startsWith('--')) o[a[k].slice(2)] = true; else pos.push(a[k]);
  const [file, out] = pos;
  if (!file || !out) { console.error(USAGE); process.exit(2); }
  if (!fs.existsSync(file)) { console.error(`FAIL no such file: ${file}\n${USAGE}`); process.exit(1); }
  toPptx(file, out, {pictures: !!o.pictures, systemFont: o.systemFont || null})
    .then(r => { console.log(`PASS ${r.out} · ${r.slides} slides · ${r.shapes} shapes · ${r.pictures} pictures`); if (o.report) console.log(JSON.stringify({fonts: r.fonts, rows: r.rows})); })
    .catch(e => { console.error('FAIL', e.message); process.exit(1); });
}

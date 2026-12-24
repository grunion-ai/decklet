export const LIMITS = {below: 60, boxes: 4, boxShare: 0.7, stop: 10, small: 10, sizes: 5, lines: 3};
const HEAD = ['supertitle', 'title', 'subtitle'], FOOT = ['source', 'legend'], STROKES = ['line', 'arrow'];
const PLAIN = /(^|-)(cover|title|appendix|divider|section|end|close|thanks)$/i;
const words = t => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const total = rows => rows.reduce((sum, r) => sum + words(r.text), 0);
const inside = (a, b, slack = 4) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.w <= b.x + b.w + slack && a.y + a.h <= b.y + b.h + slack;
const edge = r => (r.text && !r.painted ? r.ink : r.box);
const quote = rows => rows.slice(0, 3).map(r => `"${r.text.replace(/\s+/g, ' ').slice(0, 40)}"`).join(', ');

const meet = (a, b) => a.x <= b.x + b.w + 3 && b.x <= a.x + a.w + 3 && a.y <= b.y + b.h + 3 && b.y <= a.y + a.h + 3;
const joined = (r, body) => r.kind === 'line' && body.some(o => o !== r && (o.painted || STROKES.includes(o.kind)) && meet(o.box, r.box) && !inside(r.box, o.box, 0));
const stripe = (r, texts, cards, body) => (r.sides === 1 && r.box.w > 14 && r.box.h > 14)
  || ((r.painted || r.kind === 'line') && !r.text && r.box.w >= 1.5 && r.box.w <= 5 && r.box.h >= 18 && r.box.h <= 200
    && !joined(r, body) && texts.some(t => t.ink.x > r.box.x && t.ink.x - r.box.x - r.box.w < 16 && t.ink.y < r.box.y + r.box.h && t.ink.y + t.ink.h > r.box.y))
  || (r.painted && !r.text && r.box.h >= 1.5 && r.box.h <= 5 && cards.some(c => Math.abs(c.box.y - r.box.y) <= 2 && Math.abs(c.box.x - r.box.x) <= 2 && Math.abs(c.box.w - r.box.w) <= 4));

export function lookAt({name = '', h = 540, rows}) {
  const finds = [], find = (rule, say) => finds.push({rule, say}), canvas = 960 * h;
  const title = rows.find(r => r.slot === 'title') ?? rows.find(r => r.role === 'H1');
  const body = rows.filter(r => r !== title && !HEAD.includes(r.slot) && !FOOT.includes(r.slot) && !r.master && r.box.w * r.box.h < 0.9 * canvas);
  const texts = body.filter(r => r.text && r.ink);
  const cards = body.filter(b => b.painted && b.box.w * b.box.h >= 0.01 * canvas && texts.some(t => inside(t.ink, b.box)));
  if (!PLAIN.test(name) && title?.role !== 'Title' && body.length) {
    const foot = Math.min(h - 26, ...rows.filter(r => FOOT.includes(r.slot) || (r.master && r.text && r.box.y > h - 80)).map(r => r.box.y));
    const gap = Math.round(foot - Math.max(...body.map(r => edge(r).y + edge(r).h)));
    if (h <= 600 && gap >= LIMITS.below) find('space', `${gap} px empty above the footer: make the drawing bigger until 30 to 50 are left`);
    const held = total(texts.filter(t => cards.some(c => inside(t.ink, c.box)))), boxed = held / Math.max(1, total(texts));
    const flow = body.filter(r => r.kind === 'arrow').length >= cards.length - 1 && held / cards.length <= LIMITS.stop;
    if (cards.length >= LIMITS.boxes && boxed >= LIMITS.boxShare && !flow) find('boxes', `${cards.length} boxes hold ${Math.round(boxed * 100)}% of the words: take off every box that does not mark the point`);
    const long = texts.filter(t => t.kind === 'text' && t.lines >= LIMITS.lines);
    if (long.length) find('long', `${long.length} text of three lines or more: ${quote(long)}`);
    const sizes = [...new Set(texts.map(t => Math.round(t.size * 2) / 2))].sort((a, b) => a - b);
    if (sizes.length > LIMITS.sizes) find('size', `${sizes.length} type sizes: ${sizes.join(', ')}`);
  }
  const struck = body.filter(r => stripe(r, texts, cards, body));
  if (struck.length) find('struck', `${struck.length} stripe on one side of a box or a text`);
  const still = texts.filter(t => !t.anim && body.slice(0, body.indexOf(t)).some(p => p.anim && !p.text && !STROKES.includes(p.kind) && p.box.w * p.box.h > 400 && inside(t.ink, p.box, 2)));
  if (still.length) find('motion', `${still.length} still text on something that animates: ${quote(still)}`);
  return finds;
}

export const lookDeck = slides => slides.map((s, k) => ({slide: s.n ?? k + 1, name: s.name, finds: lookAt(s)}));

export function smallType(slides) {
  const small = {};
  for (const t of slides.flatMap(s => s.rows)) if (t.text && !t.master && t.size < LIMITS.small) { const size = Math.round(t.size * 2) / 2; small[size] = (small[size] ?? 0) + words(t.text); }
  return small;
}

export function lookLines(found, small = {}) {
  const sizes = Object.entries(small).sort(([a], [b]) => a - b);
  const type = sizes.length ? [`${sizes.reduce((sum, [, n]) => sum + n, 0)} words under ${LIMITS.small} px (${sizes.map(([size, n]) => `${size} px: ${n}`).join(', ')}): raise the role in the style`] : [];
  return [...type, ...found.flatMap(s => s.finds.map(f => `slide ${s.slide} ${s.name}: ${f.say}`))];
}

export function changedSlides(before, after) {
  const key = (s, k) => s.name ?? s.id ?? `slide-${k + 1}`;
  const rowsOf = s => (s.els ?? []).map(({id, ...e}) => JSON.stringify(e));
  const minus = (a, b) => { const rest = [...b]; return a.filter(x => { const k = rest.indexOf(x); if (k < 0) return true; rest.splice(k, 1); return false; }).length; };
  const old = new Map(before.slides.map((s, k) => [key(s, k), rowsOf(s)])), now = after.slides.map((s, k) => [key(s, k), rowsOf(s)]), names = new Set(now.map(([n]) => n));
  const kept = now.filter(([n]) => old.has(n)).map(([name, rows]) => ({name, rows: Math.max(minus(rows, old.get(name)), minus(old.get(name), rows))}));
  return {changed: kept.filter(s => s.rows), added: [...names].filter(n => !old.has(n)), gone: [...old.keys()].filter(n => !names.has(n)), same: kept.filter(s => !s.rows).length};
}

export function changedLines({changed, added, gone, same}) {
  const line = (label, names) => (names.length ? [`${label} ${names.join(', ')}`] : []);
  return [`${same} slide${same === 1 ? '' : 's'} as ${same === 1 ? 'it was' : 'they were'}`, ...line('changed', changed.map(s => `${s.name} (${s.rows} row${s.rows === 1 ? '' : 's'})`)), ...line('added', added), ...line('gone', gone)];
}

export const readSlides = only => deck.slides.map((s, k) => {
  if (only && !only.includes(k + 1)) return null;
  i = k; sel.clear(); render();
  const stage = document.getElementById('canvas').getBoundingClientRect(), scale = W / 960, layout = (deck.layouts ?? {})[s.layout] ?? {};
  const rect = r => ({x: (r.left - stage.left) / scale, y: (r.top - stage.top) / scale, w: (r.right - r.left) / scale, h: (r.bottom - r.top) / scale});
  const rows = [...document.querySelectorAll('#canvas .el')].map(d => {
    const n = d.dataset.n, own = n === undefined ? {} : s.els[+n], e = own.slot ? {...layout[own.slot], ...own} : own, css = getComputedStyle(d), range = document.createRange();
    range.selectNodeContents(d);
    const text = e.logo === undefined && d.querySelector('svg,img') ? '' : (d.innerText || d.textContent || '').trim();
    const glyphs = text ? [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1) : [];
    const tops = glyphs.reduce((all, r) => (all.some(t => Math.abs(t - r.top) < 3) ? all : [...all, r.top]), []);
    const widths = ['Top', 'Right', 'Bottom', 'Left'].map(side => parseFloat(css[`border${side}Width`]) || 0);
    const filled = !/, 0\)$|^transparent$/.test(css.backgroundColor) || css.backgroundImage !== 'none';
    const kind = e.icon ? 'icon' : e.logo !== undefined ? 'logo' : e.img || e.svg ? 'picture' : e.arrow || e.from ? 'arrow' : e.line || e.curve ? 'line' : e.bar ? 'bar' : text ? 'text' : 'paint';
    const span = f => Math[f](...glyphs.map(r => r[f === 'min' ? 'left' : 'right'])), rise = f => Math[f](...glyphs.map(r => r[f === 'min' ? 'top' : 'bottom']));
    return {n, master: n === undefined, slot: e.slot ?? null, role: e.role ?? null, kind, text, lines: tops.length, size: parseFloat(css.fontSize) / scale, anim: e.anim ?? null, painted: kind !== 'line' && kind !== 'arrow' && (filled || widths.every(w => w > 0)),
      sides: widths.filter(w => w >= 1.5).length, box: rect(d.getBoundingClientRect()), ink: glyphs.length ? rect({left: span('min'), right: span('max'), top: rise('min'), bottom: rise('max')}) : null, shown: +css.opacity > 0.05};
  }).filter(r => r.shown);
  return {n: k + 1, name: s.name ?? `slide-${k + 1}`, h: H / scale, rows};
}).filter(Boolean);

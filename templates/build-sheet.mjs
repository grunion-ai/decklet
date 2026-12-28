#!/usr/bin/env node
// build-sheet.mjs — the whole slide library for review: every template AND every library layout as one slide,
// organised by the kind of slide it is (title & section, agenda, concept, quote, data, process, figures,
// timeline, image, end). A divider opens each kind. ONE foot band on every slide (ROADMAP L4): the left-anchored master foot carries
// the source line — kind · id / template · id / layout · id — and the engine's page counter takes the corner; only the two
// full-bleed image slides (hero, split — the corner is inside the photo) hide the foot.
// A template's own sample rows never enter the band (y ≥ 496); test/library.test.mjs asserts the set of band rows is the same on every slide.
// A closing Styles section repeats six of the templates under every kit in examples/styles: a style is deck-wide, so
// each slide wears its kit through prefixed tokens (var(--warm-accent)) and a backdrop row, the diagram-showcase pattern; its foot
// line is `style · <kit> · <template>`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES } from './index.mjs';
import { LIBRARY } from '../lib/layouts.mjs';
import { templateKeys } from '../lib/templates.mjs';
import { scale, pair, rect } from '../lib/templates/kit.mjs';
import { chartRows } from '../lib/chart.mjs';
import { KITS } from '../examples/styles/index.mjs';
const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
// --density cuts one deck per density: every template and layout tagged with it, then three ORTHOGONAL kits
// (dark ground / warm paper serif / light display) instead of the whole shelf — a density deck is about air, not ink.
const density = process.argv.includes('--density') ? process.argv[process.argv.indexOf('--density') + 1] : null;
if (density && !['speaker', 'reading'].includes(density)) throw new Error('--density must be speaker or reading');
const ORTHOGONAL = ['dark', 'warm', 'display'];
const stem = density ? `library-${density}` : 'candidates';

// ── the kinds, in deck order, and which template / layout ids belong to each
export const KINDS = [
  { id: 'title', name: 'Title & section', note: 'Covers, dividers and the bare title chrome.',
    templates: ['cover-hero', 'cover-split', 'section-numeral'], layouts: ['cover', 'cover-agenda-rail', 'cover-contents-column', 'cover-agenda-strip', 'cover-front-page', 'cover-contents-page', 'cover-decision', 'cover-title-block', 'cover-presenter-panel', 'cover-margin-notes', 'cover-purpose-ask-footer', 'cover-description-column', 'cover-description-headline', 'cover-fact-ledger', 'cover-description-card', 'cover-ask-sticker', 'cover-three-bands', 'cover-section-rows', 'cover-two-anchors', 'cover-framed', 'title', 'section', 'content'] },
  { id: 'agenda', name: 'Agenda', note: 'What the deck covers.', templates: ['agenda-ruled'], layouts: ['agenda'] },
  { id: 'concept', name: 'Concept', note: 'Claims, comparisons, frameworks, cards: the slide that carries an argument.',
    templates: ['bullet-page', 'exec-summary', 'statement', 'three-up-cards', 'bento-grid', 'two-col-compare', 'pros-cons', 'benchmark-table', 'harvey-balls', 'scorecard-grid', 'two-by-two', 'swot', 'temple', 'venn-3', 'pyramid-layers', 'value-chain', 'table-panel', 'table-insight', 'proof-strip', 'team-grid', 'quad-growth-share', 'quad-effort-impact', 'quad-risk-heat', 'quad-stakeholder', 'quad-movement', 'quad-where-we-play', 'quad-conceptual', 'quad-nine-box', 'quad-with-panel'],
    layouts: ['bullets', 'statement', 'two-cols', 'two-cols-header', 'comparison', 'memo', 'letter', 'brief-sheet'] },
  { id: 'chrome', name: 'Chrome', note: 'Where the header, the footer and the page counter sit.',
    templates: ['chrome-foot-band', 'chrome-hairline-foot', 'chrome-header-kicker', 'chrome-side-rail', 'chrome-tabs', 'chrome-dots', 'chrome-brand-bar', 'chrome-none'], layouts: [] },
  { id: 'mark', name: 'Logo & icons', note: 'Where a mark goes, and where an icon earns its place. Every mark here is a stand-in.',
    templates: ['logo-corner-mark', 'logo-top-right-mark', 'logo-top-right-lockup', 'logo-top-right-badge', 'logo-foot-mark', 'logo-cover-lockup', 'logo-co-brand', 'logo-rail-mark', 'logo-watermark', 'icon-three-up', 'icon-capability-grid', 'icon-bullets', 'logo-proof-wall'], layouts: [] },
  { id: 'density', name: 'Inset & density', note: 'What the margin buys, and the same slide at both densities.',
    templates: ['pad-tight-40', 'pad-default-60', 'pad-generous-96', 'pad-asymmetric-rail', 'density-speaker', 'density-reading'], layouts: [] },
  { id: 'quote', name: 'Quote', note: 'Someone else\'s words at display size.', templates: ['quote-pull'], layouts: ['quote'] },
  { id: 'data', name: 'Data', note: 'Numbers, KPIs and every chart.',
    templates: ['stat-hero', 'stat-row-3', 'stat-row-4', 'area-bubbles', 'area-bubbles-speaker', 'waffle', 'waffle-speaker', 'range-bar', 'range-bar-speaker', 'kpi-scorecard', 'stat-plus-chart', 'delta-pair', 'progress-tracker', 'dashboard-composite',
      'chart-column', 'chart-bar-ranked', 'chart-stacked-100', 'chart-grouped', 'chart-line-trend', 'chart-area-band', 'chart-waterfall', 'chart-donut', 'chart-donut-row', 'chart-gauge', 'chart-scatter', 'chart-heatmap', 'chart-histogram', 'chart-slope', 'chart-dumbbell', 'chart-small-multiples', 'chart-marimekko', 'chart-pareto'],
    layouts: ['fact', 'stat', 'kpi-grid', 'kpi-grid-4', 'chart'] },
  { id: 'process', name: 'Process', note: 'Steps, cycles and funnels.',
    templates: ['process-flow-3', 'process-flow-4', 'process-flow-5', 'vertical-steps', 'cycle-loop', 'funnel-stages'], layouts: ['process-steps'] },
  { id: 'figures', name: 'Figures', note: 'The figure kinds as rows — decision, flow, before / after, data model, states, release, boundaries (five nodes, then seven across three zones), tree, layers — and the bare frame.',
    templates: ['figure-decision', 'figure-flow', 'figure-before-after', 'figure-data-model', 'figure-states', 'figure-release', 'figure-boundaries', 'figure-boundaries-6', 'figure-tree', 'figure-layers'], layouts: ['diagram'] },
  { id: 'status', name: 'Status', note: 'Where a project, a program or a system stands: lamps, stoplights, stage bars and the one decision.',
    templates: ['status-rail', 'status-hero', 'status-title-block', 'status-title-strip', 'status-margin-notes', 'status-columns', 'status-filled', 'status-split', 'status-corner-lamp', 'status-stage-rail', 'status-trajectory', 'status-decision', 'status-owner-note', 'status-roster-rail'], layouts: [] },
  { id: 'timeline', name: 'Timeline', note: 'Dated events on a spine, lanes on a month grid.', templates: ['timeline-horizontal', 'gantt-lanes'], layouts: ['timeline'] },
  { id: 'image', name: 'Image', note: 'A photo or a screenshot carries the slide.', templates: ['image-hero-overlay', 'image-split', 'image-bullets', 'annotated-shot'], layouts: ['image-left', 'image-right'] },
  { id: 'end', name: 'End', note: 'The ask, then thanks.', templates: ['closing-cta'], layouts: ['cta', 'end'] },
];
// every template and every layout is placed exactly once
const placedT = KINDS.flatMap(k => k.templates), placedL = KINDS.flatMap(k => k.layouts);
for (const t of TEMPLATES) if (!placedT.includes(t.id)) throw new Error(`template ${t.id} has no kind`);
for (const n of Object.keys(LIBRARY)) if (!placedL.includes(n) && LIBRARY[n].group !== 'modern') throw new Error(`layout ${n} has no kind`);   // the modern nine review as their templates
for (const id of placedT) if (!TEMPLATES.some(t => t.id === id)) throw new Error(`kind names unknown template ${id}`);
for (const n of placedL) if (!LIBRARY[n]) throw new Error(`kind names unknown layout ${n}`);

// ── sample media: templates/samples/* (build products of samples/make.mjs — nothing photographed, nothing downloaded) as
// data: URIs, bound to the image templates and layouts the way `cta` gets its `href`, so the sheet shows the image tool
// and the GIF playing. A template's media row is the `shot()` placeholder (cat-modern.mjs); a layout's is its `image` slot.
const MIME = { jpg: 'jpeg', png: 'png', gif: 'gif' };
export const SAMPLES = Object.fromEntries(fs.readdirSync(path.join(dir, 'samples')).filter(f => MIME[f.split('.').pop()])
  .map(f => [f, `data:image/${MIME[f.split('.').pop()]};base64,${fs.readFileSync(path.join(dir, 'samples', f)).toString('base64')}`]));
export const MEDIA = {   // slide id → [sample, alt, object-position]
  'image-hero-overlay': ['photo-1.jpg', 'A hillside at dusk under a low sun', 'center'],
  'image-split': ['photo-2.jpg', 'A harbour skyline at night, lights on the water', '60% 50%'],
  'annotated-shot': ['clip.gif', 'The events screen: a failed delivery retried and going green', 'left top'],
  'image-bullets': ['photo-2.jpg', 'A harbour skyline at night, lights on the water', '60% 50%'],
  'image-left': ['ui-shot.png', 'The events screen of an event-delivery dashboard', 'left top'],
  'image-right': ['photo-1.jpg', 'A hillside at dusk under a low sun', 'center'],
};
for (const [id, [f]] of Object.entries(MEDIA)) if (!SAMPLES[f]) throw new Error(`${id} binds a sample that is not in templates/samples: ${f}`);
const SHOT = 'linear-gradient(135deg,var(--box),var(--line))';   // the templates' media placeholder; the first such row takes the sample
const media = (id, e) => { const [f, alt, pos] = MEDIA[id]; const { bg, ...rest } = e; return { ...rest, img: SAMPLES[f], fit: 'cover', pos, alt }; };
const bind = (t) => { let done = false; return MEDIA[t.id] ? t.els.map(e => (!done && e.bg === SHOT && (done = true)) ? media(t.id, e) : e) : t.els; };

// ── sample content for the library layouts: one bound row per slot, by slot name, then by role
const CHART = { mark: 'bar', data: [{ label: 'Mon', value: 48 }, { label: 'Tue', value: 61 }, { label: 'Wed', value: 57 }, { label: 'Thu', value: 74 }], source: 'Desk log, one week' };
// sample content for the library layouts, by `layout.slot`, then by slot name, then by role. Every layout speaks for one
// of the same fictional companies the templates use (Tallyline, Fieldsense, Stride, Meridian Partners, Forage, Relay),
// each about a different subject, so the sheet reads as twenty-two slides rather than one slide repeated.
const TEXT = {
  // role / slot defaults (a layout below overrides them)
  supertitle: 'Section', title: 'A title that states the claim', body: 'Two sentences of body copy at most: what the reader should take from this slide, and why it matters now.',
  caption: 'Source · one line', label: 'the label', stat: '63%', number: '02',
  subtitle: 'One line under the title that says what the slide shows.', note: 'A note for the reader who has no speaker in the room.', source: 'Source · where the numbers came from', legend: '● this year  ● last year',
  // openers
  'cover.supertitle': 'Board update', 'cover.title': 'Tallyline, third quarter', 'cover.body': 'Forty new accounts, a second data center, and the first profitable month in September.', 'cover.caption': 'Board pack · October 2026',
  'cover-agenda-rail.rail-label': 'Agenda', 'cover-agenda-rail.total': '30 minutes', 'cover-agenda-rail.supertitle': 'Product review', 'cover-agenda-rail.title': 'Relay, week twelve', 'cover-agenda-rail.body': 'Decide which of the two retry designs ships in the next release.', 'cover-agenda-rail.caption': 'Presented by the platform team · for engineering leads',
  'cover-contents-column.column-label': 'In this deck', 'cover-contents-column.supertitle': 'Field trial', 'cover-contents-column.title': 'Fieldsense on twenty farms', 'cover-contents-column.body': 'What the trial measured, what it cost and what comes next.',
  'cover-agenda-strip.supertitle': 'Quarterly review', 'cover-agenda-strip.title': 'Stride, third quarter', 'cover-agenda-strip.body': 'Agree the three bets for the winter season.',
  'title.supertitle': 'Part three', 'title.title': 'The close, rebuilt',
  'section.number': '04', 'section.title': 'Go-to-market', 'section.body': 'Channels, pricing and the three accounts worth a visit.',
  'content.supertitle': 'Field notes', 'content.title': 'A title over an empty canvas', 'content.subtitle': 'The rows of the slide go here; this chrome is all the layout gives.', 'content.note': 'Bind only the chrome you need.', 'content.source': 'Source · your own', 'content.legend': '',
  'agenda.supertitle': 'Today', 'agenda.title': 'Five things in thirty minutes', 'agenda.subtitle': 'Questions at the end, or in the thread afterwards.', 'agenda.note': 'Times are a guide; the third item usually runs long.', 'agenda.source': 'Agenda · product review, week 12', 'agenda.legend': '',
  // text
  'statement.title': 'Every long meeting is a short memo nobody wrote.', 'statement.caption': 'the thesis',
  'quote.quote': 'We cut our produce bill by a fifth and the kitchen stopped calling six suppliers every morning.', 'quote.attribution': 'Head chef · Harbor Hotels',
  'two-cols.supertitle': 'Pricing', 'two-cols.title': 'Usage pricing against a flat seat', 'two-cols.subtitle': 'Two years, one account, the same product.', 'two-cols.left': 'Usage pricing keeps the entry cheap and small teams sign up on a card. The bill rises with traffic and finance cannot forecast it.', 'two-cols.right': 'A flat seat fixes the monthly cost and every spike is free. Small teams balk at the floor and a quiet quarter is paid for anyway.', 'two-cols.note': 'Both columns assume the same support tier and the same contract term.', 'two-cols.source': 'Source · billing data, 2024–2026', 'two-cols.legend': '',
  'two-cols-header.supertitle': 'Retention', 'two-cols-header.title': 'What changed when the reminder moved to 7 pm', 'two-cols-header.subtitle': 'A four-week product experiment.', 'two-cols-header.header': 'The reminder moved from 7 am to 7 pm; nothing else did.', 'two-cols-header.left': 'Morning runs held. The runners who left were the ones who never ran before work, and they now plan the night before.', 'two-cols-header.right': 'Evening runs rose within a week. Second-week retention climbed four points and the support inbox lost its notifications thread.', 'two-cols-header.note': 'The control group kept the morning reminder and the gap held through week four.', 'two-cols-header.source': 'Source · product analytics, 28 days', 'two-cols-header.legend': '',
  'bullets.supertitle': 'The close', 'bullets.title': 'Six things the month-end close waits on', 'bullets.subtitle': 'Every one of them is a person waiting for a file.',
  'bullets.b1': 'The bank feed posts overnight and is matched by nine.', 'bullets.b2': 'Card statements arrive on the third working day.',
  'bullets.b3': 'Two subsidiaries send their ledgers as spreadsheets.', 'bullets.b4': 'Balances between the two entities are agreed on a call, not in the ledger.',
  'bullets.b5': 'The accrual list is rebuilt by hand every month.', 'bullets.b6': 'Sign-off needs two directors and one of them travels.',
  'bullets.note': 'Four of the six are waits, not work: the close is a queue before it is a ledger.', 'bullets.source': 'Source · Tallyline close log, six months', 'bullets.legend': '',
  'comparison.supertitle': 'Connectivity', 'comparison.title': 'Cellular or radio for the field', 'comparison.subtitle': 'Sensor to dashboard, measured over a month.', 'comparison.left-head': 'Cellular', 'comparison.right-head': 'Radio', 'comparison.left': 'Two-minute readings, the same every day. Dead zones on three farms in ten. A SIM fee per unit.', 'comparison.right': 'Fifteen-minute readings, most of the delay at the gateway. No dead zones. One gateway per site.', 'comparison.note': 'Cellular wins on cadence; radio wins on cost.', 'comparison.source': 'Source · field trial, 20 sites', 'comparison.legend': '',
  // numbers
  'fact.stat': '4 days', 'fact.label': 'saved on the month-end close by matching payments on arrival', 'fact.body': 'The bank feed posts overnight. Matching it the same morning clears the queue before the close begins.',
  'stat.supertitle': 'Activity', 'stat.title': 'Most runs are logged on a Saturday', 'stat.subtitle': 'Weekend runs against the whole week.', 'stat.stat': '58%', 'stat.caption': 'of runs, Saturdays, last twelve months', 'stat.note': 'A Sunday challenge spreads the load across the weekend.', 'stat.source': 'Source · activity log, twelve months', 'stat.legend': '',
  'kpi-grid.supertitle': 'Dispatch', 'kpi-grid.title': 'The first month with the second hub', 'kpi-grid.subtitle': 'Three numbers, against the month before.', 'kpi-grid.body': 'More orders out before nine, fewer late runs, and the Saturday backlog is gone.', 'kpi-grid.note': 'Fuel cost rose in the same month and is outside these numbers.', 'kpi-grid.source': 'Source · dispatch log, March', 'kpi-grid.legend': '● March  ● February',
  'kpi-grid-4.supertitle': 'Platform', 'kpi-grid-4.title': 'The quarter, in four numbers', 'kpi-grid-4.subtitle': 'July to September, against last quarter.', 'kpi-grid-4.body': 'Events rose with the payments launch; the new region filled a week after it opened.', 'kpi-grid-4.note': 'The outage week is in the availability figure.', 'kpi-grid-4.source': 'Source · platform metrics, Q3', 'kpi-grid-4.legend': '● this quarter  ● last quarter',
  'chart.supertitle': 'Support desk', 'chart.title': 'Tickets climb through the week', 'chart.subtitle': 'Desk count, Monday to Thursday.', 'chart.takeaway': 'Thursday carries half again what Monday does; the second analyst belongs on Thursday.', 'chart.source': 'Source · desk log, one week', 'chart.legend': '● tickets',
  // diagrams
  'process-steps.supertitle': 'Engagement', 'process-steps.title': 'An engagement in four steps and six weeks', 'process-steps.subtitle': 'Kickoff on a Monday, handover six weeks later.', 'process-steps.body': 'Every step ends in a written decision; the work between them belongs to the client\'s own team.', 'process-steps.note': 'A larger team adds a week to the second step.', 'process-steps.source': 'Source · the engagement plan', 'process-steps.legend': '',
  'diagram.supertitle': 'Architecture', 'diagram.title': 'From the sensor to the dashboard', 'diagram.subtitle': 'Three parts, one radio link, no wiring.', 'diagram.caption': 'The sensor reports to the gateway; the gateway posts to the cloud, so the gateway takes the only power outlet.', 'diagram.note': '', 'diagram.source': 'Source · the system diagram', 'diagram.legend': '',
  'timeline.supertitle': 'Launch', 'timeline.title': 'One release, four dates', 'timeline.subtitle': 'Code freeze to store listing.', 'timeline.note': 'The gap between the second and third dates is the app review.', 'timeline.source': 'Source · the release plan', 'timeline.legend': '',
  // images
  'image-left.supertitle': 'Product', 'image-left.title': 'The events screen, rebuilt', 'image-left.subtitle': 'One queue, every endpoint, no tabs.', 'image-left.body': 'Failed deliveries sort to the top, a retry is one click, and the payload diff opens in place. Nothing to install.', 'image-left.note': 'Screenshot from the September build.', 'image-left.source': 'Source · Relay', 'image-left.legend': '',
  'image-right.supertitle': 'Route', 'image-right.title': 'The morning run in October', 'image-right.subtitle': 'Eleven stops, one hub, one driver.', 'image-right.body': 'Start at the hub, finish at the hub. The hotels are in the first hour; the rest is restaurants out along the valley road.', 'image-right.note': 'Chilled van, first farm gate before seven.', 'image-right.source': 'Source · dispatch', 'image-right.legend': '',
  // closers
  'cta.title': 'Start on a Monday.', 'cta.body': 'Two weeks inside your team and one written plan at the end.', 'cta.button-label': 'Book a working session',
  'end.title': 'Thank you', 'end.body': 'hello@example.com · Meridian Partners', 'end.caption': 'Slides made with decklet · MIT',
};
const ITEMS = ['Where we are', 'What shipped', 'What it cost', 'What is next', 'Questions'];
const STEPS = ['Kickoff', 'Discover', 'Design', 'Hand over'];
const MINUTES = [5, 8, 7, 5, 5];
const PANEL_FOOT = ['cover-agenda-rail', 'cover-contents-column', 'cover-agenda-strip', 'cover-front-page', 'cover-contents-page', 'cover-decision', 'cover-title-block', 'cover-presenter-panel', 'cover-margin-notes', 'cover-purpose-ask-footer', 'cover-description-column', 'cover-description-headline', 'cover-fact-ledger', 'cover-description-card', 'cover-ask-sticker', 'cover-three-bands', 'cover-section-rows', 'cover-two-anchors', 'cover-framed', 'memo', 'letter', 'brief-sheet'];
const REVIEWED = { supertitle: 'Close review', title: 'Tallyline close review', tagline: 'The month-end close in four days', description: 'Tallyline matches every payment on the day it arrives, so the month-end close starts with a clean ledger.',
  purpose: 'Decide whether to roll out to both subsidiaries.', ask: 'Approve the rollout', decision: 'Approve the rollout to both subsidiaries', 'decision-label': 'Decision asked today', meta: '30 minutes', masthead: 'Tallyline',
  greeting: 'Before we meet,', name: 'The finance systems team', presenter: 'R. Vance', 'presenter-label': 'Presenter', 'avatar-label': 'RV', caption: 'For the finance leads',
  'contents-label': 'Contents', 'about-label': 'About', 'purpose-label': 'Purpose', 'ask-label': 'Asking for', 'title-label': 'Subject' };
const FACTS = [['Purpose', 'Decide on the rollout'], ['Decision asked', 'Approve the rollout'], ['Length', '30 min'], ['Presenter', 'R. Vance'], ['Audience', 'Finance leads'], ['Sheet', '1 of 11']];
const NOTES = [['Purpose', 'Decide on the rollout.'], ['Decision asked', 'Approve both subsidiaries.'], ['Length', '30 minutes, five sections'], ['Presenter', 'R. Vance']];
const FIELDS = [['To', 'Finance leads'], ['From', 'The finance systems team'], ['Re', 'Tallyline close review'], ['Purpose', 'Decide on the rollout']];
const PAIRED = { fact: FACTS, note: NOTES, field: FIELDS };
const PAGES = [2, 4, 7, 9, 11];
const EVENTS = ['Code freeze', 'Beta out', 'Review passed', 'In the store'];
const DATES = ['Mar', 'May', 'Jun', 'Jul'];
const KPIS = {   // per layout, so the two grids speak for two companies
  'kpi-grid': [['640', 'orders a week'], ['3', 'late runs'], ['12 min', 'longest wait'], ['9', 'routes']],
  'kpi-grid-4': [['40M', 'events'], ['99.98%', 'delivered'], ['84 ms', 'median latency'], ['3', 'regions']],
};
const DELTAS = { 'kpi-grid': ['↑ 12%', '↓ 2', '↑ 4 min', 'new'], 'kpi-grid-4': ['↑ 12%', '↑ 0.01', '↓ 6 ms', '+1'] };
const PAIRS = { 'kpi-grid': [[571, 640], [5, 3], [8, 12]], 'kpi-grid-4': [[35.7, 40], [99.97, 99.98], [90, 84], [2, 3]] };   // [earlier, now]
const WEEK = [['Mon', 5], ['Tue', 6], ['Wed', 7], ['Thu', 6], ['Fri', 5], ['Sat', 58], ['Sun', 13]];   // share of runs, percent
// the layouts whose sample is words by nature (chrome, lists, text columns, a lead number told in words, numbered steps): the
// sheet marks their slides textOnly, the way a words template carries the mark in its definition
const WORDS = ['content', 'title', 'bullets', 'two-cols', 'two-cols-header', 'comparison', 'fact', 'process-steps'];
const fill = (name) => {
  const lay = LIBRARY[name];
  // `body` and b1…bn are alternatives (validate errors on the pair): the image layouts review as their paragraph, and the
  // `bullets` layout — which has no `body` — reviews as its six points. The `image-bullets` template shows the other half.
  const els = Object.entries(lay.slots).filter(([slot]) => slot !== 'legend' && TEXT[`${name}.${slot}`] !== '' && !(/^b\d$/.test(slot) && lay.slots.body) && !/-media$/.test(slot)).map(([slot, sl]) => {
    if (slot === 'image') return media(name, { slot });
    if (slot === 'chart') return { slot, chart: CHART };
    if (!sl.role) return { slot };                                        // paint: the slot carries it
    let m;
    if ((m = /^n(\d)$/.exec(slot))) return { slot, text: '0' + m[1] };
    if ((m = /^item(\d)$/.exec(slot))) return { slot, text: ITEMS[m[1] - 1] };
    if ((m = /^section(\d)$/.exec(slot))) return { slot, text: ITEMS[m[1] - 1] };
    if ((m = /^time(\d)$/.exec(slot))) return { slot, text: `${MINUTES[m[1] - 1]} min` };
    if ((m = /^page(\d)$/.exec(slot))) return { slot, text: sl.w < 60 ? String(PAGES[m[1] - 1]) : `Slide ${PAGES[m[1] - 1]}` };
    if ((m = /^(fact|note|field)(\d)(-label)?$/.exec(slot))) return { slot, text: PAIRED[m[1]][m[2] - 1][m[3] ? 0 : 1] };
    if (REVIEWED[slot] && TEXT[`${name}.${slot}`] == null && PANEL_FOOT.includes(name)) return { slot, text: REVIEWED[slot] };
    if ((m = /^step(\d)$/.exec(slot))) return { slot, text: STEPS[m[1] - 1] };
    if ((m = /^t(\d)$/.exec(slot))) return { slot, text: DATES[m[1] - 1] };
    if ((m = /^e(\d)$/.exec(slot))) return { slot, text: EVENTS[m[1] - 1] };
    if ((m = /^kpi(\d)-delta$/.exec(slot))) return { slot, text: DELTAS[name][m[1] - 1] };
    if ((m = /^kpi(\d)-label$/.exec(slot))) return { slot, text: KPIS[name][m[1] - 1][1] };
    if ((m = /^kpi(\d)$/.exec(slot))) return { slot, text: KPIS[name][m[1] - 1][0] };
    return { slot, text: TEXT[`${name}.${slot}`] ?? TEXT[slot] ?? slot };
  });
  if (name === 'diagram') {   // a figure inside the frame: three boxes, two connector rows (K16: the engine keeps air at both ends)
    const box = (x, t) => ({ id: t.toLowerCase(), x, y: 250, w: 200, h: 72, box: 1, role: 'H2', text: t });
    const link = (from, to) => ({ from, to, style: 'arrow', h: 2.5, bg: 'var(--fg)' });
    els.push(box(80, 'Sensor'), box(340, 'Gateway'), box(600, 'Dashboard'), link('sensor', 'gateway'), link('gateway', 'dashboard'));
  }
  // the number layouts draw their numbers (K10): each KPI tile gets its before/after pair on the metric's own scale, the
  // month or quarter the legend names on top in the line ink; the stat layout's share sits in its week of seven bars
  if (PAIRS[name]) PAIRS[name].forEach(([prev, now], i) => { const sl = lay.slots[`kpi${i + 1}`]; els.push(...pair(sl.x, 396, sl.w, prev, now, 22, 8)); });
  if (name === 'stat') WEEK.forEach(([d, v], i) => { const x = 60 + i * 120, h = Math.round(120 * v / 58);
    els.push(rect(x, 460 - h, 100, h, { bg: d === 'Sat' ? 'var(--accent)' : 'var(--line)', radius: 3 }), { x, y: 466, w: 100, role: 'Label', align: 'center', nowrap: 1, text: d }); });
  if (name === 'cta') for (const e of els) if (e.slot === 'button' || e.slot === 'button-label') e.href = 'https://example.com';
  return els;
};

// ── the styles section: six slides × every kit. The engine file supplies the neutral scale the sheet is built on.
const TPL = fs.readFileSync(path.join(dir, '..', 'template.html'), 'utf8');
const NEUTRAL_STYLES = JSON.parse(TPL.match(/\/\*DECK\*\/([\s\S]*?)\/\*\/DECK\*\//)[1]).styles, NEUTRAL = NEUTRAL_STYLES.roles;
const NEUTRAL_TOKENS = Object.fromEntries(TPL.match(/\/\*TOKENS\*\/(.*?)\/\*\/TOKENS\*\//)[1].split(';').map(t => t.replace(/^--/, '').split(':')));
export { KITS } from '../examples/styles/index.mjs';   // examples/styles/<name>/style.json, in sheet order
const BRAND = { warm: 'Hearthline', dark: 'Nightjar', 'graphite-amber': 'Kiln & Co', 'navy-blue': 'Harbourmark', display: 'Orbita',
  'ocean-ember': 'Tidemark', 'grove-maroon': 'Grove & Ash', 'cyan-charcoal': 'Voltline',
  'turquoise-midnight': 'Lagoon Works', 'liberty-red': 'Redstack', 'yellow-forest': 'Fernwood' };   // fictional; index notes only
export const STYLE_SLIDES = ['cover-hero', 'statement', 'benchmark-table', 'chart-column', 'process-flow-4', 'closing-cta'];
const kits = (density ? ORTHOGONAL : KITS).map(name => ({ name, ...JSON.parse(fs.readFileSync(path.join(dir, '..', 'examples/styles', name, 'style.json'), 'utf8')) }));
const PREFIXED = ['fg', 'muted', 'accent', 'card', 'box', 'line'];   // the tokens a slide's rows can name; bg and sel are chrome
const TOK = /var\(--(fg|muted|accent|card|box|line)\)/g;
// a template's rows, wearing one kit: every token it names becomes the kit's prefixed twin, every text row takes its role's
// colour from the kit (the role itself stays the sheet's — a style is deck-wide), plus the kit's weight, and its case when the
// kit cut that role at the sheet's size; a tile or box that relied on the CSS defaults is painted explicitly so it re-themes too.
const wear = (els, kit, layout) => {
  const pre = kit.name, tok = t => `var(--${pre}-${t})`, map = v => typeof v === 'string' ? v.replace(TOK, `var(--${pre}-$1)`) : v;
  const roleOf = r => r.role || (r.slot && layout && LIBRARY[layout].slots[r.slot] && LIBRARY[layout].slots[r.slot].role);
  // a chart row is expanded HERE, before the kit is worn: create() would expand it after, with the sheet's neutral accent baked in
  return els.flatMap(r => r.chart ? chartRows(r, NEUTRAL) : [r]).map(r => {
    const o = { ...r };
    for (const k of ['bg', 'bd', 'bt', 'br', 'bb', 'bl', 'color', 'html']) if (o[k] != null) o[k] = map(o[k]);
    const role = roleOf(o), t = role && kit.roles[role], n = role && NEUTRAL[role];
    if (t && (o.text != null || o.html != null)) {
      if (o.color == null) o.color = map(t.color);
      if (o.weight == null && t.weight !== n.weight) o.weight = t.weight;
      // case travels with the size it was cut for: graphite-amber's caps Title is 56px, and at the sheet's 64 it wraps into the body
      if (o.tt == null && t.size === n.size && (t.tt || 'none') !== (n.tt || 'none')) o.tt = t.tt || 'none';
    }
    if (o.tile && o.bg == null) { o.bg = tok('card'); if (o.bd == null) o.bd = `1px solid ${tok('line')}`; }
    if (o.box && o.bg == null) { o.bg = tok('box'); if (o.bd == null) o.bd = `1.5px solid ${tok('accent')}`; }
    return o;
  });
};
// a styled slide: the backdrop first, the template's rows wearing the kit, then the L4 foot line — `style · warm · cover-hero`,
// in the kit's muted ink (the one paint the band may take), never geometry
const sslide = (t, kit) => ({ name: `style-${kit.name}-${t.id}`, layout: t.layout || undefined, textOnly: t.textOnly,
  els: [{ x: 0, y: 0, w: 960, h: 540, bg: `var(--${kit.name}-card)`, over: 1 },   // the slide wears the kit's ground
    ...wear(scale(t.els, 1), kit, t.layout), { override: 'foot', text: `style · ${kit.name} · ${t.id}`, color: `var(--${kit.name}-muted)` }] });
const STYLES = { id: 'styles', name: 'Styles', note: 'The same six slides under every kit in examples/styles — a palette per slide through prefixed tokens, the kit\'s weight and case per row. The type scale is deck-wide: build with --style to see a kit\'s faces.' };

// ── the deck
const FULL_BLEED = ['image-hero-overlay', 'image-split'];   // the photo owns the corner: no foot line; the engine's pin stands in for the counter
// the foot line may take the ONE paint a slide's ground forces on it (cover-split's accent panel owns the left foot, so the line wears
// the panel's own label colour); geometry never — the counter stays where the master puts it
const FOOT_PAINT = { 'cover-split': { color: 'var(--card)', op: 0.7 } };
// a template whose own chrome owns the left of the band (a rail, a foot mark) carries `foot: {x, w}`: the source line
// starts clear of it. Geometry of the COUNTER is untouched — its corner is pinned to w − margin on every slide.
const foot = (source, id, t) => ({ override: 'foot', text: `${source} · ${id}`, ...(t && t.foot ? t.foot : {}), ...(FOOT_PAINT[id] || {}) });
const divider = (k, i, n = k.templates.length + k.layouts.length) => ({ name: `kind-${k.id}`, layout: 'title', textOnly: true, els: [{ slot: 'supertitle', text: `${String(i + 1).padStart(2, '0')} · ${n} slides` }, { slot: 'title', text: k.name }, { x: 60, y: 400, w: 700, role: 'Body', color: 'var(--muted)', text: k.note }, foot('kind', k.id)] });
// a words template's slide carries its textOnly mark (the coverage gate's opt-out). A list of companies shows its marks: the
// sheet fills proof-strip's media keys with monogram chips ({logo: ''}, initials from each name) as a `template:` slide, so
// create() draws them the way a deck that fills m1..m5 gets them — the logo twin of MEDIA's photos above
const MARKS = { 'proof-strip': { logo: '' }, 'three-up-cards': { logo: '' } };
const marked = t => Object.fromEntries([...t.media.map((_, i) => ['m' + (i + 1), MARKS[t.id]]), ...templateKeys(t.id).filter(k => k.role === 'source').map(k => [k.key, k.text])]);
const tslide = (t) => ({ name: t.id, layout: t.layout || undefined, hide: FULL_BLEED.includes(t.id) ? ['foot'] : undefined, textOnly: t.textOnly,
  ...(MARKS[t.id] ? { template: t.id, layout: undefined, fill: marked(t) } : {}),
  els: [...(MARKS[t.id] ? [] : scale(bind(t), 1)), ...(FULL_BLEED.includes(t.id) ? [] : [foot('template', t.id, t)])] });
const footless = (n) => FULL_BLEED.includes(n) || PANEL_FOOT.includes(n);
const lslide = (n) => ({ name: `layout-${n}`, layout: n, textOnly: WORDS.includes(n) || undefined, hide: footless(n) ? ['foot'] : undefined, els: [...fill(n), ...(footless(n) ? [] : [foot('layout', n)])] });
const index = [];
const slides = [];
for (const [i, k] of KINDS.entries()) {
  const ts = TEMPLATES.filter(t => k.templates.includes(t.id) && (!only || only.includes(t.id)) && (!density || t.density === density));
  const ls = k.layouts.filter(n => (!only || only.includes(n)) && (!density || LIBRARY[n].density === density));
  if (!ts.length && !ls.length) continue;
  slides.push(divider(k, i));
  for (const t of ts) { slides.push(tslide(t)); index.push({ kind: k.id, source: 'template', id: t.id, name: t.name, tier: t.tier, cat: t.cat, note: t.note }); }
  for (const n of ls) { slides.push(lslide(n)); index.push({ kind: k.id, source: 'layout', id: n, name: `Layout — ${n}`, tier: 'library', cat: LIBRARY[n].group, note: LIBRARY[n].use }); }
}
if (!only) {
  slides.push(divider(STYLES, KINDS.length, kits.length * STYLE_SLIDES.length));
  for (const kit of kits) for (const id of STYLE_SLIDES) {
    const t = TEMPLATES.find(x => x.id === id);
    slides.push(sslide(t, kit));
    index.push({ kind: 'styles', source: 'style', style: kit.name, id, name: `${t.name} — ${kit.name}`, tier: t.tier, cat: kit.name, note: `${BRAND[kit.name]} · examples/styles/${kit.name}/style.json` });
  }
}
const model = {
  title: density ? `decklet ${density} library` : 'decklet slide library',
  w: 960, h: 540,
  styles: { margin: 60 },
  spell: { ignore: ['tallyline', 'fieldsense', 'northwind', 'halcyon', 'oakline', 'brightmoor', 'castellan', 'meridian',
    'api', 'barcode', 'bento', 'cta', 'decklet', 'dedup', 'donut', 'gantt', 'harvey', 'heatmap', 'kpi', 'marimekko', 'pareto', 'rollout', 'screenshotted', 'venn', "else's"] },
  draft: 1,   // the sheet shows stand-in marks; validate errors on `placeholder` in any deck without this   // the invented company names; every other word is in the dictionary
  // `title` and `content` come from the library (the templates were cut on the same geometry)
  master: [ { id: 'foot', footer: 1, x: 60, y: 506, w: 340, role: 'Label', text: density ? `decklet · ${density}` : 'decklet library' } ],
  slides,
};
fs.writeFileSync(path.join(dir, `${stem}.model.json`), JSON.stringify(model, null, 1));
fs.writeFileSync(path.join(dir, `${stem}.index.json`), JSON.stringify(index, null, 1));
// the sheet's style: the neutral tokens the deck is built on, then every kit's tokens under its prefix (create --style)
const tokens = { ...NEUTRAL_TOKENS };
for (const kit of kits) for (const t of PREFIXED) tokens[`${kit.name}-${t}`] = kit.tokens[t];
fs.writeFileSync(path.join(dir, `${stem}.style.json`), JSON.stringify({ tokens, pad: NEUTRAL_STYLES.pad }, null, 1));   // pad too: a style's pad replaces the template's
console.log(`${index.length} library slides (${index.filter(r => r.source === 'template').length} templates + ${index.filter(r => r.source === 'layout').length} layouts + ${index.filter(r => r.source === 'style').length} styled) in ${KINDS.length + (only ? 0 : 1)} kinds → templates/${stem}.model.json`);

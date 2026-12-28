// decklet doc-split gate (ROADMAP U7) — SKILL.md is the authoring path and nothing else. The editor reference, the chart
// row, the connector shapes, the figures and the worked examples live under docs/ and are LINKED from it, so an agent
// reads ~7,000 words to build a deck and follows one link when it needs the rest. A section that walks off without a
// link is the failure this gate exists to catch.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {CGAP} from '../lib/connector.mjs';
import {GAP} from '../lib/logo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const words = f => read(f).split(/\s+/).filter(Boolean).length;

const BUDGET = 7550;

test('skill: SKILL.md stays inside the authoring budget', () => {
  const n = words('SKILL.md');
  assert.ok(n <= BUDGET, `SKILL.md is ${n} words (budget ${BUDGET}) — move a reference to docs/ instead of growing it`);
});

test('skill: every docs/ reference exists and is linked from SKILL.md', () => {
  const doc = read('SKILL.md');
  for (const f of ['editor.md', 'charts.md', 'connectors.md', 'figures.md', 'examples.md', 'import-html.md', 'verify.md', 'building.md', 'design.md', 'writing.md']) {
    assert.ok(fs.existsSync(path.join(root, 'docs', f)), 'docs/' + f + ' exists');
    assert.ok(doc.includes(`(docs/${f})`), 'SKILL.md links docs/' + f);
    assert.ok(words('docs/' + f) > 80, 'docs/' + f + ' carries the text, not a stub');
  }
});

test('skill: the words come before the plan, with a prose check and a door for a host with a copy agent (#152)', () => {
  const doc = read('SKILL.md'), step = doc.slice(doc.indexOf('### Step 0'), doc.indexOf('### Step 1'));
  assert.ok(doc.indexOf('## INPUTS') < doc.indexOf('### Step 0') && step.length > 0, 'the writing step sits between the research and the plan');
  for (const re of [/copy\.md/, /prose check/, /\(docs\/writing\.md\)/, /copy agent/]) assert.match(step, re);
  const guide = read('docs/writing.md');
  for (const re of [/## 2\. The prose check/, /One claim per slide/, /unit, a period and a source/, /cut words or split the slide/]) assert.match(guide, re);
  assert.match(read('docs/building.md'), /writing\.md/, 'the build loop starts from the words');
  assert.match(doc.slice(doc.indexOf('## START HERE'), doc.indexOf('\n---\n', doc.indexOf('## START HERE'))), /\(docs\/writing\.md\)/, 'START HERE names the step');
  assert.doesNotMatch(doc, /before any copy/, 'nothing else asks for the plan before the words');
});

test('skill: the moved rules are still written down somewhere', () => {
  const editor = read('docs/editor.md');
  for (const re of [/File System Access/, /amber/, /⌘S/, /Versions:/, /contact sheet/i, /Report a bug/, /prefers-reduced-motion/, /bin\/edits\.mjs/]) assert.match(editor, re, 'editor: ' + re);
  for (const re of [/start at zero/, /max label/, /[Dd]irect value labels/, /dashed/, /60%/, /annotations/]) assert.match(read('docs/charts.md'), re, 'charts: ' + re);
  for (const re of [/orthogonal/, /96px/, /control point/i, /fan-out/i, /waive/]) assert.match(read('docs/connectors.md'), re, 'connectors: ' + re);
  for (const re of [/diagramSlide/, /figure-decision/, /figure-layers/, /fits\(run, text\)/, /Y\(tops\)/]) assert.match(read('docs/figures.md'), re, 'figures: ' + re);
  assert.match(read('docs/import-html.md'), /import-html\.mjs/);
  for (const re of [/MANIFEST\.md/, /must-include/i, /second pass/i, /lower 40%/, /spell\.ignore/]) assert.match(read('docs/building.md'), re, 'building: ' + re);
  const verify = read('docs/verify.md');
  for (const re of [/ink through text/, /straddling a container/, /arrow head inside a fill/, /text over text/, /occlusion/, /Containment is not collision/, /## Thresholds/, /0 errors \(0 warnings with `--strict`\)/, /< 0\.5%/]) assert.match(verify, re, 'verify: ' + re);
  for (const re of [/quarterly-update/, /launch-carousel/, /one-pager/]) assert.match(read('docs/examples.md'), re, 'examples: ' + re);
});

test('skill: SKILL.md keeps the authoring rules the split must not take with it', () => {
  const doc = read('SKILL.md');
  assert.match(doc, /rise.*fade.*pop.*wipe/s, 'the four motion words');
  assert.match(doc, /Entry only/, 'and the entry rule');
  assert.match(doc, /A template carries its own density and \*\*overrides the deck's\*\*/, 'DENSITY states the override (U7.2)');
  assert.match(doc.slice(doc.indexOf('## TEMPLATE LIBRARY')), /is \*\*reading\*\*/, 'TEMPLATE LIBRARY says which templates are reading (U7.2)');
  assert.match(doc, /\| `slides` \|/, 'the formats table shows the supported format');
  assert.ok(/[Nn]ine more are \*\*experimental\*\*/.test(doc), 'and names the experimental rest in one line');
  assert.ok(!/^## (CHART ROW|CONNECTORS|GIFS AND IMAGES)/m.test(doc), 'the moved sections are gone from SKILL.md');
  assert.match(doc, /an animated GIF plays as-is/, 'the GIF rule folded into GRAPHICS');
});

test('skill: README, llms.txt and the package manifest name the docs set', () => {
  assert.match(read('README.md'), /docs\/editor\.md/, 'README points at the editor reference');
  assert.match(read('llms.txt'), /docs\/editor\.md/, 'llms.txt lists it');
  assert.ok(JSON.parse(read('package.json')).files.includes('docs'), 'docs/ ships in the package');
});

// ROADMAP S4 — one front door. The block ROUTES: the commands in order, the two catalogues, and a question-to-page
// list. It must not restate a rule; a summary of the contract invites skimming the contract (the 30-deck study scored
// a summarised skill BELOW baseline). So this gate holds shape and links, never wording.
test('skill: START HERE is the front door, above INPUTS, twelve lines at most', () => {
  const doc = read('SKILL.md');
  const at = doc.indexOf('\n## START HERE\n');
  assert.ok(at > -1, 'SKILL.md carries a ## START HERE block');
  assert.ok(at < doc.indexOf('\n## INPUTS'), 'START HERE sits above INPUTS');
  assert.ok(at < doc.indexOf('\n## PROCESS'), 'and above PROCESS');
  assert.ok(doc.slice(0, at).includes('# decklet — agent authoring skill'), 'directly under the title');

  const block = doc.slice(at + 1).split(/\n---|\n## /)[0];
  const lines = block.split('\n').filter(l => l.trim());
  assert.ok(lines.length <= 12, `START HERE is ${lines.length} lines (max 12) — route, do not explain`);

  // the sequence, in order, as commands
  const seq = ['bin/new.mjs', 'bin/finalize.mjs', 'bin/validate.mjs', 'bin/create.mjs', 'bin/verify.mjs'];
  let cursor = 0;
  for (const cmd of seq) {
    const i = block.indexOf('node ' + cmd, cursor);
    assert.ok(i > -1, `START HERE runs ${cmd}`);
    cursor = i;
  }
  assert.match(block, /--strict/, 'and gates with --strict');
  for (const m of block.matchAll(/bin\/[\w-]+\.mjs/g)) {
    assert.ok(fs.existsSync(path.join(root, m[0])), `START HERE names ${m[0]}, which exists`);
  }
  assert.match(block, /--layouts/, 'names the layout catalogue');
  assert.match(block, /--templates/, 'names the template catalogue');
  assert.match(block, /FINALIZE PASS/, 'says a first pass is half the job');

  // every page it points at resolves, and the five questions are routed
  for (const [q, page] of [[/figure/i, 'figures.md'], [/chart/i, 'charts.md'], [/verify/i, 'verify.md'],
                           [/editor/i, 'editor.md'], [/example|model/i, 'examples.md'], [/building|pass/i, 'building.md']]) {
    assert.match(block, q, 'START HERE routes ' + page);
    assert.ok(block.includes(`(docs/${page})`), 'START HERE links docs/' + page);
  }
  for (const m of block.matchAll(/\(docs\/([\w.-]+)\)/g)) {
    assert.ok(fs.existsSync(path.join(root, 'docs', m[1])), `docs/${m[1]} exists`);
  }
});

// v0.12.0 (FRICTION F7): the plan names a visual per slide and the companies that need logos; the image budget scales with
// the deck type instead of "one image per slide, the file under ~1 MB"; every row the logo program landed is in the contract.
test('skill: the plan names a visual per slide, and GRAPHICS budgets images by deck type', () => {
  const doc = read('SKILL.md');
  const step1 = doc.slice(doc.indexOf('### Step 1'), doc.indexOf('### Step 2'));
  assert.match(step1, /visual/, 'Step 1 plans a visual column');
  assert.match(step1, /one non-text/, 'one non-text visual per slide');
  assert.match(step1, /deck\.entities/, 'and lists the companies that need logos');
  assert.match(step1, /decklet-assets/, 'and fetches them');
  const gfx = doc.slice(doc.indexOf('## GRAPHICS'), doc.indexOf('## MASTER'));
  assert.doesNotMatch(gfx, /one per slide, never stretched/, 'the one-image-per-slide rule is gone');
  assert.match(gfx, /several MB/, 'a landscape deck may run several MB');
  assert.match(gfx, /asset table/, 'the asset table keeps repeats cheap');
  assert.match(gfx, /\*\*Logos\*\*/, 'GRAPHICS has a Logos kind');
});

test('skill: the model contract carries logo, assets, entities, after, hbar, media keys and the ink rule', () => {
  const doc = read('SKILL.md');
  for (const re of [/^\| `logo` \|/m, /^\| `assets` \|/m, /^\| `entities` \|/m, /^\| `after` \|/m, /'#id'/, /`contain`/, /mark:'hbar'/,
                    /`m1…mn`/, /`<item>-media`/, /all of Lucide/, /Ink is a rule/]) assert.match(doc, re, String(re));
  assert.ok(doc.includes('(docs/assets.md)') && doc.includes('(docs/logo.md)'), 'links the asset and logo references');
});

// v0.13.0 (K6, K9, K10, K12, K17, K18, K19): SKILL.md routes an executive summary and market numbers to graphics, the plan
// names a graphic per slide, every listed company carries its real logo, and the hand-off is the HTML file alone.
test('skill: v0.13.0 routes summaries and numbers to graphics and hands off HTML only', () => {
  const doc = read('SKILL.md');
  const step1 = doc.slice(doc.indexOf('### Step 1'), doc.indexOf('### Step 2'));
  assert.match(step1, /names the graphic/, 'the plan names the graphic per slide');
  assert.match(step1, /icon is decoration/, 'an icon is decoration, not the visual');
  assert.doesNotMatch(doc, /naming a `layout` or `template` is exempt/, 'the retired layout/template exemption is gone');
  assert.match(doc, /`textOnly: true`/, 'a words slide says textOnly');
  assert.match(doc, /market numbers?[^\n]*`area-bubbles`[^\n]*`waffle`[^\n]*`range-bar`/i, 'market numbers route to the proportional templates');
  assert.match(doc, /executive summary[^\n]*`exec-summary`[^\n]*60 words[^\n]*graphic/i, 'the exec summary is capped at 60 words and draws a graphic');
  assert.match(doc, /kind: 'summary'/, 'kind summary is in the contract');
  assert.match(doc, /real logo/, 'every listed company needs its real logo');
  assert.match(doc, /missed:[^\n]*--domain[^\n]*never ship a monogram/, 'a missed logo gets --domain or a file, never a monogram');
  assert.match(doc, /style: 'arrow'\|'dashed'\|'blocked'/, 'connector rows are documented');
  assert.match(doc, /footer holds the page count; any other word there is your choice/, 'the footer is not prescribed');
  assert.match(doc, /It is one line/, 'the one-line foot is documented');
  assert.doesNotMatch(doc, /footer naming the deck/);
  assert.match(doc, /HTML file only[^\n]*PDF only when (asked|the human asks)/, 'hand-off is the HTML file; a PDF only when asked');
  assert.match(doc, /129 finished slides/, 'the template count is current');
});

test('skill: the sentences a blind reader misread say what the code does', () => {
  const doc = read('SKILL.md'), editor = read('docs/editor.md'), row = name => doc.split('\n').find(l => l.startsWith(`| \`${name}\` |`));
  assert.ok(row('gap').includes(`\`10\`; connector row \`styles.gap\`, else ${CGAP}; logo row ${GAP}`), 'gap names its default for each kind of row');
  assert.match(row('chart'), /`hbar` alone[^.]*`sort`[^.]*`highlight: true` on one datum/, 'highlight sits on one datum, and like sort works on hbar alone');
  for (const [name, text] of [['SKILL.md', doc], ['docs/editor.md', editor]]) assert.doesNotMatch(text, /`rise` \([^)]*default/, `${name}: a row with no anim does not move`);
  assert.match(doc, /`node bin\/serve\.mjs deck\.html --checkout --by <[^>]+>`[^.]*read-only[^.]*exit 1[^.]*retry[^\n]*`--checkin`/, 'checkout is one sentence in the contract');
  for (const [name, text] of [['SKILL.md', doc], ['docs/editor.md', editor]]) for (const l of text.split('\n').filter(l => /^node bin\/create\.mjs .*--from deck\.html/.test(l))) assert.match(l, /--style/, `${name}: a rebuild without --style loses the look`);
});

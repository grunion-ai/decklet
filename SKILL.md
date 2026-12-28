---
name: decklet
description: Author presentations, carousels and one-page documents as a decklet JSON model and build them into ONE self-contained, editable HTML file — zero dependencies, zero network, verified layout. Use when asked to "make a deck / slides / presentation / carousel / one-pager" from any content (outline, notes, markdown, transcript, data), when converting finished HTML pages into an editable deck, or when a deck must be brand-true and hand-editable by a human afterwards. Not for interactive web apps or PPTX/Google Slides output.
triggers:
  - make a deck
  - build slides
  - presentation from these notes
  - turn this into a carousel
  - one-pager from this doc
  - editable deck, single html
  - convert these html mockups into a deck
---

# decklet — agent authoring skill

You produce a **model** (JSON). The toolchain produces a **deck** (one `.html` file) that a human can drag, retype, present and print.

## START HERE

    node bin/new.mjs --out model.json --slides 8 --density reading
    node bin/finalize.mjs model.json [--style style.json] --out deck.html --format slides

`new` also writes `MANIFEST.md`, the brief checklist: each fact that must land (a must-include) and the slide that carries it. Fill it before the model. `finalize` runs `validate --strict`, `create` and `verify --strict` with one style, stops at the first failure and writes the receipt, `deck.finalize.json`: each stage, its result and the deck's hash. `node bin/finalize.mjs --check deck.html` says whether the file on disk is the one that passed. To diagnose one stage, run `node bin/validate.mjs`, `node bin/create.mjs` or `node bin/verify.mjs` (Steps 3 to 5).

`node bin/validate.mjs --layouts` prints every slot box and free band, `--templates` every fill key, `--suggest "<content>"` the five that fit.
`FINALIZE PASS` means all three stages passed. The first is half the job. For the second pass, open every PNG in `verify-out/`, tick it against `MANIFEST.md`, fix the model and run `finalize` again ([docs/building.md](docs/building.md)). That `FINALIZE PASS` is the word for done.

- before the plan: the words → [docs/writing.md](docs/writing.md); how a deck should look → [docs/design.md](docs/design.md)
- a figure → [docs/figures.md](docs/figures.md); a chart → [docs/charts.md](docs/charts.md)
- logos, screenshots, the asset table → [docs/assets.md](docs/assets.md), [docs/logo.md](docs/logo.md)
- what `verify` measures → [docs/verify.md](docs/verify.md)
- the editor, PDF, versions → [docs/editor.md](docs/editor.md)
- worked models → [docs/examples.md](docs/examples.md)

---

All commands run from the repo root with plain Node ≥ 22. Installed as a Claude Code plugin, the repo root is `${CLAUDE_PLUGIN_ROOT}`; installed with `npx skills add`, it is the skill's own directory. `verify`, `pdf`, `export`, `import-html`, `measure-cw` and `assets shot` need the optional `playwright` devDependency. Without it `verify` measures no slide, prints `skipped` and still ends in `VERIFY PASS`; `finalize` ends in `FINALIZE FAIL`.

---

## INPUTS

### 1. Content: anything
Outline, markdown, meeting notes, a transcript, a spreadsheet, a brief; finished HTML pages: [docs/import-html.md](docs/import-html.md). You distil it; nothing is pasted verbatim. One idea per slide. Numbers become marks drawn to scale, lists become rows on hairlines, sequences become steps joined by arrows, comparisons become the same rows in two columns.
**Keep `research.md` beside the model:** a row per figure with its document, link and retrieval date. A number the person gave you says `brief` where the link goes, one you worked out `derived`. Name the file in the model as `research`, and `validate` warns on every figure a slide shows that it does not list ([docs/research.md](docs/research.md)). A source line names the document, never a category.

### 2. Format: one of
| format | canvas (model px) | print page | status |
|---|---|---|---|
| `slides` | 960×540 (or 1600×900 via `--space 1600x900`) | Letter, slide zoomed to page width | **supported** |

Nine more are **experimental**, same model: `carousel` (1080×1080), `carousel-4x5` (1080×1350), `document-letter` / `document-a4` and their `-landscape` pairs, `slides-4x3` (960×720), `story` (1080×1920), `poster-a3` (1123×1587). The library is cut for 960×540 and stretches on the rest.

Experimental means: sizing, editing and PDF work, but **text does not flow across pages**, so split a document into fixed pages yourself; on non-16:9 canvases define the deck's own layouts or draw free rows.

### 3. Style: a style guide, an inferred brand, or the neutral scale
`style.json` = `{tokens, roles, pad}` (STYLE CONTRACT below). Obtain it in this order:
1. **Style guide / brand file given** → map its palette to `tokens`, its type scale to the eight `roles`. Fonts must be installed on the viewer's machine or be system stacks — the deck loads no webfonts. Put the brand font first, a system fallback after.
2. **URL or screenshots given** → infer the slide colour (token `card`), the colour around the slide (`bg`), the text (`fg`), the quiet text (`muted`), one `accent` and a hairline (`line`). Headline family (serif/sans/mono), body family. Build `tokens` + `roles` from that.
3. **Nothing given** → omit `--style`: the deck wears the neutral scale, the engine's built-in dark look.

Eleven kits ship ready to copy in `examples/styles/<name>/style.json`, listed in `examples/styles/index.mjs`. Each is complete: eight tokens, eight roles, system fonts. Copy one, change the tokens, keep the roles.

Sizes in `roles` are **model pixels** for the chosen canvas: 960-wide ×1, 1600-wide ×1.67, 1080 carousel ×1.9 (viewed small), 816 document ×0.75.

---

## PROCESS

### Step 0 — the words, before any layout
Before you fill the model that `bin/new.mjs` wrote, write `copy.md` beside it: one section per slide with its title, words, proof and source. Put it through the prose check in [docs/writing.md](docs/writing.md), or give this step to your host's copy agent. Plan only once it passes.

### Step 1 — slide plan (write it down before any JSON)
Read [docs/design.md](docs/design.md) first: fifteen rules for how a deck looks. For each slide: `name · layout or template · supertitle · title · visual · body elements (kind + count)`. **The visual is one non-text thing per slide** (a logo group, an image, a chart, a figure, a proportional mark), and the plan names the graphic per slide. An icon is decoration, not the visual; so are a chip, one bar, a lone logo and a Stat row. `validate` (the coverage gate) warns on any slide of three or more text rows whose graphic covers under ~8% of the content box, templates and layouts included; a slide that is words on purpose sets `textOnly: true` (covers, sections, statements, quotes, agendas and closers are words by kind). Route an executive summary and market numbers to their graphic templates (TEMPLATE LIBRARY), never to a row of stat tiles.
**List every company the deck names** in `deck.entities`, and give every listed company its real logo. Fetch the files with `decklet-assets` (`node bin/assets.mjs`) before Step 2; when it prints `missed:`, rerun with `--domain` or supply the file, and never ship a monogram for a known company. Cap: the word cap of the slide's density (DENSITY), 5 bars per chart, 4 stops per flow. A content-slide title is one line at `H1`; a cover or closing headline uses `Title`, two lines at most.

### Step 2 — model rows
Discipline, in order of importance:
- **Role discipline.** Every text row has a `role` (or a `slot` whose layout slot has one). A row never sets `font`, `size`, `lh`, `ls` or `mono`: the validator rejects it, the engine ignores it. Rows may set `weight`, `color`, `tt`, `italic`, `align`.
- **Slot discipline.** Supertitle and title geometry lives in `layouts.<name>`; the slide row is `{slot:'title', text:'…'}` with no x/y/w. Define one layout per slide family (`title`, `content`; add `section`, `two-col` as needed).
- **Master discipline.** Anything that appears on every slide (footer, rule, mark) is a `master` row, once (§ MASTER layer). Exactly one master row has `footer:1` and carries the page counter: `{id:'foot', footer:1, right: 60, y: 506, w:'auto', role:'Label', nowrap:1}`. Never type `3 / 9` into a row.
- **Text-fit.** A label that must stay on one line gets `nowrap:1` and enough `w` (≈ `cw` × size × chars — the role's measured glyph width, 0.46 for the neutral sans, 0.69 for the mono Label), or `w:'auto'` to hug. Chips/pills: `w:'auto'` + `p:'chip'` (+ `bg`/`bd`/`radius`); one that sits on a right edge takes `right:` instead of `x`. Body copy gets a `w` that yields ≤ 3 lines at the role's size.
- **Charts are rows.** Write the data in one `chart` row; `create` draws it as bars, lines, dots and `Label` rows by the drawing rules. A ranking is `mark:'hbar'`.
- **Images are assets.** `node bin/assets.mjs logo "Xometry" --out assets/` (also `shot <url>`, `monogram <name>`) writes the file and its `{aspect, plate}` into `assets/manifest.json`. Put each file once in `deck.assets` and name it `'#id'` wherever it appears. A logo with its name is one `logo` row ([docs/logo.md](docs/logo.md)); a list template takes one per item (`m1…mn`).
- **Cards are painted, not nested.** A card is a painted rect — `{x,y,w,h,bg,bd,radius}` — with text rows drawn over it at their own canvas x/y, each moving alone. Put the paint row first (row order is z-order). There is no `group` key.
- **Colour.** Use `var(--accent)`, `var(--fg)`, `var(--muted)`, `var(--line)`, `var(--card)` so a style swap re-themes the deck.

### Step 3 — validate (no browser)
```
node bin/validate.mjs model.json --style style.json [--strict] [--json]   # 0 errors required; read every warning, --strict fails on them
```
**`finalize` hands both stages one style.** Run alone, `validate` needs the `--style` you give `create`, or it measures the neutral scale and passes overflow `verify` then fails on. `--json` prints each finding with a short code (`fit/nowrap-width`), its row and the usual fix; [docs/verify.md](docs/verify.md#diagnostic-codes) lists the code families.

**`--strict` is the pre-hand-off gate.** A `nowrap` width warning is the fit `verify`'s parity check measures in the browser, so fix it in the model (shorten, widen, or `w:'auto'`) before you create. Fix every warning `--strict` fails on, or write the reason into the hand-off note. Width is estimated from an average glyph (`MMMWWWMM` renders twice its estimate), so a silent `validate` is not a pass: Step 5 is mandatory.

### Step 4 — create
```
node bin/create.mjs --model model.json [--style style.json] --out deck.html --format slides [--space 1600x900] [--title "…"] [--from prev.html] [--view-only] [--pptx]
```
Refuses an invalid model (`--force` to override while iterating). Stamps `deck.id`, `deck.rev`, and a deterministic `slide.id`/row `id` (`s1… / r1…`) wherever one is missing, so the same model builds byte-identically.

**Revising a deck a human has touched — `--from` is mandatory.** The file fences its data in comments: `/*DECK*/` holds the model, `/*TOKENS*/` the colours, `/*LOG*/` the human's edits. Run, in this order:
```
node bin/edits.mjs deck.html                       # 1. READ what the human changed
node bin/create.mjs --model model.json [--style style.json] --out deck.html --from deck.html   # 2. write the new version
node bin/verify.mjs deck.html                      # 3. verify the result
```
`--from` inherits the deck id and the slide/row ids and replays every logged edit onto the new build; where you both changed a value, the human's wins. One exception: an edit that an open page had not written to the file when you rebuilt. Your value stays and `bin/edits.mjs` prints both, so ask before you drop theirs. Full flow: [docs/editor.md](docs/editor.md#revising-an-edited-deck).

### Step 5 — verify (mandatory)
```
node bin/verify.mjs deck.html [--refs shots/] [--out verify-out/] [--threshold 0.5] [--strict] [--before last.html]
```
- **Contract**, always: the rules `validate` checks, run again on the built deck.
- **Air**, always, in `validate`, with no browser: the `gap` gate below.
- **Layout parity**, always (needs Playwright): no text row overflows its box, every `nowrap` row renders one line, every element is inside the canvas, **no painted row is drawn through a text row**, zero page errors.
  Five collision shapes fail it: **ink through text**; **text straddling a container**; **an arrow head inside a fill** (aim at the edge with `to:`); **text over text**; **text under paint** (printed as `occlusion`; reorder `els`, paint first). Containment is not collision, and `over:1` opts a row out of all five. Ink is a rule (one side ≤ 4px or 6:1) or a dot (≤ 12px).
- **AE pixel diff**, with `--refs` only: [docs/verify.md](docs/verify.md).

`verify-out/` (`finalize --verify-out <dir>` moves it) holds one PNG per slide and `results.json`: each fault with its code, slide and row. Fix the model, re-run and attach `results.json`.

**`look` lines are advice.** Each names a slide that breaks a design rule and never fails the deck. Fix them, then open every PNG. On a revision `--before last.html` lists the slides that changed.

**When the engine is wrong**, report it and say so in the hand-off rather than working around it: `node bin/bug.mjs deck.html --category looks --desc "what happened"` (or `respond`, `save`, `crash`) prints a mail that never holds the deck's words. A person presses **Report a bug** in the deck ([docs/editor.md](docs/editor.md#reporting-a-bug)).

### Step 6 — hand-off notes for the human editor
Hand off the HTML file only: make a PDF only when the human asks for one (the deck writes its own with ⤓, an agent runs `node bin/pdf.mjs deck.html`). Say, in this order:
1. Where the file is; it opens from disk in any browser. On a phone or a tablet it opens as a viewer (swipe, tap the edges, **Slides**, **Export**) and nobody can edit it there.
2. **The editor:** [docs/editor.md](docs/editor.md). Quote the lines that matter (⌘S writes the file in Chrome/Edge, a copy in Safari; ⤓ writes the PDF; Esc opens the contact sheet; green save dot = file current; `node bin/export.mjs deck.html --png` for PNGs) and link the rest.
3. To revise: Step 4's `--from` commands, which carry every human edit.
4. What you inferred (style, layout choices) and anything marked experimental.
5. When the receipt's `update.noticeRequired` is true, mention the update once; never install.

### Hosting the deck for editing
Default: do not host. Chrome and Edge on `file://` write the file after one ⌘S ("Allow on every visit"). Host with `node bin/serve.mjs deck.html` when the person edits in Safari, Firefox or an embedded browser pane, when you will rebuild while it is open, or when edits must survive refresh and close. Give them the printed URL. Beside the deck the server keeps `.decklet-history/`, every file a save replaced, and `.decklet-host.json`, its port and token (never send it). A deck older than the server's decklet shows **Update**: one press renews it and keeps its edits. Before you rebuild while their page is open, check the deck out: `node bin/serve.mjs deck.html --checkout --by <name>` makes the page read-only (exit 1 means retry). Rebuild, then run it with `--checkin` ([docs/editor.md](docs/editor.md#hosting)).

---

## MODEL CONTRACT

Top level:
| prop | type | default | example |
|---|---|---|---|
| `$schema` | path | by `new` | lets a code editor check the model as you type; `create` drops it |
| `w`, `h` | number | from `format`, in `validate` as in `create` | `960`, `540` — name `format` or both; a model naming neither is an error |
| `format` | enum | `slides` | `"carousel"` |
| `page` | `letter`, `a4`, `letter-landscape`, `a4-landscape`, `a3` | from `format` | the paper ⌘P prints on; `create` always sets it from `format` |
| `title` | string | `decklet` | the deck's own name, short and human, `"Q3 update"`: the browser tab and the `⤓`/`⌘S` filenames, never on a slide; `--title` overwrites it. A slide's heading is the `title` slot |
| `spell` | `{ignore: ["decklet", …]}` | none | words the build's spellcheck must not flag; names in `entities` pass already; case-blind. `create` prints the flagged words, `finalize` does not |
| `counter` | `0` | on | the number `0` draws no page counter anywhere (canvas, print, PDF); `false` still draws it. For a letter or a one-page document, where `1 / 1` is noise |
| `lang` | BCP 47 tag | `en` | `"de"` — the dictionary the browser's spellcheck uses on the canvas; optional |
| `viewOnly` | true | off | every device opens the viewer and nobody can edit in the page; `create --view-only` sets it |
| `id` | string | content hash, by create | the deck's identity: the browser's storage namespace, kept across versions by `--from`. Leave it out: two decks with one `id` share one set of saved edits |
| `rev` | string | content hash, by create | names this build ([docs/editor.md](docs/editor.md#persistence-honestly)) |
| `styles` | object | neutral scale | this model's own look, in the four keys below; a value here wins over `style.json`, role by role |
| `styles.roles` | `{Role: treatment}` | neutral scale | see STYLE CONTRACT |
| `styles.margin` | number | neutral scale's own, else `round(w × 0.06)` | content inset chrome sits on: the footer counter's right edge = `w − margin`. Set it to match your layouts' left edge |
| `styles.pad` | `{token: css}` | `{chip:'3px 8px', pill:'5px 12px'}` | paddings by name; a row takes one with `p:'chip'` |
| `styles.gap` | number | `4` | the air every row owes its neighbours, in px; `validate` fails two declared boxes closer than this (see VERIFY → Air). Raise it for a roomier deck |
| `slots` | `{slot: geometry}` | `{}` | deck-scope slots under every layout (`{supertitle:{x:60,y:52,w:840,role:'Supertitle'}}`) |
| `layouts` | `{name: {slot: geometry}}` | `{}` | `{content:{title:{x:60,y:76,w:840,role:'H1'}}}` |
| `master` | row[] with `id` | `[]` | `[{id:'foot',footer:1,…}]` |
| `slides` | slide[] (≥1) | — | |
| `assets` | `{id: data URI}` | none | each image embedded once; any `img` or `logo` value (rows, masters, slots, template media, chart data) names one as `'#id'`. `validate` errors on an unknown id, warns on an unused one |
| `entities` | (string \| string[])[] | none | the companies the deck names; an entry may be an alias list (`['nTop','nTopology']`). A company named in a heading, sentence or label needs its own logo on that slide (a short label within 120px); `validate` warns per slide on the ones without and on `monogram for <name>` |

Slot geometry: `{x, y, w, h?, role}` — or `right` in place of `x`; a slotted row's own `right` overrides the slot's `x` the way its own `x` would.

Slide: `{id?, name?, layout?, template?, fill?, density?, bg?, hide?: masterId[], notes?: string, textOnly?: true, kind?: 'summary', els: row[]}`. `name` is the slide's short name: `verify` prints it and its PNG file carries it, so give every slide one. `bg` paints this slide only; the token `card` paints every slide and the token `bg` the editor around it. `textOnly: true` declares a words slide to the coverage gate, except on a layout made for pictures; `kind: 'summary'` caps it at 60 words at reading density (a Numbers template gets the same cap). `notes` is the speaker's text, kept in the file and the edit log (no panel renders it yet); words for the reader go in a row on the `note` slot. `id` (unique per deck; `s1, s2…` when create stamps it) addresses the slide for links, the tab and the edit log. Rows carry `id` (unique per slide; `r1, r2…`) for the same reason and for `to:`/`from:`/`after:`.

Row — every prop optional; a row is whatever its props make it:
| prop | type | default | meaning |
|---|---|---|---|
| `x`,`y` | number | `0` | top-left, model px |
| `right` | number | — | the row's right edge N px from the canvas right edge; x is derived at render from the measured width, so a `w:'auto'` chip needs no guessed x. Exclusive with `x` |
| `w` | number \| `'auto'` | `0` | width; `'auto'` hugs content |
| `h` | number | content | height; required for bar/tile/box-with-height |
| `slot` | string | — | inherit geometry + role from the layout/deck slot; own x/y/w/h are overrides |
| `role` | string | slot's role | text treatment from `styles.roles` — **required for text** |
| `text` | string | — | plain text; `\n` = line break |
| `html` | string | — | inline runs: `<b> <i> <u> <s> <span style="color:…"> <a href="…">` only; no size/family/leading |
| `weight` | number | role | font-weight override |
| `color` | css | role | text colour (`var(--accent)` etc.) |
| `tt` | css | role | `uppercase` / `none` |
| `italic` | 1 | none | slants the whole row |
| `align` | css | `left` | `center` or `right`, spelled as in CSS: `centre` stays left |
| `valign` | `middle` \| `bottom` | top | vertical seat of the text inside a row that carries `h` — a label over a painted button, a floor caption; `box`/`tile` rows centre already |
| `nowrap` | 1 | — | single line, never wraps (parity checks it) |
| `bullet` | 1 | — | the engine draws a half-em dot hanging 1.25em left of the row's box, seated from the role; the box is unchanged. Usually inherited from a `b1…bn` slot (`bullets`, `image-left`, `image-right`) |
| `ws` | css | none | CSS `white-space`: `'pre-wrap'` keeps runs of spaces. A `\n` in `text` breaks the line without it |
| `p` | name \| css \| number | none | padding: a name from `styles.pad` (`'chip'`, `'pill'`), a CSS size (`'4px 10px'`) or px |
| `bg` | css | — | background (box/bar/rect) |
| `bd`,`bt`,`br`,`bb`,`bl` | css | — | border / per-side border |
| `radius` | number \| css | — | corner radius |
| `shadow` | css | — | box-shadow |
| `op` | 0–1 | — | opacity |
| `box` | 1 | none | the row is its own card: accent outline, token `box` as fill, padding 6/8, radius 8, pre-wrap, text centred both ways. `{x: 60, y: 160, w: 200, h: 80, box: 1, role: 'Body', text: 'Order'}` |
| `tile` | 1 | none | the row is its own card: hairline outline, token `card` as fill, radius 12, text centred both ways. `{x: 60, y: 170, w: 195, h: 110, tile: 1, role: 'Stat', text: '1,240'}` |
| `bar` | 1 | — | bar: square corners; needs `h` + `bg` |
| `line` | `[x2,y2]` | — | straight line from (x,y) to (x2,y2); `h` = thickness (3), `bg` = colour |
| `arrow` | `start`\|`end`\|`both` | — | arrow head on a `line` or a `curve`; its tip lands on the stated end point |
| `to`, `from` | row id \| row index | — | terminate a connector **against another row**: the engine clips where the stroke crosses that row's box and backs off `gap`. Aim at the target, never a hand-computed standoff. Prefer an id; indices shift |
| `gap` | number | `10`; connector row `styles.gap`, else 6; logo row 8 | the air `to:`/`from:` leaves between the tip and the target's border, or `after:` leaves after the named row. `0` is flush |
| `after` | row id | none | x = the named row's **rendered** right edge + `gap`; y = its top unless stated. A `line` is translated whole. Exclusive with `x` (box rows) and `right`. For a chip or arrow after auto-width text |
| `style` | `arrow`\|`dashed`\|`blocked` | none | a **connector row** (see GRAPHICS); `blocked` draws a midpoint marker |
| `curve`, `head`, `dash`, `waive`, `butt` | | | a bent stroke, the head's shape, dashes, and two ways to mark a broken rule as meant: [docs/connectors.md](docs/connectors.md#props) |
| `over` | 1 | — | declares a deliberate overlay: `validate`'s gap gate and `verify`'s collision check leave this row (and what it crosses) alone |
| `href` | url \| `#slide` | — | http/https/mailto, or **into the deck**: `'#7'` (1-based) or `'#<slide id>'`; `validate` fails a `#` that names no slide. Put it on a painted button **and** its label ([docs/editor.md](docs/editor.md)) |
| `donut` | 0–100 | — | ring, `w` = diameter, `color` = fill |
| `hole` | 0–99 | 55 | the ring's hollow in percent; `0` is a filled ball |
| `svg` | string | — | inline SVG markup (no script, no external href) |
| `icon` | name | — | any Lucide icon name (see GRAPHICS; `--icons` lists them) — expands to an `svg` row at create, `color` paints it |
| `img` | data: URI \| `'#id'` | — | image; `fit` (default `contain`, never stretched; `cover`/`fill` opt in), `pos` = object-position |
| `logo` | data: URI \| `'#id'` \| `''` | none | a **logo row**: `{logo, name, x, y, h, col, gap, plate, aspect, monogram}`. `name` starts at `x + col + gap` whatever the logo's shape (`col` defaults to `2×h`), `plate` (`auto`, `light`, `dark`, `none`, `any`) is the chip behind it, `''` draws a monogram. Same `col` down a list and the names align ([docs/logo.md](docs/logo.md)) |
| `alt` | string | none | what the row shows, for a reader who cannot see it. The deck puts it on a logo; an `img` or `svg` does not carry it yet |
| `anim` | `rise`\|`fade`\|`pop`\|`wipe` | none | entrance motion (see MOTION) |
| `chart` | `{mark, data, …}` | none | a `bar`, `hbar` or `line` chart drawn into this row's x/y/w/h at create time: `{x: 60, y: 150, w: 600, h: 200, chart: {mark: 'hbar', sort: 'desc', data: [{label: 'Acme', value: 52, text: '$52M', highlight: true}, {label: 'Beta', value: 31}]}}`. On `hbar` alone, `sort` ranks the bars and `highlight: true` on one datum greys the rest. A bar or hbar datum may carry `logo`/`aspect`/`plate` once the chart's `lead` (px) makes room ([docs/charts.md](docs/charts.md)) |
| `css` | string | — | raw CSS escape hatch — validator warns |
| `override` | masterId | — | partial row: only the props it carries replace the master's on this slide |
| `footer` | 1 | — | master only: the page counter renders with this row (§ MASTER layer) |
| `id` | string | by create | unique per slide; a master row must state its own |

Resolution order for any row: slot geometry ← master row (for `override` rows) ← the row's own props ← role treatment. The role fills whatever the row left unset **and always wins** `font`/`size`/`lh`/`ls`.

## STYLE CONTRACT (`style.json`)
```json
{
  "tokens": { "bg": "#111315", "fg": "#F3F4F6", "muted": "#9CA3AF", "accent": "#5B9CF6", "card": "#1A1D21", "line": "#2C3138", "sel": "#5B9CF6", "box": "#20262E" },
  "roles": {
    "Title": { "font": "…", "size": 64, "weight": 800, "lh": 68, "ls": -1.5, "color": "var(--fg)" },
    "Supertitle": { "font": "Menlo,ui-monospace,monospace", "size": 12, "weight": 500, "lh": 16, "ls": 1.5, "color": "var(--accent)", "tt": "uppercase" },
    "H1":   { "font": "…", "size": 34, "weight": 800, "lh": 40, "ls": -0.5, "color": "var(--fg)" },
    "H2":   { "font": "…", "size": 22, "weight": 600, "lh": 28, "ls": -0.3, "color": "var(--fg)" },
    "Body": { "font": "…", "size": 16, "weight": 400, "lh": 24, "ls": 0, "color": "var(--fg)" },
    "Caption": { "font": "…", "size": 13, "weight": 400, "lh": 18, "ls": 0, "color": "var(--muted)" },
    "Label": { "font": "Menlo,ui-monospace,monospace", "size": 11, "weight": 500, "lh": 14, "ls": 1, "color": "var(--muted)", "tt": "uppercase" },
    "Stat":  { "font": "…", "size": 40, "weight": 800, "lh": 44, "ls": -1, "color": "var(--accent)" }
  },
  "pad": { "chip": "3px 8px", "pill": "5px 12px" },
  "margin": 60,
  "gap": 4
}
```
- `tokens` → CSS custom properties on `:root`. `card` colours every slide; `bg` colours only what lies around it, the editor and the bare part of a ⌘P sheet. `fg` is the main text, `muted` the quiet text, `accent` the colour that marks the point, `line` the hairline of rules and card borders, `box` the fill of a `box` row, `sel` the selection.
- The eight roles are the whole type system — exactly these names: `Title` (display headline for cover/closing slides), `Supertitle` (kicker), `H1` (content-slide title), `H2`, `Body`, `Caption`, `Label` (mono, uppercase — chips, axis labels, footer), `Stat`. No H3 and no Subtitle role (the `subtitle` slot wears `H2`). One allowance: **`Stat2`**, an optional ninth role for the KPI tile; a style that omits it gets `Stat` at **0.6**, derived only when a row asks for it. A role is a complete treatment: `font`, `size`, `weight`, `lh`, `ls`, `color`, optional `tt`. One font and one size per role — never two sizes of "Body".
- `cw` on a role is the measured average glyph width in em. `validate` sizes `w:'auto'` rows and line counts with it; without it a blanket 0.55 runs ~20% off. Measure it with `node bin/measure-cw.mjs <style.json> --write`.

## LAYOUTS (slots)
- `layouts.<name>.<slot> = {x, y, w, h?, role}`; a slide opts in with `layout:'<name>'`.
- Edit the slot in the model to move every slide at once.
- Conventional slot names: `supertitle`, `title`, `body`, `body2`. The `title` slot wears `H1` on a content slide, `Title` on most covers, a section or a closer. Open on the layout `cover`; the layout `title` is a bare display heading for a divider of your own.
- A slot may carry any row treatment besides geometry and role — `tile:1`, `bg`, `p:'chip'`, `align`, `nowrap`, `italic`, even `line` — and the engine spreads it onto the bound row. A roleless slot with `h` is paint or media: `{slot:'rule'}` alone draws it.

## LAYOUT LIBRARY

Fifty-four named layouts ship with the engine (`lib/layouts.mjs`), in the same shape as a `layouts` entry. Name one on a slide the deck does not define and `create` merges it into `deck.layouts`, scaled from its 960×540 cut to the canvas (1600×900 = ×1.67). `node bin/validate.mjs --layouts` prints it by group (openers, chrome, text, visuals, modern, numbers, diagrams, plans, closers): name, density, use and every slot's box (`x y w h`).
Each layout prints a `free:` band for free rows. A free row names no slot and states its own x, y and w. A slide may mix library slots with free rows, a deck-defined layout of the same name wins, and a slotted row still takes its own x/y/w/h.

The table below routes most of them. The rest are the chrome, `content` and `title`; the frame of a figure, `diagram`; and the modern group: `bento-grid`, `image-hero-overlay`, `image-split`, `annotated-shot`, `three-up-cards`, `dashboard-composite`, `table-insight` (as a template, `table-panel`), `proof-strip`, `team-grid`.

The corner is the counter's: `COUNTER` (`lib/layouts.mjs`, `{right: 60, y: 466, w: 96, h: 74}` on 960×540) is kept clear by every library slot, and a deck's own rows owe it the same air. Delta chips are `Label` on a `chip` pad, coloured `var(--ok, var(--accent))`, or `var(--stop, var(--accent))` when falling.

Picking a layout by what the content is:

| the slide's content is… | layout |
|---|---|
| four to six points under a title | `bullets` |
| the deck's name and promise | `cover`; `end` closes |
| what the deck will cover | `agenda`; `section` between parts |
| the cover with a timed agenda rail | `cover-agenda-rail` |
| the cover with a column of linked sections | `cover-contents-column` |
| the cover over a strip of agenda columns | `cover-agenda-strip` |
| the cover as a newspaper front page | `cover-front-page` |
| the cover as a linked contents page | `cover-contents-page` |
| the cover led by the decision asked | `cover-decision` |
| the cover with a drawing title block of facts | `cover-title-block` |
| the cover with a presenter panel | `cover-presenter-panel` |
| the cover with margin notes | `cover-margin-notes` |
| the cover with purpose and ask in the footer | `cover-purpose-ask-footer` |
| the cover with a description column | `cover-description-column` |
| the cover with the description as headline | `cover-description-headline` |
| the cover with a ledger row of facts | `cover-fact-ledger` |
| the cover with a description card | `cover-description-card` |
| the cover with the ask on a sticker | `cover-ask-sticker` |
| the cover in three bands | `cover-three-bands` |
| the cover with two-tone section rows | `cover-section-rows` |
| the cover with two corner anchors | `cover-two-anchors` |
| the cover in a rounded frame | `cover-framed` |
| a memo with header fields | `memo` |
| a cover letter with a greeting | `letter` |
| a brief sheet of ruled cells | `brief-sheet` |
| one claim | `statement`; with a number in it → `fact`; the number alone → `stat` |
| someone's words | `quote` |
| two bodies of text, a lede over two columns | `two-cols`, `two-cols-header` |
| a picture and a paragraph, or a picture and three or four points | `image-left` / `image-right` |
| three or four numbers with movement | `kpi-grid` / `kpi-grid-4` |
| a series with real numbers | `chart` — no numbers, no chart layout |
| A against B | `comparison` |
| steps in order | `process-steps`; dated → `timeline` |
| the ask | `cta` |

## TEMPLATE LIBRARY
129 finished slides ship with the engine (`lib/templates.mjs`, sources in `lib/templates/cat-*.mjs`). A template is a layout plus sample rows (a SWOT, a waterfall, a scorecard, a bento grid): you bind content and draw nothing. `node bin/validate.mjs --templates` prints them by category: id · tier · density · note and every key with its sample. See them drawn at https://grunion-ai.github.io/decklet/library.html. Prefer the tier **core** (in 4+ surveyed catalogs), then **standard** (consulting catalogs); take **fringe** (dataviz literature, rare on slides) only when the content needs that shape.
A slide names one and fills its keys: `{template: 'three-up-cards', fill: {t1: 'What you get', t2: 'Three things, one price.', t3: '01', …}}`.
- **Text keys** `t1`…`tn`, one per text row in row order, take a string. A key left out keeps its sample, so fill them; an unfilled source drops.
- **Value keys** take a number in the range printed beside them: `r1c1`…`r3c4` on `harvey-balls` (0 to 4 quarters), `p1`…`p4` on `progress-tracker`, `v1`… on the gauge and the donuts (0 to 100). The key `data` takes a series, `[{label, value, compare}]` on `chart-grouped`. A filled slide names every required one, so no graphic is drawn from the sample.
- **Media keys** `m1…mn`, one per item on list templates, take `{logo, plate, aspect, monogram, col, h}`, `{img, fit, w, h}` or `{icon, color, h}` (`logo`/`img` may be `'#id'`). The media sits beside the item's lead text, and a logo turns the lead into a logo row. A `timeline-horizontal` event also takes a logo pair, `{from, to}` ([docs/logo.md](docs/logo.md#a-pair-on-a-timeline-event)). The layouts `agenda`, `process-steps`, `timeline`, `three-up-cards` and `proof-strip` have `<item>-media` slots for the same job: `{slot: 'item1-media', icon: 'factory'}` on `agenda`.
- **Scorecard cells**, the keys printed as `Cell` on `scorecard-grid`, take a short string or a whole number from 0 to 4, drawn as a ring.

An unknown template or key, or a value out of range, is an error listing what exists; `fixed:` counts the rows no key reaches. `create` expands the slide into the template's rows scaled to the canvas, sets its `layout` and `density`, and keeps any free `els` after them. Edit the rows it produced, add rows beside them, or draw free.
Route by content before you reach for a tile: an executive summary is `exec-summary` (a claim strip over three columns with up to four logos each, `kind: 'summary'`, so reading density caps it at 60 words); market numbers are `area-bubbles` (area equals value, a dashed ring for a high estimate), `waffle` (`pct` of a 10×10 grid) or `range-bar` (low–high ranges on one axis); a two-axis position is `two-by-two` with `x1 y1 … x3 y3`; a ranking is `chart-bar-ranked` (`v1..v5` on one scale); `benchmark-table` tints and bolds the row `highlight` names. Every template draws a graphic or carries `textOnly`, and a slide made from it inherits the mark.
Plain content has plain templates: `bullet-page` (a title and five points), `image-bullets` (a photo and three points), `process-flow-3` to `-5` (boxes 251, 180 or 138 px wide, joined by arrows) and `stat-row-3` (three numbers at **speaker** density).

**Figure templates**, ten from `figure-decision` to `figure-layers`, are ready diagrams: [docs/figures.md](docs/figures.md).

Covers, dividers, closers, quotes, statements, one hero number, the single donut and gauge, and ids that end in `-speaker` are **speaker** density; everything with a table, a series or a figure is **reading** (`--templates` prints each).

## Status templates
Fourteen templates report where one thing stands ([docs/status.md](docs/status.md)): `status-rail`, `status-hero`, `status-title-block`, `status-title-strip`, `status-margin-notes`, `status-columns`, `status-filled`, `status-split`, `status-corner-lamp`, `status-stage-rail`, `status-trajectory`, `status-decision`, `status-owner-note`, and `status-roster-rail` for many. A lamp state is a value key (`0` not started, `1` green, `2` amber, `3` red) and the status word is a text key. Lamp colours are the optional tokens `ok`, `warn`, `stop` and `idle`, with `on-status` for ink on a coloured ground. The same keys serve a Project, a Program and a System: [docs/status.md](docs/status.md#project-program-system).

## DENSITY
A template carries its own density and **overrides the deck's** on the slide that names it (`create` copies it across unless the slide states one); set the slide's `density` to take the deck's back.
Two densities, in `lib/layouts.mjs` (`DENSITY`), so "dense" and "fluffy" build the same deck every time. A deck says `density`; a slide may override. `validate` warns on every slide that misses it; an unknown density is an error.
| density | aka | for | the slide carries | point and word caps |
|---|---|---|---|---|
| `speaker` | **fluffy** | a presented deck — the speaker carries the rest | supertitle · title · one figure, number or ≤ 3 points · a caption at most | 3 points · 40 words |
| `reading` | **dense** | a leave-behind read without a speaker — the slide carries its own context | supertitle · title · `subtitle` (the claim in one sentence) · the figure or the points · `note` (what to make of it) · `source` · `legend` | 8 points · 140 words, 60 on a summary or number slide |

The dense chrome is four optional slots (`DENSE`); a reading slide binds at least one, a speaker slide none:

- `subtitle` states the claim in one line under the heading (`H2` at regular weight, muted, `nowrap`: parity fails a wrap): `{slot: 'subtitle', text: 'Returns fell by a third.'}`
- `note` says what to make of the visual, beside or under it: `{slot: 'note', text: 'The drop started in May.'}`. Only some layouts seat one, `bullets` and `timeline` among them (`--layouts` prints it); on the rest it is an error. The slide key `notes` is the speaker's.
- `source` says where the numbers came from: `{slot: 'source', text: 'Source: company filings, 2026'}`. A chart's own `source` prints inside the chart's box.
- `legend` is the key to a figure's colours, and you place it. A chart labels its own bars.

**The footer holds the page count; any other word is your choice:** `text` on the `footer` row, a bound `source` (at the left), or a row with `foot: 'left'|'right'`. It is one line. A row with its own `y` leaves it, and `validate` warns on any other text row between the content bottom (`FOOT.y`, 472 on 960×540) and the footer. **The counting rule:** a *point* is a text row whose slot is not `supertitle/title/subtitle/note/source/legend/caption/number` and role not Supertitle/Title/H1/Caption/Label; the word cap counts every text row, chrome included; over budget `validate` lists what it counted.
## GRAPHICS
Five kinds of picture, one rule each. Colour is always a token; nothing loads from the network.
- **Icons** — `{icon: 'factory', x, y, w: 24, h: 24, color: 'var(--accent)'}`. The set is all of Lucide (ISC), 2,147 names (`node bin/validate.mjs --icons`); `create` inlines the svg and `color` paints it. One icon per point, on the 24 grid (24/32/40 px), centred on its label's first line with an 8px gutter. An icon says what the label says, never a second idea or a filled emoji.
- **Glyphs** — a number in a circle, a letter chip, a status dot: rows, not images. A step glyph is a round `bg` row (`radius:'50%'`) with a `Label` centred over it (`valign:'middle'`); a status dot is a 10px one in `var(--ok, #34D399)` or `var(--stop, #F87171)` (no kit sets either token, so keep the fallback).
- **Logos**: one `logo` row per company (Step 2). A landscape slide carries five to sixteen; give each list one `col` and one `h`. In a template it is a media key, in a chart a datum's `logo`.
- **Images and GIFs** — `img` is a data: URI or `'#id'` (an animated GIF plays as-is), explicit `w`/`h`, `contain` by default (`fit:'cover'` to crop), never behind text unless a tint band (`bg` with `op`) sits between. A photograph wants one per slide; screenshots and logos run several. The budget scales with the deck: ~100 KB an image and ~1 MB a file for a talk, several MB for a landscape or competitive deck, where the asset table keeps a repeated logo to one copy. Photographs carry `image-left`/`image-right`/`image-hero-overlay`/`image-split`; a screenshot gets `annotated-shot` with callout rows, each `<name>-leader` line ending on its `<name>-dot`. A clip, a short GIF of the thing working, beats a screenshot: [docs/assets.md](docs/assets.md#clips).
- **Figures** — nodes, connectors, timelines, trees as rows, so every box and edge stays editable. Build one with `diagramSlide(spec, {supertitle, title, caption})` from `@grunion/decklet/diagram`, or `diagramRows(spec, frame)` for a free frame, which routes the connectors: [docs/figures.md](docs/figures.md). An `svg` row is for a fill the engine has no primitive for (a Sankey ribbon), never for text or a whole figure.

**Connectors** between two rows are one connector row, `{from, to, style: 'arrow'|'dashed'|'blocked', gap}`: the engine routes it on the rendered boxes and leaves `gap` of air at both ends, so never hand-place a line that touches its boxes. `validate` fails an arrow end on a painted box. `diagramRows()` routes a figure's connectors to the shape rules. A headed `line` you draw yourself keeps them too: straight across or down, 2.5px or heavier, the same air at both ends, no first piece shared with another line (a shared stub). For a curve read [docs/connectors.md](docs/connectors.md) first.

## MASTER layer
- Drawn under every slide, in array order, identically — chrome is deck-wide and never varies per layout. Rows need a unique `id`.
- A slide hides one with `hide:['id']`; overrides one with a **partial** row carrying `override:'id'` plus only the props that change. Everything else keeps reading from the master.
- Exactly one `footer:1` row, anchored to the content edge: **right-anchored** when it declares `right` (snapped to `w − styles.margin`) or its centre sits past W/2, **left-anchored** otherwise. `w:'auto'` suits both. **The corner is the counter's:** a right-anchored row carries `· n / N` inline; a left-anchored row keeps its text at the left and the counter sits alone in the corner on the same top. Either way the counter's right edge is `w − margin` on every slide, and `verify` fails parity when it moves (a slide that hides the footer gets the pin). With no footer row the counter renders as a pin at the same margin.

## MOTION (`anim`)
Four words: `rise` (text), `fade` (quiet chrome), `pop` (marks of 24px or less), `wipe` (bars, lines, rules). Anything else is an error in `validate`. Still text never sits on a row that animates. **Entry only:** animated rows enter in model order when a slide is *entered*; print, the contact sheet, the ⤓ PDF and `verify` all draw the settled frame, the slide with its motion finished. Timing, reduced motion and when to animate: [docs/editor.md](docs/editor.md#motion).

## VERIFICATION thresholds
[docs/verify.md](docs/verify.md#thresholds) lists every check with its pass criterion. `FINALIZE PASS` holds the two that stop a hand-off: `validate --strict` at 0 errors and 0 warnings, and `verify --strict` on every slide.

## ANTI-PATTERNS (each is a review failure)
- **Implicit padding / chrome on plain text.** A text row is text. Padding, radius, pre-wrap belong to `box`/`tile` or explicit `p`.
- **Per-slide chrome drift.** A footer or mark redrawn on each slide with slightly different x/y. It is one master row; slides fork only when a human edits.
- **Size overrides.** `size:18` on a Body row "because it needs to be bigger". Change the role, or use the right role (`Title` for a display headline, `H1` for a slide title).
- **Wrapping labels.** Chips, axis labels, step numbers, supertitles that wrap to two lines. `nowrap:1` + width, or `w:'auto'`.
- **Touching boxes.** A chip 2px from the next chip, a caption resting on the rule under it, a value label on its bar's top edge. `validate` names the pair and the distance; give it `styles.gap` of air, or state the relationship (containment, `over:1`).
- **Guessed x for an auto-width row.** A chip on a card's right edge is `right:`, never a guessed `x`: a `w:'auto'` row has no width until it renders.
- **Hand-built arrows.** Three `line` rows for one head, a centre coordinate for a target, a flush end on a box. A connector row, or `arrow:'end'` with `to:`.
- **A dead CTA.** A painted button with no `href`: no click in the deck, no annotation in the PDF. Put the `href` on the box **and** on its label row.
- **Hand-built logos and rankings.** Three rows per logo with the name's x worked out from its aspect; rects computed into a bar ranking; the same data: URI pasted on nine slides. A `logo` row, `mark:'hbar'`, `deck.assets`.
- **Network anything.** No webfonts, CDNs, remote images. Images and clips are data: URIs.
- **Motion everywhere.** Every row carrying `anim`, or an anim invented outside the four. Motion marks the reading order of a few rows.
- **Unverified hand-off.** A deck without a `FINALIZE PASS` is not done.


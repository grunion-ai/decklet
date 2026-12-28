# The build loop

`validate` and `verify` measure geometry. Neither one has read the brief, so a deck can pass both and still drop a
must-include (a fact the brief wants on a slide), put a five-year series in a bullet list, or print a number the brief
never gave. This page is the loop that closes that gap: the brief checklist, `MANIFEST.md` (its heading says
"Coverage manifest"), filled before the model, then a mandatory second pass over the rendered PNGs. Step 5 of
[SKILL.md](../SKILL.md) is where it hangs.

A model `bin/new.mjs` writes starts with `"$schema"` pointing at `schemas/model.schema.json`, so an editor completes props and flags a bad enum (an unknown template, anim or format) while you type. The schema holds structure and enums only; `validate` still owns fit, air, density and coverage. `style.json` has `schemas/style.schema.json`. Both are written from the engine's own constants by `node schemas/build.mjs`, and test/schema.test.mjs fails when they drift.

## Why the loop exists

Thirty decks — five briefs, seven setups — were built blind and scored against a hand-built reference deck for the
same brief. An agent working from SKILL.md alone reached 0.878 of the reference; the review pass alone raised the mean
to 0.952 but left its worst deck at 0.691. The checklist plus the review pass reached 0.994 mean and 0.944 on its worst
deck, and beat the reference on three briefs of five at the same 14-minute mean wall time.

## 1. Start the deck, then fill the brief checklist

```
node bin/new.mjs --out model.json --slides 8 --density reading [--style warm] [--space 960x540]
```

That writes three files in the run directory: `model.json` (format, canvas, a right-anchored master footer and a run of
slides that climbs the shape ladder, all of it `validate --strict` and `verify --strict` clean before you touch it),
`MANIFEST.md` (the table below with an empty row per slide) and, with `--style`, the kit as `style.json`. The model
names no margin, so the one in the style file applies. With no style file it is 60, and a style file that sets none
gives 6% of the width, or 60 when it names no roles either. Every line of copy in the model starts `Replace`, so a deck
that was never written cannot be mistaken for one that was. The footer holds the page count and nothing else; add words
to it only if the deck needs them. The slide count is the ladder's: 3 to 12.

The words come next ([docs/writing.md](writing.md)): write `copy.md` beside the model, with a title, a proof, the
sentences and a source per slide, and put it through the prose check before you choose a layout.

Then fill `MANIFEST.md`, still before any JSON.

Its Shape column already names a layout or template for each slide. They come from the shape ladder, the order in which
`new` adds layouts as `--slides` grows, and none comes twice.

- Copy the brief's **must-include** list verbatim, one line each, then add every numbered content bullet the brief
  gives. Beside each line write the slide number that will carry it and the shape that will carry it — template or
  layout, plus the row kind.
- **The brief's slide count is the deck's slide count.** Eight means eight; the checklist is where you find out you
  have nine things and eight slides.
- Every number in the brief gets a checklist line and a slide. A number with no slide is a gap in the plan, and the plan
  is cheap to change. Derived numbers get their arithmetic written out beside them (`0.65 × 14 + 0.35 × 23 = 17.15`),
  so the second pass checks a computation rather than re-doing it. Where a number came from goes in `research.md`
  ([docs/research.md](research.md)), which `validate` holds the slides to.

The columns are `Must-include | Slide | Shape | Checked`. A checklist that turns up nothing missing still pays: it is the thing that makes you read each slide later as a set of
claims instead of as a layout.

## 2. Build, and pick the shape the content wants

One shape decision per slide, before any row geometry:

- A process or flow has **arrows between its boxes** (`to:` connectors), never unconnected boxes.
- A series of numbers over time is a **chart row**, never a list.
- A before/after is a **delta** — old muted, new accent, a `+/−` chip — never two sentences.
- Options or criteria are a table or a grid with **one row per option**; pricing tiers are cards; goals are tiles with
  a tag each.
- Bullets are for lists of unlike things. Bullets carrying numbers become stats or a table.

## 3. `validate --strict`

Zero errors and zero warnings, against the same `--style` you will pass to `create`. Fix the model, not the output.

## 4. `create`

Run it once and **read the spell flags it prints**. Under the flag line `create` prints the line to paste —
`spell: {"ignore": ["tallyline", "qoq"]}`, the same words lowercased as `spell.ignore` matches them. Paste it into the
model, drop back anything that is a real typo, and rebuild — a red underline under a customer's name is the first thing
a human sees. A company listed in `entities` is a known word already, aliases and possessive included, so it never
appears in that line. A word in `spell.ignore` covers its possessive too. Decklet knows about 250
business words the dictionary lacks, such as onboarding and roadmap (`lib/business-words.mjs`).

## 5. `verify --strict`

Contract and layout parity on every slide. `node bin/finalize.mjs model.json --style style.json --out deck.html` runs
steps 3, 4 and 5 in one command and prints `FINALIZE PASS` when all three passed. It does not print the spell flags,
so run `create` once for those. That `FINALIZE PASS` is the first pass, half of the build.

## 6. The second pass (mandatory)

After the first `FINALIZE PASS`, and before anything else, open the PNGs in `verify-out/`.

**Tick the checklist.** Take `MANIFEST.md` line by line and name the PNG that shows each line. **A line with no PNG is a
missing item** — add the slide or the row before touching anything cosmetic. A brief number that landed on no slide
goes on the slide carrying its subject.

**Then read every PNG against this checklist.**

*Shape* — the four rules in §2, one slide at a time. The shape is easy to get right in the plan and easy to lose in
the JSON.

*Facts* — every number on every slide appears in the brief or is derived from it, and the derivation is right (compute
it). No invented specifics: no "fourth straight quarter", no "GAAP basis", no figure the brief does not give. Edges in
a figure point the way the brief says, with the brief's labels. Every must-include is present.

*Design* — every `look` line `verify` printed is fixed, and each slide keeps the fifteen rules of
[design.md](design.md), the ones no line can measure included.

*Chrome and copy* —

- No slide at reading density leaves its **lower 40% empty**. Make the drawing bigger until 30 to 50 px are left above
  the footer; never add words to fill the space.
- No slide at speaker density carries a paragraph.
- Cover, footer and supertitle do not say the same thing three times.
- **No orphaned last word.** A label ending on a lone "it." or "overnight." gets rewritten to fit its line; a title
  wrapping to two lines gets shortened. `validate --strict` and `verify --strict` both pass an orphan — the PNG is the
  only place it shows.
- The close is an ask or a CTA.

## 7. Fix, rebuild, verify again

Every fix goes into the model; run `finalize` again, to `FINALIZE PASS`. Expect two or three rebuilds — in the
study most of them existed for line-breaking alone, which no gate catches and every reader sees.

That `FINALIZE PASS` is the word for done. Hand off on it, with `verify-out/results.json` and the ticked checklist.

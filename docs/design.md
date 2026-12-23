# Design rules

How a deck should look, on any topic. Read this before the slide plan. The first build keeps these rules, so nobody has to ask for them.

## Before drawing

1. **Frame.** Every slide has one margin of 40 px, one title line, one footer line and one type scale on a slide 960 px wide: title 26, number 30 or more, heading 16, text 14, small text 12, labels 10, nothing under that. Grey is for sources and axis labels; what the reader needs is in full contrast. The drawing gets the whole band between title and footer.
2. **Three forms.** For the two or three slides the deck stands on, draw three forms that differ in kind, with the real content, and keep the one a stranger reads fastest. If the author is choosing, put them in the deck right after the current slide.

## The picture

3. **One drawing leads.** It takes half the slide or more and shows the reader's own world: their map, their product, the logos of the companies named, or their numbers drawn to scale. Every mark stands for a thing or a number; a shape that needs explaining is the wrong shape. One thing is clearly the biggest. Bullets, cards, icons above text and tables of words are not a drawing.
4. **One level of detail.** An overview shows three to six parts and nothing below them. The detailed version is another slide, at the back.
5. **Lines before boxes.** Text stands on the slide. A gap or a hairline keeps groups apart, an icon marks each repeated item, and a coloured line under the words shows a state. A filled box is for the part that changes, the option you recommend, or a stop joined to the next one by an arrow.
6. **Fill the page.** The air above the drawing and the air below it are about equal, 30 to 50 px each. If more is left, make the drawing bigger. Never add words to fill space.
7. **Shared lines.** Things that belong together line up: the same rows on both sides of a comparison, dates on one set of columns, a label under its own bar, an icon on the first line of its text.
8. **Clean connectors.** One weight and one arrowhead, right angles or one smooth curve, from the middle of one side to the middle of the next, with air at both ends. Reorder the items until no two lines cross. No mark touches or crosses a word.

## The words

9. **Titles in context.** A bottom line, a takeaway or a plain description can each be right. Pick the kind that suits this deck and its reader, then read the titles in a row: together they should sound like one deck.
10. **Labels, not captions.** Words on the drawing run one to four, and a note is one line. No caption that repeats the picture, no closing remark at the foot, no line above the title that says what the title says.
11. **Plain names.** A label is the word the reader would say out loud. No insider term, no catch-all that could mean anything, no category you made up. Of two names that fit, take the one on the reader's own papers.
12. **One meaning per sign.** An icon, a colour and a box style each mean one thing in the whole deck, and things of one kind are drawn one way. The accent colour marks the point, a second colour marks what is at risk, and the rest is grey.

## Every round

13. **Struck on sight.** A stripe on one side of a box or a text, coloured box borders for decoration, bars rounded at one end, bold subtitles, ruled background lines, dashes on small circles, still text on a box that animates.
14. **Carry.** A note on one slide is a note on every slide with the same fault, and on every slide drawn later. It is done when the picture shows it.
15. **Keep.** A slide the author liked changes only where the note says. The old one stays beside the new one until one is picked.

## The frame as a model

Rule 1 on a 960×540 canvas. Keep the brand's fonts and colours and take the sizes and geometry from here. The layout library is cut for 60 px margins, so a deck on this frame names its own `page` layout.

```json
{
  "styles": {"margin": 40},
  "layouts": {"page": {
    "title": {"x": 40, "y": 30, "w": 880, "role": "H1", "nowrap": 1},
    "subtitle": {"x": 40, "y": 66, "w": 880, "role": "Body", "nowrap": 1},
    "source": {"x": 40, "y": 506, "w": "auto", "role": "Label", "nowrap": 1, "foot": "left"}
  }},
  "master": [{"id": "foot", "footer": 1, "right": 40, "y": 506, "w": "auto", "role": "Label", "nowrap": 1, "text": "Deck name"}]
}
```

| role | Title | H1 | Stat | H2 | Body | Caption | Label, Supertitle |
|---|---|---|---|---|---|---|---|
| size / line | 44 / 48 | 26 / 32 | 30 / 34 | 16 / 21 | 14 / 20 | 12 / 16 | 10 / 13 |

## What `verify` says about them

`verify`, and `finalize` through it, reads the rendered slides and prints one `look` line for each place that breaks a rule a machine can measure. It is advice: a `look` line never fails a deck. The findings are in `results.json` under `look`, and on the verify stage of the finalize receipt.

| finding | when | rule |
|---|---|---|
| small type | any text under 10 px, one line for the whole deck | 1 |
| `size` | more than five type sizes on a slide | 1 |
| `boxes` | four or more boxes hold 70% of the words; a flow joined by arrows with up to ten words a stop is exempt | 5 |
| `space` | 60 px or more empty above the footer, on wide slides | 6 |
| `long` | a text of three lines or more | 10 |
| `struck` | a stripe on one side of a box or a text | 13 |
| `motion` | still text on something that animates | 13 |

Fix what it lists, then open every PNG in the verify folder and fix what breaks a rule it cannot measure.

`verify --before last.html` adds `since` lines: the slides that changed since that build, with the number of rows, and how many stayed as they were. `finalize --from` does the same against the deck it revises. A slide nobody mentioned should not be on that list (rule 15).

## Where they come from

One author's 124 design notes and about 300 hand edits on nine decks and papers in 2026. Three models were asked, strictly, which rule would have prevented each note, and two of three agreed on 88. On slides that author had sent back, `look` finds 5 of 5 with dead space, 6 of 8 with too many boxes and 2 of 2 with side stripes.

Two builders then got the same notes, slide plan, fonts and colours on four new topics, and one of them had the rules. Three models judged design only, in both orders. The deck built with the rules was better designed in 12 of 12 results, and the judges would send back 3.1 slides a deck in place of 6.0. It carries 77 words a slide in place of 104, with as many unclear items. That test ran with titles of two to seven words. Two of the topics were then built from this page alone, with no limit on titles and the `look` lines in the build: six of six results for the rules, 3.5 slides sent back in place of 5.6, and about a minute less to build.

The rules are one author's taste, tested by models. A brand guide outranks them.

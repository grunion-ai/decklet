# The research file

Keep one file beside the model, `research.md`, with a row for every figure the deck shows, and name it in the model:

```json
{"format": "slides", "title": "Q3 freight", "research": "research.md", "slides": []}
```

`validate` and `finalize` then read the file and warn about every figure on a slide that it does not list. Under `--strict` that is a stop. `create` leaves the key out of the deck, so no file name travels with it.

## The table

| Figure | What it is | Document | Where | Retrieved |
| --- | --- | --- | --- | --- |
| 40% | diesel price, Q1 to Q3 2026 | Weekly retail diesel prices | https://example.com/diesel | 2026-12-20 |
| 1.2M | parcels in Q3 | Q3 operations report, page 14 | https://example.com/q3-report | 2026-12-20 |
| $10M to $15M | yearly spend per fleet | Freight outlook 2026 | https://example.com/outlook | 2026-12-20 |
| 1,240 | sites in service | Client brief | brief | 2026-12-18 |
| 17.15 | 0.65 × 14 + 0.35 × 23 | derived | | |
| Area 51 | a customer | name | | |

- **One row per figure, on one line.** The check reads line by line.
- **Where** is the link, and **Retrieved** is the day you read it, as `YYYY-MM-DD`. Three words stand in for the link, each in a cell of its own: `brief` for a number the person gave you, in the request or in a file they sent, `derived` for one you worked out, with the arithmetic beside it, and `name` for a number inside a name.
- **Any spelling matches.** `$1.2M`, `1.2 million` and `1,200,000` are one figure. `$10-15M` is two, `$10M` and `$15M`. `40%` and `40` are two. A minus sign does not count, so `-3.2%` finds `3.2%`.
- **A rounded number is its own figure.** If the source says 61.8% and the slide says 62%, write both in the row.

## What counts as a figure

A number with a currency sign, a percent sign, a unit written against it such as `$4M`, `3x`, `5pp`, `22MW` or `2h10m`, a decimal or a thousands separator, any whole number above 12, and every value in a chart. The check reads what a slide prints: its text, chart labels and annotations, the names on logo rows, and a template's words with the numbers its graphic writes. Sample text you left in place counts.

Not checked:

- dates, years from 1700 to 2100, quarters, times, ratios such as 24/7, and phone numbers
- page, table, section and version numbers, and names such as ISO 27001, the Fortune 500 and COVID-19
- a company listed in `entities`, such as 3M
- small counts such as "3 steps", also with a unit after a space, such as "8 mg"
- numbers written as words, such as "two thirds", and decimals written with a comma
- axis ticks, and the positions a template draws its graphic from

## Source lines

A source line is the `source` slot, a line that starts with `Source:` or `Source ·`, or a Caption at the foot of the slide. The check does not look up the numbers in it. It names the document and its date: `Q3 operations report, 2026-10-04, page 14`. A kind of source, such as "company announcements" or "industry reports", tells a reader nothing they can look up, and `validate` warns about it.

## Findings

| code | when |
|---|---|
| `source/file-missing` | `research` does not name a file beside the model (an error) |
| `source/unlisted` | a figure on a slide has no row |
| `source/entry-incomplete` | the row has no link and date, and none of the cells `brief`, `derived` and `name` |
| `source/category` | a source line names a kind of source |

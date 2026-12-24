# The research file

A number on a slide is only as good as the place it came from. Keep one file beside the model, `research.md`, with a row for every figure the deck shows, and name it in the model:

```json
{"format": "slides", "title": "Q3 freight", "research": "research.md", "slides": []}
```

`validate` and `finalize` then read the file and warn about every figure on a slide that it does not list. Under `--strict` that is a stop. `create` leaves the key out of the deck, so no file name travels with it.

## The table

| Figure | What it is | Document | Where | Retrieved |
| --- | --- | --- | --- | --- |
| 40% | diesel price, Q1 to Q3 2026 | Weekly retail diesel prices | https://example.com/diesel | 2026-12-20 |
| 1.2M | parcels in Q3 | Q3 operations report, page 14 | https://example.com/q3-report | 2026-12-20 |
| 1,240 | sites in service | Client brief | brief | 2026-12-18 |
| 17.15 | 0.65 × 14 + 0.35 × 23 | derived | | |

- **One row per figure, on one line.** The check reads line by line.
- **Where** is the link, and **Retrieved** is the day you read it, as `YYYY-MM-DD`. Write `brief` for a number the person gave you and `derived` for one you worked out, with the arithmetic beside it. Those two need no link.
- **Any spelling matches.** `$1.2M`, `1.2 million` and `1,200,000` are one figure. `40%` and `40` are two.
- **A rounded number is its own figure.** If the source says 61.8% and the slide says 62%, write both in the row.

## What counts as a figure

A number with a currency sign, a percent sign, a unit such as `M` or `x`, a decimal or a thousands separator, any whole number above 12, and every value in a chart. Dates, years, quarters, times, ratios, page numbers and small counts such as "3 steps" are not checked. Template positions are not checked either, only a template's words and its `data`.

## Source lines

The source line on a slide names the document and its date: `Q3 operations report, 2026-10-04, page 14`. A kind of source, such as "company announcements" or "industry reports", tells a reader nothing they can look up, and `validate` warns about it.

## Findings

| code | when |
|---|---|
| `source/file-missing` | the model names a file that is not beside it (an error) |
| `source/unlisted` | a figure on a slide has no row |
| `source/entry-incomplete` | the row has no link and date, and is neither `brief` nor `derived` |
| `source/category` | a source line names a kind of source |

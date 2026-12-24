# Authoring benchmark

Does an agent that follows `SKILL.md` reach `FINALIZE PASS` on attempt 1, with the deck the prompt asked for? Rerun it on every SKILL.md change and compare the numbers.

## What a case checks

`manifest.json` holds five cases: a pitch, a quarterly business review, a one-page document, a 4:5 carousel and a twelve-vendor competitive landscape. Each case has a frozen prompt in `prompts/` and semantic keys the scorer checks on the candidate's `model.json`:

| key | the candidate must |
|---|---|
| `format` | name this format |
| `density` | set this density on the deck |
| `slides` | have between `[min, max]` slides |
| `entities` | list every one of these companies in `deck.entities` and show it on a slide |
| `says` | say each fact of the prompt on a slide. A fact is a name and one or more patterns. Alt text does not count |
| `about` | write a number beside the measure it belongs to: `640` counts for the backlog, not for the tickets. The sentence that holds the number decides. A number on its own belongs to the nearest text that names a measure |
| `draws` | draw one of these pairs on a chart, in a template or as bars, in any unit. Labels such as Q2 and Q3 say which value came first. Without them the order does, except on a ranked bar chart |
| `graphicOnEverySlide` | carry a graphic on every slide: a chart, a picture, a logo, painted bars or boxes joined by arrows. An icon is not one |
| `logos` | carry this many different logo files, as `logo` values or as pictures whose `alt` names a listed company. A monogram is not a logo |

A row passes only when `finalize` passes (validate `--strict`, create, verify `--strict`) and no semantic key misses. Starter text from `bin/new.mjs` left in the deck is a miss. A deck that renders but drops a required vendor fails, and so does a faithful deck that `finalize` rejects. A `model.json` that cannot be read is a failed row, and the other cases still score.

The scorer finds facts. It does not judge sentences: "the wait grew to 2.4 hours" passes. Read each deck once before you trust a row.

## Fair-run protocol

1. Run every configuration on the same commit, prompt set, time limit and tool access. Record the agent and model names in `run.json`.
2. Run the agent from an installed copy of decklet (plugin or `npx skills add`), never from this repository, and delete `benchmarks/` and `test/benchmark.test.mjs` from that copy first. A plugin install carries the whole repository, these cases and the references included.
3. Give it the prompt and, for a case with `inputs`, a copy of that folder at the same path in its working directory (`inputs/landscape/`).
4. One complete agent invocation is attempt 1. Freeze its `model.json`, and any `style.json` or research file beside it, into `<run-dir>/<case>/` when it ends. Later attempts never replace it.
5. Write `run.json`: `{agent, model, cases: {<id>: {minutes, repairs}}}`, with repairs counted from the transcript (runs of finalize or verify after the first).
6. Score it and keep the result:

```bash
node benchmarks/authoring/benchmark.mjs check
node benchmarks/authoring/benchmark.mjs score <run-dir> --out benchmarks/authoring/results/<date>-<agent>-<model>.json
```

The script never launches a model; the runner owns models, credentials, timing and transcripts.

## References

`reference/` holds one hand-built candidate per case. They prove the scorer and the cases are wired (test/benchmark.test.mjs scores them), and `run.json` marks them `"evidence": false`. They are never benchmark results.

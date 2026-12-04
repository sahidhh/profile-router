# Replay cost: routed vs all-Opus vs all-Sonnet

$0.16 vs $2.25 per 100 prompts (93% less than all-Opus, 83% less than all-Sonnet)

## What this measures

`scripts/replay-cost.ts` replays a prompt list through the same `classify` + `merge` path the extension uses, in order, so sticky inheritance behaves as it does in a session. Each prompt is priced on the first model of its routed chain. A prompt with no match uses `default.model[0]`. Two baselines get the same prompts:

- **All-Opus**: every prompt on the first model of the `premium` profile.
- **All-Sonnet**: every prompt on the Sonnet entry of `default.model`.

Prices come from `data/prices.json`. Each model has `inputPerMTok`, `outputPerMTok`, a `source` URL and a `date`. A routed model with no price stops the run with an error that names the model. No price is ever treated as zero.

## Results

| Run | Per 100 prompts |
| --- | ---: |
| Routed | $0.16 |
| All-Opus | $2.25 |
| All-Sonnet | $0.90 |

Most of the saving comes from prompts with no keyword match: 69 of 100 prompts go to the router's cheap default model (`minimax/minimax-m3`), and they give about 70% of the saving against all-Opus. Keyword routing alone does not explain the result.

- Prompts replayed: 100 (`data/prompts-2026-12.txt`: one developer's real coding-agent prompts, randomly sampled and redacted; method in `data/prompts-2026-12.md`).
- Tokens per prompt: 2000 input, 500 output.
- Profile mix (replay): default 69, review 11, lookup 9, investigation 8, architecture 2, implementation 1. A prompt with no match (default) uses `default.model[0]` (`minimax/minimax-m3`). One short prompt inherited `review` from the prompt before it (sticky inheritance); with no previous profile it is `default`.
- Profile mix (telemetry log, real sessions): not measured. No telemetry log was available for this run.
- Prices: the official pricing pages of Anthropic, DeepSeek, MiniMax and Google (URLs per model in `data/prices.json`), read on 2026-12-04.

## Limits

1. **Fixed tokens per prompt.** Every prompt costs the same input and output token count. Real turns vary a lot, and long agent turns cost more.
2. **Thinking level not priced.** Profiles set a thinking level, but the replay does not add reasoning tokens to the cost.
3. **No answer-quality check.** The replay prices the routing only. It does not test whether the cheaper model gave an equally good answer.
4. **One developer's prompts.** The prompts are one developer's real history, randomly sampled and redacted. Redaction did not change any routing decision (100/100). Another developer's mix can differ.

## Run it

```sh
npm run replay -- --prompts <file, one prompt per line> --prices data/prices.json --in 2000 --out 500 --telemetry .profile-router-telemetry.log
```

The command prints the result as JSON, then as Markdown tables. `test/fixtures/synthetic-prompts.txt` and `test/fixtures/prices.json` are invented test data, not real prompts or real prices.

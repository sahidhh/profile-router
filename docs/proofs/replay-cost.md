# Replay cost: routed vs all-Opus vs all-Sonnet

{per100Routed} vs {per100AllOpus} per 100 prompts ({savingPct}% less than all-Opus, {savingSonnetPct}% vs all-Sonnet)

## What this measures

`scripts/replay-cost.ts` replays a prompt list through the same `classify` + `merge` path the extension uses, in order, so sticky inheritance behaves as it does in a session. Each prompt is priced on the first model of its routed chain. A prompt with no match uses `default.model[0]`. Two baselines get the same prompts:

- **All-Opus**: every prompt on the first model of the `premium` profile.
- **All-Sonnet**: every prompt on the Sonnet entry of `default.model`.

Prices come from `data/prices.json`. Each model has `inputPerMTok`, `outputPerMTok`, a `source` URL and a `date`. A routed model with no price stops the run with an error that names the model. No price is ever treated as zero.

## Results

| Run | Per 100 prompts |
| --- | ---: |
| Routed | {per100Routed} |
| All-Opus | {per100AllOpus} |
| All-Sonnet | {per100AllSonnet} |

- Prompts replayed: {prompts} ({promptSource}).
- Tokens per prompt: {inputTokens} input, {outputTokens} output.
- Profile mix (replay): {byProfile}.
- Profile mix (telemetry log, real sessions): {telemetryByProfile} from {telemetryRows} rows.
- Prices: {priceSources}, read on {priceDate}.

## Limits

1. **Fixed tokens per prompt.** Every prompt costs the same input and output token count. Real turns vary a lot, and long agent turns cost more.
2. **Thinking level not priced.** Profiles set a thinking level, but the replay does not add reasoning tokens to the cost.
3. **No answer-quality check.** The replay prices the routing only. It does not test whether the cheaper model gave an equally good answer.

## Run it

```sh
npm run replay -- --prompts <file, one prompt per line> --prices data/prices.json --in 2000 --out 500 --telemetry .profile-router-telemetry.log
```

The command prints the result as JSON, then as Markdown tables. `test/fixtures/synthetic-prompts.txt` and `test/fixtures/prices.json` are invented test data, not real prompts or real prices.

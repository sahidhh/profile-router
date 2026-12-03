/**
 * Replay a list of prompts through classify + merge and price the routed models
 * against two baselines: every prompt on Opus, every prompt on Sonnet.
 *
 * Pure: no file system, no network. Prices come from the caller (a prices file
 * with a source URL and date per model); none are hardcoded here.
 * Limits: fixed tokens per prompt, thinking level not priced, no answer-quality check.
 */
import { classify, merge, type Bundles } from "./profile-router.ts";

export type Price = { inputPerMTok: number; outputPerMTok: number };

export type ReplayResult = {
  prompts: number;
  routedUsd: number;
  allOpusUsd: number;
  allSonnetUsd: number;
  per100: { routed: number; allOpus: number; allSonnet: number };
  byProfile: Record<string, number>; // prompt count per profile, "default" for no match
};

/** Opus baseline = first model of the `premium` profile; Sonnet baseline = Sonnet entry of `default.model`. */
function baselineModels(bundles: Bundles): { opus: string; sonnet: string } {
  const opus = bundles.profiles.find((p) => p.name === "premium")?.model?.[0];
  if (!opus) throw new Error("replayCost: no Opus baseline (bundles has no `premium` profile with a model)");
  const sonnet = bundles.default?.model?.find((m) => /sonnet/i.test(m));
  if (!sonnet) throw new Error("replayCost: no Sonnet baseline (bundles.default.model has no Sonnet entry)");
  return { opus, sonnet };
}

function promptCost(model: string, prices: Record<string, Price>, tokens: { input: number; output: number }): number {
  const price = prices[model];
  if (!price) throw new Error(`replayCost: no price for model "${model}"`);
  return (tokens.input / 1_000_000) * price.inputPerMTok + (tokens.output / 1_000_000) * price.outputPerMTok;
}

export function replayCost(
  prompts: string[],
  bundles: Bundles,
  prices: Record<string, Price>,
  tokens: { input: number; output: number },
): ReplayResult {
  const { opus, sonnet } = baselineModels(bundles);
  const opusPerPrompt = promptCost(opus, prices, tokens);
  const sonnetPerPrompt = promptCost(sonnet, prices, tokens);

  let routedUsd = 0;
  const byProfile: Record<string, number> = {};
  let prev: string | null = null;

  for (const prompt of prompts) {
    const matches = classify(prompt, bundles, prev);
    const model = merge(matches, bundles).model?.[0];
    if (!model) throw new Error(`replayCost: no model routed for prompt "${prompt}"`);
    routedUsd += promptCost(model, prices, tokens);

    const name = matches[0]?.profile.name ?? null;
    const key = name ?? "default";
    byProfile[key] = (byProfile[key] ?? 0) + 1;
    prev = name;
  }

  const n = prompts.length;
  const allOpusUsd = n * opusPerPrompt;
  const allSonnetUsd = n * sonnetPerPrompt;
  const per100 = (usd: number) => (n === 0 ? 0 : (usd / n) * 100);

  return {
    prompts: n,
    routedUsd,
    allOpusUsd,
    allSonnetUsd,
    per100: { routed: per100(routedUsd), allOpus: per100(allOpusUsd), allSonnet: per100(allSonnetUsd) },
    byProfile,
  };
}

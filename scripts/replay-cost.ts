/**
 * Replay a prompt list through the router and price it against all-Opus and all-Sonnet.
 *
 *   npm run replay -- --prompts <file> [--prices data/prices.json] [--in 2000] [--out 500] [--telemetry <log>]
 *
 * Prints the ReplayResult as JSON, then a Markdown table. With --telemetry, also reports
 * the real profile mix from a .profile-router-telemetry.log (bad lines are skipped and counted).
 * Limits: fixed tokens per prompt, thinking level not priced, no answer-quality check.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import type { Bundles } from "../profile-router.ts";
import { replayCost, type Price, type ReplayResult } from "../replay-cost.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

type PriceEntry = { inputPerMTok: number | null; outputPerMTok: number | null; source: string | null; date: string | null };

/** Priced models go into `prices`; entries with a null price go into `unpriced` so the error can name them. */
function loadPrices(file: string): { prices: Record<string, Price>; unpriced: Set<string> } {
  const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, PriceEntry>;
  const prices: Record<string, Price> = {};
  const unpriced = new Set<string>();
  for (const [model, e] of Object.entries(raw)) {
    if (typeof e?.inputPerMTok === "number" && typeof e.outputPerMTok === "number") {
      prices[model] = { inputPerMTok: e.inputPerMTok, outputPerMTok: e.outputPerMTok };
    } else {
      unpriced.add(model);
    }
  }
  return { prices, unpriced };
}

type TelemetryMix = { rows: number; skipped: number; byProfile: Record<string, number> };

function parseTelemetry(text: string): TelemetryMix {
  const mix: TelemetryMix = { rows: 0, skipped: 0, byProfile: {} };
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    let profile: unknown;
    try {
      profile = JSON.parse(line)?.chosenProfile;
    } catch {
      profile = undefined;
    }
    if (typeof profile !== "string" || profile === "") {
      mix.skipped++;
      continue;
    }
    mix.rows++;
    mix.byProfile[profile] = (mix.byProfile[profile] ?? 0) + 1;
  }
  return mix;
}

const usd = (n: number) => `$${n.toFixed(4)}`;
const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((1 - part / whole) * 1000) / 10);

function markdown(r: ReplayResult, telemetry?: TelemetryMix): string {
  const lines = [
    `| Run | Total USD | Per 100 prompts |`,
    `| --- | ---: | ---: |`,
    `| Routed | ${usd(r.routedUsd)} | ${usd(r.per100.routed)} |`,
    `| All-Opus | ${usd(r.allOpusUsd)} | ${usd(r.per100.allOpus)} |`,
    `| All-Sonnet | ${usd(r.allSonnetUsd)} | ${usd(r.per100.allSonnet)} |`,
    ``,
    `| Profile | Replay prompts${telemetry ? " | Telemetry rows" : ""} |`,
    `| --- | ---:${telemetry ? " | ---:" : ""} |`,
  ];
  const names = new Set([...Object.keys(r.byProfile), ...Object.keys(telemetry?.byProfile ?? {})]);
  for (const name of names) {
    lines.push(`| ${name} | ${r.byProfile[name] ?? 0}${telemetry ? ` | ${telemetry.byProfile[name] ?? 0}` : ""} |`);
  }
  if (telemetry) lines.push(``, `Telemetry: ${telemetry.rows} rows, ${telemetry.skipped} skipped lines.`);
  return lines.join("\n");
}

function main(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    options: {
      prompts: { type: "string" },
      prices: { type: "string", default: path.join(ROOT, "data", "prices.json") },
      in: { type: "string", default: "2000" },
      out: { type: "string", default: "500" },
      telemetry: { type: "string" },
    },
  });
  if (!values.prompts) throw new Error("--prompts <file> is required (one prompt per line)");
  const tokens = { input: Number(values.in), output: Number(values.out) };
  if (!(tokens.input >= 0 && tokens.output >= 0)) throw new Error("--in and --out must be non-negative numbers");

  const prompts = fs.readFileSync(values.prompts, "utf-8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  const bundles = JSON.parse(fs.readFileSync(path.join(ROOT, "bundles.json"), "utf-8")) as Bundles;
  const { prices, unpriced } = loadPrices(values.prices);

  let result: ReplayResult;
  try {
    result = replayCost(prompts, bundles, prices, tokens);
  } catch (err) {
    const msg = (err as Error).message;
    const model = [...unpriced].find((m) => msg.includes(`"${m}"`));
    if (model) throw new Error(`price for model "${model}" is null in ${values.prices}; fill inputPerMTok, outputPerMTok, source and date`);
    throw err;
  }

  const telemetry = values.telemetry ? parseTelemetry(fs.readFileSync(values.telemetry, "utf-8")) : undefined;
  const savingPct = { vsAllOpus: pct(result.routedUsd, result.allOpusUsd), vsAllSonnet: pct(result.routedUsd, result.allSonnetUsd) };
  console.log(JSON.stringify({ ...result, tokens, savingPct, ...(telemetry ? { telemetry } : {}) }, null, 2));
  console.log("");
  console.log(markdown(result, telemetry));
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`replay-cost: ${(err as Error).message}`);
  process.exitCode = 1;
}

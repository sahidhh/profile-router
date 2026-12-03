import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { classify, type Bundles, type Profile } from "../profile-router.ts";
import { replayCost, type Price } from "../replay-cost.ts";

// All prices below are synthetic test data. They are not real provider prices.

function profile(overrides: Partial<Profile> & { name: string; keywords: string[] }): Profile {
  return { rules: [], skills: [], tools: [], disabledAgents: [], ...overrides };
}

const OPUS = "anthropic/claude-opus-4-8";
const SONNET = "anthropic/claude-sonnet-5";

const fixtureBundles: Bundles = {
  default: { model: ["test/default-model", SONNET] },
  profiles: [
    profile({ name: "alpha", keywords: ["alpha-kw"], model: ["test/alpha-model", SONNET] }),
    profile({ name: "premium", keywords: ["premium-kw"], model: [OPUS] }),
    profile({ name: "impl", keywords: ["write code"], model: ["test/impl-model"], capabilities: { read: true, write: true, execute: true } }),
  ],
};

const fixturePrices: Record<string, Price> = {
  "test/default-model": { inputPerMTok: 1, outputPerMTok: 2 },
  "test/alpha-model": { inputPerMTok: 4, outputPerMTok: 8 },
  "test/impl-model": { inputPerMTok: 6, outputPerMTok: 12 },
  [SONNET]: { inputPerMTok: 10, outputPerMTok: 20 },
  [OPUS]: { inputPerMTok: 100, outputPerMTok: 200 },
};

// 0.5 MTok in + 0.25 MTok out: cost = 0.5 * in + 0.25 * out (exact in binary floating point)
const tokens = { input: 500_000, output: 250_000 };
const cost = (p: Price) => 0.5 * p.inputPerMTok + 0.25 * p.outputPerMTok;

describe("replayCost: routing", () => {
  test("one prompt per profile routes to that profile's first model", () => {
    const r = replayCost(["alpha-kw here", "premium-kw here", "please write code"], fixtureBundles, fixturePrices, tokens);
    assert.equal(r.prompts, 3);
    assert.deepEqual(r.byProfile, { alpha: 1, premium: 1, impl: 1 });
    const expected = cost(fixturePrices["test/alpha-model"]!) + cost(fixturePrices[OPUS]!) + cost(fixturePrices["test/impl-model"]!);
    assert.equal(r.routedUsd, expected);
  });

  test("no match uses default.model[0] and counts under 'default'", () => {
    const r = replayCost(["nothing relevant in this long sentence at all"], fixtureBundles, fixturePrices, tokens);
    assert.deepEqual(r.byProfile, { default: 1 });
    assert.equal(r.routedUsd, cost(fixturePrices["test/default-model"]!));
  });

  test("sticky inheritance: short continuation after a profile prompt counts as that profile", () => {
    const r = replayCost(["please write code for the parser", "ok continue"], fixtureBundles, fixturePrices, tokens);
    assert.deepEqual(r.byProfile, { impl: 2 });
    assert.equal(r.routedUsd, 2 * cost(fixturePrices["test/impl-model"]!));
  });

  test("AC-101-4: no-match prompt then 'continue' equals classify with prev = null (no inheritance -> default)", () => {
    const prompts = ["nothing relevant in this long sentence at all", "continue"];
    const viaClassify = classify("continue", fixtureBundles, null);
    assert.equal(viaClassify.length, 0);
    const r = replayCost(prompts, fixtureBundles, fixturePrices, tokens);
    assert.deepEqual(r.byProfile, { default: 2 });
    assert.equal(r.routedUsd, 2 * cost(fixturePrices["test/default-model"]!));
  });
});

describe("replayCost: math", () => {
  const prompts = ["alpha-kw here", "nothing relevant in this long sentence at all", "premium-kw here", "alpha-kw again"];

  test("all-Opus baseline prices every prompt at premium.model[0]", () => {
    const r = replayCost(prompts, fixtureBundles, fixturePrices, tokens);
    assert.equal(r.allOpusUsd, 4 * cost(fixturePrices[OPUS]!));
  });

  test("all-Sonnet baseline prices every prompt at the Sonnet entry of default.model", () => {
    const r = replayCost(prompts, fixtureBundles, fixturePrices, tokens);
    assert.equal(r.allSonnetUsd, 4 * cost(fixturePrices[SONNET]!));
  });

  test("per100 = usd / prompts * 100 for routed, allOpus, allSonnet", () => {
    const r = replayCost(prompts, fixtureBundles, fixturePrices, tokens);
    assert.equal(r.per100.routed, (r.routedUsd / 4) * 100);
    assert.equal(r.per100.allOpus, (r.allOpusUsd / 4) * 100);
    assert.equal(r.per100.allSonnet, (r.allSonnetUsd / 4) * 100);
  });

  test("empty prompt list gives zero totals and zero per100", () => {
    const r = replayCost([], fixtureBundles, fixturePrices, tokens);
    assert.equal(r.prompts, 0);
    assert.deepEqual(r.per100, { routed: 0, allOpus: 0, allSonnet: 0 });
    assert.deepEqual(r.byProfile, {});
  });
});

describe("replayCost: missing prices", () => {
  test("AC-101-2: routed model missing from prices throws an Error naming the model", () => {
    const prices = { ...fixturePrices };
    delete prices["test/alpha-model"];
    assert.throws(() => replayCost(["alpha-kw here"], fixtureBundles, prices, tokens), (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /test\/alpha-model/);
      return true;
    });
  });

  test("baseline model missing from prices throws (no silent zero)", () => {
    const prices = { ...fixturePrices };
    delete prices[OPUS];
    assert.throws(() => replayCost(["alpha-kw here"], fixtureBundles, prices, tokens), /anthropic\/claude-opus-4-8/);
  });
});

describe("replayCost: real bundles.json + routing-expectations fixture (tracer)", () => {
  const realBundles = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "bundles.json"), "utf-8")) as Bundles;
  const fixture = JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, "fixtures", "routing-expectations.json"), "utf-8"),
  ) as { prompt: string; expected: string }[];

  // Synthetic, distinct price per model so the routed cost identifies the routed model.
  const allModels = [
    ...(realBundles.default?.model ?? []),
    ...realBundles.profiles.flatMap((p) => p.model ?? []),
  ];
  const synthPrices: Record<string, Price> = {};
  [...new Set(allModels)].forEach((m, i) => {
    synthPrices[m] = { inputPerMTok: i + 1, outputPerMTok: 2 * (i + 1) };
  });
  const firstModel = (name: string): string =>
    name === "default"
      ? realBundles.default!.model![0]!
      : realBundles.profiles.find((p) => p.name === name)!.model![0]!;

  fixture.forEach((entry, i) => {
    test(`[${i}] routes to first model of "${entry.expected}"`, () => {
      const r = replayCost([entry.prompt], realBundles, synthPrices, tokens);
      assert.deepEqual(r.byProfile, { [entry.expected]: 1 });
      assert.equal(r.routedUsd, cost(synthPrices[firstModel(entry.expected)]!));
    });
  });

  test("AC-101-3: 'ok continue' after an implementation prompt counts as implementation, not default", () => {
    const impl = fixture.find((e) => e.expected === "implementation")!;
    const r = replayCost([impl.prompt, "ok continue"], realBundles, synthPrices, tokens);
    assert.deepEqual(r.byProfile, { implementation: 2 });
    assert.equal(r.routedUsd, 2 * cost(synthPrices[firstModel("implementation")]!));
  });
});

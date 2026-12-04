import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Bundles } from "../profile-router.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "replay-cost.ts");
const PROMPTS = path.join(ROOT, "test", "fixtures", "synthetic-prompts.txt");
const FIXTURE_PRICES = path.join(ROOT, "test", "fixtures", "prices.json");
const DATA_PRICES = path.join(ROOT, "data", "prices.json");
const DOCS = path.join(ROOT, "docs", "proofs", "replay-cost.md");

const bundles = JSON.parse(fs.readFileSync(path.join(ROOT, "bundles.json"), "utf-8")) as Bundles;
const chainModels = [...new Set([...(bundles.default?.model ?? []), ...bundles.profiles.flatMap((p) => p.model ?? [])])];

function run(args: string[]) {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", SCRIPT, ...args], {
    cwd: ROOT,
    encoding: "utf-8",
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** The script prints pretty JSON first (ends at the first line that is exactly "}"), then a Markdown table. */
function parseJson(stdout: string): any {
  const end = stdout.search(/^\}\s*$/m);
  assert.ok(end >= 0, `no JSON block in stdout:\n${stdout}`);
  return JSON.parse(stdout.slice(0, end + 1));
}

function tmpFile(name: string, content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-cli-"));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, "utf-8");
  return file;
}

describe("replay CLI", () => {
  test("synthetic prompts + synthetic prices: exit 0, JSON with 40 prompts, every profile and default hit", () => {
    const r = run(["--prompts", PROMPTS, "--prices", FIXTURE_PRICES]);
    assert.equal(r.code, 0, r.stderr);
    const out = parseJson(r.stdout);
    assert.equal(out.prompts, 40);
    for (const p of bundles.profiles) assert.ok((out.byProfile[p.name] ?? 0) > 0, `profile ${p.name} not hit`);
    assert.ok((out.byProfile.default ?? 0) >= 5, "fewer than 5 no-match prompts");
    const sum = Object.values(out.byProfile as Record<string, number>).reduce((a, b) => a + b, 0);
    assert.equal(sum, 40);
    assert.deepEqual(out.tokens, { input: 2000, output: 500 });
    assert.ok(out.routedUsd < out.allOpusUsd);
    assert.match(r.stdout, /\| *All-Opus *\|/);
  });

  test("--in/--out change the token counts", () => {
    const r = run(["--prompts", PROMPTS, "--prices", FIXTURE_PRICES, "--in", "1000", "--out", "100"]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(parseJson(r.stdout).tokens, { input: 1000, output: 100 });
  });

  test("all-null prices file: exits non-zero and names a model", () => {
    const nulls = Object.fromEntries(
      chainModels.map((m) => [m, { inputPerMTok: null, outputPerMTok: null, source: null, date: null }]),
    );
    const r = run(["--prompts", PROMPTS, "--prices", tmpFile("null-prices.json", JSON.stringify(nulls))]);
    assert.notEqual(r.code, 0);
    assert.ok(chainModels.some((m) => r.stderr.includes(m)), `stderr names no model: ${r.stderr}`);
  });

  test("prices file missing a routed model: exits non-zero and names it", () => {
    const prices = JSON.parse(fs.readFileSync(FIXTURE_PRICES, "utf-8"));
    delete prices["minimax/minimax-m3"];
    const r = run(["--prompts", PROMPTS, "--prices", tmpFile("prices.json", JSON.stringify(prices))]);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /minimax\/minimax-m3/);
  });

  test("--telemetry adds the real profile mix and counts bad lines", () => {
    const log = [
      JSON.stringify({ timestamp: "t", prompt: "p", chosenProfile: "review", margin: 1, runnerUpProfile: null }),
      JSON.stringify({ timestamp: "t", prompt: "p", chosenProfile: "review", margin: 1, runnerUpProfile: null, model: "m", thinkingLevel: "high" }),
      JSON.stringify({ timestamp: "t", prompt: "p", chosenProfile: "lookup", margin: 0 }),
      "not json",
      JSON.stringify({ timestamp: "t", prompt: "p" }),
      "",
    ].join("\n");
    const r = run(["--prompts", PROMPTS, "--prices", FIXTURE_PRICES, "--telemetry", tmpFile("t.log", log)]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(parseJson(r.stdout).telemetry, { rows: 3, skipped: 2, byProfile: { review: 2, lookup: 1 } });
  });
});

describe("price files and fixtures", () => {
  test("data/prices.json lists every chain model with a verified price, https source and date", () => {
    const prices = JSON.parse(fs.readFileSync(DATA_PRICES, "utf-8"));
    assert.deepEqual(Object.keys(prices).sort(), [...chainModels].sort());
    for (const m of chainModels) {
      const p = prices[m];
      assert.equal(typeof p.inputPerMTok, "number", m);
      assert.equal(typeof p.outputPerMTok, "number", m);
      assert.ok(p.inputPerMTok > 0 && p.outputPerMTok > 0, m);
      assert.match(p.source, /^https:\/\//, m);
      assert.match(p.date, /^\d{4}-\d{2}-\d{2}$/, m);
      assert.equal(p.synthetic, undefined, `${m} must not be synthetic`);
    }
  });

  test("data/prices.json drives a real replay (exit 0)", () => {
    const r = run(["--prompts", PROMPTS, "--prices", DATA_PRICES]);
    assert.equal(r.code, 0, r.stderr);
  });

  test("test/fixtures/prices.json covers the same models, every entry marked synthetic", () => {
    const prices = JSON.parse(fs.readFileSync(FIXTURE_PRICES, "utf-8"));
    assert.deepEqual(Object.keys(prices).sort(), [...chainModels].sort());
    for (const m of chainModels) {
      assert.equal(prices[m].synthetic, true, m);
      assert.equal(typeof prices[m].inputPerMTok, "number");
      assert.equal(typeof prices[m].outputPerMTok, "number");
    }
  });

  test("synthetic prompts fixture has 40 non-empty lines", () => {
    const lines = fs.readFileSync(PROMPTS, "utf-8").split(/\r?\n/).filter((l) => l.trim() !== "");
    assert.equal(lines.length, 40);
  });

  test("proof doc numbers match a replay of data/prompts-2026-12.txt", () => {
    const realPrompts = path.join(ROOT, "data", "prompts-2026-12.txt");
    const lines = fs.readFileSync(realPrompts, "utf-8").split(/\r?\n/).filter((l) => l.trim() !== "");
    assert.equal(lines.length, 100);
    const r = run(["--prompts", realPrompts, "--prices", DATA_PRICES]);
    assert.equal(r.code, 0, r.stderr);
    const out = parseJson(r.stdout);
    const doc = fs.readFileSync(DOCS, "utf-8");
    assert.doesNotMatch(doc, /\{[A-Za-z]+\}/, "doc must not keep placeholders");
    for (const usd of [out.per100.routed, out.per100.allOpus, out.per100.allSonnet]) {
      assert.ok(doc.includes(`$${usd.toFixed(2)}`), `doc must show $${usd.toFixed(2)}`);
    }
    assert.ok(doc.includes(`${Math.round(out.savingPct.vsAllOpus)}% less than all-Opus`));
    assert.ok(doc.includes(`${Math.round(out.savingPct.vsAllSonnet)}% less than all-Sonnet`));
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePolicy, normalize, validate, UserFacingError } from "../lib/analyze.js";

const POLICY = "We collect your email address and usage data. ".repeat(20);
const GOOD = {
  is_privacy_policy: true,
  company: "Duolingo",
  summary: "Sum.",
  data_collected: ["Email", "Usage data"],
  sharing_and_selling: "Shared with vendors.",
  your_rights: ["Access", "Delete"],
  red_flags: [
    { level: "medium", title: "Public profiles", quote: "“Your Profile is public”", why: "Visible to scrapers." },
    { level: "HIGH", title: "Implied consent", quote: "By using the Service", why: "Bundled consent." },
  ],
  gdpr_ccpa_notes: "Mostly aligned.",
};

const reply = (obj, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }),
  text: async () => (status === 503 ? '{"error":{"status":"UNAVAILABLE"}}' : "bad"),
});

test("validate rejects empty, short and huge input", () => {
  assert.throws(() => validate(""), UserFacingError);
  assert.throws(() => validate("short"), /too short/);
  assert.throws(() => validate("x".repeat(100_001)), /longer than/);
  assert.equal(validate("  " + POLICY + "  "), POLICY.trim());
});

test("normalize sorts flags HIGH first, fixes levels and strips quote marks", () => {
  const r = normalize(GOOD);
  assert.deepEqual(r.red_flags.map((f) => f.level), ["HIGH", "MEDIUM"]);
  assert.equal(r.red_flags[1].quote, "Your Profile is public");
  assert.equal(normalize({ is_privacy_policy: false }).is_privacy_policy, false);
  assert.equal(normalize({}).summary, "Not stated.");
});

test("analyzePolicy sends the schema and key, returns clean result", async () => {
  let sent;
  const fetchImpl = async (url, opts) => { sent = { url, opts }; return reply(GOOD); };
  const r = await analyzePolicy(POLICY, { apiKey: "k", fetchImpl });
  assert.equal(r.company, "Duolingo");
  assert.match(sent.url, /gemini-flash-latest:generateContent$/);
  assert.equal(sent.opts.headers["x-goog-api-key"], "k");
  const body = JSON.parse(sent.opts.body);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
});

test("busy primary retries, then falls back to the backup model", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return url.includes("lite") ? reply(GOOD) : reply({}, 503);
  };
  const waits = [];
  const r = await analyzePolicy(POLICY, { apiKey: "k", fetchImpl, wait: async (ms) => waits.push(ms) });
  assert.equal(r.company, "Duolingo");
  assert.deepEqual(waits, [2000, 4000, 8000]);
  assert.equal(urls.length, 5);
  assert.match(urls.at(-1), /gemini-flash-lite-latest/);
});

test("missing API key gives a clear error", async () => {
  await assert.rejects(analyzePolicy(POLICY, { apiKey: "" }), /missing API key/);
});

test("a primary call that hangs times out and falls back to the backup model", async () => {
  const urls = [];
  const fetchImpl = (url, opts) => {
    urls.push(url);
    if (url.includes("lite")) return Promise.resolve(reply(GOOD));
    // Never answers until aborted, like a stuck Gemini request.
    return new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  };
  const r = await analyzePolicy(POLICY, {
    apiKey: "k",
    fetchImpl,
    wait: async () => {},
    primaryTimeoutMs: 30,
    backupReserveMs: 0,
    deadlineMs: 60_000,
  });
  assert.equal(r.company, "Duolingo");
  assert.equal(urls.length, 2); // no pointless retries of the stuck model
  assert.match(urls.at(-1), /gemini-flash-lite-latest/);
});

test("retries stop when they would eat into the backup model's time", async () => {
  let t = 0;
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    t += 15_000; // each busy answer takes 15s
    return url.includes("lite") ? reply(GOOD) : reply({}, 503);
  };
  const r = await analyzePolicy(POLICY, { apiKey: "k", fetchImpl, wait: async (ms) => { t += ms; }, now: () => t });
  assert.equal(r.company, "Duolingo");
  assert.ok(urls.length < 5, "should skip some retries to leave time for the backup");
  assert.match(urls.at(-1), /gemini-flash-lite-latest/);
});

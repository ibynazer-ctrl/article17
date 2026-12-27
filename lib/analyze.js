// Calls Gemini and returns a clean analysis object. Server-side only.
import { SYSTEM_PROMPT, RESPONSE_SCHEMA } from "./prompt.js";

export const MIN_CHARS = 500;
export const MAX_CHARS = 100_000;
const PRIMARY = process.env.GEMINI_MODEL || "gemini-flash-latest";
const BACKUP = process.env.GEMINI_BACKUP_MODEL || "gemini-flash-lite-latest";
const API = process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta/models";
const LEVELS = ["HIGH", "MEDIUM", "LOW"];

export class UserFacingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function validate(text) {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) throw new UserFacingError("Paste a privacy policy first.");
  if (t.length < MIN_CHARS)
    throw new UserFacingError(`That's too short to be a full privacy policy (minimum ${MIN_CHARS.toLocaleString()} characters).`);
  if (t.length > MAX_CHARS)
    throw new UserFacingError(`That's longer than ${MAX_CHARS.toLocaleString()} characters. Paste a shorter policy.`);
  return t;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Gemini sometimes takes far longer than usual. Without a per-call timeout a
// slow call would run until Vercel kills the whole function at 60 seconds, so
// the retries and backup model below would never get a chance to run.
async function callModel(model, text, apiKey, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    return await requestModel(model, text, apiKey, fetchImpl, controller.signal);
  } catch (e) {
    if (controller.signal.aborted) {
      const err = new Error(`Gemini ${model} timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.busy = true;
      err.timedOut = true;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function requestModel(model, text, apiKey, fetchImpl, signal) {
  const res = await fetchImpl(`${API}/${model}:generateContent`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`Gemini ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status;
    err.busy = res.status === 503 || res.status === 429 || /UNAVAILABLE|overloaded/i.test(body);
    throw err;
  }
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return JSON.parse(raw);
}

// Reliability plan: retry the main model after 2, 4 and 8 seconds when Gemini
// is busy, then try the lighter backup once. Everything has to finish inside
// one overall deadline that sits safely under the route's maxDuration, and a
// main-model call that times out goes straight to the faster backup.
export async function analyzePolicy(
  text,
  {
    apiKey,
    fetchImpl = fetch,
    wait = sleep,
    now = Date.now,
    deadlineMs = 52_000, // route.js maxDuration is 60s
    primaryTimeoutMs = 28_000,
    backupReserveMs = 20_000,
  } = {}
) {
  if (!apiKey) throw new UserFacingError("The site isn't set up yet (missing API key).", 500);
  const start = now();
  const left = () => deadlineMs - (now() - start);
  const delays = [0, 2000, 4000, 8000];
  let lastErr;
  for (const d of delays) {
    // Keep enough time in hand for the backup model.
    if (left() - d - backupReserveMs < 5_000) break;
    if (d) await wait(d);
    try {
      const t = Math.min(primaryTimeoutMs, left() - backupReserveMs);
      return normalize(await callModel(PRIMARY, text, apiKey, fetchImpl, t));
    } catch (e) {
      lastErr = e;
      if (!e.busy || e.timedOut) break;
    }
  }
  if (lastErr?.busy && left() > 3_000) {
    try {
      return normalize(await callModel(BACKUP, text, apiKey, fetchImpl, left() - 1_000));
    } catch (e) {
      lastErr = e;
    }
  }
  console.error("[analyze] failed:", lastErr?.message);
  if (lastErr?.busy) throw new UserFacingError("The AI service is busy right now. Please try again in a minute.", 503);
  throw new UserFacingError("Something went wrong analyzing that policy. Please try again.", 502);
}

const str = (v) => (typeof v === "string" ? v.trim() : "");
const list = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

// Make sure the page always gets the shape it expects, whatever the model sent.
export function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  if (r.is_privacy_policy === false) return { is_privacy_policy: false };
  const flags = (Array.isArray(r.red_flags) ? r.red_flags : [])
    .map((f) => ({
      level: LEVELS.includes(str(f?.level).toUpperCase()) ? str(f.level).toUpperCase() : "LOW",
      title: str(f?.title),
      quote: str(f?.quote).replace(/^["“]|["”]$/g, ""),
      why: str(f?.why),
    }))
    .filter((f) => f.title || f.why)
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  return {
    is_privacy_policy: true,
    company: str(r.company),
    summary: str(r.summary) || "Not stated.",
    data_collected: list(r.data_collected),
    sharing_and_selling: str(r.sharing_and_selling) || "Not stated.",
    your_rights: list(r.your_rights),
    red_flags: flags,
    gdpr_ccpa_notes: str(r.gdpr_ccpa_notes) || "Not stated.",
  };
}

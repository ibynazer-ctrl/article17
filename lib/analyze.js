// Calls Gemini and returns a clean analysis object. Server-side only.
import { SYSTEM_PROMPT, RESPONSE_SCHEMA } from "./prompt.js";
import { MIN_CHARS, MAX_CHARS, LONG_POLICY_CHARS, UserFacingError, analysisTiming, checkPolicyLength } from "./policy.js";
export { MIN_CHARS, MAX_CHARS, UserFacingError };

const PRIMARY = process.env.GEMINI_MODEL || "gemini-flash-latest";
const BACKUP = process.env.GEMINI_BACKUP_MODEL || "gemini-flash-lite-latest";
const API = process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta/models";
const LEVELS = ["HIGH", "MEDIUM", "LOW"];

export function validate(text) {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) throw new UserFacingError("Paste a privacy policy first.");
  if (t.length < MIN_CHARS)
    throw new UserFacingError(`That's too short to be a full privacy policy (minimum ${MIN_CHARS.toLocaleString()} characters).`);
  checkPolicyLength(t.length);
  return t;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A slow main-model call must leave time for the backup to read the entire policy.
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
  const candidate = data?.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new UserFacingError("The report was cut off. Try again or analyze smaller sections.", 502);
  }
  const raw = candidate?.content?.parts?.map((p) => p.text || "").join("") || "";
  return JSON.parse(raw);
}

// Retry a busy model after 2, 4 and 8 seconds within the overall deadline.
// A timed-out call goes straight to the alternate model with the same full text.
export async function analyzePolicy(text, options = {}) {
  const {
    apiKey, fetchImpl = fetch, wait = sleep, now = Date.now,
    deadlineMs, primaryTimeoutMs, backupReserveMs,
  } = { ...analysisTiming(text.length), ...options };
  if (!apiKey) throw new UserFacingError("The site isn't set up yet (missing API key).", 500);
  // Long inputs can spend the entire first attempt waiting on Flash.
  // Start with Flash-Lite for these and reserve the longer window for Flash.
  const [first, fallback] = text.length >= LONG_POLICY_CHARS ? [BACKUP, PRIMARY] : [PRIMARY, BACKUP];
  const start = now();
  const left = () => deadlineMs - (now() - start);
  const delays = [0, 2000, 4000, 8000];
  let lastErr;
  for (const d of delays) {
    // Skip a retry when there isn't enough time left for another useful
    // attempt. A few seconds won't be enough to reread a long policy.
    const required = d ? Math.max(5_000, primaryTimeoutMs / 3) : 5_000;
    if (left() - d - backupReserveMs < required) break;
    if (d) await wait(d);
    try {
      const t = Math.min(primaryTimeoutMs, left() - backupReserveMs);
      return normalize(await callModel(first, text, apiKey, fetchImpl, t));
    } catch (e) {
      lastErr = e;
      if (!e.busy || e.timedOut) break;
    }
  }
  if (lastErr?.busy && left() > 3_000) {
    try {
      return normalize(await callModel(fallback, text, apiKey, fetchImpl, left() - 1_000));
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr instanceof UserFacingError) throw lastErr;
  console.error("[analyze] failed:", lastErr?.status || lastErr?.name);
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

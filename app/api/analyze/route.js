import { NextResponse } from "next/server";
import { analyzePolicy, validate, UserFacingError } from "../../../lib/analyze.js";

export const runtime = "nodejs";
export const maxDuration = 60; // seconds; long policies plus retries can take a while

// Simple per-visitor limit so one person can't run up the API bill.
// (Resets when the server restarts; good enough for a free beta.)
const LIMIT = Number(process.env.DAILY_LIMIT_PER_IP || 10);
const hits = new Map();
function allow(ip) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}:${ip}`;
  const n = (hits.get(key) || 0) + 1;
  hits.set(key, n);
  if (hits.size > 5000) hits.clear();
  return n <= LIMIT;
}

export async function POST(req) {
  try {
    const ip = (req.headers.get("x-forwarded-for") || "local").split(",")[0].trim();
    if (!allow(ip)) {
      throw new UserFacingError(`You've reached today's limit of ${LIMIT} analyses. Come back tomorrow.`, 429);
    }
    const body = await req.json().catch(() => ({}));
    const text = validate(body.text);
    const result = await analyzePolicy(text, { apiKey: process.env.GEMINI_API_KEY });
    return NextResponse.json(result);
  } catch (e) {
    const status = e instanceof UserFacingError ? e.status : 500;
    const message = e instanceof UserFacingError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof UserFacingError)) console.error("[api/analyze]", e);
    return NextResponse.json({ error: message }, { status });
  }
}

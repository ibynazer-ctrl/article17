import { makeLimiter } from "../../../lib/limit.js";
import { NextResponse } from "next/server";
import { analyzePolicy, validate, UserFacingError } from "../../../lib/analyze.js";

export const runtime = "nodejs";
export const maxDuration = 180; // Long analyses reserve up to 165s including fallback.

// Simple per-visitor limit so one person can't run up the API bill.
// (Resets when the server restarts; good enough for a free beta.)
const LIMIT = Number(process.env.DAILY_LIMIT_PER_IP || 10);
const allow = makeLimiter(LIMIT);

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const text = validate(body?.text);
    if (!allow(req)) {
      throw new UserFacingError(`You've reached today's limit of ${LIMIT} analyses. Come back tomorrow.`, 429);
    }
    const result = await analyzePolicy(text, { apiKey: process.env.GEMINI_API_KEY });
    return NextResponse.json(result);
  } catch (e) {
    const status = e instanceof UserFacingError ? e.status : 500;
    const message = e instanceof UserFacingError ? e.message : "Something went wrong. Please try again.";
    if (!(e instanceof UserFacingError)) console.error("[api/analyze]", e);
    return NextResponse.json({ error: message }, { status });
  }
}

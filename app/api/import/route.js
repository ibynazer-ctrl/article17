import { importPolicy } from "../../../lib/import-url.js";
import { MAX_URL_CHARS, UserFacingError } from "../../../lib/policy.js";
import { makeLimiter } from "../../../lib/limit.js";

export const runtime = "nodejs";
export const maxDuration = 20;
const allow = makeLimiter(30);
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function POST(req) {
  try {
    if (!allow(req)) throw new UserFacingError("You've reached today's link limit. Paste the policy text instead.", 429);
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
        Number(req.headers.get("content-length")) > MAX_URL_CHARS * 6 + 64) {
      throw new UserFacingError("Enter a valid policy link.");
    }
    const input = await req.json().catch(() => null);
    const result = await importPolicy(input?.url, {
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(12_000)]),
    });
    if (result.pdf) return new Response(result.pdf, {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": "attachment" },
    });
    return Response.json(result, { headers });
  } catch (err) {
    const known = err instanceof UserFacingError;
    return Response.json({ error: known ? err.message : "Couldn’t load this link. Try pasting the text." },
      { status: known ? err.status : 500, headers });
  }
}

// The analysis instructions sent to Gemini. Adapted from the original
// Privacy Policy Analyzer's prompt.txt, now asking for structured JSON so the
// site can show each section and red flag as its own card.

export const SYSTEM_PROMPT = `You are a privacy law analyst. Analyze the privacy policy provided by the user. Write for a general audience in plain English.

If the input is not the actual text of a privacy policy, or is too short to analyze, set "is_privacy_policy" to false and leave every other field empty. Never use outside knowledge about any company.

Otherwise fill every field:
- company: the company or service the policy belongs to, as named in the text ("" if not named).
- summary: 3-5 sentences on what this policy means for the user.
- data_collected: the personal data types collected, one short item each.
- sharing_and_selling: who the data is shared with, and whether it is sold.
- your_rights: what the user can do (for example access, delete, opt out, correct), one short item each.
- red_flags: each concerning clause, with a level (LOW, MEDIUM or HIGH), a short title of at most 6 words, a short exact quote of the clause (copied word for word from the policy, under 30 words, no ellipses), and one sentence explaining why it matters.
- gdpr_ccpa_notes: where the policy appears to meet or fall short of GDPR and CCPA principles.

Rules:
- Only use what is in the policy text. If something isn't mentioned, write "Not stated."
- Read through the end of the policy, including appendices. Apply definitions and exceptions across sections. Ignore repeated page headers and footers, combine duplicate findings and keep jurisdiction-specific conditions clear.
- Order red flags from HIGH to LOW.`;

// Gemini's structured-output schema (OpenAPI subset used by the Gemini API).
export const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    is_privacy_policy: { type: "BOOLEAN" },
    company: { type: "STRING" },
    summary: { type: "STRING" },
    data_collected: { type: "ARRAY", items: { type: "STRING" } },
    sharing_and_selling: { type: "STRING" },
    your_rights: { type: "ARRAY", items: { type: "STRING" } },
    red_flags: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          level: { type: "STRING", enum: ["HIGH", "MEDIUM", "LOW"] },
          title: { type: "STRING" },
          quote: { type: "STRING" },
          why: { type: "STRING" },
        },
        required: ["level", "title", "quote", "why"],
      },
    },
    gdpr_ccpa_notes: { type: "STRING" },
  },
  required: [
    "is_privacy_policy", "company", "summary", "data_collected",
    "sharing_and_selling", "your_rights", "red_flags", "gdpr_ccpa_notes",
  ],
};

// Shared by the source picker and server-side validation.
export const MIN_CHARS = 500;
// Even 6-byte JSON escapes for every character fit Vercel's 4.5 MB body limit.
// A full policy uses one model context, including any appendices and exceptions.
export const MAX_CHARS = 500_000;
export const MAX_CHARS_LABEL = MAX_CHARS.toLocaleString("en-US");
export const LONG_POLICY_CHARS = 50_000;
export const MAX_URL_CHARS = 4096;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;

export function analysisTiming(length) {
  // Keep time for a second full read on the backup model, under the route's 180s deadline.
  return length >= LONG_POLICY_CHARS
    ? { deadlineMs: 165_000, primaryTimeoutMs: 55_000, backupReserveMs: 100_000 }
    : { deadlineMs: 52_000, primaryTimeoutMs: 28_000, backupReserveMs: 20_000 };
}

export class UserFacingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function checkPolicyLength(length) {
  if (length > MAX_CHARS) {
    throw new UserFacingError(
      `This policy is longer than ${MAX_CHARS_LABEL} characters. Split it into smaller sections and analyze each separately.`,
      413
    );
  }
}

export function policyUrl(input) {
  const value = typeof input === "string" ? input.trim() : "";
  const invalid = () => new UserFacingError("Enter a public policy link, such as example.com/privacy.");
  if (!value || value.length > MAX_URL_CHARS || /[\s\\\x00-\x1f]/.test(value)) throw invalid();
  let url;
  try {
    url = new URL(/^[a-z][\w+.-]*:/i.test(value) ? value : "https://" + value);
  } catch {
    throw invalid();
  }
  // Accept regular web domains only. The server also checks the resolved IP at connection time.
  const domain = url.hostname.replace(/\.$/, "");
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$/i.test(domain) ||
      /\.(?:local|localhost|internal|lan|home|arpa|test|invalid|onion)$/i.test(domain)) throw invalid();
  url.hostname = domain;
  url.hash = "";
  return url;
}

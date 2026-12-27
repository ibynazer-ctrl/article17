// Shared by the source picker and server-side validation.
export const MIN_CHARS = 500;
export const MAX_CHARS = 100_000;
export const MAX_URL_CHARS = 4096;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;

export class UserFacingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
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

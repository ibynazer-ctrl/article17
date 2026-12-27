import { lookup } from "node:dns";
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { promisify } from "node:util";
import { brotliDecompress, gunzip, inflate } from "node:zlib";
import { Parser } from "htmlparser2";
import ipaddr from "ipaddr.js";
import { MIN_CHARS, MAX_CHARS, UserFacingError, policyUrl } from "./policy.js";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const DECODERS = new Map([["gzip", promisify(gunzip)], ["br", promisify(brotliDecompress)], ["deflate", promisify(inflate)]]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const UNREADABLE = "We couldn’t read that page. Check the link or paste the policy text instead.";
const TOO_LARGE = "That page is too large to import. Paste the policy text or choose a PDF instead.";

export function publicAddress(address) {
  const ip = ipaddr.parse(address);
  if (address === "168.63.129.16") return false; // Azure platform address
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || ip.match(ipaddr.parse("2000::"), 3));
}

// Check the DNS answer inside the socket lookup. The connection uses exactly
// the checked address, with the original hostname retained for TLS and Host.
export function publicLookup(host, options, callback, resolve = lookup) {
  resolve(host + ".", { all: true, order: "ipv4first" }, (error, answers) => {
    if (error || !answers.length) return callback(new UserFacingError(UNREADABLE));
    if (answers.some(({ address }) => !publicAddress(address))) {
      return callback(new UserFacingError("Only public web pages can be imported."));
    }
    if (options.all) return callback(null, answers);
    callback(null, answers[0].address, answers[0].family);
  });
}

function requestPage(url, signal) {
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    get(url, {
      agent: false,
      signal,
      lookup: publicLookup,
      headers: {
        "User-Agent": "Article17/1.0 (privacy policy reader)",
        Accept: "text/html, application/xhtml+xml, text/plain, application/pdf",
        "Accept-Encoding": "gzip, br, deflate",
      },
    }, resolve).on("error", reject);
  });
}

const SKIP = new Set(["head", "nav", "script", "style", "noscript", "template", "svg", "iframe", "select", "textarea", "button", "canvas"]);
const BREAK = new Set(["p", "div", "br", "li", "section", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "td", "th", "dt", "dd", "article", "main", "hr"]);

// Stream text only. Never execute page scripts or load any of its subresources.
export function pageText(html) {
  let all = "", main = "", skipDepth = 0, mainDepth = 0;
  const stack = [];
  const panels = new Set();
  function add(text) {
    if (skipDepth) return;
    all += text;
    if (mainDepth) main += text;
  }
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (stack.length > 256) throw new UserFacingError(UNREADABLE);
      // Collapsed disclosure panels often contain the bulk of a policy.
      if (attrs["aria-controls"]) {
        for (const id of attrs["aria-controls"].split(/\s+/)) panels.add(id);
      }
      const hidden = attrs.hidden !== undefined || attrs["aria-hidden"] === "true"
        || /(?:^|;)\s*display\s*:\s*none/i.test(attrs.style || "");
      const skip = SKIP.has(tag) || attrs.role === "navigation" || (hidden && !panels.has(attrs.id));
      const primary = tag === "main" || attrs.role === "main";
      stack.push({ skip, primary });
      if (skip) skipDepth++;
      if (primary) mainDepth++;
      if (BREAK.has(tag)) add("\n");
    },
    onclosetag(tag) {
      if (BREAK.has(tag)) add("\n");
      const frame = stack.pop();
      if (frame?.primary) mainDepth--;
      if (frame?.skip) skipDepth--;
    },
    ontext(text) { add(text.replace(/\s+/g, " ")); },
  });
  parser.end(html);
  const clean = (s) => s.split(/\n+/).map(line => line.trim()).filter(Boolean).join("\n");
  const content = clean(main);
  return content.length >= MIN_CHARS ? content : clean(all);
}

async function readPage(response) {
  const type = response.headers["content-type"] || "";
  const kind = type.split(";")[0].trim().toLowerCase();
  const pdf = kind === "application/pdf";
  if (!pdf && !["text/plain", "text/html", "application/xhtml+xml"].includes(kind)) {
    throw new UserFacingError("Use a link to a public privacy policy page or PDF.");
  }
  const encoding = response.headers["content-encoding"]?.toLowerCase() || "identity";
  const decompress = DECODERS.get(encoding);
  if (encoding !== "identity" && !decompress) throw new UserFacingError(UNREADABLE);
  if (Number(response.headers["content-length"]) > MAX_BYTES) throw new UserFacingError(TOO_LARGE);
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new UserFacingError(TOO_LARGE);
    chunks.push(chunk);
  }
  let bytes = Buffer.concat(chunks);
  if (decompress) {
    try {
      bytes = await decompress(bytes, { maxOutputLength: MAX_BYTES });
    } catch (error) {
      if (error.code === "ERR_BUFFER_TOO_LARGE") throw new UserFacingError(TOO_LARGE);
      throw new UserFacingError(UNREADABLE);
    }
  }
  if (pdf) {
    if (!bytes.subarray(0, 1024).includes("%PDF-")) throw new UserFacingError(UNREADABLE);
    return { pdf: bytes };
  }
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] || "utf-8";
  const body = new TextDecoder(charset).decode(bytes);
  const text = kind === "text/plain" ? body.trim() : pageText(body);
  if (text.length < MIN_CHARS) {
    throw new UserFacingError("We couldn’t find enough text on that page. Open the policy and paste its full text instead.");
  }
  if (text.length > MAX_CHARS) throw new UserFacingError("That page exceeds 100,000 characters. Paste just the policy text instead.");
  return { text };
}

export async function importPolicy(input, { request = requestPage, signal = AbortSignal.timeout(12_000) } = {}) {
  let url = policyUrl(input);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await request(url, signal);
      try {
        if (REDIRECTS.has(response.statusCode) && response.headers.location) {
          url = policyUrl(new URL(response.headers.location, url).href);
          continue;
        }
        if (response.statusCode !== 200) throw new UserFacingError(UNREADABLE);
        return await readPage(response);
      } finally {
        response.destroy();
      }
    }
    throw new UserFacingError("That link redirects too many times. Paste the final policy URL instead.");
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    if (signal.aborted) throw new UserFacingError("That page took too long to load. Try again or paste the policy text.", 504);
    throw new UserFacingError(UNREADABLE, 502);
  }
}

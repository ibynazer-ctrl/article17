import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { MAX_CHARS, policyUrl, UserFacingError } from "../lib/policy.js";
import { publicLookup, publicAddress, importPolicy, pageText } from "../lib/import-url.js";
import { POST } from "../app/api/import/route.js";

const policy = "We collect your email to send alerts. You may opt out at any time. ".repeat(10).trim();
function response(body, headers = {}, status = 200) {
  return Object.assign(Readable.from([Buffer.from(body)]), {
    statusCode: status, headers: { "content-type": "text/html", ...headers },
  });
}

test("public links default to HTTPS and retain queries without page fragments", () => {
  assert.equal(policyUrl("  Example.com/privacy?lang=en#intro ").href, "https://example.com/privacy?lang=en");
  assert.equal(policyUrl("http://example.com:80/").href, "http://example.com/");
  for (const value of [null, "", "bad link", "file:///policy", "ftp://example.com", "http://localhost",
    "https://site.local/", "http://a:b@example.com", "https://example.com:8080",
    "http://127.0.0.1", "http://[::1]/", "a".repeat(4097)]) {
    assert.throws(() => policyUrl(value), UserFacingError);
  }
});

test("DNS results must be entirely public and the socket receives only verified addresses", async () => {
  for (const ip of ["0.0.0.0", "127.0.0.1", "10.0.0.2", "172.16.0.8", "192.168.1.1", "169.254.169.254",
    "168.63.129.16", "100.64.0.1", "::1", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "2001:db8::1"]) {
    assert.equal(publicAddress(ip), false, ip);
  }
  const v4 = { address: "1.1.1.1", family: 4 };
  const v6 = { address: "2606:4700:4700::1111", family: 6 };
  function resolve(answers, all) {
    return new Promise((ok, fail) => publicLookup("example.com", { all },
      (err, address, family) => err ? fail(err) : ok(all ? address : { address, family }),
      (name, opts, done) => {
        assert.equal(name, "example.com.");
        assert.equal(opts.all, true);
        done(null, answers);
      }));
  }
  assert.deepEqual(await resolve([v4, v6], true), [v4, v6]);
  assert.deepEqual(await resolve([v4], false), v4);
  await assert.rejects(resolve([v4, { address: "10.0.0.1", family: 4 }], true), /public/);
  await assert.rejects(resolve([], false), /read/);
});

test("policy extraction retains collapsed clauses, decodes entities and ignores page chrome", () => {
  const html = `<head><title>Title</title></head><nav>Menu</nav><form><main>
    <h1>Privacy &amp; cookies</h1><script>hidden()</script><style>hidden</style>
    <button aria-controls="sharing">Expand</button><div id="sharing" aria-hidden="true">
    <p>We <strong>never</strong> sell data.</p><p>${policy}</p></div>
    <p hidden>junk</p></main></form><footer>Links</footer>`;
  assert.equal(pageText(html), "Privacy & cookies\nWe never sell data.\n" + policy);
});

test("relative redirects revalidate the destination and share a deadline", async () => {
  const calls = [];
  const result = await importPolicy("example.org/start", { request(url, signal) {
    calls.push([url.href, signal]);
    return calls.length === 1 ? response("", { location: "/privacy" }, 302) : response(policy);
  } });
  assert.equal(result.text, policy);
  assert.equal(calls[1][0], "https://example.org/privacy");
  assert.equal(calls[0][1], calls[1][1]);
  await assert.rejects(importPolicy("example.org", {
    request: () => response("", { location: "http://localhost/" }, 301),
  }), /public/);
  await assert.rejects(importPolicy("example.org", {
    request: () => response("", { location: "/" }, 307),
  }), /redirects/);
});

test("plain text, compressed HTML and direct PDF links are handled by type", async () => {
  const run = (body, headers) => importPolicy("example.com", { request: () => response(body, headers) });
  assert.equal((await run(policy, { "content-type": "text/plain; charset=UTF-8" })).text, policy);
  assert.equal((await run(gzipSync(policy), { "content-encoding": "gzip" })).text, policy);
  assert.equal((await run(brotliCompressSync(policy), { "content-encoding": "br" })).text, policy);
  const pdf = Buffer.from("%PDF-1.7\nexample");
  assert.deepEqual((await run(pdf, { "content-type": "application/pdf" })).pdf, pdf);
  await assert.rejects(run(policy, { "content-type": "application/pdf" }), /read/);
  await assert.rejects(run(policy, { "content-type": "image/jpeg" }), /public/);
});

test("incomplete or oversized pages fail without truncating or sending a partial policy", async () => {
  const run = (body, headers) => importPolicy("example.com", { request: () => response(body, headers) });
  await assert.rejects(run("Loading…"), /enough text/);
  const full = "a".repeat(MAX_CHARS - 8) + "Appendix";
  assert.equal((await run("<main><p>" + full + "</p></main>")).text, full);
  assert.equal((await run(full, { "content-type": "text/plain" })).text, full);
  await assert.rejects(run(full + "!"), { status: 413, message: /500,000/ });
  await assert.rejects(run("", { "content-length": "5000000" }), /too large/);
  const big = Buffer.alloc(4 * 1024 * 1024 + 1);
  await assert.rejects(run(big), /too large/);
  await assert.rejects(run(gzipSync(big), { "content-encoding": "gzip" }), /too large/);
  await assert.rejects(importPolicy("example.org", { signal: AbortSignal.abort(), request() { throw Error(); } }), /too long/);
});

test("the import endpoint handles bad requests without revealing internals or caching the URL", async () => {
  const res = await POST(new Request("https://example.com/api/import", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "null",
  }));
  assert.equal(res.status, 400);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match((await res.json()).error, /public/);
});

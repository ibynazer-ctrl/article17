import { test } from "node:test";
import assert from "node:assert/strict";
import { readPdf } from "../lib/pdf.js";
import { MAX_PDF_BYTES } from "../lib/policy.js";

// Small, self-contained PDF fixture with standard Helvetica text streams.
function pdf(pages) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => (4 + 2 * i) + " 0 R").join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const text of pages) {
    const stream = "BT /F1 10 Tf 30 700 Td 12 TL " + text.split("\n").map(line => `(${line}) Tj T*`).join(" ") + " ET";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let data = "%PDF-1.4\n";
  let xref = "0000000000 65535 f \n";
  for (const [i, obj] of objects.entries()) {
    xref += String(data.length).padStart(10, "0") + " 00000 n \n";
    data += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  const count = objects.length + 1;
  return new Blob([data, `xref\n0 ${count}\n${xref}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${data.length}\n%%EOF`]);
}

const read = file => readPdf(file, AbortSignal.timeout(10000));

test("the PDF reader extracts policy text in page order and counts pages", async () => {
  const first = "We collect your email and usage data.\n".repeat(10).trim();
  const last = "You can ask us to delete these records.\n".repeat(10).trim();
  const { text, pages } = await read(pdf([first, last]));
  assert.equal(pages, 2);
  assert.equal(text.replace(/\s+/g, " "), (first + " " + last).replace(/\s+/g, " "));
});

test("the PDF reader rejects invalid files and unsupported lengths", async () => {
  await assert.rejects(read(new Blob()), /empty/);
  await assert.rejects(read(new Blob(["not a PDF"])), /open/);
  await assert.rejects(read({ size: MAX_PDF_BYTES + 1 }), /10 MB/);
  await assert.rejects(read(pdf(["short"])), /500/);
  await assert.rejects(read(pdf([""])), /readable/);
  await assert.rejects(read(pdf(Array(101).fill("page"))), /100 pages/);
});

test("a 40-page PDF over 100,000 characters preserves every page and the last clause", async () => {
  const paragraph = "We collect usage records for account analytics. You may opt out.\n".repeat(44);
  const pages = Array.from({ length: 40 }, (_, i) => `Policy page ${i + 1}\n${paragraph}End of page ${i + 1}`);
  const actual = await read(pdf(pages));
  assert.equal(actual.pages, 40);
  assert.ok(actual.text.length > 100_000);
  assert.equal(actual.text.replace(/\s+/g, " "), pages.join(" ").replace(/\s+/g, " "));
});

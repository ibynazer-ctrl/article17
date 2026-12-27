import { MIN_CHARS, MAX_CHARS, MAX_PDF_BYTES, MAX_PDF_PAGES, UserFacingError } from "./policy.js";

const INVALID = "We couldn’t open this PDF. Try a different file or paste the policy text.";
const IMAGE_ONLY = "This PDF has pages without readable text. Choose a searchable PDF or paste the full policy.";

// Import PDF.js only after the visitor chooses a file. Its worker is bundled
// locally, so neither the original file nor its name is sent to another service.
export async function readPdf(file, signal) {
  if (!file.size) throw new UserFacingError("This file is empty. Choose a different PDF.");
  if (file.size > MAX_PDF_BYTES) throw new UserFacingError("Choose a PDF up to 10 MB or paste the policy text.");
  if (!(await file.slice(0, 1024).text()).includes("%PDF-")) throw new UserFacingError(INVALID);

  const { getDocument, GlobalWorkerOptions, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  const data = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const task = getDocument({ data, disableFontFace: true, useWorkerFetch: false, useSystemFonts: true });
  const stop = () => task.destroy().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES) throw new UserFacingError("Choose a PDF with up to 100 pages.");
    let text = "";
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const section = items.map(item => (item.str || "") + (item.hasEOL ? "\n" : "")).join("").trim();
      if (!section) {
        const { fnArray } = await page.getOperatorList();
        if (fnArray.includes(OPS.paintImageXObject) || fnArray.includes(OPS.paintInlineImageXObject)) {
          throw new UserFacingError(IMAGE_ONLY);
        }
      } else {
        text += (text ? "\n\n" : "") + section;
      }
      page.cleanup();
      if (text.length > MAX_CHARS) throw new UserFacingError("This PDF exceeds 100,000 characters. Paste just the policy text.");
    }
    if (!text) throw new UserFacingError(IMAGE_ONLY);
    if (text.length < MIN_CHARS) throw new UserFacingError("This PDF has fewer than 500 readable characters. Choose the full policy.");
    return { text, pages: pdf.numPages };
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    if (error.name === "PasswordException") throw new UserFacingError("This PDF is password protected. Choose an unlocked copy.");
    throw new UserFacingError(INVALID);
  } finally {
    signal.removeEventListener("abort", stop);
    if (!signal.aborted) await task.destroy().catch(() => {});
  }
}

# Article 17

**Privacy policies in plain English.** Enter a public URL, choose a PDF or paste the policy text. Article 17 shows what it collects, who it's shared with, your rights, GDPR & CCPA notes, and every red flag, rated High / Medium / Low with the exact clause quoted.

A [N4ZER](https://github.com/ibynazer-ctrl) product, built by Ibrahim Nazer. The successor to the [Privacy Policy Analyzer](https://github.com/ibynazer-ctrl/privacy-policy-analyzer) (Streamlit), rebuilt as a full website with its own design.

## Ways to analyze a policy

- **Policy URL** accepts public HTTP and HTTPS links. The server reads HTML, plain text and PDF links up to 4 MiB. It follows up to four redirects, verifies public addresses on each connection and times out after 12 seconds. If a site requires sign-in or JavaScript to display its policy, paste the text instead.
- **PDF file** accepts a searchable PDF up to 10 MiB and 100 pages. Click to choose a file or drop one onto the PDF panel. A local PDF.js worker extracts the text in the browser. Unlock protected documents or run OCR on scans before importing.
- **Paste text** accepts the full policy. All three sources accept 500 to 500,000 characters. Switching tabs keeps drafts in memory. “Analyze another” clears them.

The analyzer sends the entire policy in one request so it can connect clauses across pages. It never cuts off the end to fit the limit. Policies of 50,000 characters or more start on Flash-Lite and reserve time for Flash if needed, with a total budget of 165 seconds. Shorter policies start on Flash and retain the 52-second budget. Importing a link or reading a PDF happens before this timer starts.

## Stack

- **Next.js** (App Router) front end with a custom "cinematic" design and CSS scroll animations
- **Gemini API** for the analysis, using structured JSON output so each red flag renders as its own card
- Retries after 2, 4 and 8 seconds when Gemini is busy, then tries the alternate model if needed
- Self-hosted fonts (no third-party requests from visitors' browsers)
- A simple daily limit per visitor to protect the API budget

| Path | What it is |
|---|---|
| `app/page.js` | Hero, results, sample and how it works |
| `app/Analyzer.js` | Source tabs, validation, loading and recovery |
| `app/api/import/route.js`, `lib/import-url.js` | Public URL retrieval and text extraction |
| `lib/pdf.js` | Browser PDF extraction |
| `app/globals.css` | Design and animations |
| `app/api/analyze/route.js` | Validated analysis requests |
| `lib/analyze.js` | Calls Gemini, retries, cleans the result |
| `lib/prompt.js` | The analysis instructions and output schema |
| `tests/` | Tests (`npm test`) |

## Run it locally

Use Node.js 22.13+ or 24 LTS. The tests and production build run without a Gemini key.

```bash
npm ci
cp .env.example .env.local   # then paste your Gemini API key into .env.local
npm run dev                  # open http://localhost:3000
```

## Privacy

The app fetches public URLs on the server. Local PDF files and their names stay on the device. The app sends policy text to Google's Gemini API for analysis and has no database of submissions. Avoid links containing private tokens and confidential documents.

*Automated analysis, not legal advice.*

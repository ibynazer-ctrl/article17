# Article 17

**Privacy policies in plain English.** Paste any privacy policy and Article 17 shows what it collects, who it's shared with, your rights, GDPR & CCPA notes, and every red flag, rated High / Medium / Low with the exact clause quoted.

A [N4ZER](https://github.com/ibynazer-ctrl) product, built by Ibrahim Nazer. The successor to the [Privacy Policy Analyzer](https://github.com/ibynazer-ctrl/privacy-policy-analyzer) (Streamlit), rebuilt as a full website with its own design.

## Stack

- **Next.js** (App Router) front end with a custom "cinematic" design and CSS scroll animations
- **Gemini API** for the analysis, using structured JSON output so each red flag renders as its own card
- Same reliability plan as the original app: retries after 2, 4 and 8 s when Gemini is busy, then a lighter backup model
- Self-hosted fonts (no third-party requests from visitors' browsers)
- A simple daily limit per visitor to protect the API budget

| Path | What it is |
|---|---|
| `app/page.js` | The whole page: hero, analyzer, results, sample, how it works |
| `app/globals.css` | Design and animations |
| `app/api/analyze/route.js` | The API the page calls |
| `lib/analyze.js` | Calls Gemini, retries, cleans the result |
| `lib/prompt.js` | The analysis instructions and output schema |
| `tests/` | Tests (`npm test`) |

## Run it locally

```bash
npm install
cp .env.example .env.local   # then paste your Gemini API key into .env.local
npm run dev                  # open http://localhost:3000
```

## Privacy

Article 17 doesn't store what users paste. Policies are sent to Google's Gemini API for analysis.

*Automated analysis, not legal advice.*

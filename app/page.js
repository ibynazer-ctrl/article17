"use client";

import { useEffect, useRef, useState } from "react";
import Analyzer from "./Analyzer.js";

// The real Duolingo result from the original analyzer, shown before anyone runs one.
const SAMPLE = [
  { level: "HIGH", title: "Using it means consenting", why: "Agreement to data practices is bundled into simply using the app." },
  { level: "MEDIUM", title: "Public by default", why: "Profiles and learning activity are visible to anyone, scrapers included." },
  { level: "MEDIUM", title: "Your voice trains AI", why: "Audio and text from AI features may train Duolingo's own models." },
];

const LEVEL_LABEL = { HIGH: "High risk", MEDIUM: "Medium risk", LOW: "Low risk" };

function MadeBy({ height = 13 }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span className="caps" style={{ color: "var(--faint)", fontSize: 10 }}>by</span>
      <img src="/n4zer-wordmark.png" alt="N4ZER" style={{ height, width: "auto", display: "block" }} />
    </span>
  );
}

function FlagCard({ f, quote = true }) {
  return (
    <div className="card reveal">
      <p className={`lvl caps lvl-${f.level}`}>{LEVEL_LABEL[f.level]}</p>
      <h3>{f.title}</h3>
      {quote && f.quote ? <blockquote>“{f.quote}”</blockquote> : null}
      <p>{f.why}</p>
    </div>
  );
}

export default function Home() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState("url");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const heroRef = useRef(null);

  // Paper tilts toward the mouse (CSS variables, so React doesn't re-render).
  function tilt(e) {
    const el = heroRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(x * 14).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(-y * 10).toFixed(2)}deg`);
  }
  function untilt() {
    heroRef.current?.style.setProperty("--rx", "0deg");
    heroRef.current?.style.setProperty("--ry", "0deg");
  }

  useEffect(() => {
    if (result) {
      const section = document.getElementById("results");
      section.focus({ preventScroll: true });
      section.scrollIntoView();
    }
  }, [result]);

  function reset() {
    setResult(null);
    setRevision((n) => n + 1);
    requestAnimationFrame(() => {
      document.getElementById("source-" + mode)?.focus({ preventScroll: true });
      document.getElementById("analyze")?.scrollIntoView();
    });
  }

  return (
    <main>
      {/* HERO */}
      <section className="hero" id="top" ref={heroRef} onMouseMove={tilt} onMouseLeave={untilt}>
        <div className="doc-scroll" aria-hidden="true">
          <div className="doc-tilt">
            <div className="doc">
              <span className="h" style={{ width: "55%", "--i": 0 }} />
              <span style={{ width: "100%", "--i": 1 }} />
              <span style={{ width: "92%", "--i": 2 }} />
              <span className="r" style={{ width: "78%", "--i": 3 }} />
              <span style={{ width: "96%", "--i": 4 }} />
              <span style={{ width: "70%", "--i": 5 }} />
              <span className="r" style={{ width: "100%", "--i": 6 }} />
              <span className="r" style={{ width: "64%", "--i": 7 }} />
              <span style={{ width: "88%", "--i": 8 }} />
              <span style={{ width: "94%", "--i": 9 }} />
              <span className="a" style={{ width: "82%", "--i": 10 }} />
              <span style={{ width: "60%", "--i": 11 }} />
              <span style={{ width: "98%", "--i": 12 }} />
              <span className="r" style={{ width: "48%", "--i": 13 }} />
            </div>
          </div>
        </div>
        <div className="shade" aria-hidden="true" />

        <header className="topbar">
          <a href="#top" style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span className="logo">Article 17</span>
            <MadeBy />
          </a>
          <button
            className="menu-btn"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <span /><span /><span />
          </button>
        </header>
        {menuOpen && (
          <nav className="menu" id="site-menu" onClick={() => setMenuOpen(false)}>
            <a href="#analyze">Analyze a policy</a>
            {result ? <a href="#results">Your analysis</a> : <a href="#sample">Sample result</a>}
            <a href="#how">How it works</a>
            <a href="https://github.com/ibynazer-ctrl" target="_blank" rel="noreferrer">GitHub</a>
          </nav>
        )}

        <div className="hero-copy">
          <h1>What did you<br />really agree to?</h1>
          <div className="hero-row">
            <p>
              Article 17 reads privacy policies so you don&apos;t have to. What&apos;s collected, who gets it,
              what you can do about it, and the clauses worth worrying about.
            </p>
            <a href="#analyze" className="caps">Analyze a policy ↓</a>
          </div>
        </div>
      </section>

      <Analyzer key={revision} mode={mode} setMode={setMode} onResult={setResult} />

      {/* RESULTS */}
      {result && (
        <section id="results" tabIndex={-1} aria-label="Policy analysis" className="wrap section">
          <div className="result-head">
            <h2>{result.company || "Your policy"}, decoded</h2>
            <button className="btn btn-ghost" onClick={reset}>Analyze another</button>
          </div>
          <p className="summary">{result.summary}</p>

          <p className="kicker">
            Red flags · {result.red_flags.length}
          </p>
          {result.red_flags.length ? (
            <div className="cards">
              {result.red_flags.map((f, i) => <FlagCard key={i} f={f} />)}
            </div>
          ) : (
            <p className="note">No red flags found.</p>
          )}

          <div className="grid2">
            <div className="block reveal">
              <h3>Data collected</h3>
              {result.data_collected.length ? (
                <ul>{result.data_collected.map((d, i) => <li key={i}>{d}</li>)}</ul>
              ) : <p>Not stated.</p>}
            </div>
            <div className="block reveal">
              <h3>Sharing &amp; selling</h3>
              <p>{result.sharing_and_selling}</p>
            </div>
            <div className="block reveal">
              <h3>Your rights</h3>
              {result.your_rights.length ? (
                <div className="chips">{result.your_rights.map((r, i) => <span key={i}>{r}</span>)}</div>
              ) : <p>Not stated.</p>}
            </div>
            <div className="block reveal">
              <h3>GDPR &amp; CCPA notes</h3>
              <p>{result.gdpr_ccpa_notes}</p>
            </div>
          </div>
          <p className="disclaimer">This is an automated analysis, not legal advice.</p>
        </section>
      )}

      {/* SAMPLE */}
      {!result && (
        <section id="sample" className="wrap section reveal">
          <p className="kicker">02 · Sample · Duolingo</p>
          <div className="cards">
            {SAMPLE.map((f, i) => <FlagCard key={i} f={f} quote={false} />)}
          </div>
        </section>
      )}

      {/* HOW */}
      <section id="how" className="wrap section reveal">
        <p className="kicker">03 · How it works</p>
        <div className="steps">
          <div>
            <h3>Add</h3>
            <p>Enter a public link, choose a PDF or paste the privacy policy text.</p>
          </div>
          <div>
            <h3>Read</h3>
            <p>AI reads it against GDPR and CCPA principles, using only what the policy says.</p>
          </div>
          <div>
            <h3>Decide</h3>
            <p>See what&apos;s collected, who gets it, your rights, and every red flag, rated.</p>
          </div>
        </div>
      </section>

      <footer>
        <span className="caps" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <img src="/n4zer-wordmark.png" alt="N4ZER" style={{ height: 18, width: "auto" }} />
          <span>Article 17 · Automated analysis, not legal advice</span>
        </span>
        <span className="caps">Built by Ibrahim Nazer</span>
      </footer>
    </main>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_CHARS_LABEL, MIN_CHARS, LONG_POLICY_CHARS, analysisTiming, checkPolicyLength, policyUrl, UserFacingError,
} from "../lib/policy.js";
import { readPdf } from "../lib/pdf.js";

const SOURCES = [
  { id: "url", label: "Policy URL", short: "URL" },
  { id: "pdf", label: "PDF file", short: "PDF" },
  { id: "text", label: "Paste text", short: "Text" },
];

const PATHS = {
  url: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  pdf: "M6 2h8l5 5v15H5V2h1 M14 2v6h5 M9 12h6 M9 16h5",
  text: "M4 5h16 M4 10h12 M4 15h16 M4 20h10",
  arrow: "M3 12h17 M14 5l7 7-7 7",
  lock: "M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1 M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  upload: "M12 16V3 M6 9l6-6 6 6 M3 15v5h18v-5",
  close: "M6 6l12 12 M18 6L6 18",
  check: "M4 12l5 5L20 6",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

async function post(path, data, signal) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal,
  });
  if (path === "/api/import" && response.ok && response.headers.get("content-type")?.startsWith("application/pdf")) {
    return (await readPdf(await response.blob(), signal)).text;
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new UserFacingError(body?.error || "We couldn’t finish that request. Please try again.");
  return path === "/api/import" ? body.text : body;
}

function SourceTabs({ mode, select, disabled }) {
  function move(event, index) {
    const end = SOURCES.length - 1;
    const next = { ArrowLeft: index ? index - 1 : end, ArrowRight: index === end ? 0 : index + 1, Home: 0, End: end }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(SOURCES[next].id);
    event.currentTarget.parentElement.children[next].focus();
  }
  return (
    <div className="sources" role="tablist" aria-label="Policy source">
      {SOURCES.map(({ id, label, short }, index) => (
        <button key={id} id={`source-${id}`} role="tab" type="button" aria-label={label}
          aria-selected={mode === id} tabIndex={mode === id ? 0 : -1} aria-controls={`panel-${id}`}
          disabled={disabled} onClick={() => select(id)} onKeyDown={(e) => move(e, index)}>
          <Icon name={id} /><span>{label}</span><span className="short-name">{short}</span>
        </button>
      ))}
    </div>
  );
}

function PdfPicker({ pdf, choose, disabled, reading }) {
  const picker = useRef(null);
  const trigger = useRef(null);
  const [dragging, setDragging] = useState(false);
  function drop(e) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) choose(e.dataTransfer.files);
  }
  return (
    <div className={`pdf-area${dragging ? " dragging" : ""}${pdf ? " picked" : ""}`}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={drop}>
      <input hidden ref={picker} type="file" accept=".pdf,application/pdf" aria-label="Choose PDF"
        disabled={disabled} onChange={(e) => { if (e.target.files.length) choose(e.target.files); e.target.value = ""; }} />
      <button type="button" ref={trigger} className="file-select" disabled={disabled} onClick={() => picker.current.click()}
        aria-label={pdf ? "Replace PDF" : "Choose PDF"}>
        <Icon name={pdf ? "pdf" : "upload"} />
        {pdf ? (
          <span className="file-details">
            <strong title={pdf.name}>{pdf.name}</strong>
            <span className="note">{reading ? "Reading PDF…" : `${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"} · Replace PDF`}</span>
          </span>
        ) : (
          <span><strong>Choose a PDF</strong><span className="drop-copy"> or drop it here</span>
            <span className="note">Searchable PDF · Up to 10 MB and 100 pages</span>
          </span>
        )}
      </button>
      {pdf && <button type="button" className="clear-input" disabled={disabled} aria-label="Remove PDF"
        onClick={() => { choose(null); trigger.current.focus(); }}>
        <Icon name="close" />
      </button>}
    </div>
  );
}

export default function Analyzer({ mode, setMode, onResult }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState(null);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const [longPolicy, setLongPolicy] = useState(false);
  const active = useRef(null);
  const urlInput = useRef(null);
  const reading = stage === "Reading PDF…";
  const busy = Boolean(stage) && !reading;
  const length = text.trim().length;
  const ready = mode === "url" ? url.trim() : mode === "pdf" ? pdf?.text : length;
  useEffect(() => () => active.current?.abort(), []);

  function clearResponse() {
    setError("");
    onResult(null);
  }

  function select(id) {
    if (id === mode || busy) return;
    if (reading) {
      active.current.abort();
      setPdf(null);
      setStage("");
    }
    clearResponse();
    setMode(id);
  }

  async function choose(files) {
    active.current?.abort();
    clearResponse();
    setStage("");
    setPdf(null);
    if (!files) return;
    if (files.length !== 1) return setError("Choose one PDF at a time.");
    const file = files[0];
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return setError("Choose a PDF file.");
    const controller = new AbortController();
    active.current = controller;
    setStage("Reading PDF…");
    setPdf({ name: file.name });
    try {
      const result = await readPdf(file, AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]));
      if (!controller.signal.aborted) setPdf({ name: file.name, ...result });
    } catch (e) {
      if (controller.signal.aborted) return;
      setPdf(null);
      setError(e instanceof UserFacingError ? e.message : "We couldn’t read this PDF. Try again or paste the policy text.");
    } finally {
      if (!controller.signal.aborted) setStage("");
    }
  }

  async function analyze(e) {
    e.preventDefault();
    if (stage || !ready) return;
    clearResponse();
    const controller = new AbortController();
    active.current = controller;
    try {
      let policy = mode === "pdf" ? pdf.text : text.trim();
      if (mode === "url") {
        const link = policyUrl(url);
        setStage("Reading link…");
        const importSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]);
        policy = await post("/api/import", { url: link.href }, importSignal);
      }
      if (!policy || policy.length < MIN_CHARS) throw new UserFacingError("Include at least 500 characters of the policy.");
      checkPolicyLength(policy.length);
      setLongPolicy(policy.length >= LONG_POLICY_CHARS);
      setStage("Analyzing…");
      // Give the server its full analysis window even after a slow import or PDF read.
      const timeout = analysisTiming(policy.length).deadlineMs + 20_000;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
      const data = await post("/api/analyze", { text: policy }, signal);
      if (!data.is_privacy_policy) throw new UserFacingError("That doesn’t look like a privacy policy. Try the full policy text.");
      onResult(data);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof UserFacingError ? e.message : "We couldn’t complete the analysis. Check your connection and try again.");
    } finally {
      if (!controller.signal.aborted) setStage("");
    }
  }

  let progress = reading ? "Reading on this device…" : "Finding the policy…";
  if (stage === "Analyzing…") {
    const scope = mode === "pdf" && pdf.pages > 1 ? `all ${pdf.pages} pages` : "the full policy";
    progress = longPolicy ? `Reviewing ${scope}. This can take up to 3 minutes.` : "This can take up to a minute.";
  }

  return (
    <section id="analyze" className="wrap section reveal" aria-labelledby="analyze-title">
      <p className="kicker">01 · Analyze</p>
      <h2 id="analyze-title" className="label-big">Add a privacy policy</h2>
      <form className="analyzer" onSubmit={analyze} noValidate>
        <SourceTabs mode={mode} select={select} disabled={busy} />
        <div className="source-body">
          <div role="tabpanel" id="panel-url" aria-labelledby="source-url" hidden={mode !== "url"}>
            <div className="url-box">
              <label className="url-label" htmlFor="policy-url">
                <Icon name="globe" />
                <input id="policy-url" ref={urlInput} type="url" aria-label="Privacy policy URL" inputMode="url"
                  autoComplete="url" autoCapitalize="none" spellCheck="false" enterKeyHint="go"
                  value={url} placeholder="example.com/privacy" readOnly={busy}
                  onChange={(e) => { setUrl(e.target.value); clearResponse(); }} />
              </label>
              {url && <button type="button" className="clear-input" disabled={busy} aria-label="Clear URL"
                onClick={() => { setUrl(""); clearResponse(); urlInput.current.focus(); }}><Icon name="close" /></button>}
            </div>
          </div>
          <div role="tabpanel" id="panel-pdf" aria-labelledby="source-pdf" hidden={mode !== "pdf"}>
            <PdfPicker pdf={pdf} choose={choose} disabled={busy} reading={reading} />
          </div>
          <div role="tabpanel" id="panel-text" aria-labelledby="source-text" hidden={mode !== "text"}>
            <textarea id="policy" aria-label="Privacy policy text" value={text} readOnly={busy}
              onChange={(e) => { setText(e.target.value); clearResponse(); }}
              placeholder="Paste the full policy text here…" />
          </div>
          {error && <div className="error" role="alert">{error}</div>}
          <div className="source-actions">
            {stage ? <div className="loading" role="status"><div className="bar" />
              {progress}
            </div> : (
              <span className="note" role="status">
                {mode === "url" && "Paste a link to a public privacy policy."}
                {mode === "pdf" && (pdf ? <span className="file-ready"><Icon name="check" />Ready · {pdf.text.length.toLocaleString()} characters</span> : "Your PDF stays on this device.")}
                {mode === "text" && `${length.toLocaleString()} / ${MAX_CHARS_LABEL} characters${length < MIN_CHARS ? " · 500 minimum" : ""}`}
              </span>
            )}
            <button className="btn submit" type="submit" disabled={Boolean(stage) || !ready}>
              {busy ? stage : "Analyze policy"}{!busy && <Icon name="arrow" />}
            </button>
          </div>
        </div>
      </form>
      <p className="note privacy-note"><Icon name="lock" />
        <span>Policy text goes to Google Gemini for analysis. We don’t save it. Avoid confidential documents.</span>
      </p>
    </section>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, ChevronRight, LoaderCircle, Search, X } from "lucide-react";
import { recordDate } from "../lib/dates";
import { scenarios } from "../lib/scenarios";
import type { HistorySelection } from "../lib/history";
import type { Answer, CaseRecord, Fact, Patient, ReviewIssue, ReviewQueueItem, Role, Scenario, Source } from "../lib/types";
import PatientHistory from "./PatientHistory";
import ReviewItems, { CompareSources, SourceCitation } from "./ReviewItems";
import { requestJson } from "../lib/client";
import { ChartIcon } from "./ChartIcon";
import { WorkspaceGlyph, type WorkspaceGlyphName } from "./WorkspaceGlyph";
import { PatientAvatar } from "./PatientAvatar";

const tabs = [
  { label: "Summary", icon: "brief" },
  { label: "Timeline", icon: "timeline" },
  { label: "Source records", icon: "sources" },
] as const;
type Tab = typeof tabs[number]["label"];

const sourceIcons: Record<Source["format"], WorkspaceGlyphName> = {
  CSV: "table", PDF: "document", PNG: "scan", TXT: "document",
};

function SourceDialog({ source, highlight, onClose }: { source: Source; highlight?: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    if (highlight) dialog.current?.querySelector(".highlighted-fact")?.scrollIntoView({ block: "nearest" });
  }, [highlight]);
  const original = `/api/sources/${source.id}`;
  return <dialog ref={dialog} className="source-dialog" aria-labelledby="source-title"
    onClose={onClose} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <section className="source-sheet">
      <div className="source-top"><span className="meta-label section-kicker">SOURCE RECORD · {source.id}</span>
        <button className="icon-button" aria-label="Close source record" onClick={() => dialog.current?.close()}><X size={19} /></button>
      </div>
      <h2 id="source-title">{source.title}</h2>
      <p className="document-byline">{source.facility} · {recordDate(source.date)}</p>
      <a className="button button-outline original-link" href={original} download={`${source.id}.${source.format.toLowerCase()}`}>
        <ArrowDownToLine size={15} /> Download source · {source.format}
      </a>
      {source.format === "PNG" && <>
        {/* This protected fixture is served through the signed session. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="scanned-preview" src={original} alt="Synthetic intake note scan. The reviewed transcription follows." />
      </>}
      <div className="source-passage">
        <p className="meta-label section-kicker">{source.format === "PNG" ? "REVIEWED TRANSCRIPTION" : "INDEXED SOURCE PASSAGES"}</p>
        {source.facts.map(fact => <p key={fact.id} className={fact.id === highlight ? "highlighted-fact" : ""}>
          <span>{fact.kind}{fact.id === highlight ? " · Cited passage" : ""}</span>{fact.text}
        </p>)}
      </div>
    </section>
  </dialog>;
}

export default function WorkspaceCase({
  patient, role, requestedSource, initialIssue, onQueueChange, clearRequestedSource,
}: {
  patient: Patient;
  role: Role;
  requestedSource?: string;
  initialIssue?: string;
  onQueueChange: (queue: ReviewQueueItem[]) => void;
  clearRequestedSource: () => void;
}) {
  const [record, setRecord] = useState<(CaseRecord & { answer: Answer }) | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [visibleDocuments, setVisibleDocuments] = useState(20);
  const [tab, setTab] = useState<Tab>(requestedSource ? "Source records" : "Summary");
  const [scenario, setScenario] = useState<Scenario>("overview");
  const [question, setQuestion] = useState("");
  const [selectedSource, setSource] = useState<{ document: Source; fact?: string } | null>(null);
  const [comparison, setComparison] = useState<ReviewIssue | null>(null);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<CaseRecord & { answer: Answer }>(`/api/records?id=${encodeURIComponent(patient.id)}`, { signal: controller.signal })
      .then(data => { setRecord(data); setAnswer(data.answer); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => { controller.abort(); request.current?.abort(); };
  }, [patient.id]);

  const sources = record?.sources ?? [];
  const sourceMap = new Map(sources.map(document => [document.id, document]));
  const linkedDocument = requestedSource ? sourceMap.get(requestedSource) : undefined;
  const source = selectedSource ?? (linkedDocument && { document: linkedDocument, fact: undefined });

  function openFact(fact: Fact) {
    const document = sourceMap.get(fact.documentId);
    if (document) setSource({ document, fact: fact.id });
  }

  function openPassage(id: string) {
    const fact = sourceMap.get(id.split(".")[0])?.facts.find(item => item.id === id);
    if (fact) openFact(fact);
  }

  async function runBrief(prompt = question, focus = scenario, history?: HistorySelection) {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const data = await requestJson<Answer>("/api/records", {
        method: "POST", signal: controller.signal,
        body: JSON.stringify({ id: patient.id, action: "summarize", scenario: focus, question: prompt, history }),
      });
      setAnswer(data);
      setHasGenerated(true);
    } catch (err) { if (!controller.signal.aborted) setError((err as Error).message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  function generateTask(prompt: string, focus: Scenario, history?: HistorySelection) {
    setQuestion(prompt);
    setScenario(focus);
    void runBrief(prompt, focus, history);
    document.getElementById("brief-title")?.scrollIntoView({ block: "nearest" });
  }

  const openIssues = record?.issues.filter(issue => issue.status !== "resolved").length ?? 0;
  const chartStatus = !record?.issues.length ? "No flagged items" : openIssues ? `${openIssues} open review item${openIssues === 1 ? "" : "s"}` : "Review items resolved";
  return <article className="case-view" aria-labelledby="patient-name">
    <div className="breadcrumb"><span>Patient records</span><ChevronRight size={13} /><span className="meta-label">{patient.id}</span></div>
    <header className="patient-header">
      <div className="patient-heading">
        <PatientAvatar patient={patient} large />
        <div><h1 id="patient-name">{patient.name}</h1><p>{patient.age} years <span>·</span> {patient.clinic}</p></div>
      </div>
      {record && <div className="case-actions"><span className={`verification-status${openIssues ? " has-open" : ""}`} role="status">
        <WorkspaceGlyph name={openIssues ? "pending" : "verified"} size={16} /> {chartStatus}
      </span></div>}
    </header>
    <div className="visit-band">
      <div><span className="meta-label">REVIEW REASON</span><strong>{patient.reason}</strong></div>
      <div><span className="meta-label">{patient.cohort ? "LAST RECORD" : "REVIEW DATE"}</span><strong>{recordDate(patient.visit)}</strong></div>
      <div><span className="meta-label">SOURCE RECORDS</span><strong>{record ? sources.length : "…"}</strong></div>
    </div>

    <nav aria-label="Patient record sections" className="record-tabs">
      {tabs.map(({ label, icon }) => <button type="button" key={label} className="record-tab"
        aria-current={tab === label ? "page" : undefined} onClick={() => setTab(label)}>
        <ChartIcon name={icon} size={17} /><span>{label}</span>{icon === "sources" && record ? <small>{sources.length}</small> : null}
      </button>)}
    </nav>

    {error && <p className="error-note" role="alert">{error}</p>}
    {!record && !error && <p className="loading-state" role="status"><LoaderCircle size={18} className="spinner" /> Loading patient records…</p>}

    {record && answer && tab === "Summary" && <>
      <section className="review-task" aria-label="Suggested review">
        <span className="task-mark"><WorkspaceGlyph name="brief" size={30} /></span>
        <div><p className="meta-label">SUGGESTED REVIEW</p><h2>{record.task.title}</h2><p>{record.task.question}</p></div>
        {!record.history && <button type="button" className="button button-green" disabled={busy} onClick={() => generateTask(record.task.question, record.task.scenario)}>Prepare brief <ArrowRight size={16} /></button>}
      </section>
      {record.history && <PatientHistory history={record.history} task={record.task} open={openPassage} busy={busy}
        generate={(prompt, selection) => generateTask(prompt, selection.events === "medications" ? "medications" : "results", selection)} />}
      <section className="analysis-form" aria-label="Generate an evidence brief">
        <form onSubmit={event => { event.preventDefault(); void runBrief(); }}>
          <label><span>Review focus</span>
            <select value={scenario} onChange={event => setScenario(event.target.value as Scenario)} disabled={!!busy}>
              {Object.entries(scenarios).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
            </select>
          </label>
          <label className="question-field"><span>Ask about this chart <small>Fictional data only</small></span>
            <span className="question-input"><Search size={16} /><textarea rows={2} value={question} maxLength={240} onChange={event => setQuestion(event.target.value)} placeholder="Ask what changed or what needs follow-up" disabled={busy} /></span>
          </label>
          <button className="button button-green" type="submit" disabled={busy}>{busy ? <><LoaderCircle size={15} className="spinner" /> Reviewing…</> : <>Generate brief <ArrowRight size={16} /></>}</button>
        </form>
      </section>
      <div className={`summary-grid${record.issues.length ? "" : " summary-grid-single"}`}>
        <section className="panel evidence-panel" aria-labelledby="brief-title" aria-busy={busy}>
          <div className="panel-heading"><div className="panel-icon"><WorkspaceGlyph name="brief" size={30} /></div><div><h2 id="brief-title">Visit brief</h2>
            <p>{hasGenerated ? `${answer.generation}${answer.claims?.length ? " synthesis" : ""} · ${answer.latency >= 1000 ? (answer.latency / 1000).toFixed(1) + " s" : answer.latency + " ms"}` : "Chart overview · Source excerpts"}</p></div></div>
          {!answer.findings.length && <p className="panel-empty">The retrieved evidence did not answer this question. Try a documented medication, result, or visit.</p>}
          <ul className="evidence-list">
            {answer.claims ? answer.claims.map(claim => <li key={claim.text}>
              <div className="fact-kind">{claim.section}</div><div><p>{claim.text}</p>
                <div className="flag-citations">{claim.ids.map(id => answer.findings.find(fact => fact.id === id)).map(fact => fact && <SourceCitation key={fact.id} fact={fact} openFact={openFact} />)}</div>
              </div>
            </li>) : answer.findings.map(fact => <li key={fact.id}>
              <div className="fact-kind">{fact.kind}</div>
              <div><p>{fact.text}</p><SourceCitation fact={fact} openFact={openFact} /></div>
            </li>)}
          </ul>
          {hasGenerated && answer.contextIds.length > 0 && <details className="context-detail">
            <summary>Retrieved evidence · {answer.contextIds.length} passages</summary>
            <div>{answer.contextIds.map(id => {
              const fact = sourceMap.get(id.split(".")[0])?.facts.find(item => item.id === id);
              return fact && <button key={id} className="citation" onClick={() => openFact(fact)}>{id}<ArrowUpRight size={11} /></button>;
            })}</div>
          </details>}
          <p className="panel-foot"><WorkspaceGlyph name="verified" size={16} /> Verify against the original records.</p>
        </section>
        <ReviewItems patientId={patient.id} role={role} issues={record.issues} initialIssue={initialIssue} openFact={openFact} compare={setComparison}
          onUpdate={(issue, queue) => {
            setRecord(current => current && ({ ...current, issues: current.issues.map(item => item.id === issue.id ? issue : item) }));
            onQueueChange(queue);
          }} />
      </div>
    </>}

    {record && tab === "Timeline" && <section className="panel timeline" aria-labelledby="timeline-heading">
      <div className="panel-heading"><div className="panel-icon"><ChartIcon name="timeline" size={22} /></div><div><h2 id="timeline-heading">Chart timeline</h2></div></div>
      <ol>
        {sources.slice(0, visibleDocuments).map(document => <li key={document.id}><time dateTime={document.date}>{recordDate(document.date, false)}</time><div>
          <span className="meta-label section-kicker">{document.type}</span>
          <button className="timeline-source" onClick={() => setSource({ document })}>{document.title} <ArrowUpRight size={14} /></button>
          <p>{document.facility}</p>
          <ul>{(patient.cohort ? document.facts.slice(-6).reverse() : document.facts).map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
          {patient.cohort && document.facts.length > 6 && <p>Showing 6 of {document.facts.length} passages. Open the source to see the complete list.</p>}
        </div></li>)}
      </ol>
      {sources.length > visibleDocuments && <button className="button button-outline" onClick={() => setVisibleDocuments(visibleDocuments + 20)}>Show more timeline records</button>}
    </section>}

    {record && tab === "Source records" && <section className="panel documents" aria-labelledby="sources-heading">
      <div className="panel-heading"><div className="panel-icon"><WorkspaceGlyph name="sources" size={30} /></div><div><h2 id="sources-heading">Source records</h2></div></div>
      {sources.slice(0, visibleDocuments).map(document => <button className="document-row" key={document.id} onClick={() => setSource({ document })}>
        <span className="document-icon"><WorkspaceGlyph name={sourceIcons[document.format]} size={23} /></span>
        <span><strong>{document.title}</strong><small>{document.facility} · {recordDate(document.date)}</small></span>
        <span className="format-tag">{document.format}</span><ArrowUpRight size={16} />
      </button>)}
      {sources.length > visibleDocuments && <button className="button button-outline" onClick={() => setVisibleDocuments(visibleDocuments + 20)}>Show more sources</button>}
    </section>}
    {source && <SourceDialog key={source.document.id} source={source.document} highlight={source.fact} onClose={() => { setSource(null); clearRequestedSource(); }} />}
    {comparison && <CompareSources issue={comparison} sources={sources} onClose={() => setComparison(null)} />}
  </article>;
}

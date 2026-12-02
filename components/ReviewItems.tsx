"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Clock3, LoaderCircle, PanelsLeftRight, Send } from "lucide-react";
import { requestJson } from "../lib/client";
import type { Fact, IssueStatus, ReviewIssue, ReviewQueueItem, Role, Source } from "../lib/types";
import { recordDate } from "../lib/dates";

export const issueLabels: Record<IssueStatus, string> = {
  open: "Open", sent: "Sent to clinician", awaiting: "Awaiting confirmation", resolved: "Resolved",
};

export function SourceCitation({ fact, openFact }: { fact: Fact; openFact: (fact: Fact) => void }) {
  return <button type="button" className="citation" onClick={() => openFact(fact)} aria-label={`Open source ${fact.documentId}: ${fact.text}`}>
    {fact.documentId} <ArrowRight size={13} aria-hidden="true" />
  </button>;
}

export function CompareSources({ issue, sources, onClose }: { issue: ReviewIssue; sources: Source[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="source-dialog compare-dialog" onClose={onClose} aria-labelledby="compare-title"
    onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <section className="source-sheet">
      <div className="source-top"><span className="meta-label">SOURCE COMPARISON</span><button className="button button-outline" onClick={() => dialog.current?.close()}>Close</button></div>
      <h2 id="compare-title">{issue.flag.title}</h2>
      <div className="comparison-sources">
        {issue.flag.facts.map(fact => {
          const source = sources.find(item => item.id === fact.documentId);
          if (!source) return null;
          return <article key={fact.id}>
            <p className="meta-label">{recordDate(source.date)} · {source.id}</p>
            <h3>{source.title}</h3>
            <p className="comparison-quote">{fact.text}</p>
            <a className="citation" href={`/api/sources/${source.id}`} download>Download {source.format} <ArrowRight size={12} /></a>
          </article>;
        })}
      </div>
    </section>
  </dialog>;
}

export default function ReviewItems({ patientId, issues, role, initialIssue, openFact, compare, onUpdate }: {
  patientId: string;
  issues: ReviewIssue[];
  role: Role;
  initialIssue?: string;
  openFact: (fact: Fact) => void;
  compare: (issue: ReviewIssue) => void;
  onUpdate: (issue: ReviewIssue, queue: ReviewQueueItem[]) => void;
}) {
  const [editing, setEditing] = useState(initialIssue);
  const [draft, setDraft] = useState("");
  const [draftLabel, setDraftLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requests = useRef<AbortController | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => requests.current?.abort(), []);
  useEffect(() => { if (editing) editor.current?.focus(); }, [editing]);

  function edit(issue: ReviewIssue) {
    setEditing(issue.id);
    setDraft(role === "coordinator" ? issue.handoff ?? "" : issue.outcome ?? "");
    setDraftLabel("");
    setError("");
  }

  async function act(issue: ReviewIssue, status?: IssueStatus) {
    if (busy) return;
    const controller = new AbortController();
    requests.current = controller;
    setBusy(true);
    setError("");
    try {
      const options = { method: "POST", signal: controller.signal };
      if (status) {
        const result = await requestJson<{ issue: ReviewIssue; queue: ReviewQueueItem[] }>("/api/records", {
          ...options, body: JSON.stringify({ id: patientId, issueId: issue.id, action: "issue", status, note: draft }),
        });
        onUpdate(result.issue, result.queue);
        setEditing(undefined);
      } else {
        const result = await requestJson<{ text: string; generation: string }>("/api/records", {
          ...options, body: JSON.stringify({ id: patientId, issueId: issue.id, action: "draft" }),
        });
        setDraft(result.text);
        setDraftLabel(`${result.generation} draft`);
        editor.current?.focus();
      }
    } catch (err) { if (!controller.signal.aborted) setError((err as Error).message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  if (!issues.length) return null;
  return <section className="panel flags-panel review-panel" aria-labelledby="flags-title">
    <div className="panel-heading"><div><h2 id="flags-title">Review items</h2><p>{issues.filter(item => item.status !== "resolved").length} open</p></div></div>
    {issues.map(issue => {
      const { flag, status } = issue;
      const canEdit = role === "coordinator" ? status === "open" || status === "awaiting" : status === "sent" || status === "awaiting";
      const isEditing = editing === issue.id && canEdit;
      return <article className={`review-item review-item-${status}`} key={issue.id}>
        <div className="issue-head"><p className="issue-status"><span aria-hidden="true" />{issueLabels[status]}</p>
          <span className="meta-label">{flag.severity === "conflict" ? "DISCREPANCY" : "FOLLOW-UP"}</span></div>
        <h3>{flag.title}</h3><p>{flag.detail}</p>
        <div className="flag-citations">{flag.facts.map(fact => <SourceCitation key={fact.id} fact={fact} openFact={openFact} />)}</div>
        {flag.facts.length > 1 && <button type="button" className="text-link compare-link" onClick={() => compare(issue)}><PanelsLeftRight size={15} /> Compare sources</button>}
        {issue.handoff && <div className="issue-note"><strong>Coordinator handoff</strong><p>{issue.handoff}</p></div>}
        {issue.outcome && <div className="issue-note"><strong>Clinician outcome</strong><p>{issue.outcome}</p></div>}
        {issue.events.length > 0 && <details className="issue-history"><summary>Review history</summary><ol>
          {issue.events.map((event, index) => <li key={`${event.at}-${index}`}><time dateTime={event.at}>{recordDate(event.at.slice(0, 10))}</time> · {issueLabels[event.status]}<p>{event.note}</p></li>)}
        </ol></details>}
        {canEdit && !isEditing && <button type="button" className="button button-outline issue-action" disabled={busy} onClick={() => edit(issue)}>
          {role === "coordinator" ? "Prepare handoff" : "Record outcome"} <ArrowRight size={13} />
        </button>}
        {isEditing && <div className="issue-editor">
          <label htmlFor={`note-${issue.id}`}>{role === "coordinator" ? "Handoff note" : "Review outcome"}</label>
          {role === "coordinator" && <button type="button" className="text-link" disabled={busy} onClick={() => act(issue)}>
            {busy && <LoaderCircle size={14} className="spinner" />} Draft from evidence
          </button>}
          <textarea id={`note-${issue.id}`} ref={editor} rows={4} value={draft} onChange={event => setDraft(event.target.value)} maxLength={420}
            placeholder={role === "coordinator" ? "State what needs the clinician’s attention." : "Record what you confirmed or what still needs follow-up."} />
          {draftLabel && <p className="meta-label" role="status">{draftLabel} · editable</p>}
          {error && <p className="error-note" role="alert">{error}</p>}
          <div className="issue-buttons">
            {role === "coordinator" ? <button type="button" className="button button-green" disabled={busy || !draft.trim()} onClick={() => act(issue, "sent")}><Send size={14} /> Send handoff</button>
              : <><button type="button" className="button button-green" disabled={busy || !draft.trim()} onClick={() => act(issue, "resolved")}><Check size={14} /> Resolve issue</button>
                <button type="button" className="button button-outline" disabled={busy || !draft.trim()} onClick={() => act(issue, "awaiting")}><Clock3 size={14} /> Await confirmation</button></>}
            <button type="button" className="text-link" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
          </div>
        </div>}
      </article>;
    })}
  </section>;
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChartNoAxesCombined, Inbox, Repeat2, Search } from "lucide-react";
import { findCampusRecord } from "../lib/campus";
import type { ModelProvider, Patient, ReviewQueueItem, Role } from "../lib/types";
import { ApiError, requestJson } from "../lib/client";
import { Brand } from "./Brand";
import { ChartIcon } from "./ChartIcon";
import { WorkspaceGlyph } from "./WorkspaceGlyph";
import { PatientAvatar } from "./PatientAvatar";
import WorkspaceCase from "./WorkspaceCase";
import Evaluation from "./Evaluation";
import { issueLabels } from "./ReviewItems";

type View = "records" | "evaluation" | "queue";
type Index = { role: Role; patients: Patient[]; providers: ModelProvider[]; queue: ReviewQueueItem[] };
const roles = { clinician: "Clinician", coordinator: "Care coordinator" };

function WorkspaceHeader({ index, onExit }: { index?: Index | null; onExit?: () => void }) {
  return <header className="work-header">
    <div className="work-header-in">
      <Link href="/" className="text-link back-home"><ArrowLeft size={15} /> Overview</Link>
      <Brand />
      {index && <button className="button button-outline session-button" onClick={onExit}>
        <Repeat2 size={14} /> Switch role
      </button>}
    </div>
  </header>;
}

export default function Workspace({ initialView, initialCase, initialSource }: { initialView: View; initialCase?: string; initialSource?: string }) {
  const [index, setIndex] = useState<Index | null | undefined>(undefined);
  const [view, setView] = useState<View>(initialView);
  const [patientId, setPatientId] = useState(initialCase || "");
  const [sourceId, setSourceId] = useState(initialSource);
  const [search, setSearch] = useState("");
  const [cohort, setCohort] = useState(initialCase?.startsWith("SN-") ? "synthea" : "walkthrough");
  const [visible, setVisible] = useState(15);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [focusedIssue, setFocusedIssue] = useState<string>();
  const [access, setAccess] = useState<Role | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Index>("/api/records", { signal: controller.signal }).then(setIndex).catch(err => {
      if (controller.signal.aborted) return;
      if (!(err instanceof ApiError) || err.status !== 401) setError(err.message);
      setIndex(null);
    });
    return () => controller.abort();
  }, []);

  const current = index?.patients.find(patient => patient.id === patientId) ?? index?.patients[0];

  const requestedSource = view === "records" && current?.id === initialCase ? sourceId : undefined;

  useEffect(() => {
    if (!current) return;
    const url = new URL(window.location.href);
    if (view !== "records") url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    url.searchParams.set("case", current.id);
    if (requestedSource) url.searchParams.set("source", requestedSource);
    else url.searchParams.delete("source");
    window.history.replaceState(window.history.state, "", url);
  }, [current, view, requestedSource]);

  async function enter(role: Role) {
    setError("");
    setAccess(role);
    try {
      await requestJson("/api/session", { method: "POST", body: JSON.stringify({ role }) });
      setIndex(await requestJson<Index>("/api/records"));
    } catch (err) { setError((err as Error).message); }
    finally { setAccess(null); }
  }

  async function exit() {
    try {
      await requestJson("/api/session", { method: "DELETE" });
      setIndex(null);
      setView("queue");
      setPatientId("");
      setCohort("walkthrough");
      setVisible(15);
      setSourceId(undefined);
      setFocusedIssue(undefined);
      setDirectoryOpen(false);
      window.history.replaceState(window.history.state, "", "/workspace");
      setSearch("");
      setError("");
    } catch (err) { setError((err as Error).message); }
  }

  const openingRecord = !index && sourceId ? findCampusRecord(initialCase, sourceId) : undefined;

  if (!index) return <>
    <WorkspaceHeader />
    <main className="entry-main">
      {index === undefined ? <p className="loading-state" role="status">Opening the workspace…</p> :
        <section className="entry-card" aria-labelledby="entry-title">
          <div className="entry-symbol"><WorkspaceGlyph name="access" size={42} /></div>
          <h1 id="entry-title">Choose a role</h1>
          {openingRecord && <p className="entry-record">Opening <strong>{openingRecord.title}</strong></p>}
          <div className="role-actions">
            <button className="role-option" onClick={() => enter("clinician")} disabled={!!access}>
              <WorkspaceGlyph name="clinician" size={26} /><span><strong>Enter as clinician</strong><small>{access === "clinician" ? "Opening session…" : "Review handoffs and record outcomes"}</small></span><ArrowRight size={17} />
            </button>
            <button className="role-option" onClick={() => enter("coordinator")} disabled={!!access}>
              <WorkspaceGlyph name="coordinator" size={26} /><span><strong>Enter as care coordinator</strong><small>{access === "coordinator" ? "Opening session…" : "Prepare handoffs for assigned charts"}</small></span><ArrowRight size={17} />
            </button>
          </div>
          {error && <p className="error-note" role="alert">{error}</p>}
        </section>}
    </main>
  </>;

  const selectedGroup = index.role === "clinician" ? cohort : "walkthrough";
  const cohortPatients = index.patients.filter(patient => (patient.cohort ?? "walkthrough") === selectedGroup);
  const filtered = cohortPatients.filter(patient => `${patient.name} ${patient.id} ${patient.clinic}`.toLowerCase().includes(search.trim().toLowerCase()));
  const queueLabel = index.role === "clinician" ? "Review inbox" : "Assigned worklist";

  function openChart(id: string, issue?: string) {
    setPatientId(id);
    setCohort(id.startsWith("SN-") ? "synthea" : "walkthrough");
    setSourceId(undefined);
    setFocusedIssue(issue);
    setDirectoryOpen(false);
    setView("records");
  }

  function openGroup(group: "walkthrough" | "synthea") {
    setCohort(group);
    setSearch("");
    setVisible(15);
    const preferred = group === "synthea" ? "SN-0014" : "MN-1042";
    if (!current || (current.cohort ?? "walkthrough") !== group) openChart(preferred);
    else setView("records");
  }

  return <>
    <a href="#work-main" className="skip-link">Skip to review</a>
    <WorkspaceHeader index={index} onExit={exit} />
    <div className="work-layout">
      <aside className="work-sidebar" aria-label="Workspace navigation">
        <div className="sidebar-top">
          <button className="side-nav" aria-current={view === "queue" ? "page" : undefined} onClick={() => { setSourceId(undefined); setView("queue"); }}><span className="nav-mark"><Inbox size={16} /></span> {queueLabel}{index.queue.length > 0 && <small className="queue-count">{index.queue.length}</small>}</button>
          <button className="side-nav" aria-current={view === "records" ? "page" : undefined} onClick={() => setView("records")}><span className="nav-mark"><ChartIcon name="records" size={16} /></span> Patient records</button>
          <button className="side-nav" aria-current={view === "evaluation" ? "page" : undefined} onClick={() => { setSourceId(undefined); setView("evaluation"); }}><span className="nav-mark"><ChartIcon name="evaluation" size={16} /></span> Evaluation lab</button>
        </div>
        <button type="button" className="side-nav mobile-directory" aria-expanded={directoryOpen} aria-controls="case-directory" onClick={() => setDirectoryOpen(open => !open)}><span className="nav-mark"><Search size={16} /></span> Find a chart</button>
        <div className="case-list" id="case-directory" data-expanded={directoryOpen}>
          <div className="sidebar-heading"><p className="meta-label sidebar-label">PATIENTS</p><span>{cohortPatients.length}</span></div>
          {index.role === "clinician" && <div className="cohort-switch" aria-label="Patient groups">
            {(["walkthrough", "synthea"] as const).map(group => <button key={group} type="button" className="button button-outline cohort-button" aria-pressed={cohort === group} onClick={() => openGroup(group)}>{group === "synthea" ? "Patient histories" : "Walkthrough"}</button>)}
          </div>}
          <label className="patient-search"><Search size={15} /><input type="search" aria-label="Search patients" placeholder="Search name or ID" value={search} onChange={e => { setSearch(e.target.value); setVisible(15); }} /></label>
          <div className="case-options">
            {filtered.slice(0, visible).map(patient => <button className="patient-option" key={patient.id}
              aria-current={view === "records" && current?.id === patient.id ? "true" : undefined} onClick={() => openChart(patient.id)}>
              <PatientAvatar patient={patient} />
              <span><strong>{patient.name}</strong><small>{patient.id}</small></span>
            </button>)}
            {filtered.length > visible && <button type="button" className="button button-outline more-charts" onClick={() => setVisible(visible + 15)}>Show more charts</button>}
            {!filtered.length && <p className="empty-search">No matching patients.</p>}
          </div>
        </div>
        <div className="sidebar-role"><span className="role-icon"><WorkspaceGlyph name={index.role} size={21} /></span><strong>{roles[index.role]}</strong></div>
      </aside>
      <main id="work-main" className="work-main">
        {error && <p className="error-note" role="alert">{error}</p>}
        {view === "evaluation" ? <Evaluation role={index.role} providers={index.providers ?? []} /> :
          view === "queue" ? <article className="case-view queue-view">
            <header className="queue-heading"><div><h1>{queueLabel}</h1><p>{index.role === "coordinator" ? "Check source evidence and prepare a handoff." : "Review submitted evidence and record an outcome."}</p></div>
              {index.role === "clinician" && <button className="button button-green" onClick={() => openGroup("synthea")}><ChartNoAxesCombined size={17} /> Explore patient histories</button>}
            </header>
            <section className="panel queue-list" aria-label={queueLabel}>
              {!index.queue.length && <div className="queue-empty"><Inbox size={26} /><div><h2>{index.role === "clinician" ? "No handoffs to review" : "No handoffs to prepare"}</h2>
                <p>{index.role === "clinician" ? "Switch to care coordinator to send a review item." : "Open an assigned chart to see its review items."}</p>
                <button className="text-link" onClick={index.role === "clinician" ? exit : () => setView("records")}>{index.role === "clinician" ? "Switch role" : "Open assigned records"} <ArrowRight size={14} /></button>
              </div></div>}
              {index.queue.map(item => {
                const patient = index.patients.find(person => person.id === item.patientId);
                return <button className="queue-row" key={`${item.patientId}:${item.issueId}`} onClick={() => openChart(item.patientId, item.issueId)}>
                  {patient && <PatientAvatar patient={patient} />}<span><small>{patient?.name ?? item.patientId}</small><strong>{item.title}</strong></span>
                  <span className="queue-row-status">{issueLabels[item.status]}</span><ArrowRight size={17} />
                </button>;
              })}
            </section>
          </article> :
          current ? <WorkspaceCase key={`${current.id}:${focusedIssue ?? ""}`} patient={current} role={index.role} requestedSource={requestedSource}
            initialIssue={focusedIssue} onQueueChange={queue => setIndex(previous => previous && ({ ...previous, queue }))} clearRequestedSource={() => setSourceId(undefined)} /> :
          <p className="loading-state"><ChartIcon name="records" size={19} /> No cases assigned.</p>}
      </main>
    </div>
  </>;
}

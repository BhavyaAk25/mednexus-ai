"use client";

import * as Select from "@radix-ui/react-select";
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Check, ChevronDown, ChevronRight, LoaderCircle, Play } from "lucide-react";
import { requestJson } from "../lib/client";
import { ChartIcon } from "./ChartIcon";
import { WorkspaceGlyph } from "./WorkspaceGlyph";
import type { BenchmarkSuite, ModelProvider, ProcessingMode, Role } from "../lib/types";
import type { evaluate } from "../lib/evaluation";

type Report = Awaited<ReturnType<typeof evaluate>>;
type Score = Report["rows"][number]["baseline"];
const modes = [
  { value: "retrieval", label: "Evidence extraction" },
  { value: "groq", label: "Groq" },
  { value: "gemini", label: "Gemini" },
] as const;

const percent = (part: number, full: number) => full ? `${Math.round(part / full * 100)}%` : "—";
const duration = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;

function SelectField({ id, label, value, options, disabled, onChange }: {
  id: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return <div className="eval-mode">
    <label id={`${id}-label`} htmlFor={id}>{label}</label>
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger id={id} className="button button-outline eval-mode-trigger">
        <Select.Value />
        <Select.Icon className="eval-mode-chevron" asChild><ChevronDown size={15} aria-hidden="true" /></Select.Icon>
      </Select.Trigger>
      <Select.Content className="eval-mode-menu" aria-labelledby={`${id}-label`} position="popper" align="start" sideOffset={6} collisionPadding={12}>
        <Select.Viewport className="eval-mode-options">
          {options.map(option => <Select.Item className="eval-mode-option" key={option.value} value={option.value} disabled={option.disabled}>
            <Select.ItemText>{option.label}</Select.ItemText>
            <Select.ItemIndicator><Check size={15} aria-hidden="true" /></Select.ItemIndicator>
          </Select.Item>)}
        </Select.Viewport>
      </Select.Content>
    </Select.Root>
  </div>;
}

function tally(scores: Score[]) {
  return scores.reduce((acc, score) => ({
    criticalFound: acc.criticalFound + score.criticalFound, criticalTotal: acc.criticalTotal + score.criticalTotal,
    correctCitations: acc.correctCitations + score.correctCitations, citations: acc.citations + score.citations,
    conflictsFound: acc.conflictsFound + score.conflictsFound, conflictsTotal: acc.conflictsTotal + score.conflictsTotal,
    unsupported: acc.unsupported + score.unsupported, falseFlags: acc.falseFlags + score.falseFlags,
    latency: acc.latency + score.latency,
  }), { criticalFound: 0, criticalTotal: 0, correctCitations: 0, citations: 0,
    conflictsFound: 0, conflictsTotal: 0, unsupported: 0, falseFlags: 0, latency: 0 });
}

export default function Evaluation({ role, providers }: { role: Role; providers: ModelProvider[] }) {
  const [report, setReport] = useState<Report | null>(null);
  const [suite, setSuite] = useState<BenchmarkSuite>(role === "clinician" ? "synthesis" : "walkthrough");
  const [mode, setMode] = useState<ProcessingMode>(providers[0] ?? "retrieval");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run() {
    const controller = new AbortController();
    request.current = controller;
    setRunning(true);
    setError("");
    try {
      const data = await requestJson<Report>("/api/records", {
        method: "POST", signal: controller.signal, body: JSON.stringify({ action: "evaluate", mode, suite }),
      });
      setReport(data);
      const scores = data.rows.flatMap(row => data.suite === "synthesis" ? [row.rag] : [row.baseline, row.rag]);
      const generations = scores.filter(score => score.generation !== "Evidence extract");
      setLabel(mode === "retrieval" ? "Evidence-extraction run" : generations.length === scores.length
        ? `${generations[0]?.generation} · ${generations[0]?.model}`
        : `${generations.length}/${scores.length} answers used the selected model · excerpt fallback for the rest`);
    } catch (err) { if (!controller.signal.aborted) setError((err as Error).message); }
    finally { if (!controller.signal.aborted) setRunning(false); }
  }

  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "mednexus-evaluation.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const before = tally(report?.rows.map(row => row.baseline) || []);
  const after = tally(report?.rows.map(row => row.rag) || []);
  const matched = report?.suite === "synthesis";
  const measures = [
    { label: "Critical fact coverage", base: percent(before.criticalFound, before.criticalTotal), rag: percent(after.criticalFound, after.criticalTotal), sample: `${after.criticalFound}/${after.criticalTotal} expected facts`, target: "Counts expected passage IDs" },
    { label: "Citation integrity", base: percent(before.correctCitations, before.citations), rag: percent(after.correctCitations, after.citations), sample: `${after.correctCitations}/${after.citations} source links`, target: "Checks passage text and source IDs" },
    { label: "Medication discrepancies", base: percent(before.conflictsFound, before.conflictsTotal), rag: percent(after.conflictsFound, after.conflictsTotal), sample: `${after.conflictsFound}/${after.conflictsTotal} seeded conflicts`, target: "Rule-based flags" },
    { label: "Mean processing latency", base: duration(Math.round(before.latency / (report?.rows.length || 1))), rag: duration(Math.round(after.latency / (report?.rows.length || 1))), sample: "Server time per case", target: "Measured separately from review time" },
  ];

  return <article className="eval-view">
    <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><span>Evaluation lab</span></div>
    <header className="eval-intro"><h1>Evaluation lab</h1>
      <p>Inspect evidence coverage and compare extracted records with AI synthesis.</p>
    </header>
    <section className="panel eval-controls" aria-label="Benchmark controls">
      <div className="eval-control-heading"><span className="panel-icon"><WorkspaceGlyph name="benchmark" size={30} /></span><div><h2>Run the benchmark</h2><p>{suite === "synthesis" ? "Six multi-record questions with matched evidence" : suite === "synthea" ? "Six dated Synthea lab lookups" : "Three walkthrough cases with seeded review items"}</p></div></div>
      <div className="eval-actions">
        {role === "clinician" && <SelectField id="benchmark-suite" label="Benchmark" value={suite} disabled={running}
          options={[{ value: "synthesis", label: "Multi-record synthesis" }, { value: "synthea", label: "Dated lab lookups" }, { value: "walkthrough", label: "Walkthrough cases" }]}
          onChange={value => { setSuite(value as BenchmarkSuite); setReport(null); }} />}
        <SelectField id="processing-mode" label="Processing mode" value={mode} disabled={running}
          options={modes.map(({ value, label }) => value !== "retrieval" && !providers.includes(value)
            ? { value, label: label + " · Key needed", disabled: true }
            : { value, label })}
          onChange={value => setMode(value as ProcessingMode)} />
        <button className="button button-green" onClick={run} disabled={running}>{running ? <LoaderCircle size={15} className="spinner" /> : <Play size={15} />} {running ? "Running…" : "Run comparison"}</button>
      </div>
    </section>
    {error && <p className="error-note" role="alert">{error}</p>}
    {running && <p className="loading-state" role="status">Scoring the selected cases. Hosted model runs may take longer.</p>}
    {report && <>
      <div className="eval-result-heading"><div><span className="meta-label section-kicker">{label.toUpperCase()}</span><h2>Results</h2></div>
        <button className="button button-outline" onClick={download}><ArrowDownToLine size={15} /> Export results</button>
      </div>
      <div className="metric-grid">
        {measures.map(measure => <section className="panel metric" key={measure.label}><h3>{measure.label}</h3>
          <div><strong>{measure.rag}</strong><span>{measure.sample}</span></div>
          <p>{matched ? "Same-evidence extract" : "Baseline"} {measure.base}</p><small>{measure.target}</small>
        </section>)}
      </div>
      <section className="panel eval-details">
        <div className="panel-heading"><span className="panel-icon"><ChartIcon name="evaluation" size={22} /></span><div><h2>Case results</h2></div></div>
        {report.rows.map(row => <details key={`${row.id}:${row.title}`} className="eval-case">
          <summary><span><strong>{row.title}</strong><small className="meta-label">{row.id}</small></span><span>{row.baseline.criticalFound}/{row.baseline.criticalTotal} → {row.rag.criticalFound}/{row.rag.criticalTotal} facts</span><ChevronRight size={17} /></summary>
          <div className="eval-case-body">
            {([[matched ? "Same-evidence extract" : "Baseline", row.baseline], [matched ? "Selected mode" : "With retrieval", row.rag]] as const).map(([method, score]) => <div key={method}>
              <h3>{method}</h3><p>{score.generation}{method !== "Baseline" ? ` · ${score.retrieval}` : " · First document"} · {duration(score.latency)}</p>
              <p>Citations {score.correctCitations}/{score.citations} · Conflicts {score.conflictsFound}/{score.conflictsTotal} · Unsupported {score.unsupported} · False flags {score.falseFlags}</p>
              <p className="meta-label evidence-identifiers">{score.evidence.join(" · ") || "No evidence"} </p>
              {matched && <>
                <p>Missed {score.missed.length} expected passages · {score.rejectedClaims} model claims rejected</p>
                {!!score.missed.length && <p className="evidence-identifiers">{score.missed.join(" · ")}</p>}
                {score.claims.map(claim => <blockquote key={claim.text} className="eval-claim"><p>{claim.text}</p><p className="evidence-identifiers">{claim.ids.join(" · ")}</p></blockquote>)}
              </>}
            </div>)}
            {row.question && <p className="expected-cases">{row.question}</p>}
            <p className="expected-cases">Gold critical facts <span className="meta-label">{row.expected.join(" · ")}</span></p>
          </div>
        </details>)}
      </section>
    </>}
    <section className="evaluation-method">
      <div><ChartIcon name="verify" size={18} /><div><h3>How it was scored</h3><p>Coverage counts expected passage IDs. Citation checks match excerpts to their sources. Review model prose against the linked evidence.</p></div></div>
      <div><ChartIcon name="timeline" size={18} /><div><h3>How to interpret the results</h3><p>Timing covers server processing. Clinician review time and usability need a human study.</p></div></div>
    </section>
  </article>;
}

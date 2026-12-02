"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, ChartNoAxesCombined, Pill } from "lucide-react";
import { recordDate } from "../lib/dates";
import type { HistorySelection } from "../lib/history";
import type { HistoryPoint, PatientHistory as History, ReviewTask } from "../lib/types";

type HistoryView = "labs" | "medications" | "visits";
const label = (name: string) => /hemoglobin a1c/i.test(name) ? "Hemoglobin A1c" : name;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const shortDate = (day: string) => day.slice(0, 4);

function TrendPlot({ points, unit, open }: { points: HistoryPoint[]; unit: string; open: (id: string) => void }) {
  const first = points[0];
  const last = points.at(-1)!;
  const times = points.map(point => Date.parse(point.day));
  const low = Math.min(...points.map(point => point.value));
  const high = Math.max(...points.map(point => point.value));
  const step = (high - low) || Math.max(Math.abs(high) * .12, .1);
  const start = times[0];
  const span = times.at(-1)! - start;
  const coordinates = points.map((point, index) => ({
    x: span ? 5 + 90 * (times[index] - start) / span : 50,
    y: 82 - 64 * (point.value - low + .1 * step) / (1.2 * step),
  }));
  const list = points.length <= 12 ? points : Array.from({ length: 12 }, (_, index) => points[Math.round(index * (points.length - 1) / 11)]);
  return <>
    <div className="trend-axes">
      <div className="trend-ticks"><span>{number.format(high)} {unit}</span>{high !== low && <span>{number.format(low)} {unit}</span>}</div>
      <div className="trend-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {[24, 50, 76].map(y => <line key={y} x1="0" y1={y} x2="100" y2={y} />)}
          <polyline points={coordinates.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
        {list.map(point => {
          const { x, y } = coordinates[points.indexOf(point)];
          return <button key={point.id} className="trend-point" type="button"
            style={{ left: `${x}%`, top: `${y}%` }}
            title={`${recordDate(point.day)} · ${point.reading} ${unit}`}
            aria-label={`Open result for ${recordDate(point.day)}, ${point.reading} ${unit}`}
            onClick={() => open(point.id)} />;
        })}
        <div className="trend-years"><span>{shortDate(first.day)}</span>{shortDate(last.day) !== shortDate(first.day) && <span>{shortDate(last.day)}</span>}</div>
      </div>
    </div>
    <div className="trend-readings" aria-label="Recorded readings">
      {points.slice(-4).map(point => <button className="trend-reading" type="button" key={point.id} onClick={() => open(point.id)}>
        <span>{recordDate(point.day)}</span><strong>{point.reading} <small>{unit}</small></strong><ArrowRight size={14} />
      </button>)}
    </div>
    {points.length > 4 && <details className="history-all"><summary>All {points.length} readings</summary><ul>
      {points.map(point => <li key={point.id}><button className="text-link" type="button" onClick={() => open(point.id)}>{recordDate(point.day)} · {point.reading} {unit}</button></li>)}
    </ul></details>}
  </>;
}

export default function PatientHistory({ history, task, open, generate, busy }: {
  history: History;
  task: ReviewTask;
  open: (id: string) => void;
  generate: (question: string, history: HistorySelection) => void;
  busy: boolean;
}) {
  const [view, setView] = useState<HistoryView>(task.series || (!history.medications.length && history.labs.length) ? "labs" : history.medications.length ? "medications" : "visits");
  const [seriesKey, setSeries] = useState(task.series ?? history.labs[0]?.key ?? "");
  const [range, setRange] = useState<"recent" | "all">("recent");
  const series = history.labs.find(item => item.key === seriesKey);
  const events = view === "medications" ? history.medications : history.visits;
  const days = view === "labs" ? series?.points.map(point => point.day) ?? [] : events.map(event => event.day);
  const ordered = days.slice().sort();
  const end = ordered.at(-1);
  const start = end && range === "recent" ? `${Number(end.slice(0, 4)) - 3}-01-01` : undefined;
  const inRange = (day: string) => !start || day >= start;
  const points = (series?.points ?? []).filter(point => inRange(point.day)).sort((a, b) => a.day.localeCompare(b.day));
  const list = events.filter(event => inRange(event.day)).sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id));
  const enabled = view === "labs" ? points.length > 0 : list.length > 0;

  function generateHistory() {
    if (view === "labs" && series) {
      generate(`Summarize the ${label(series.label)} trend in the selected dates. Cite the values and dates, and list the medication entries documented on the date of the latest result.`, { series: series.key, from: start, to: end });
    } else if (view !== "labs") {
      generate(view === "medications"
        ? "Summarize the medication entries and related visits in the selected dates. Cite documented names and dates."
        : "Summarize the most recent recorded visits in the selected dates. Cite each visit and its date.", { events: view, from: start, to: end });
    }
  }

  return <section className="panel patient-history" aria-labelledby="history-title">
    <div className="history-heading"><div><h2 id="history-title">Patient history</h2><p>Compare dated records across visits.</p></div>
      <button className="button button-green" type="button" disabled={busy || !enabled} onClick={generateHistory}>Generate history brief <ArrowRight size={15} /></button>
    </div>
    <nav className="history-tabs" aria-label="History sections">
      {([{ id: "labs", name: "Lab trends", Icon: ChartNoAxesCombined, available: history.labs.length },
        { id: "medications", name: "Medications", Icon: Pill, available: history.medications.length },
        { id: "visits", name: "Visits", Icon: CalendarDays, available: history.visits.length }] as const).map(({ id, name, Icon, available }) =>
        <button className="record-tab" type="button" key={id} aria-current={view === id ? "page" : undefined} disabled={!available} onClick={() => setView(id)}><Icon size={16} />{name}</button>)}
    </nav>
    <div className="history-controls">
      {view === "labs" && <label>Lab series<select value={seriesKey} onChange={event => setSeries(event.target.value)}>
        {history.labs.map(item => <option key={item.key} value={item.key}>{label(item.label)} ({item.unit})</option>)}
      </select></label>}
      <label>Date range<select value={range} onChange={event => setRange(event.target.value === "all" ? "all" : "recent")}>
        <option value="recent">Most recent four calendar years</option><option value="all">All recorded dates</option>
      </select></label>
    </div>
    {view === "labs" && series && points.length > 0 && <>
      <TrendPlot points={points} unit={series.unit} open={open} />
      {history.medications.some(event => event.day === points.at(-1)?.day) && <div className="history-related">
        <strong>Medication entries on {recordDate(points.at(-1)!.day)}</strong>
        {history.medications.filter(event => event.day === points.at(-1)?.day).map(event => <button className="text-link" type="button" key={event.id} onClick={() => open(event.id)}>{event.label} <ArrowRight size={13} /></button>)}
      </div>}
    </>}
    {view !== "labs" && <ul className="history-events">{list.slice(0, 10).map(event => <li key={event.id}>
      <time dateTime={event.day}>{recordDate(event.day)}</time>
      <button className="text-link" type="button" onClick={() => open(event.id)}>{event.label} <ArrowRight size={13} /></button>
      {event.end && <small>Stop recorded {recordDate(event.end)}</small>}
    </li>)}</ul>}
    {!enabled && <p className="panel-empty">No records in the selected range.</p>}
  </section>;
}

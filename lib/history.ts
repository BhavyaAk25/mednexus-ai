import histories from "../data/synthea-history.json";
import type { LabSeries, PatientHistory, ReviewTask } from "./types";

const cohort = histories as Record<string, PatientHistory>;
const authored: Record<string, ReviewTask> = {
  "MN-1042": { title: "Reconcile directions after discharge", scenario: "medications", question: "Compare the lisinopril directions in the hospital discharge list and the cardiology letter. What still needs confirmation?" },
  "MN-1086": { title: "Follow up on a missing result", scenario: "results", question: "Which outside lab results came back, and what repeat test was requested but had not been received?" },
  "MN-1135": { title: "Prepare for the pulmonology follow-up", scenario: "medications", question: "Compare the budesonide-formoterol directions in the pulmonology note and pharmacy list, and explain what the callback says about spirometry." },
};

export const patientHistory = (id: string) => cohort[id];
export const displayLab = (name: string) => /hemoglobin a1c/i.test(name) ? "Hemoglobin A1c" : name;

export function reviewTask(id: string): ReviewTask {
  const history = patientHistory(id);
  if (!history) return authored[id] ?? { title: "Review the chart", scenario: "overview", question: "Summarize the recent records." };
  const repeated = history.labs.filter(series => series.points.some(point => point.day !== series.points[0]?.day));
  const series = repeated.find(entry => /hemoglobin a1c/i.test(entry.label))
    ?? repeated.reduce<LabSeries | undefined>((best, entry) => !best || entry.points.at(-1)!.day > best.points.at(-1)!.day ? entry : best, undefined);
  if (series) {
    const label = displayLab(series.label);
    return { title: `Compare ${label} results`, scenario: "results", question: `Summarize the ${label} trend and the medication entries recorded on the date of the latest result.`, series: series.key };
  }
  if (history.medications.length) return { title: "Review medication history", scenario: "medications", question: "Summarize the recent medication entries and visits in date order, including recorded start and stop dates." };
  if (history.labs.length) return { title: "Review the latest lab results", scenario: "results", question: "Summarize the most recent recorded lab results and cite the dates and values." };
  return { title: "Review recent visits", scenario: "overview", question: "What visits or encounters are documented most recently? Summarize them in date order." };
}

export interface HistorySelection { series?: string; from?: string; to?: string; events?: "medications" | "visits" }

export function historyEvidence(id: string, query: string, ranked: string[], choice?: HistorySelection): string[] {
  const history = patientHistory(id);
  if (!history) return [];
  const rangeYears = query.match(/\b((?:19|20)\d{2})\s*(?:to|through|–|-)\s*((?:19|20)\d{2})\b/i);
  const since = query.match(/\b(?:since|from|after)\s+((?:19|20)\d{2})\b/i);
  const from = choice?.from || (rangeYears ? `${rangeYears[1]}-01-01` : since ? `${since[1]}-01-01` : "");
  const to = choice?.to || (rangeYears ? `${rangeYears[2]}-12-31` : "");
  const inRange = (day: string) => (!from || day >= from) && (!to || day <= to);
  const recent = (events: PatientHistory["visits"], count: number) =>
    [...events].filter(event => inRange(event.day)).sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id)).slice(0, count).map(event => event.id);
  if (choice?.events === "medications") return [...recent(history.medications, 7), ...recent(history.visits, 3)];
  if (choice?.events === "visits") return recent(history.visits, 7);

  const trend = /\b(trend|over time|across (?:visits|years)|change[sd]?|compare)\b/i.test(query)
    || !!(rangeYears || since) && /\b(a1c|labs?|results?|readings|measurements|values)\b/i.test(query);
  if (!choice?.series && !trend) {
    if (/medication entries|medication history/i.test(query)) return [...recent(history.medications, 7), ...recent(history.visits, 3)];
    if (/visits or encounters/i.test(query)) return recent(history.visits, 7);
    return [];
  }
  const series = choice?.series ? history.labs.find(item => item.key === choice.series)
    : (/\ba1c\b/i.test(query) ? history.labs.find(item => /hemoglobin a1c/i.test(item.label)) : undefined)
      ?? ranked.map(factId => history.labs.find(item => item.points.some(point => point.id === factId))).find(Boolean);
  if (!series) return [];
  const points = series.points.filter(point => inRange(point.day)).sort((a, b) => a.day.localeCompare(b.day));
  const last = points.at(-1);
  if (!last) return [];
  const sampled = points.length <= 8 ? points : Array.from({ length: 8 }, (_, index) => points[Math.round(index * (points.length - 1) / 7)]);
  const medications = /medication|prescription|\bmeds\b/i.test(query)
    ? history.medications.filter(event => event.day === last.day).slice(0, 5)
    : [];
  return [...sampled.map(point => point.id), ...medications.map(event => event.id)];
}

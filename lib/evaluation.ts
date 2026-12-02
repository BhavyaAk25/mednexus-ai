import heldout from "../data/synthea-benchmark.json";
import type { Answer, BenchmarkSuite, ModelProvider, Role, Scenario, Source } from "./types";
import { caseSources } from "./store";
import { buildAnswer } from "./workflow";

type EvaluationCase = { id: string; title: string; scenario: Scenario; question?: string; critical: string[]; conflicts: string[][] };
const walkthrough: EvaluationCase[] = [
  { id: "MN-1042", title: "Dose conflict after discharge", scenario: "medications", critical: ["EH-01.2", "EH-02.1", "EH-04.2", "EH-01.3"], conflicts: [["EH-01.2", "EH-02.1"]] },
  { id: "MN-1086", title: "Outside lab and pending result", scenario: "results", critical: ["MB-02.1", "MB-02.2", "MB-03.2"], conflicts: [] },
  { id: "MN-1135", title: "Specialist and pharmacy directions", scenario: "medications", critical: ["PM-01.2", "PM-02.1", "PM-02.2"], conflicts: [["PM-01.2", "PM-02.1"]] },
];
const synthesis: EvaluationCase[] = [
  { id: "MN-1042", title: "Reconcile the discharge and cardiology directions", scenario: "medications",
    question: "Compare lisinopril in the discharge list and cardiology letter. Include both recorded directions.",
    critical: ["EH-01.2", "EH-02.1"], conflicts: [["EH-01.2", "EH-02.1"]] },
  { id: "MN-1086", title: "Separate available and pending lab results", scenario: "results",
    question: "Which outside lab results came back, and what repeat test was requested but had not been received?",
    critical: ["MB-02.1", "MB-02.2", "MB-03.2"], conflicts: [] },
  { id: "MN-1135", title: "Combine pharmacy, specialist and callback evidence", scenario: "medications",
    question: "Compare the budesonide-formoterol directions in the pulmonology note and pharmacy list, and explain what the callback says about spirometry.",
    critical: ["PM-01.2", "PM-02.1", "PM-03.1"], conflicts: [["PM-01.2", "PM-02.1"]] },
  { id: "MN-1135", title: "Handle an unavailable spirometry result", scenario: "follow-up",
    question: "What is the final spirometry result, or what does the scheduling callback document if it is unavailable?",
    critical: ["PM-03.1"], conflicts: [] },
  { id: "SN-0014", title: "Connect a four-year A1c trend to same-day medication entries", scenario: "results",
    question: "Summarize all recorded A1c readings from 2023 to 2026 and identify the medication entries recorded on the date of the latest A1c result.",
    critical: ["SN-0014-OBS-2023-1.30", "SN-0014-OBS-2024-1.32", "SN-0014-OBS-2025-1.30", "SN-0014-OBS-2026-1.30", "SN-0014-MED-2026-1.3", "SN-0014-MED-2026-1.4"], conflicts: [] },
  { id: "SN-0079", title: "Compare repeat readings across two years", scenario: "results",
    question: "Compare the first and last A1c readings from 2022 to 2023 and show the medication entries recorded on the date of the last reading.",
    critical: ["SN-0079-OBS-2022-1.36", "SN-0079-OBS-2023-2.14", "SN-0079-MED-2023-1.8", "SN-0079-MED-2023-1.9", "SN-0079-MED-2023-1.10"], conflicts: [] },
];

function score(answer: Answer, expected: EvaluationCase, sources: Source[]) {
  const surfaced = new Set(answer.findings.map(fact => fact.id));
  const factIndex = new Map(sources.flatMap(source => source.facts.map(fact => [fact.id, fact] as const)));
  const cited = [...new Map([...answer.findings, ...answer.flags.flatMap(flag => flag.facts)].map(fact => [fact.id, fact])).values()];
  const correct = cited.filter(fact => {
    const expectedFact = factIndex.get(fact.id);
    return expectedFact?.documentId === fact.documentId && expectedFact.text === fact.text;
  }).length;
  const flags = answer.flags.filter(flag => flag.severity === "conflict");
  const flagIds = flags.map(flag => new Set(flag.facts.map(fact => fact.id)));
  const relevantFlag = (ids: Set<string>, group: string[]) => group.every(id => ids.has(id));
  return {
    criticalFound: expected.critical.filter(id => surfaced.has(id)).length,
    criticalTotal: expected.critical.length,
    correctCitations: correct,
    citations: cited.length,
    unsupported: cited.length - correct,
    conflictsFound: expected.conflicts.filter(group => flagIds.some(ids => relevantFlag(ids, group))).length,
    conflictsTotal: expected.conflicts.length,
    falseFlags: flagIds.filter(ids => !expected.conflicts.some(group => relevantFlag(ids, group))).length,
    latency: answer.latency,
    generation: answer.generation,
    model: answer.model,
    retrieval: answer.retrieval,
    evidence: answer.findings.map(fact => fact.id),
    missed: expected.critical.filter(id => !surfaced.has(id)),
    claims: answer.claims ?? [],
    rejectedClaims: answer.rejectedClaims ?? 0,
  };
}

export async function evaluate(role: Role, suite: BenchmarkSuite, provider?: ModelProvider) {
  const matched = suite === "synthesis";
  const cases = suite === "synthea" ? heldout as EvaluationCase[] : matched ? synthesis : walkthrough;
  const providers = provider ? [provider] : [];
  const rows = [];
  for (const fixture of cases) {
    const sources = caseSources(role, fixture.id);
    if (!sources?.length) continue;
    const single = await buildAnswer(sources, fixture.scenario, fixture.question, !matched, matched ? [] : providers, { matched });
    const retrieved = await buildAnswer(sources, fixture.scenario, fixture.question, false, providers, { matched, synthesis: matched && !!provider });
    rows.push({
      id: fixture.id, title: fixture.title, question: fixture.question, expected: fixture.critical,
      baseline: score(single, fixture, sources), rag: score(retrieved, fixture, sources),
    });
  }
  return { fixtureVersion: "chart-review-v2", suite, scope: role, requestedMode: provider ?? "retrieval", rows };
}

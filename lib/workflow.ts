import { historyEvidence } from "./history";
import type { HistorySelection } from "./history";
import { chooseEvidence, synthesizeEvidence } from "./models";
import { lexicalRank } from "./store";
import { scenarios } from "./scenarios";
import type { Answer, Fact, Flag, ModelProvider, Scenario, Source } from "./types";

export function discrepancyFlags(facts: Fact[]) {
  const medicines = new Map<string, Fact[]>();
  for (const fact of facts) {
    if (!fact.medicine || !fact.value) continue;
    const group = medicines.get(fact.medicine) || [];
    group.push(fact);
    medicines.set(fact.medicine, group);
  }
  const flags: Flag[] = [];
  for (const [medicine, mentions] of medicines) {
    const values = new Set(mentions.map(fact => fact.value));
    if (values.size > 1 && new Set(mentions.map(fact => fact.documentId)).size > 1) {
      flags.push({ title: `${medicine[0].toUpperCase()}${medicine.slice(1)} directions differ`, detail: [...values].join(" vs. "), severity: "conflict", facts: mentions });
    }
  }
  const gaps = facts.filter(fact => (fact.kind === "Follow-up" || fact.kind === "Allergy") &&
    /not been received|still pending|not yet reviewed/i.test(fact.text));
  for (const fact of gaps) flags.push({ title: fact.kind === "Allergy" ? "Allergy review outstanding" : "Result or follow-up outstanding", detail: fact.text, severity: "gap", facts: [fact] });
  return flags;
}
export async function buildAnswer(
  sources: Source[], scenario: Scenario, question = "", baseline = false, providers: readonly ModelProvider[] = [],
  options: { synthesis?: boolean; history?: HistorySelection; matched?: boolean } = {},
): Promise<Answer> {
  const start = performance.now();
  const facts = sources.flatMap(source => source.facts);
  const prompt = question || scenarios[scenario].question;
  const byId = new Map(facts.map(fact => [fact.id, fact]));
  const dates = new Map(sources.map(source => [source.id, source.date]));
  const patientId = sources[0].patientId;
  const rank = (text: string) => lexicalRank(patientId, text, question ? [] : scenarios[scenario].kinds);
  const ranked = baseline ? sources.at(-1)!.facts.map(fact => fact.id) : rank(prompt);
  const expanded = options.synthesis || options.matched;
  const precise = !baseline && expanded ? historyEvidence(patientId, prompt, ranked, options.history) : [];
  const parts = question.split(/\s+and\s+(?=what|which|how|whether|explain|identify|show|summarize)|[?;]\s+/i).filter(part => part.trim());
  const separate = !baseline && expanded && parts.length > 1 ? parts.slice(0, 3).flatMap(part => rank(part).slice(0, 4)) : [];
  const candidates = precise.length || options.history ? precise
    : [...new Set([...separate, ...ranked])].slice(0, expanded ? 10 : question ? 5 : 8);
  const selection = candidates.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
  if (!selection.length && !baseline && !question && !options.history) selection.push(...facts.slice(0, 8));
  const names = new Set(selection.map(fact => fact.medicine).filter(Boolean));
  const selectedIds = new Set(selection.map(fact => fact.id));
  const related = baseline ? [] : facts.filter(fact => fact.medicine && names.has(fact.medicine) && !selectedIds.has(fact.id));
  const context = [...selection, ...related].slice(0, 14);
  const scope = !baseline && !question ? facts : context;
  const limit = question ? 4 : 7;
  let rejectedClaims = 0;
  let chosen = null;
  if (context.length) {
    for (const provider of providers) {
      if (!options.synthesis) {
        chosen = await chooseEvidence(provider, prompt, context, limit, !!question);
      } else {
        const result = await synthesizeEvidence(provider, prompt, context, dates);
        rejectedClaims += result?.rejectedClaims ?? 0;
        if (result && (result.claims.length || (!result.rejectedClaims && !precise.length))) chosen = result;
      }
      if (chosen) break;
    }
  }
  return {
    findings: chosen?.findings ?? (expanded ? context : selection.slice(0, limit)),
    flags: discrepancyFlags(scope),
    retrieval: baseline ? "First document" : precise.length || options.history ? "Structured chart history" : "SQLite full-text",
    generation: chosen?.generation ?? "Evidence extract",
    model: chosen?.model,
    latency: Math.round(performance.now() - start),
    contextIds: context.map(fact => fact.id),
    claims: chosen && "claims" in chosen ? chosen.claims as Answer["claims"] : undefined,
    rejectedClaims,
  };
}

export function initialAnswer(sources: Source[]): Answer {
  const all = sources.flatMap(source => source.facts);
  const kinds = scenarios.overview.kinds;
  const highlights = kinds.flatMap(kind => all.filter(fact => fact.kind === kind).slice(0, kind === "Medication" || kind === "Result" ? 2 : 1));
  return {
    findings: highlights.slice(0, 7), flags: discrepancyFlags(all),
    retrieval: "Chart overview", generation: "Evidence extract", latency: 0, contextIds: [],
  };
}

import { availableProviders, isProvider, synthesizeEvidence } from "../../../lib/models";
import { sameOrigin, session } from "../../../lib/access";
import { patientHistory, reviewTask } from "../../../lib/history";
import type { HistorySelection } from "../../../lib/history";
import { chartIssues, recordIssue, reviewQueue } from "../../../lib/reviews";
import { caseSources, patientIndex } from "../../../lib/store";
import { buildAnswer, initialAnswer } from "../../../lib/workflow";
import { isScenario } from "../../../lib/scenarios";
import { evaluate } from "../../../lib/evaluation";

export const runtime = "nodejs";
export const maxDuration = 180;

function json(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const role = await session();
  if (!role) return json({ error: "Start a demo session to open records." }, 401);
  const patients = patientIndex(role);
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return json({ role, patients, providers: availableProviders(), queue: await reviewQueue(role) });
  const patient = patients.find(item => item.id === id);
  const sources = caseSources(role, id);
  if (!patient || !sources?.length) return json({ error: "This case is unavailable in the current session." }, 404);
  const issues = await chartIssues(id, sources);
  return json({ patient, sources, issues, history: patientHistory(id), task: reviewTask(id), answer: initialAnswer(sources) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid origin." }, 403);
  const role = await session();
  if (!role) return json({ error: "Start a demo session to continue." }, 401);
  if (Number(request.headers.get("content-length")) > 4096) return json({ error: "Request too large." }, 413);
  const payload = await request.json().catch(() => null);
  if (payload?.action === "evaluate") {
    const suite = payload.suite === "synthea" || payload.suite === "synthesis" ? payload.suite : "walkthrough";
    if (suite !== "walkthrough" && role !== "clinician") return json({ error: "The cohort benchmark is available in clinician mode." }, 403);
    const provider = isProvider(payload.mode) ? payload.mode : undefined;
    if (provider && !availableProviders().includes(provider)) return json({ error: "This provider is not configured." }, 409);
    return json(await evaluate(role, suite, provider));
  }
  const id = typeof payload?.id === "string" ? payload.id : "";
  const sources = caseSources(role, id);
  if (!sources?.length) return json({ error: "This case is unavailable in the current session." }, 404);
  if (payload.action === "issue" || payload.action === "draft") {
    const issue = (await chartIssues(id, sources)).find(item => item.id === payload.issueId);
    if (!issue) return json({ error: "This review item is unavailable." }, 404);
    if (payload.action === "draft") {
      if (role !== "coordinator") return json({ error: "Switch to the coordinator role to prepare a handoff." }, 403);
      if (issue.status !== "open" && issue.status !== "awaiting") return json({ error: "This handoff has already been sent." }, 409);
      const dates = new Map(sources.map(source => [source.id, source.date]));
      for (const provider of availableProviders()) {
        const draft = await synthesizeEvidence(provider,
          "Draft one short paragraph for a coordinator to hand off to a clinician. State the actual record finding and what needs confirmation. For a medication conflict, quote each complete recorded direction verbatim and include its source; for a missing item, state what the record says is pending. Use at most 70 words.", issue.flag.facts, dates);
        const covering = new Set(draft?.claims.flatMap(claim => claim.ids));
        const text = draft?.claims.map(claim => claim.text).join(" ").replace(/\s+/g, " ") ?? "";
        const directions = issue.flag.severity === "conflict" ? issue.flag.facts.map(fact => fact.value) : [];
        if (text && Buffer.byteLength(text) <= 480 && issue.flag.facts.every(fact => covering.has(fact.id)) &&
            directions.every(value => !value || text.toLowerCase().includes(value.toLowerCase()))) return json({ text, generation: draft?.generation });
      }
      return json({ text: issue.flag.facts.map(fact => fact.text).join(" ").slice(0, 395), generation: "Source excerpts" });
    }
    const status = payload.status;
    const note = typeof payload.note === "string" ? payload.note.trim() : "";
    if (status !== "sent" && status !== "resolved" && status !== "awaiting") return json({ error: "Choose a review outcome." }, 400);
    if ((role === "coordinator") !== (status === "sent")) return json({ error: "Switch roles to perform this action." }, 403);
    if (!note || Buffer.byteLength(note) > 480) return json({ error: "Enter a short note before saving." }, 400);
    const update = await recordIssue(id, issue, role, status, note);
    if (!update) return json({ error: "This issue changed. Open the chart again to continue." }, 409);
    return json({ issue: update, queue: await reviewQueue(role) });
  }
  if (payload.action !== "summarize" || !isScenario(payload.scenario)) return json({ error: "Choose a review scenario." }, 400);
  const question = typeof payload.question === "string" ? payload.question.trim() : "";
  if (question.length > 240) return json({ error: "Use 240 characters or fewer." }, 400);
  let history: HistorySelection | undefined;
  if (payload.history && typeof payload.history === "object") {
    const importHistory = patientHistory(id);
    const series = typeof payload.history.series === "string" ? payload.history.series : undefined;
    const events = payload.history.events === "medications" || payload.history.events === "visits" ? payload.history.events : undefined;
    const day = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
    const from = day(payload.history.from);
    const to = day(payload.history.to);
    if (!importHistory || (!series && !events) || (series && !importHistory.labs.some(item => item.key === series)) ||
        (from && to && from > to)) return json({ error: "Choose a valid series and time range." }, 400);
    history = { series, from, to, events };
  }
  return json(await buildAnswer(sources, payload.scenario, question, false, availableProviders(), { synthesis: true, history }));
}

import { issueState } from "./access";
import { caseSources, walkthroughPatients } from "./store";
import type { IssueState, IssueStatus, ReviewIssue, ReviewQueueItem, Role, Source } from "./types";
import { discrepancyFlags } from "./workflow";

export async function chartIssues(patientId: string, sources: Source[]): Promise<ReviewIssue[]> {
  return Promise.all(discrepancyFlags(sources.flatMap(source => source.facts)).map(async flag => {
    const id = flag.facts.map(fact => fact.id).sort()[0];
    return { id, flag, ...await issueState(patientId, id) };
  }));
}

export async function reviewQueue(role: Role): Promise<ReviewQueueItem[]> {
  const queues = await Promise.all(walkthroughPatients.map(async patientId => {
    const sources = caseSources(role, patientId);
    if (!sources) return [];
    const issues = await chartIssues(patientId, sources);
    return issues.filter(issue => role === "coordinator"
      ? issue.status === "open" || issue.status === "awaiting"
      : issue.status === "sent" || issue.status === "awaiting"
    ).map(issue => ({ patientId, issueId: issue.id, title: issue.flag.title, status: issue.status }));
  }));
  return queues.flat();
}

export async function recordIssue(
  patientId: string, issue: ReviewIssue, role: Role, target: IssueStatus, note: string,
): Promise<ReviewIssue | null> {
  const { status, handoff, outcome, events } = issue;
  if (target === status && note === (target === "sent" ? handoff : outcome)) return issue;
  const sending = role === "coordinator" && target === "sent" && (status === "open" || status === "awaiting");
  const deciding = role === "clinician" && (target === "resolved" || target === "awaiting") && (status === "sent" || status === "awaiting");
  if ((!sending && !deciding) || !note || Buffer.byteLength(note) > 480) return null;
  const update: IssueState = {
    status: target,
    handoff: sending ? note : handoff,
    outcome: deciding ? note : outcome,
    events: [...events.slice(-3), { status: target, at: new Date().toISOString(), note: Array.from(note).slice(0, 70).join("") }],
  };
  return { id: issue.id, flag: issue.flag, ...await issueState(patientId, issue.id, update) };
}

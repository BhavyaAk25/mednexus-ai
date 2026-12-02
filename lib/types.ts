export type ModelProvider = "groq" | "gemini";
export type ProcessingMode = ModelProvider | "retrieval";
export type BenchmarkSuite = "walkthrough" | "synthea" | "synthesis";

export type Role = "clinician" | "coordinator";
export type RecordType = "Visit note" | "Specialist letter" | "Lab export" | "Scanned note" | "Medication list";
export type FactKind = "Encounter" | "Medication" | "Result" | "Follow-up" | "Allergy" | "Condition";
export type Scenario = "overview" | "medications" | "results" | "follow-up";

export interface Fact {
  id: string;
  documentId: string;
  kind: FactKind;
  text: string;
  medicine?: string;
  value?: string;
}
export interface Source {
  id: string;
  patientId: string;
  date: string;
  title: string;
  type: RecordType;
  facility: string;
  format: "TXT" | "PDF" | "CSV" | "PNG";
  facts: Fact[];
}
export interface Patient {
  id: string;
  name: string;
  initials: string;
  age: number;
  clinic: string;
  reason: string;
  visit: string;
  tone: string;
  cohort?: "synthea";
}
export interface CaseRecord {
  patient: Patient;
  sources: Source[];
  issues: ReviewIssue[];
  history?: PatientHistory;
  task: ReviewTask;
}
export interface ReviewTask { title: string; question: string; scenario: Scenario; series?: string }
export interface HistoryPoint { id: string; day: string; value: number; reading: string }
export interface LabSeries { key: string; label: string; unit: string; points: HistoryPoint[] }
export interface HistoryEvent { id: string; day: string; label: string; end?: string }
export interface PatientHistory { labs: LabSeries[]; medications: HistoryEvent[]; visits: HistoryEvent[] }
export type IssueStatus = "open" | "sent" | "awaiting" | "resolved";
export interface IssueEvent { status: Exclude<IssueStatus, "open">; at: string; note: string }
export interface IssueState { status: IssueStatus; handoff?: string; outcome?: string; events: IssueEvent[] }
export interface ReviewIssue extends IssueState { id: string; flag: Flag }
export interface ReviewQueueItem { patientId: string; issueId: string; title: string; status: IssueStatus }
export interface BriefClaim { section: "Finding" | "Discrepancy" | "Follow-up"; text: string; ids: string[] }
export interface Flag {
  title: string;
  detail: string;
  severity: "conflict" | "gap";
  facts: Fact[];
}
export interface Answer {
  findings: Fact[];
  flags: Flag[];
  retrieval: "SQLite full-text" | "Structured chart history" | "First document" | "Chart overview";
  generation: "Groq" | "Gemini" | "Evidence extract";
  model?: string;
  latency: number;
  contextIds: string[];
  claims?: BriefClaim[];
  rejectedClaims?: number;
}

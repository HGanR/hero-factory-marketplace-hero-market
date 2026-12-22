import { createEntrepreneurRoadmapDraft, type RoadmapAnswers, type RoadmapFocus, type RoadmapStage } from "./skipper-entrepreneur-roadmap";

const stages: readonly RoadmapStage[] = ["vision","resources","offer","validation","foundation","build","launch","scale"];
const focuses: readonly RoadmapFocus[] = ["creative","service_business","digital_product","virtual_experience","undecided"];
export const isRoadmapEvidenceId = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export const isRoadmapFocus = (value: unknown): value is RoadmapFocus => focuses.includes(value as RoadmapFocus);
export type ReviewedAnswer = { summary: string; incomingId: string };
export type EntrepreneurProgress = {
  participation: "confirmed" | "paused" | "declined";
  focus: RoadmapFocus;
  consentIncomingId: string;
  threadId: string;
  enrollment: number;
  answers: Partial<Record<RoadmapStage, ReviewedAnswer>>;
};
export type ProgressCommand =
  | { action: "enroll"; incomingId: string; focus: RoadmapFocus; memberConfirmed: true }
  | { action: "answer"; incomingId: string; stage: RoadmapStage; summary: string; focus?: RoadmapFocus; reviewed: true }
  | { action: "pause" | "decline" };
export class RoadmapProgressError extends Error {
  constructor(public readonly code: string) { super(code); }
}
const bad = (): never => { throw new RoadmapProgressError("INVALID_PROGRESS"); };
const cleanSummary = (s: unknown): s is string => typeof s === "string" && s === s.trim() && s.length > 0 && s.length <= 1200 && !/[\x00-\x08\x0B-\x1F\x7F]/.test(s);
const validThread = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9_-]{1,191}$/.test(s);

export function validateProgress(value: unknown): EntrepreneurProgress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
  const p = value as EntrepreneurProgress;
  if (Object.keys(p).some(k => !["participation","focus","consentIncomingId","threadId","enrollment","answers"].includes(k)) ||
      !["confirmed","paused","declined"].includes(p.participation) || !isRoadmapFocus(p.focus) ||
      !isRoadmapEvidenceId(p.consentIncomingId) || !validThread(p.threadId) ||
      !Number.isSafeInteger(p.enrollment) || p.enrollment <= 0 || !p.answers || typeof p.answers !== "object" || Array.isArray(p.answers)) return bad();
  const used = new Set<string>();
  let gap = false;
  for (const stage of stages) {
    const answer = p.answers[stage];
    if (answer === undefined) { gap = true; continue; }
    if (gap || !answer || typeof answer !== "object" || Array.isArray(answer) ||
        Object.keys(answer).some(k => !["summary","incomingId"].includes(k)) ||
        !cleanSummary(answer.summary) || !isRoadmapEvidenceId(answer.incomingId) || used.has(answer.incomingId)) return bad();
    used.add(answer.incomingId);
  }
  if (Object.keys(p.answers).some(k => !stages.includes(k as RoadmapStage))) return bad();
  return p;
}
export function draftForProgress(p: EntrepreneurProgress) {
  validateProgress(p);
  const answers: RoadmapAnswers = {};
  for (const stage of stages) if (p.answers[stage]) answers[stage] = p.answers[stage]!.summary;
  return createEntrepreneurRoadmapDraft({ participation: p.participation, focus: p.focus, answers });
}

/** Evidence is resolved by the database adapter, not supplied by the API caller. */
export type VerifiedEvidence = { incomingId: string; threadId: string; enrollment: number };
export function applyProgressCommand(current: EntrepreneurProgress | null, command: ProgressCommand, evidence?: VerifiedEvidence): EntrepreneurProgress {
  if (current) validateProgress(current);
  if (command.action === "pause" || command.action === "decline") {
    if (!current) throw new RoadmapProgressError("NOT_ENROLLED");
    if (current.participation === "declined" && command.action === "pause") throw new RoadmapProgressError("DECLINED");
    return { ...current, participation: command.action === "pause" ? "paused" : "declined" };
  }
  if (command.action !== "enroll" && command.action !== "answer") return bad();
  if (!evidence || !isRoadmapEvidenceId(evidence.incomingId) || evidence.incomingId !== command.incomingId ||
      !validThread(evidence.threadId) || !Number.isSafeInteger(evidence.enrollment) || evidence.enrollment <= 0) throw new RoadmapProgressError("EVIDENCE_REQUIRED");
  if (command.action === "enroll") {
    if (current) throw new RoadmapProgressError("ALREADY_ENROLLED");
    if (command.memberConfirmed !== true || !isRoadmapFocus(command.focus)) return bad();
    return validateProgress({ participation: "confirmed", focus: command.focus, consentIncomingId: evidence.incomingId, threadId: evidence.threadId, enrollment: evidence.enrollment, answers: {} });
  }
  if (!current || current.participation !== "confirmed") throw new RoadmapProgressError("PARTICIPATION_INACTIVE");
  if (current.threadId !== evidence.threadId || current.enrollment !== evidence.enrollment) throw new RoadmapProgressError("EVIDENCE_SCOPE_CHANGED");
  if (command.reviewed !== true || !cleanSummary(command.summary) || (command.focus !== undefined && !isRoadmapFocus(command.focus))) return bad();
  if (Object.values(current.answers).some(a => a.incomingId === command.incomingId)) throw new RoadmapProgressError("REPLY_ALREADY_USED");
  if (draftForProgress(current).stage !== command.stage || !stages.includes(command.stage)) throw new RoadmapProgressError("STAGE_MISMATCH");
  return validateProgress({ ...current, focus: command.focus ?? current.focus, answers: { ...current.answers, [command.stage]: { summary: command.summary, incomingId: evidence.incomingId } } });
}

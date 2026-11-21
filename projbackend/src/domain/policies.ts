import type { Actor, Source, Snapshot, SourcePolicy, SourceDecision, FinalDecision } from "./models.js";
import { sourceNames, roles } from "./models.js";
import { RuleViolation } from "./errors.js";

export const canManage = (actor: Actor) => actor.role === "ADMIN" || actor.role === "STEWARD";
export const hasKnownRole = (role: string) => roles.some(known => known === role);
export const departmentSource: Partial<Record<Actor["role"], Source>> = { RECEPTION: "reservations", HOUSEKEEPING: "housekeeping", FINANCE: "charges" };
export function allowedSources(actor: Actor): Source[] {
  if (!hasKnownRole(actor.role)) throw new RuleViolation("Unknown account role.", "FORBIDDEN");
  if (canManage(actor)) return [...sourceNames];
  const source = departmentSource[actor.role];
  return source ? [source] : [];
}
export const safeUser = (user: Actor): Actor => ({ id: user.id, email: user.email, name: user.name, role: user.role });
export function requireManager(actor: Actor) {
  if (!canManage(actor)) throw new RuleViolation("Your department does not have permission for this action.", "FORBIDDEN");
}
export function requireRole(actor: Actor, role: Actor["role"]) {
  if (actor.role !== role) throw new RuleViolation("Your department does not have permission for this action.", "FORBIDDEN");
}
export function requireNote(note: string) {
  if (note.trim().length < 10 || note.length > 1500) throw new RuleViolation("Explain the decision in 10 to 1,500 characters.");
}
export function allSourcesAccepted(run: Snapshot, policies: SourcePolicy[]) {
  return sourceNames.every(source => policies.some(p => p.source === source && p.owner.active && hasKnownRole(p.owner.role) && departmentSource[p.owner.role] === source && run.sourceReviews.some(r => r.source === source && r.decision === "accepted" && r.reviewerId === p.ownerId)));
}
export function hasAcceptedRecords(run: Snapshot) {
  return Object.values(run.stats).some(stats => stats.accepted > 0);
}
export function checkSourceReview(run: Snapshot, policy: SourcePolicy | undefined, actor: Actor, source: Source, decision: SourceDecision, note: string) {
  requireNote(note);
  if (!["accepted", "changes_requested"].includes(decision)) throw new RuleViolation("Unknown source decision.");
  if (run.status !== "pending") throw new RuleViolation("Only a pending snapshot can be reviewed.", "CONFLICT");
  if (policy?.ownerId !== actor.id || departmentSource[actor.role] !== source) throw new RuleViolation("Only the assigned data owner can review this source.", "FORBIDDEN");
  if (run.sourceReviews.some(r => r.source === source && r.reviewerId === actor.id)) throw new RuleViolation("This source already has your review. Submit corrected CSVs as a new snapshot if changes are needed.", "CONFLICT");
}
export function checkFinalDecision(run: Snapshot, policies: SourcePolicy[], actor: Actor, decision: FinalDecision, note: string) {
  requireRole(actor, "STEWARD"); requireNote(note);
  if (!["approved", "rejected"].includes(decision)) throw new RuleViolation("Unknown publication decision.");
  if (run.status !== "pending") throw new RuleViolation("This snapshot already has a final decision.", "CONFLICT");
  if (run.importedById === actor.id) throw new RuleViolation("The importer cannot approve or reject their own snapshot. Ask another steward.", "FORBIDDEN");
  if (decision === "approved") {
    if (!allSourcesAccepted(run, policies)) throw new RuleViolation("All three current data owners must accept their source before publication.", "CONFLICT");
    if (!hasAcceptedRecords(run)) throw new RuleViolation("An empty snapshot cannot be published.", "CONFLICT");
  }
}

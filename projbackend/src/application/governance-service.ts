import type { Dependencies, Repositories } from "./ports.js";
import type { Actor, Source, SourceDecision, FinalDecision, Classification } from "../domain/models.js";
import { allowedSources, allSourcesAccepted, canManage, checkFinalDecision, checkSourceReview, departmentSource, requireNote, requireRole, hasAcceptedRecords } from "../domain/policies.js";
import { RuleViolation } from "../domain/errors.js";

async function findSnapshot(store: Repositories, id: string) {
  const run = await store.findSnapshot(id);
  if (!run) throw new RuleViolation("Snapshot not found.", "NOT_FOUND");
  return run;
}
export class GovernanceService {
  constructor(private readonly deps: Dependencies) {}
  async qualityReview(id: string, actor: Actor) {
    const run = await findSnapshot(this.deps.store, id);
    const policies = await this.deps.store.listPolicies();
    const sources = allowedSources(actor); const selected = new Set(sources);
    const allReviewed = allSourcesAccepted(run, policies);
    return {
      id: run.id, createdAt: run.createdAt, status: run.status, replacesId: run.replacesId,
      importedBy: run.importedBy, reviewedBy: run.reviewedBy, reviewedAt: run.reviewedAt, reviewNote: canManage(actor) ? run.reviewNote : null,
      stats: Object.fromEntries(sources.map(source => [source, run.stats[source]])), files: run.files.filter(f => selected.has(f.source)),
      sourceReviews: run.sourceReviews.filter(r => selected.has(r.source)), policies: policies.filter(p => selected.has(p.source)),
      issues: run.issues.filter(i => selected.has(i.source)), allowedSources: sources,
      ownedSource: policies.find(p => p.ownerId === actor.id)?.source ?? null,
      canPublish: actor.role === "STEWARD" && run.status === "pending" && run.importedById !== actor.id && allReviewed && hasAcceptedRecords(run),
      allReviewed,
    };
  }
  async reviewSource(id: string, source: Source, actor: Actor, decision: SourceDecision, note: string) {
    try {
      return await this.deps.transactions.run(async tx => {
        await tx.lockSnapshot(id);
        const run = await findSnapshot(tx, id);
        const policy = (await tx.listPolicies()).find(p => p.source === source);
        checkSourceReview(run, policy, actor, source, decision, note);
        const review = await tx.saveSourceReview({ runId: id, source, reviewerId: actor.id, decision, note, createdAt: this.deps.clock.now() });
        await tx.appendAudit({ actorId: actor.id, action: "SOURCE_REVIEWED", target: id, detail: `${source}: ${decision}. ${note}` });
        return review;
      });
    } catch (error) {
      if (error instanceof RuleViolation && error.code === "FORBIDDEN") await this.deps.store.appendAudit({ actorId: actor.id, action: "ACCESS_DENIED", target: id, detail: "Attempt to review an unowned source." });
      throw error;
    }
  }
  async decideSnapshot(id: string, actor: Actor, decision: FinalDecision, note: string) {
    requireRole(actor, "STEWARD");
    return this.deps.transactions.run(async tx => {
      await tx.lockSnapshot(id);
      const run = await findSnapshot(tx, id); const policies = await tx.listPolicies();
      checkFinalDecision(run, policies, actor, decision, note);
      await tx.saveDecision({ runId: id, reviewerId: actor.id, decision, note, reviewedAt: this.deps.clock.now() });
      await tx.appendAudit({ actorId: actor.id, action: decision === "approved" ? "SNAPSHOT_APPROVED" : "SNAPSHOT_REJECTED", target: id, detail: note });
      return { id, status: decision };
    });
  }
  async settings(actor: Actor) {
    return {
      policies: await this.deps.store.listPolicies(), users: actor.role === "ADMIN" ? await this.deps.store.listActiveUsers() : [],
      permissions: { canImport: canManage(actor), canReview: !canManage(actor), canPublish: actor.role === "STEWARD", canAssignOwners: actor.role === "ADMIN", canReadAudit: canManage(actor) },
    };
  }
  async assignOwner(source: Source, actor: Actor, ownerId: string, classification: Classification, reason: string) {
    requireRole(actor, "ADMIN"); requireNote(reason);
    if (!["internal", "confidential"].includes(classification)) throw new RuleViolation("Unknown classification.");
    return this.deps.transactions.run(async tx => {
      // Use the same lock ordering as source review and publication.
      await tx.lockPendingSnapshots();
      const owner = await tx.findUser(ownerId);
      if (!owner?.active || owner.emailVerified === false || departmentSource[owner.role] !== source) throw new RuleViolation("Choose an active owner from the source department.");
      const prior = (await tx.listPolicies()).find(p => p.source === source);
      if (!prior) throw new RuleViolation("Source policy not found.", "NOT_FOUND");
      await tx.updatePolicy(source, owner.id, classification);
      await tx.appendAudit({ actorId: actor.id, action: "OWNERSHIP_CHANGED", target: source, detail: `${prior.ownerId} -> ${owner.id}; ${classification}. ${reason}` });
      return { ok: true };
    });
  }
  async preview(id: string, source: Source, actor: Actor) {
    if (!allowedSources(actor).includes(source)) {
      await this.deps.store.appendAudit({ actorId: actor.id, action: "ACCESS_DENIED", target: id, detail: `Attempt to preview ${source}.` });
      throw new RuleViolation("Only your department's source records are available.", "FORBIDDEN");
    }
    await findSnapshot(this.deps.store, id);
    const rows = await this.deps.store.getHotelRecords(id);
    const records = source === "reservations"
      ? rows.reservations.map(r => ({ reservation_id: r.sourceId, guest_id: r.guestId, guest_name: r.guestName, room_id: r.roomId, check_in: r.checkIn, check_out: r.checkOut, status: r.status }))
      : source === "housekeeping"
        ? rows.housekeeping.sort((a, b) => a.sourceId.localeCompare(b.sourceId)).map(r => ({ update_id: r.sourceId, room_id: r.roomId, status: r.status, updated_at: r.updatedAt }))
        : rows.charges.sort((a, b) => a.sourceId.localeCompare(b.sourceId)).map(r => ({ charge_id: r.sourceId, reservation_id: r.reservationSourceId, amount_centavos: r.amountCentavos, posted_at: r.postedAt, outlet: r.outlet }));
    await this.deps.store.appendAudit({ actorId: actor.id, action: "SOURCE_VIEWED", target: id, detail: `Accepted ${source} records viewed for quality review.` });
    return { records };
  }
}

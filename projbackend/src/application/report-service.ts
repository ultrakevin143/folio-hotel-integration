import type { Dependencies } from "./ports.js";
import type { Actor } from "../domain/models.js";
import { canManage, departmentSource, requireManager } from "../domain/policies.js";
import { RuleViolation } from "../domain/errors.js";
import { buildDashboard, projectDashboard, summarize } from "../domain/reporting.js";

export class ReportService {
  constructor(private readonly deps: Dependencies, private readonly maxAgeHours?: number) {}
  async history(actor: Actor, publishedOnly = false) {
    return (await this.deps.store.listSnapshots(publishedOnly)).map(run => {
      const summary = summarize(run);
      if (canManage(actor)) return { ...summary, importedBy: run.importedBy, sourceReviews: run.sourceReviews };
      const source = departmentSource[actor.role]!;
      return { ...summary, stats: { [source]: summary.stats[source] }, files: summary.files.filter(f => f.source === source) };
    });
  }
  async dashboard(id: string, actor: Actor) {
    const run = await this.deps.store.findSnapshot(id);
    if (!run) throw new RuleViolation("Snapshot not found.", "NOT_FOUND");
    if (run.status !== "approved") throw new RuleViolation("This snapshot has not been approved for publication. Open Import Results to review it.", "FORBIDDEN");
    const freshness = this.maxAgeHours === undefined ? undefined : { now: this.deps.clock.now(), maxAgeHours: this.maxAgeHours };
    const report = projectDashboard(buildDashboard(run, await this.deps.store.getHotelRecords(id), freshness), actor);
    await this.deps.store.appendAudit({ actorId: actor.id, action: "REPORT_VIEWED", target: id, detail: `Published report projected for ${actor.role}.` });
    return report;
  }
  async audit(actor: Actor, page: number) {
    requireManager(actor);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new RuleViolation("Invalid audit page.");
    return this.deps.transactions.run(tx => tx.readAudit(page));
  }
}

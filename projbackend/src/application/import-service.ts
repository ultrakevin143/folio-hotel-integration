import type { Dependencies } from "./ports.js";
import type { Actor, Uploads, Source } from "../domain/models.js";
import { sourceNames, headers } from "../domain/models.js";
import { requireManager, allowedSources } from "../domain/policies.js";
import { RuleViolation } from "../domain/errors.js";
import { integrateRecords } from "../domain/integration.js";

export class ImportService {
  constructor(private readonly deps: Dependencies) {}
  template(source: Source, actor: Actor) {
    if (!allowedSources(actor).includes(source)) throw new RuleViolation("Only your department's template is available.", "FORBIDDEN");
    return `${headers[source].join(",")}\r\n`;
  }
  private validateFiles(files: Uploads) {
    for (const source of sourceNames) {
      const file = files[source];
      if (!file) throw new RuleViolation(`Upload all three CSV files. Missing ${source}.`);
      if (!file.name.toLowerCase().endsWith(".csv")) throw new RuleViolation(`${source}: choose a .csv file.`);
      if (file.buffer.length > 2 * 1024 * 1024) throw new RuleViolation("Each CSV must be 2 MB or smaller.", "TOO_LARGE");
    }
  }
  prepare(files: Uploads) { this.validateFiles(files); return integrateRecords(this.deps.csv.parse(files)); }
  async execute(files: Uploads, actor: Actor, replacesId?: string) {
    requireManager(actor);
    const { store, transactions, fingerprints } = this.deps;
    this.validateFiles(files);
    const fingerprint = fingerprints.hash(files);
    const existing = await store.findByFingerprint(fingerprint);
    if (existing) {
      await store.appendAudit({ actorId: actor.id, action: "IMPORT_REUSED", target: existing.id, detail: "Identical source bytes; existing snapshot returned." });
      return { id: existing.id, reused: true };
    }
    if (replacesId && !await store.findSnapshot(replacesId)) throw new RuleViolation("Original snapshot not found.", "NOT_FOUND");
    const prepared = this.prepare(files);
    const receipts = sourceNames.map(source => ({ source, name: files[source].name, bytes: files[source].buffer.length }));
    try {
      return await transactions.run(async tx => {
        const id = await tx.saveSnapshot({ fingerprint, importedById: actor.id, replacesId, files: receipts, prepared });
        await tx.appendAudit({ actorId: actor.id, action: "IMPORT_CREATED", target: id, detail: `Pending source-owner review. ${prepared.issues.length} quality findings.${replacesId ? ` Corrects ${replacesId}.` : ""}` });
        return { id, reused: false };
      });
    } catch (error) {
      const winner = await store.findByFingerprint(fingerprint);
      if (winner) {
        await store.appendAudit({ actorId: actor.id, action: "IMPORT_REUSED", target: winner.id, detail: "Concurrent identical import reused the committed snapshot." });
        return { id: winner.id, reused: true };
      }
      throw error;
    }
  }
}

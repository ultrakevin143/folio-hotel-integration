import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createDb } from "./db.js";
import { seed } from "./seed.js";

// One-way, read-only copy. The original SQLite file remains a backup.
const path = resolve("data/folio.db");
if (!existsSync(path)) { console.log("No legacy SQLite file found; nothing to copy."); process.exit(0); }
const original = new DatabaseSync(path, { readOnly: true });
const db = createDb();
type Row = Record<string, string | number | null>;
const rows = (table: string, runId: string) => original.prepare(`SELECT * FROM ${table} WHERE runId = ?`).all(runId) as Row[];
try {
  await seed(db);
  const importer = await db.user.findUniqueOrThrow({ where: { email: "admin@folio.local" } });
  const runs = original.prepare("SELECT * FROM ImportRun ORDER BY createdAt").all() as Row[];
  let copied = 0;
  for (const run of runs) {
    if (await db.importRun.findUnique({ where: { fingerprint: String(run.fingerprint) } })) continue;
    const runId = String(run.id);
    await db.$transaction(async tx => {
      await tx.importRun.create({ data: { id: runId, fingerprint: String(run.fingerprint), createdAt: new Date(run.createdAt as string | number), statsJson: String(run.statsJson), filesJson: String(run.filesJson), importedById: importer.id, status: "pending" } });
      for (const r of rows("Reservation", runId)) await tx.reservation.create({ data: { id: String(r.id), runId, sourceId: String(r.sourceId), guestId: String(r.guestId), guestName: String(r.guestName), roomId: String(r.roomId), checkIn: String(r.checkIn), checkOut: String(r.checkOut), status: String(r.status) } });
      for (const r of rows("Housekeeping", runId)) await tx.housekeeping.create({ data: { id: String(r.id), runId, sourceId: String(r.sourceId), roomId: String(r.roomId), status: String(r.status), updatedAt: String(r.updatedAt) } });
      for (const r of rows("Charge", runId)) await tx.charge.create({ data: { id: String(r.id), runId, sourceId: String(r.sourceId), reservationSourceId: String(r.reservationSourceId), amountCentavos: Number(r.amountCentavos), postedAt: String(r.postedAt), outlet: String(r.outlet) } });
      for (const r of rows("ImportIssue", runId)) await tx.importIssue.create({ data: { id: String(r.id), runId, source: String(r.source), rowNumber: Number(r.rowNumber), kind: String(r.kind), reason: String(r.reason), rawJson: String(r.rawJson) } });
      await tx.auditEvent.create({ data: { actorId: importer.id, action: "LEGACY_MIGRATED", target: runId, detail: "Copied from the former SQLite demo. Original operator was not recorded; administrator is the migration custodian. Current owners and a separate steward must review before publication." } });
    }, { timeout: 30000 });
    copied++;
  }
  console.log(`Copied ${copied} legacy snapshot(s) into MySQL as pending review. SQLite remains unchanged.`);
} finally { original.close(); await db.$disconnect(); }

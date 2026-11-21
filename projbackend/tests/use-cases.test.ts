import { hashImportFiles } from "../src/infrastructure/security/crypto.js";
import { createDb } from "../src/infrastructure/persistence/db.js";
import { describe, expect, it, vi } from "vitest";
import { secureCookiesForEnvironment } from "../src/app.js";
import { AuthService } from "../src/application/auth-service.js";
import { ImportService } from "../src/application/import-service.js";
import { GovernanceService } from "../src/application/governance-service.js";
import { ReportService } from "../src/application/report-service.js";
import type { Dependencies, Repositories } from "../src/application/ports.js";
import type { Actor, User, Snapshot, SourcePolicy, Uploads, HotelRecords } from "../src/domain/models.js";
import { sourceNames } from "../src/domain/models.js";
import { buildDashboard, projectDashboard, isStaleUpdate } from "../src/domain/reporting.js";

const now = new Date("2026-10-27T04:00:00Z");
const actor = (role: Actor["role"], id = role.toLowerCase()): Actor => ({ id, name: role, email: `${id}@example.test`, role });
function setup(overrides: Partial<Repositories> = {}) {
  // Unspecified operations fail so a use case cannot silently call real storage.
  const store = new Proxy(overrides, { get(target, key) {
    if (key in target) return target[key as keyof Repositories];
    return () => { throw new Error(`Unexpected repository operation: ${String(key)}`); };
  } }) as Repositories;
  const deps: Dependencies = {
    store, transactions: { run: fn => fn(store) }, clock: { now: () => now },
    passwords: { hash: async () => "salt:hash", verify: vi.fn(async () => true) },
    tokens: { create: vi.fn(() => "opaque-test-token"), hash: value => `hash:${value}` },
    fingerprints: { hash: () => "file-fingerprint" }, csv: { parse: () => { throw new Error("Unexpected CSV parse"); } },
  };
  return deps;
}
function run(): Snapshot {
  return { id: "snapshot", fingerprint: "file-fingerprint", createdAt: now, status: "pending", importedById: "admin", importedBy: null, reviewedById: null, reviewedBy: null, reviewedAt: null, reviewNote: null, replacesId: null, files: [], sourceReviews: [], issues: [], stats: { reservations: { total: 1, accepted: 1, rejected: 0, duplicates: 0 }, housekeeping: { total: 0, accepted: 0, rejected: 0, duplicates: 0 }, charges: { total: 0, accepted: 0, rejected: 0, duplicates: 0 } } };
}
const policies = (): SourcePolicy[] => sourceNames.map(source => ({ source, ownerId: source, classification: "internal", description: "Test policy", updatedAt: now, owner: { id: source, name: source, active: true, role: source === "reservations" ? "RECEPTION" : source === "housekeeping" ? "HOUSEKEEPING" : "FINANCE" } }));
const files = (): Uploads => Object.fromEntries(sourceNames.map(source => [source, { name: `${source}.csv`, buffer: new Uint8Array() }])) as Uploads;

describe("use cases without Express, Prisma, or a database", () => {
  it("authenticates against an injected clock and rejects expired or disabled sessions", async () => {
    const user: User = { ...actor("ADMIN"), active: true, passwordHash: "salt:hash" };
    const session = { id: "session", csrfToken: "csrf", expiresAt: new Date(now.getTime() + 1), user };
    const service = new AuthService(setup({ findSession: async () => session }));
    expect((await service.authenticate("token")).actor).not.toHaveProperty("passwordHash");
    session.expiresAt = now;
    await expect(service.authenticate("token")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    session.expiresAt = new Date(now.getTime() + 1); user.active = false;
    await expect(service.authenticate("token")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
  it("uses one transaction for session replacement and its audit record", async () => {
    const createSession = vi.fn(async () => {}); const deleteSessionByHash = vi.fn(async () => {}); const appendAudit = vi.fn(async () => {});
    const deps = setup({ findUserByEmail: async () => ({ ...actor("ADMIN"), active: true, passwordHash: "salt:hash" }), createSession, deleteSessionByHash, appendAudit });
    const transaction = vi.spyOn(deps.transactions, "run");
    const result = await new AuthService(deps).login("admin@example.test", "supplied-by-user", "prior-token");
    expect(transaction).toHaveBeenCalledOnce(); expect(deleteSessionByHash).toHaveBeenCalledWith("hash:prior-token");
    expect(createSession).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: new Date(now.getTime() + 8 * 3600000), tokenHash: "hash:opaque-test-token" }));
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN" })); expect(result.user).not.toHaveProperty("passwordHash");
  });
  it("denies imports, owner assignment, publication, and audit access when HTTP is bypassed", async () => {
    const deps = setup();
    await expect(new ImportService(deps).execute(files(), actor("RECEPTION"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(new GovernanceService(deps).assignOwner("charges", actor("FINANCE"), "owner", "internal", "A meaningful reason")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(new GovernanceService(deps).decideSnapshot("snapshot", actor("ADMIN"), "approved", "A meaningful reason")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(new ReportService(deps).audit(actor("HOUSEKEEPING"), 1)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("validates upload envelopes even when their bytes match a saved snapshot", async () => {
    const service = new ImportService(setup()); const uploads = files(); uploads.charges.name = "charges.exe";
    await expect(service.execute(uploads, actor("ADMIN"))).rejects.toMatchObject({ code: "INVALID_INPUT" });
    uploads.charges.name = "charges.csv"; uploads.charges.buffer = new Uint8Array(2 * 1024 * 1024 + 1);
    await expect(service.execute(uploads, actor("ADMIN"))).rejects.toMatchObject({ code: "TOO_LARGE" });
  });
  it("refuses an unpublished report before loading operational records", async () => {
    const service = new ReportService(setup({ findSnapshot: async () => run() }));
    await expect(service.dashboard("snapshot", actor("ADMIN"))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("fails closed when a report is requested with an unrecognized stored role", () => {
    const report = buildDashboard(run(), { rooms: [], reservations: [], housekeeping: [], charges: [] });
    expect(() => projectDashboard(report, { ...actor("FINANCE"), role: "UNKNOWN" as Actor["role"] })).toThrow("Unknown account role");
  });
  it("checks all current owners and does not accept an incomplete policy register", async () => {
    const snapshot = run(); snapshot.sourceReviews = policies().map(p => ({ id: p.source, runId: snapshot.id, source: p.source, decision: "accepted", note: "Checked source", reviewerId: p.ownerId, reviewer: p.owner, createdAt: now }));
    const deps = setup({ lockSnapshot: async () => {}, findSnapshot: async () => snapshot, listPolicies: async () => policies().slice(0, 2) });
    const service = new GovernanceService(deps);
    expect((await service.qualityReview(snapshot.id, actor("STEWARD"))).canPublish).toBe(false);
    await expect(service.decideSnapshot(snapshot.id, actor("STEWARD"), "approved", "Checked all sources")).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("prevents self approval and publication of an empty snapshot", async () => {
    const snapshot = run(); snapshot.importedById = "steward";
    const current = policies(); snapshot.sourceReviews = current.map(p => ({ id: p.source, runId: snapshot.id, source: p.source, decision: "accepted", note: "Checked source", reviewerId: p.ownerId, reviewer: p.owner, createdAt: now }));
    const deps = setup({ lockSnapshot: async () => {}, findSnapshot: async () => snapshot, listPolicies: async () => current });
    const service = new GovernanceService(deps);
    await expect(service.decideSnapshot(snapshot.id, actor("STEWARD"), "approved", "Checked all sources")).rejects.toMatchObject({ code: "FORBIDDEN" });
    snapshot.importedById = "admin"; snapshot.stats.reservations.accepted = 0;
    await expect(service.decideSnapshot(snapshot.id, actor("STEWARD"), "approved", "Checked all sources")).rejects.toThrow("empty snapshot");
  });
  it("aggregates charges before summaries without requiring ORM relationships", () => {
    const records: HotelRecords = { rooms: [], housekeeping: [], reservations: [{ sourceId: "R1", guestId: "G1", guestName: "Guest", roomId: "101", checkIn: "2026-10-27", checkOut: "2026-10-28", status: "confirmed" }], charges: [{ sourceId: "C1", reservationSourceId: "R1", amountCentavos: 125050, postedAt: "2026-10-27T00:00:00Z", outlet: "Restaurant" }, { sourceId: "C2", reservationSourceId: "R1", amountCentavos: 34975, postedAt: "2026-10-27T01:00:00Z", outlet: "Restaurant" }] };
    const report = buildDashboard(run(), records);
    expect(report.reservations).toHaveLength(1); expect(report.reservations[0]).toMatchObject({ chargeCount: 2, amountCentavos: 160025 }); expect(report.summary.totalCentavos).toBe(160025);
  });
});


describe("deployment and freshness safeguards", () => {
  it("flags missing, invalid, future and old updates with an explicitly chosen threshold", () => {
    const current = new Date("2026-10-27T04:00:00Z");
    expect(isStaleUpdate(null, current, 24)).toBe(true);
    expect(isStaleUpdate("invalid", current, 24)).toBe(true);
    expect(isStaleUpdate("2026-10-27T05:00:00Z", current, 24)).toBe(true);
    expect(isStaleUpdate("2026-10-26T03:59:59Z", current, 24)).toBe(true);
    expect(isStaleUpdate("2026-10-26T04:00:00Z", current, 24)).toBe(false);
  });
});

it("requires secure cookies for production", () => {
  expect(secureCookiesForEnvironment("development", "false")).toBe(false);
  expect(secureCookiesForEnvironment("production", "true")).toBe(true);
  expect(() => secureCookiesForEnvironment("production", "false")).toThrow("Production requires secure cookies");
});


it("versions the file fingerprint when integration rules change", () => {
  const inputs = files();
  expect(hashImportFiles(inputs, "v1")).toBe(hashImportFiles(inputs, "v1"));
  expect(hashImportFiles(inputs, "v1")).not.toBe(hashImportFiles(inputs, "v2"));
});
it("refuses remote MySQL connections before connecting", () => {
  expect(() => createDb("mysql://user:password@example.com:3306/folio")).toThrow("Remote MySQL is disabled");
});

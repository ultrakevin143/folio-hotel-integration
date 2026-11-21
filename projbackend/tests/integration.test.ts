import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import mysql from "mysql2/promise";
import { seed } from "../src/infrastructure/persistence/seed.js";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import request from "supertest";
import { createDb } from "../src/infrastructure/persistence/db.js";
import { createApp, createApplication } from "../src/app.js";
import { createHttpApp } from "../src/presentation/http/routes.js";
import { csvReader } from "../src/infrastructure/csv/csv-reader.js";
import { integrateRecords } from "../src/domain/integration.js";
import { buildDashboard } from "../src/domain/reporting.js";
import { prismaRepositories } from "../src/infrastructure/persistence/prisma-repositories.js";
import type { Source, Actor } from "../src/domain/models.js";
import { headers, sourceNames } from "../src/domain/models.js";
import { requireLocalTestDatabase } from "./support/local-database.js";

type Uploads = Record<Source, { name: string; buffer: Buffer }>;
const testPassword = randomBytes(24).toString("base64url");
const prepareImport = (files: Uploads) => integrateRecords(csvReader.parse(files));
async function integrate(database: ReturnType<typeof createDb>, files: Uploads, actorId: string, replacesId?: string) {
  const user = await database.user.findUniqueOrThrow({ where: { id: actorId } });
  return createApplication(database).imports.execute(files, user as Actor, replacesId);
}
async function getDashboard(database: ReturnType<typeof createDb>, id: string) {
  const store = prismaRepositories(database);
  return buildDashboard((await store.findSnapshot(id))!, await store.getHotelRecords(id));
}

let url: string;
let db: ReturnType<typeof createDb>;
let importerId: string;
let databaseName: string;
let adminConnection: mysql.Connection;
const importFiles = (database: ReturnType<typeof createDb>, files: Uploads) => integrate(database, files, importerId);
const fixture = () => Object.fromEntries(sourceNames.map(source => [source, { name: `${source}.csv`, buffer: readFileSync(resolve("../projfrontend/public/samples", `${source}.csv`)) }])) as Uploads;
const change = (files: Uploads, source: Source, content: string) => ({ ...files, [source]: { ...files[source], buffer: Buffer.from(content) } });
const text = (files: Uploads, source: Source) => files[source].buffer.toString("utf8");
const valid = () => {
  const files = fixture();
  return {
    reservations: { ...files.reservations, buffer: Buffer.from(text(files, "reservations").trim().split(/\r?\n/).slice(0, 7).join("\n")) },
    housekeeping: { ...files.housekeeping, buffer: Buffer.from(text(files, "housekeeping").trim().split(/\r?\n/).slice(0, 12).join("\n")) },
    charges: { ...files.charges, buffer: Buffer.from(text(files, "charges").trim().split(/\r?\n/).slice(0, 7).join("\n")) },
  };
};

beforeAll(async () => {
  process.env.DEMO_PASSWORD = testPassword;
  if (process.env.TEST_DATABASE_URL) {
    url = process.env.TEST_DATABASE_URL;
    const parsed = new URL(url); databaseName = parsed.pathname.slice(1);
    requireLocalTestDatabase(url);
    adminConnection = await mysql.createConnection({ host: parsed.hostname, port: Number(parsed.port || 3306), user: decodeURIComponent(parsed.username), password: decodeURIComponent(parsed.password) });
  } else {
    const credentials = JSON.parse(readFileSync(resolve("../.folio/credentials.json"), "utf8"));
    databaseName = `folio_test_${Date.now()}_${process.pid}`;
    url = `mysql://root:${encodeURIComponent(credentials.rootPassword)}@127.0.0.1:${3308}/${databaseName}`;
    requireLocalTestDatabase(url);
    adminConnection = await mysql.createConnection({ host: "127.0.0.1", port: 3308, user: "root", password: credentials.rootPassword });
  }
  await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  execFileSync(process.execPath, [resolve("../node_modules/prisma/build/index.js"), "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  await adminConnection.changeUser({ database: databaseName });
  db = createDb(url); await seed(db);
  importerId = (await db.user.findUniqueOrThrow({ where: { email: "admin@folio.local" } })).id;
});
beforeEach(async () => {
  await db.importRun.updateMany({ data: { replacesId: null } });
  await db.importRun.deleteMany(); await db.auditEvent.deleteMany(); await db.session.deleteMany();
  const accounts = { reservations: "reception", housekeeping: "housekeeping", charges: "finance" };
  for (const source of sourceNames) {
    const owner = await db.user.findUniqueOrThrow({ where: { email: `${accounts[source]}@folio.local` } });
    await db.sourcePolicy.update({ where: { source }, data: { ownerId: owner.id } });
  }
});
afterAll(async () => {
  if (db) await db.$disconnect();
  if (adminConnection) {
    if (/^folio_test_[a-z0-9_]+$/.test(databaseName)) await adminConnection.query(`DROP DATABASE \`${databaseName}\``);
    await adminConnection.end();
  }
});

describe("data integration", () => {
  it("commits one snapshot when identical imports arrive together", async () => {
    const results = await Promise.all([importFiles(db, fixture()), importFiles(db, fixture())]);
    expect(new Set(results.map(r => r.id)).size).toBe(1);
    expect(results.filter(r => !r.reused)).toHaveLength(1);
    expect(await db.importRun.count()).toBe(1);
    expect(await db.reservation.count()).toBe(6);
    expect(await db.auditEvent.count({ where: { action: "IMPORT_CREATED" } })).toBe(1);
    expect(await db.auditEvent.count({ where: { action: "IMPORT_REUSED" } })).toBe(1);
  });
  it.each([
    ["negative money", "charges", "1250.50", "-1.00"],
    ["currency separators", "charges", "1250.50", '"1,250.50"'],
    ["unknown reservation status", "reservations", "checked_in", "unrecognized"],
    ["unknown cleaning status", "housekeeping", ",clean,", ",unrecognized,"],
    ["timestamps without offset", "charges", "2026-10-20T08:15:00+08:00", "2026-10-20T08:15:00"],
    ["unknown room", "reservations", ",101,", ",999,"],
  ])("excludes %s and reconciles source counts", (_label, sourceValue, from, to) => {
    const files = valid(); const source = sourceValue as Source;
    const original = text(files, source);
    // Use the actual first charge timestamp so the case stays tied to the fixture.
    const changed = _label === "timestamps without offset"
      ? original.replace(/(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\+08:00/, "$1")
      : original.replace(from, to);
    expect(changed).not.toBe(original);
    const prepared = prepareImport(change(files, source, changed));
    expect(prepared.stats[source].rejected).toBeGreaterThan(0);
    for (const stat of Object.values(prepared.stats)) expect(stat.total).toBe(stat.accepted + stat.rejected + stat.duplicates);
  });
  it("stores zero and maximum allowed amounts as exact centavos", async () => {
    const files = valid();
    const changed = change(files, "charges", text(files, "charges").replace("1250.50", "9999999.99").replace("349.75", "0"));
    const { id } = await importFiles(db, changed);
    const report = await getDashboard(db, id);
    expect(report.reservations.find(r => r.id === "RES-001")).toMatchObject({ chargeCount: 2, amountCentavos: 999999999 });
    expect(report.summary.totalCentavos).toBe(1000416524);
  });
  it("repeated seeding preserves passwords and assigned ownership", async () => {
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@folio.local" } });
    const original = await db.user.findUniqueOrThrow({ where: { email: "reception@folio.local" } });
    const alternate = await db.user.upsert({ where: { email: "seed-check@folio.local" }, create: { email: "seed-check@folio.local", name: "Seed check", role: "RECEPTION", passwordHash: original.passwordHash }, update: {} });
    await db.sourcePolicy.update({ where: { source: "reservations" }, data: { ownerId: alternate.id } });
    await seed(db);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).passwordHash).toBe(admin.passwordHash);
    expect((await db.sourcePolicy.findUniqueOrThrow({ where: { source: "reservations" } })).ownerId).toBe(alternate.id);
  });
  it("reconciles every sample row and preserves exact monetary totals", async () => {
    const result = await importFiles(db, fixture());
    const dashboard = await getDashboard(db, result.id);
    expect(dashboard.summary).toEqual({ reservations: 6, totalCentavos: 576550, cleanRooms: 6, totalRooms: 10, chargeCount: 6 });
    expect(dashboard.reservations.find(r => r.id === "RES-001")).toMatchObject({ chargeCount: 2, amountCentavos: 160025 });
    expect(dashboard.rooms.find(r => r.id === "101")).toMatchObject({ status: "clean", updatedAt: "2026-10-20T01:30:00.000Z" });
    const stats = Object.values(dashboard.stats) as { accepted: number; rejected: number; duplicates: number; total: number }[];
    expect(stats.reduce((s, v) => s + v.total, 0)).toBe(28);
    expect(stats.reduce((s, v) => s + v.accepted, 0)).toBe(23);
    expect(stats.reduce((s, v) => s + v.rejected, 0)).toBe(4);
    expect(stats.reduce((s, v) => s + v.duplicates, 0)).toBe(1);
    for (const stat of stats) expect(stat.accepted + stat.rejected + stat.duplicates).toBe(stat.total);
  });
  it("enforces critical database checks for writes that bypass CSV validation", async () => {
    const { id } = await importFiles(db, valid());
    await expect(db.charge.updateMany({ where: { runId: id }, data: { amountCentavos: -1 } })).rejects.toThrow();
    await expect(db.reservation.updateMany({ where: { runId: id }, data: { status: "invalid" } })).rejects.toThrow();
    await expect(db.housekeeping.updateMany({ where: { runId: id }, data: { status: "invalid" } })).rejects.toThrow();
    expect(await db.charge.count({ where: { runId: id, amountCentavos: { lt: 0 } } })).toBe(0);
  });
  it("accepts clean exports without findings", async () => {
    const result = await importFiles(db, valid());
    expect(await db.importIssue.count({ where: { runId: result.id } })).toBe(0);
  });
  it("reuses identical file contents even after filenames change", async () => {
    const files = fixture(); const first = await importFiles(db, files);
    files.reservations.name = "renamed.csv";
    expect(await importFiles(db, files)).toEqual({ id: first.id, reused: true });
    expect(await db.importRun.count()).toBe(1);
  });
  it("isolates snapshots when the same reservation IDs have changed charges", async () => {
    const files = valid(); const first = await importFiles(db, files);
    const second = await importFiles(db, change(files, "charges", text(files, "charges").replace("1250.50", "100.00")));
    expect((await getDashboard(db, first.id)).summary.totalCentavos).toBe(576550);
    expect((await getDashboard(db, second.id)).summary.totalCentavos).toBe(461500);
    expect(await db.importRun.count()).toBe(2);
  });
  it("quarantines every conflicting duplicate and its dependent charges", () => {
    const files = valid(); const extra = "\nRES-001,G-001,Kevin C Mercado,102,2026-10-19,2026-10-22,checked_in";
    const prepared = prepareImport(change(files, "reservations", text(files, "reservations") + extra));
    expect(prepared.reservations.find(r => r.reservation_id === "RES-001")).toBeUndefined();
    expect(prepared.charges.filter(c => c.reservation_id === "RES-001")).toHaveLength(0);
    expect(prepared.issues.filter(i => i.reason.includes("Conflicting duplicate"))).toHaveLength(2);
  });
  it("normalizes identifiers, statuses, timestamps, and integer centavos", () => {
    const files = valid(); const changed = change(files, "reservations", text(files, "reservations").replace("RES-001,G-001", " res-001 , g-001 ").replace("checked_in", "Checked In"));
    const prepared = prepareImport(changed);
    expect(prepared.reservations[0]).toMatchObject({ reservation_id: "RES-001", guest_id: "G-001", status: "checked_in" });
    expect(prepared.charges[0].amount).toBe(125050);
  });
  it("rejects invalid dates and amount precision", () => {
    const files = valid(); let changed = change(files, "reservations", text(files, "reservations").replace("2026-10-19", "2026-02-30"));
    changed = change(changed, "charges", text(changed, "charges").replace("890.00", "890.001"));
    const prepared = prepareImport(changed);
    expect(prepared.stats.reservations.rejected).toBe(1);
    expect(prepared.stats.charges.rejected).toBe(3);
  });
  it("rejects reversed stays and missing guest identifiers", () => {
    const files = valid(); const changed = change(files, "reservations", text(files, "reservations").replace("2026-10-19,2026-10-22", "2026-10-22,2026-10-19").replace("RES-002,G-002", "RES-002,"));
    expect(prepareImport(changed).stats.reservations.rejected).toBe(2);
  });
  it("rejects contradictory cleaning states at the same instant", () => {
    const files = valid(); const changed = change(files, "housekeeping", text(files, "housekeeping") + "\nHK-CONFLICT,101,dirty,2026-10-20T09:30:00+08:00");
    const prepared = prepareImport(changed);
    expect(prepared.issues.filter(i => i.reason.includes("Conflicting cleaning"))).toHaveLength(2);
  });
  it("handles a header-only snapshot without inventing records", async () => {
    const files = Object.fromEntries(sourceNames.map(source => [source, { name: `${source}.csv`, buffer: Buffer.from(headers[source].join(",") + "\n") }])) as Uploads;
    const result = await importFiles(db, files); const dashboard = await getDashboard(db, result.id);
    expect(dashboard.summary.totalCentavos).toBe(0);
    expect(dashboard.rooms.every(r => r.status === "unknown")).toBe(true);
  });
  it("accepts BOMs, quoted commas, and blank lines", () => {
    const files = valid(); const changed = change(files, "reservations", "\uFEFF" + text(files, "reservations").replace("Kevin C Mercado", '"Mercado, Kevin"') + "\n\n");
    expect(prepareImport(changed).reservations[0].guest_name).toBe("Mercado, Kevin");
  });
  it("refuses malformed CSV, missing headers, repeated headers, and invalid UTF-8", () => {
    const files = valid();
    expect(() => prepareImport(change(files, "charges", 'charge_id,reservation_id,amount,posted_at,outlet\n"unclosed'))).toThrow("malformed CSV");
    expect(() => prepareImport(change(files, "charges", "wrong,header\na,b"))).toThrow("missing columns");
    expect(() => prepareImport(change(files, "charges", headers.charges.join(",") + ",card_number\nC,R,1,2026-10-20T09:00:00+08:00,Cafe,1234"))).toThrow("unexpected columns");
    expect(() => prepareImport(change(files, "charges", headers.charges.join(",") + ",amount\n"))).toThrow("duplicate column");
    files.charges.buffer = Buffer.from([0xff]);
    expect(() => prepareImport(files)).toThrow("UTF-8");
  });
  it("rolls back the entire snapshot when a database write fails", async () => {
    await adminConnection.query("CREATE TRIGGER fail_charge BEFORE INSERT ON Charge FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated write failure'");
    try {
      await expect(importFiles(db, valid())).rejects.toThrow();
      expect(await db.importRun.count()).toBe(0);
      expect(await db.reservation.count()).toBe(0);
      expect(await db.housekeeping.count()).toBe(0);
      expect(await db.room.count()).toBe(10);
      expect(await db.auditEvent.count()).toBe(0);
    } finally { await adminConnection.query("DROP TRIGGER fail_charge"); }
  });
  it("persists records across database client restarts", async () => {
    const result = await importFiles(db, valid());
    await db.$disconnect(); db = createDb(url);
    expect((await getDashboard(db, result.id)).summary.totalCentavos).toBe(576550);
  });
});

async function signIn(app: ReturnType<typeof createApp>, account = "admin") {
  const agent = request.agent(app);
  const response = await agent.post("/api/auth/login").send({ email: `${account}@folio.local`, password: testPassword }).expect(200);
  return { agent, csrf: response.body.csrfToken as string, user: response.body.user };
}
function sendFiles(session: Awaited<ReturnType<typeof signIn>>, files = fixture()) {
  let req = session.agent.post("/api/imports").set("X-CSRF-Token", session.csrf);
  for (const source of sourceNames) req = req.attach(source, files[source].buffer, files[source].name);
  return req;
}
async function acceptAll(app: ReturnType<typeof createApp>, id: string) {
  for (const [source, account] of [["reservations", "reception"], ["housekeeping", "housekeeping"], ["charges", "finance"]]) {
    const owner = await signIn(app, account);
    await owner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", owner.csrf).send({ source, decision: "accepted", note: "Checked accepted records and documented exclusions." }).expect(201);
  }
}
async function publish(app: ReturnType<typeof createApp>, id: string) {
  await acceptAll(app, id); const steward = await signIn(app, "steward");
  await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "Owners accepted their records; publish validated subset." }).expect(200);
}

describe("authentication, governance, and HTTP API", () => {
  it("enforces the complete source-access matrix through direct HTTP requests", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture());
    const department: Record<string, Source> = { reception: "reservations", housekeeping: "housekeeping", finance: "charges" };
    for (const account of ["admin", "steward", "reception", "housekeeping", "finance"]) {
      const session = await signIn(app, account); const manager = ["admin", "steward"].includes(account);
      const detail = (await session.agent.get(`/api/imports/${id}`).expect(200)).body;
      expect(Object.keys(detail.stats).sort()).toEqual((manager ? [...sourceNames] : [department[account]]).sort());
      for (const source of sourceNames) {
        const permitted = manager || department[account] === source;
        await session.agent.get(`/api/imports/${id}/records/${source}`).expect(permitted ? 200 : 403);
        await session.agent.get(`/api/templates/${source}`).expect(permitted ? 200 : 403);
      }
      await session.agent.get(`/api/imports/${id}/dashboard`).expect(403);
      await session.agent.get("/api/audit").expect(manager ? 200 : 403);
      const settings = (await session.agent.get("/api/governance").expect(200)).body;
      expect(settings.users.length > 0).toBe(account === "admin");
      if (!manager) {
        const spoofed = { ...session, user: { ...session.user, role: "ADMIN" } };
        await sendFiles(spoofed).set("X-Role", "ADMIN").expect(403);
        await session.agent.patch("/api/governance/reservations").set("X-CSRF-Token", session.csrf).send({ ownerId: session.user.id, classification: "internal", reason: "Trying to change permissions by direct API." }).expect(403);
      }
    }
    for (const path of ["/api/imports", `/api/imports/${id}`, `/api/imports/${id}/records/charges`, `/api/imports/${id}/dashboard`, "/api/governance", "/api/audit"]) {
      await request(app).get(path).set("Cookie", "role=ADMIN; folio_session=forged-session-token").set("Authorization", "Bearer forged-admin-token").expect(401);
    }
  });
  it("does not accept another account's CSRF token or a changed session cookie", async () => {
    const app = createApp(db); const admin = await signIn(app); const owner = await signIn(app, "reception");
    await owner.agent.post("/api/auth/logout").set("X-CSRF-Token", admin.csrf).expect(403);
    await owner.agent.get("/api/auth/me").expect(200);
    const login = await request(app).post("/api/auth/login").send({ email: "admin@folio.local", password: testPassword }).expect(200);
    const cookie = login.headers["set-cookie"][0].split(";")[0];
    const last = cookie.slice(-1); const tampered = cookie.slice(0, -1) + (last === "a" ? "b" : "a");
    await request(app).get("/api/auth/me").set("Cookie", tampered).expect(401);
    await request(app).post("/api/auth/logout").set("Cookie", cookie).set("X-CSRF-Token", login.body.csrfToken).expect(200);
  });
  it("keeps the steward's cross-department decision note out of departmental responses", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); await acceptAll(app, id);
    const steward = await signIn(app, "steward");
    const privateNote = "Guest identity PRIVATE-GUEST-MARKER and restaurant total PRIVATE-MONEY-MARKER were checked.";
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: privateNote }).expect(200);
    for (const account of ["reception", "housekeeping", "finance"]) {
      const user = await signIn(app, account);
      const detail = (await user.agent.get(`/api/imports/${id}`).expect(200)).body;
      expect(detail.reviewNote).toBeNull();
      for (const path of [`/api/imports/${id}`, "/api/imports", `/api/imports/${id}/dashboard`, "/api/governance"]) {
        const response = await user.agent.get(path).expect(200);
        expect(JSON.stringify(response.body)).not.toContain("PRIVATE-GUEST-MARKER");
        expect(JSON.stringify(response.body)).not.toContain("PRIVATE-MONEY-MARKER");
      }
    }
    expect((await steward.agent.get(`/api/imports/${id}`).expect(200)).body.reviewNote).toBe(privateNote);
  });
  it("does not advertise empty snapshots as publishable after all owner reviews", async () => {
    const empty = Object.fromEntries(sourceNames.map(source => [source, { name: `${source}.csv`, buffer: Buffer.from(headers[source].join(",") + "\n") }])) as Uploads;
    const app = createApp(db); const { id } = await importFiles(db, empty); await acceptAll(app, id);
    const steward = await signIn(app, "steward");
    expect((await steward.agent.get(`/api/imports/${id}`).expect(200)).body.canPublish).toBe(false);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "Trying to publish an empty snapshot." }).expect(409);
  });
  it("serializes simultaneous source reviews and keeps one review audit", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); const owner = await signIn(app, "reception");
    const review = () => owner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", owner.csrf).send({ source: "reservations", decision: "accepted", note: "Checked the accepted source records." });
    const results = await Promise.all([review(), review()]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await db.sourceReview.count({ where: { runId: id } })).toBe(1);
    expect(await db.auditEvent.count({ where: { action: "SOURCE_REVIEWED", target: id } })).toBe(1);
  });
  it("serializes opposing publication decisions and records only the winner", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); await acceptAll(app, id); const steward = await signIn(app, "steward");
    const decide = (decision: string) => steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision, note: "Checked the governed source review results." });
    const results = await Promise.all([decide("approved"), decide("rejected")]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const winner = results.find(r => r.status === 200)!;
    expect((await db.importRun.findUniqueOrThrow({ where: { id } })).status).toBe(winner.body.status);
    expect(await db.auditEvent.count({ where: { target: id, action: { in: ["SNAPSHOT_APPROVED", "SNAPSHOT_REJECTED"] } } })).toBe(1);
  });
  it("rolls back publication if its audit write fails and allows a clean retry", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); await acceptAll(app, id); const steward = await signIn(app, "steward");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adminConnection.query("CREATE TRIGGER fail_publication_audit BEFORE INSERT ON AuditEvent FOR EACH ROW BEGIN IF NEW.action = 'SNAPSHOT_APPROVED' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced audit failure'; END IF; END");
    const decide = () => steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "Checked all departmental review decisions." });
    try {
      await decide().expect(500);
      expect((await db.importRun.findUniqueOrThrow({ where: { id } })).status).toBe("pending");
      expect(await db.auditEvent.count({ where: { action: "SNAPSHOT_APPROVED", target: id } })).toBe(0);
    } finally { await adminConnection.query("DROP TRIGGER fail_publication_audit"); log.mockRestore(); }
    await decide().expect(200);
  });
  it("rolls back a source decision if its audit write fails", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); const owner = await signIn(app, "reception");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adminConnection.query("CREATE TRIGGER fail_review_audit BEFORE INSERT ON AuditEvent FOR EACH ROW BEGIN IF NEW.action = 'SOURCE_REVIEWED' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced audit failure'; END IF; END");
    try {
      await owner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", owner.csrf).send({ source: "reservations", decision: "accepted", note: "Checked the accepted source records." }).expect(500);
      expect(await db.sourceReview.count({ where: { runId: id } })).toBe(0);
    } finally { await adminConnection.query("DROP TRIGGER fail_review_audit"); log.mockRestore(); }
  });
  it("limits login attempts and permits a retry after the window", async () => {
    const app = createApp(db);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let i = 0; i < 30; i++) await request(app).post("/api/auth/login").send({ email: "nobody@example.test", password: "intentionally-invalid" }).expect(401);
      const limited = await request(app).post("/api/auth/login").send({ email: "admin@folio.local", password: testPassword }).expect(429);
      expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
      vi.setSystemTime(new Date(Date.now() + 15 * 60 * 1000 + 1));
      await request(app).post("/api/auth/login").send({ email: "admin@folio.local", password: testPassword }).expect(200);
    } finally { vi.useRealTimers(); }
  });
  it("paginates audit records without leaking hashes or session values", async () => {
    const app = createApp(db); const admin = await signIn(app);
    await db.auditEvent.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ actorId: admin.user.id, action: "TEST_EVENT", target: `item-${i}`, detail: "Synthetic audit pagination check." })) });
    const first = (await admin.agent.get("/api/audit?page=1").expect(200)).body;
    const second = (await admin.agent.get("/api/audit?page=2").expect(200)).body;
    expect(first.events).toHaveLength(50); expect(second.events).toHaveLength(6); expect(first.total).toBe(56);
    expect(new Set([...first.events, ...second.events].map(e => e.id)).size).toBe(56);
    expect(JSON.stringify(first)).not.toMatch(/passwordHash|tokenHash|csrfToken/);
    for (const page of ["0", "-1", "1.5", "not-a-page"]) await admin.agent.get(`/api/audit?page=${page}`).expect(400);
  });
  it("returns client errors for oversized JSON and unsupported encodings", async () => {
    const app = createApp(db);
    await request(app).post("/api/auth/login").send({ padding: "x".repeat(17 * 1024) }).expect(413);
    await request(app).post("/api/auth/login").set("Content-Type", "application/json; charset=invalid").send('{}').expect(415);
    await request(app).post("/api/auth/login").set("Content-Type", "application/json").send('{broken').expect(400);
  });
  it("rejects unknown roles at login and on existing sessions", async () => {
    const app = createApp(db); const admin = await signIn(app);
    await db.user.update({ where: { id: admin.user.id }, data: { role: "UNRECOGNIZED" } });
    try {
      await admin.agent.get("/api/auth/me").expect(401);
      await request(app).post("/api/auth/login").send({ email: "admin@folio.local", password: testPassword }).expect(401);
    } finally { await db.user.update({ where: { id: admin.user.id }, data: { role: "ADMIN" } }); }
  });
  it("blocks publication if an accepted source owner has been disabled", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); await acceptAll(app, id);
    const steward = await signIn(app, "steward");
    const owner = await db.user.update({ where: { email: "reception@folio.local" }, data: { active: false } });
    try {
      const detail = await steward.agent.get(`/api/imports/${id}`).expect(200);
      expect(detail.body.canPublish).toBe(false);
      await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "Checking current owner eligibility." }).expect(409);
    } finally { await db.user.update({ where: { id: owner.id }, data: { active: true } }); }
  });
  it("requires login, stores only password/token hashes, and invalidates logout", async () => {
    const app = createApp(db); await request(app).get("/api/imports").expect(401);
    await request(app).post("/api/auth/login").send({ email: "admin@folio.local", password: "incorrect" }).expect(401);
    const admin = await signIn(app); expect(admin.user.role).toBe("ADMIN"); expect(admin.user.passwordHash).toBeUndefined();
    const me = await admin.agent.get("/api/auth/me").expect(200); expect(me.body.csrfToken).toBe(admin.csrf);
    const stored = await db.user.findUniqueOrThrow({ where: { id: admin.user.id } }); expect(stored.passwordHash).not.toContain(testPassword);
    const session = await db.session.findFirstOrThrow(); expect(session.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    await admin.agent.post("/api/auth/logout").set("X-CSRF-Token", admin.csrf).expect(200);
    await admin.agent.get("/api/imports").expect(401);
    expect(await db.auditEvent.count({ where: { action: "LOGIN_FAILED" } })).toBe(1);
  });
  it("rejects expired sessions and verifies CSRF and request origin", async () => {
    const app = createApp(db); const admin = await signIn(app);
    await admin.agent.post("/api/auth/logout").expect(403);
    await admin.agent.post("/api/auth/logout").set("X-CSRF-Token", admin.csrf).set("Origin", "https://untrusted.example").expect(403);
    await db.session.updateMany({ data: { expiresAt: new Date(0) } });
    await admin.agent.get("/api/auth/me").expect(401);
  });
  it("imports and reconciles findings, reuses snapshots, and blocks unpublished reports", async () => {
    const app = createApp(db); const admin = await signIn(app);
    const saved = await sendFiles(admin).expect(201); const id = saved.body.id;
    expect((await sendFiles(admin).expect(200)).body).toEqual({ id, reused: true });
    const detail = await admin.agent.get(`/api/imports/${id}`).expect(200);
    expect(detail.body.status).toBe("pending"); expect(detail.body.issues).toHaveLength(5);
    expect((await admin.agent.get("/api/imports").expect(200)).body).toHaveLength(1);
    expect((await admin.agent.get("/api/imports?published=1").expect(200)).body).toHaveLength(0);
    await admin.agent.get(`/api/imports/${id}/dashboard`).expect(403);
    await publish(app, id);
    const report = await admin.agent.get(`/api/imports/${id}/dashboard`).expect(200); expect(report.body.summary.totalCentavos).toBe(576550);
    expect((await admin.agent.get("/api/imports?published=1").expect(200)).body).toHaveLength(1);
  });
  it("enforces owner and steward responsibilities even through direct API calls", async () => {
    const app = createApp(db); const admin = await signIn(app); const reception = await signIn(app, "reception"); const steward = await signIn(app, "steward");
    const { id } = await importFiles(db, fixture());
    await sendFiles(reception).expect(403);
    const payload = { source: "reservations", decision: "accepted", note: "Checked the source records thoroughly." };
    await admin.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", admin.csrf).send(payload).expect(403);
    await reception.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", reception.csrf).send({ ...payload, source: "charges" }).expect(403);
    await reception.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", reception.csrf).send({ ...payload, note: "short" }).expect(400);
    await admin.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", admin.csrf).send({ decision: "approved", note: payload.note }).expect(403);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: payload.note }).expect(409);
    await reception.agent.get("/api/audit").expect(403);
    expect(await db.auditEvent.count({ where: { action: "ACCESS_DENIED" } })).toBeGreaterThanOrEqual(4);
  });
  it("never lets the importer decide their own snapshot", async () => {
    const app = createApp(db); const steward = await signIn(app, "steward");
    const saved = await sendFiles(steward).expect(201); await acceptAll(app, saved.body.id);
    await steward.agent.post(`/api/imports/${saved.body.id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "All sources have completed their review." }).expect(403);
    expect((await db.importRun.findUniqueOrThrow({ where: { id: saved.body.id } })).status).toBe("pending");
  });
  it("scopes accepted records, findings, statistics, and published fields by department", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture());
    const reception = await signIn(app, "reception"); const cleaning = await signIn(app, "housekeeping"); const finance = await signIn(app, "finance");
    const review = await cleaning.agent.get(`/api/imports/${id}`).expect(200);
    expect(Object.keys(review.body.stats)).toEqual(["housekeeping"]); expect(review.body.issues.every((i: { source: string }) => i.source === "housekeeping")).toBe(true);
    await cleaning.agent.get(`/api/imports/${id}/records/reservations`).expect(403);
    const preview = await cleaning.agent.get(`/api/imports/${id}/records/housekeeping`).expect(200); expect(preview.body.records).toHaveLength(11); expect(JSON.stringify(preview.body)).not.toContain("Maria");
    await publish(app, id);
    const houseReport = (await cleaning.agent.get(`/api/imports/${id}/dashboard`).expect(200)).body;
    expect(houseReport.reservations).toEqual([]); expect(houseReport.charges).toEqual([]); expect(houseReport.summary.totalCentavos).toBeUndefined();
    const frontReport = (await reception.agent.get(`/api/imports/${id}/dashboard`).expect(200)).body;
    expect(frontReport.reservations[0].guestName).toBeTruthy(); expect(frontReport.reservations[0].amountCentavos).toBeUndefined(); expect(frontReport.charges).toEqual([]);
    const financeReport = (await finance.agent.get(`/api/imports/${id}/dashboard`).expect(200)).body;
    expect(financeReport.reservations[0].guestName).toBeUndefined(); expect(financeReport.reservations[0].guestId).toBeUndefined(); expect(financeReport.reservations[0].roomId).toBeUndefined(); expect(financeReport.summary.totalCentavos).toBe(576550);
  });
  it("records correction requests, requires a new snapshot, and preserves rejection history", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); const owner = await signIn(app, "reception"); const steward = await signIn(app, "steward");
    const body = { source: "reservations", decision: "changes_requested", note: "Correct the excluded reservation before publication." };
    await owner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", owner.csrf).send(body).expect(201);
    await owner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", owner.csrf).send({ ...body, decision: "accepted" }).expect(409);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: body.note }).expect(409);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "rejected", note: body.note }).expect(200);
    const corrected = await integrate(db, valid(), importerId, id);
    expect((await db.importRun.findUniqueOrThrow({ where: { id: corrected.id } })).replacesId).toBe(id);
    await publish(app, corrected.id);
    expect((await db.importRun.findUniqueOrThrow({ where: { id } })).status).toBe("rejected");
    expect(await db.auditEvent.count({ where: { action: "SNAPSHOT_REJECTED", target: id } })).toBe(1);
  });
  it("creates an unverified account, verifies a one-use email link, and enforces permissions", async () => {
    const services = createApplication(db); let token = "";
    Object.assign(services.accounts, { mailer: { send: async (_email: string, value: string) => { token = value; } } });
    const app = createHttpApp(services, { webOrigin: "http://127.0.0.1:3100", secureCookies: false });
    const admin = await signIn(app); const reception = await signIn(app, "reception");
    const body = { name: "New Owner", email: "new-owner@example.test", role: "RECEPTION", password: "a-secure-test-password" };
    await reception.agent.post("/api/accounts").set("X-CSRF-Token", reception.csrf).send(body).expect(403);
    await admin.agent.post("/api/accounts").set("X-CSRF-Token", admin.csrf).send(body).expect(201);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    const stored = await db.user.findUniqueOrThrow({ where: { email: body.email } });
    expect(stored.emailVerified).toBe(false); expect(stored.verificationTokenHash).not.toBe(token);
    await request(app).post("/api/auth/login").send({ email: body.email, password: body.password }).expect(403);
    await request(app).post("/api/auth/verify-email").send({ token }).expect(200);
    await request(app).post("/api/auth/verify-email").send({ token }).expect(400);
    await request(app).post("/api/auth/login").send({ email: body.email, password: body.password }).expect(200);
  });
  it("requires a new owner's acceptance and audits ownership updates", async () => {
    const app = createApp(db); const { id } = await importFiles(db, fixture()); await acceptAll(app, id);
    const admin = await signIn(app); const steward = await signIn(app, "steward");
    const original = await db.user.findUniqueOrThrow({ where: { email: "reception@folio.local" } });
    const alternate = await db.user.upsert({ where: { email: "alternate@folio.local" }, create: { email: "alternate@folio.local", name: "Alternate Owner", role: "RECEPTION", passwordHash: original.passwordHash, emailVerified: true }, update: {} });
    await admin.agent.patch("/api/governance/reservations").set("X-CSRF-Token", admin.csrf).send({ ownerId: steward.user.id, classification: "confidential", reason: "Changing source responsibility for this demo." }).expect(400);
    await admin.agent.patch("/api/governance/reservations").set("X-CSRF-Token", admin.csrf).send({ ownerId: alternate.id, classification: "confidential", reason: "Changing source responsibility for this demo." }).expect(200);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "Owners completed their reviews and checks." }).expect(409);
    const nextOwner = await signIn(app, "alternate");
    await nextOwner.agent.post(`/api/imports/${id}/source-reviews`).set("X-CSRF-Token", nextOwner.csrf).send({ source: "reservations", decision: "accepted", note: "As the new owner I checked this source." }).expect(201);
    await steward.agent.post(`/api/imports/${id}/decision`).set("X-CSRF-Token", steward.csrf).send({ decision: "approved", note: "All current owners have accepted their sources." }).expect(200);
    const audit = await admin.agent.get("/api/audit").expect(200); expect(audit.body.events.some((e: { action: string }) => e.action === "OWNERSHIP_CHANGED")).toBe(true);
    await admin.agent.delete(`/api/audit/${audit.body.events[0].id}`).set("X-CSRF-Token", admin.csrf).expect(404);
  });
  it("requires exactly three CSVs and rejects malformed, oversized, or unexpected uploads", async () => {
    const app = createApp(db); const admin = await signIn(app); const files = valid();
    await admin.agent.post("/api/imports").set("X-CSRF-Token", admin.csrf).attach("reservations", files.reservations.buffer, "r.csv").expect(400);
    await admin.agent.post("/api/imports").set("X-CSRF-Token", admin.csrf).attach("unexpected", Buffer.from("test"), "test.csv").expect(400);
    await admin.agent.post("/api/imports").set("X-CSRF-Token", admin.csrf).attach("reservations", Buffer.alloc(2 * 1024 * 1024 + 1), "big.csv").expect(413);
    await sendFiles(admin, change(files, "charges", "invalid")).expect(400);
    expect(await db.importRun.count()).toBe(0);
    const row = "R,G,Guest,101,2026-10-20,2026-10-22,confirmed";
    expect(() => prepareImport(change(files, "reservations", headers.reservations.join(",") + "\n" + Array(10001).fill(row).join("\n")))).toThrow("10,000");
  });
  it("provides templates, health, and useful missing snapshot errors", async () => {
    const app = createApp(db); const admin = await signIn(app);
    expect((await request(app).get("/api/health").expect(200)).body.database).toBe("mysql");
    expect((await admin.agent.get("/api/templates/charges").expect(200)).text.trim()).toBe(headers.charges.join(","));
    await admin.agent.get("/api/templates/unknown").expect(404);
    await admin.agent.get("/api/imports/nope").expect(400);
    await admin.agent.get(`/api/imports/${"a".repeat(25)}/dashboard`).expect(404);
  });
  it("returns a safe error and rolls back all import data and audit events on a failed write", async () => {
    const app = createApp(db); const admin = await signIn(app); const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adminConnection.query("CREATE TRIGGER fail_charge BEFORE INSERT ON Charge FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'secret internal failure'");
    try {
      const response = await sendFiles(admin, valid()).expect(500); expect(response.body.error).toContain("No partial write"); expect(response.body.error).not.toContain("secret");
      expect(await db.importRun.count()).toBe(0); expect(await db.reservation.count()).toBe(0); expect(await db.housekeeping.count()).toBe(0);
      expect(await db.auditEvent.count({ where: { action: "IMPORT_CREATED" } })).toBe(0);
    } finally { await adminConnection.query("DROP TRIGGER fail_charge"); log.mockRestore(); }
  });
});


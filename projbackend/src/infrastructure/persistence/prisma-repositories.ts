import type { Database } from "./db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { Repositories, UnitOfWork } from "../../application/ports.js";
import type { User, Role, Source, Snapshot, SourcePolicy, SourceReview, SourceDecision, Classification, AuditEvent } from "../../domain/models.js";
import { rooms } from "../../domain/models.js";

const reviewInclude = {
  importedBy: { select: { id: true, name: true, role: true } },
  reviewedBy: { select: { id: true, name: true } },
  sourceReviews: { include: { reviewer: { select: { id: true, name: true } } } },
  issues: { orderBy: [{ source: "asc" }, { rowNumber: "asc" }] },
} satisfies Prisma.ImportRunInclude;
type StoredRun = Prisma.ImportRunGetPayload<{ include: typeof reviewInclude }>;
const asUser = (user: Prisma.UserGetPayload<object>): User => ({ ...user, role: user.role as Role });
function snapshot(run: StoredRun): Snapshot {
  const { statsJson, filesJson, issues, importedBy, sourceReviews, ...rest } = run;
  return {
    ...rest, status: run.status as Snapshot["status"], stats: JSON.parse(statsJson), files: JSON.parse(filesJson),
    importedBy: { ...importedBy, role: importedBy.role as Role },
    sourceReviews: sourceReviews.map(r => ({ ...r, source: r.source as Source, decision: r.decision as SourceDecision })),
    issues: issues.map(({ rawJson, ...i }) => ({ ...i, source: i.source as Source, raw: JSON.parse(rawJson) })),
  };
}

// Prisma types and query syntax stay in this adapter, outside application ports.
export function prismaRepositories(db: Prisma.TransactionClient): Repositories {
  return {
    async health() { await db.$queryRaw`SELECT 1`; },
    async createUnverifiedUser(data) { return asUser(await db.user.create({ data: { ...data, emailVerified: false } })); },
    async replaceVerificationToken(id, hash, expiresAt) { await db.user.update({ where: { id }, data: { verificationTokenHash: hash, verificationExpiresAt: expiresAt } }); },
    async consumeVerificationToken(hash, now) { const result = await db.user.updateMany({ where: { verificationTokenHash: hash, verificationExpiresAt: { gt: now }, emailVerified: false, active: true }, data: { emailVerified: true, verificationTokenHash: null, verificationExpiresAt: null } }); return result.count === 1; },
    async findUserByEmail(email) { const user = await db.user.findUnique({ where: { email } }); return user && asUser(user); },
    async findUser(id) { const user = await db.user.findUnique({ where: { id } }); return user && asUser(user); },
    async listActiveUsers() {
      const users = await db.user.findMany({ where: { active: true, emailVerified: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } });
      return users.map(u => ({ ...u, role: u.role as Role }));
    },
    async findSession(tokenHash) {
      const session = await db.session.findUnique({ where: { tokenHash }, include: { user: true } });
      return session && { ...session, user: asUser(session.user) };
    },
    async createSession(data) { await db.session.create({ data }); },
    async deleteSession(id) { await db.session.deleteMany({ where: { id } }); },
    async deleteSessionByHash(tokenHash) { await db.session.deleteMany({ where: { tokenHash } }); },
    async findSnapshot(id) { const run = await db.importRun.findUnique({ where: { id }, include: reviewInclude }); return run && snapshot(run); },
    async findByFingerprint(fingerprint) { const run = await db.importRun.findUnique({ where: { fingerprint }, include: reviewInclude }); return run && snapshot(run); },
    async listSnapshots(publishedOnly) {
      const runs = await db.importRun.findMany({ where: publishedOnly ? { status: "approved" } : {}, orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: reviewInclude });
      return runs.map(snapshot);
    },
    async saveSnapshot({ fingerprint, importedById, replacesId, files, prepared }) {
      for (const room of rooms) await db.room.upsert({ where: { id: room.id }, create: room, update: {} });
      const run = await db.importRun.create({ data: { fingerprint, importedById, replacesId, filesJson: JSON.stringify(files), statsJson: JSON.stringify(prepared.stats) } });
      const runId = run.id;
      if (prepared.reservations.length) await db.reservation.createMany({ data: prepared.reservations.map(r => ({ runId, sourceId: r.reservation_id, guestId: r.guest_id, guestName: r.guest_name, roomId: r.room_id, checkIn: r.check_in, checkOut: r.check_out, status: r.status })) });
      if (prepared.housekeeping.length) await db.housekeeping.createMany({ data: prepared.housekeeping.map(r => ({ runId, sourceId: r.update_id, roomId: r.room_id, status: r.status, updatedAt: r.updated_at })) });
      if (prepared.charges.length) await db.charge.createMany({ data: prepared.charges.map(r => ({ runId, sourceId: r.charge_id, reservationSourceId: r.reservation_id, amountCentavos: r.amount, postedAt: r.posted_at, outlet: r.outlet })) });
      if (prepared.issues.length) await db.importIssue.createMany({ data: prepared.issues.map(({ raw, ...i }) => ({ runId, ...i, rawJson: JSON.stringify(raw) })) });
      return runId;
    },
    async getHotelRecords(runId) {
      const [rooms, reservations, housekeeping, charges] = await Promise.all([
        db.room.findMany({ orderBy: { id: "asc" } }),
        db.reservation.findMany({ where: { runId }, orderBy: { sourceId: "asc" } }),
        db.housekeeping.findMany({ where: { runId }, orderBy: [{ updatedAt: "desc" }, { sourceId: "asc" }] }),
        db.charge.findMany({ where: { runId }, orderBy: [{ postedAt: "desc" }, { sourceId: "asc" }] }),
      ]);
      return { rooms, reservations, housekeeping, charges };
    },
    async listPolicies() {
      const policies = await db.sourcePolicy.findMany({ include: { owner: { select: { id: true, name: true, role: true, active: true } } } });
      return policies.map(p => ({ ...p, source: p.source as Source, classification: p.classification as Classification, owner: { ...p.owner, role: p.owner.role as Role } })) satisfies SourcePolicy[];
    },
    async lockSnapshot(id) { await db.$queryRaw`SELECT id FROM ImportRun WHERE id = ${id} FOR UPDATE`; },
    async lockPendingSnapshots() { await db.$queryRaw`SELECT id FROM ImportRun WHERE status = 'pending' ORDER BY id FOR UPDATE`; },
    async saveSourceReview({ runId, source, reviewerId, decision, note, createdAt }) {
      const review = await db.sourceReview.upsert({ where: { runId_source: { runId, source } }, create: { runId, source, reviewerId, decision, note, createdAt }, update: { reviewerId, decision, note, createdAt }, include: { reviewer: { select: { id: true, name: true } } } });
      return { ...review, source: review.source as Source, decision: review.decision as SourceDecision } satisfies SourceReview;
    },
    async saveDecision({ runId, reviewerId, decision, note, reviewedAt }) { await db.importRun.update({ where: { id: runId }, data: { status: decision, reviewedById: reviewerId, reviewedAt, reviewNote: note } }); },
    async updatePolicy(source, ownerId, classification) { await db.sourcePolicy.update({ where: { source }, data: { ownerId, classification } }); },
    async appendAudit(entry) { await db.auditEvent.create({ data: { ...entry, target: entry.target.slice(0, 191) } }); },
    async readAudit(page) {
      const [events, total] = await Promise.all([
        db.auditEvent.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 50, take: 50, include: { actor: { select: { name: true, role: true } } } }), db.auditEvent.count(),
      ]);
      return { events: events.map(e => ({ ...e, actor: e.actor && { ...e.actor, role: e.actor.role as Role } })) satisfies AuditEvent[], total, page, pageSize: 50 };
    },
  };
}
export function prismaUnitOfWork(db: Database): UnitOfWork {
  return { run: work => db.$transaction(tx => work(prismaRepositories(tx)), { timeout: 30000 }) };
}

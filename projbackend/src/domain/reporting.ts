import type { Actor, Snapshot, HotelRecords } from "./models.js";
import { canManage, departmentSource } from "./policies.js";
import { RuleViolation } from "./errors.js";
export function summarize(run: Snapshot) {
  return { id: run.id, createdAt: run.createdAt, status: run.status, importedById: run.importedById, replacesId: run.replacesId, stats: run.stats, files: run.files };
}
export function isStaleUpdate(updatedAt: string | null, now: Date, maxAgeHours: number): boolean {
  if (!updatedAt) return true;
  const timestamp = Date.parse(updatedAt);
  if (!Number.isFinite(timestamp)) return true;
  const ageMs = now.getTime() - timestamp;
  return ageMs < 0 || ageMs > maxAgeHours * 60 * 60 * 1000;
}
export function buildDashboard(run: Snapshot, records: HotelRecords, freshness?: { now: Date; maxAgeHours: number }) {
  const rooms = records.rooms.map(room => {
    const latest = records.housekeeping.find(h => h.roomId === room.id);
    return { ...room, status: latest?.status ?? "unknown", updatedAt: latest?.updatedAt ?? null, stale: freshness ? isStaleUpdate(latest?.updatedAt ?? null, freshness.now, freshness.maxAgeHours) : null };
  });
  const totals = new Map<string, { count: number; amount: number }>();
  for (const charge of records.charges) {
    const sum = totals.get(charge.reservationSourceId) ?? { count: 0, amount: 0 };
    totals.set(charge.reservationSourceId, { count: sum.count + 1, amount: sum.amount + charge.amountCentavos });
  }
  const reservations = records.reservations.map(r => ({ id: r.sourceId, guestId: r.guestId, guestName: r.guestName, roomId: r.roomId, checkIn: r.checkIn, checkOut: r.checkOut, status: r.status, chargeCount: totals.get(r.sourceId)?.count ?? 0, amountCentavos: totals.get(r.sourceId)?.amount ?? 0 }));
  return {
    ...summarize(run), rooms, reservations,
    charges: records.charges.map(c => ({ id: c.sourceId, reservationId: c.reservationSourceId, outlet: c.outlet, postedAt: c.postedAt, amountCentavos: c.amountCentavos })),
    summary: { reservations: reservations.length, totalCentavos: records.charges.reduce((sum, c) => sum + c.amountCentavos, 0), cleanRooms: rooms.filter(r => r.status === "clean").length, totalRooms: rooms.length, chargeCount: records.charges.length },
  };
}
export function projectDashboard(report: ReturnType<typeof buildDashboard>, actor: Actor) {
  if (canManage(actor)) return report;
  const source = departmentSource[actor.role];
  if (!source) throw new RuleViolation("Unknown account role.", "FORBIDDEN");
  const base = { id: report.id, stats: { [source]: report.stats[source] }, files: report.files.filter(f => f.source === source), createdAt: report.createdAt, status: "approved" };
  if (actor.role === "HOUSEKEEPING") return { ...base, rooms: report.rooms, reservations: [], charges: [], summary: { cleanRooms: report.summary.cleanRooms, totalRooms: report.summary.totalRooms } };
  if (actor.role === "RECEPTION") return { ...base, rooms: report.rooms, charges: [], reservations: report.reservations.map(({ chargeCount: _count, amountCentavos: _amount, ...r }) => r), summary: { reservations: report.summary.reservations, cleanRooms: report.summary.cleanRooms, totalRooms: report.summary.totalRooms } };
  return { ...base, rooms: [], reservations: report.reservations.map(({ guestId: _id, guestName: _name, roomId: _room, ...r }) => r), charges: report.charges, summary: { reservations: report.summary.reservations, totalCentavos: report.summary.totalCentavos, chargeCount: report.summary.chargeCount } };
}

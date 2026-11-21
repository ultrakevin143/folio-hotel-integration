export const sourceNames = ["reservations", "housekeeping", "charges"] as const;
export type Source = typeof sourceNames[number];
export const headers: Record<Source, string[]> = {
  reservations: ["reservation_id", "guest_id", "guest_name", "room_id", "check_in", "check_out", "status"],
  housekeeping: ["update_id", "room_id", "status", "updated_at"],
  charges: ["charge_id", "reservation_id", "amount", "posted_at", "outlet"],
};
export const roles = ["ADMIN", "STEWARD", "RECEPTION", "HOUSEKEEPING", "FINANCE"] as const;
export type Role = typeof roles[number];
export type Actor = { id: string; email: string; name: string; role: Role };
export type User = Actor & { active: boolean; passwordHash: string; emailVerified?: boolean };
export type Person = Pick<Actor, "id" | "name">;
export type Stats = { total: number; accepted: number; rejected: number; duplicates: number };
export type SourceStats = Record<Source, Stats>;
export type Uploads = Record<Source, { name: string; buffer: Uint8Array }>;
export type Receipt = { source: Source; name: string; bytes: number };
export type ReservationInput = { reservation_id: string; guest_id: string; guest_name: string; room_id: string; check_in: string; check_out: string; status: string };
export type HousekeepingInput = { update_id: string; room_id: string; status: string; updated_at: string };
export type ChargeInput = { charge_id: string; reservation_id: string; amount: number; posted_at: string; outlet: string };
export type Issue = { source: Source; rowNumber: number; kind: string; reason: string; raw: Record<string, string> };
export type Row<T> = { value: T; rowNumber: number; raw: Record<string, string> };
export type Parsed<T> = { rows: Row<T>[]; stats: Stats };
export type ParsedSources = { reservations: Parsed<ReservationInput>; housekeeping: Parsed<HousekeepingInput>; charges: Parsed<ChargeInput>; issues: Issue[] };
export type PreparedImport = { reservations: ReservationInput[]; housekeeping: HousekeepingInput[]; charges: ChargeInput[]; stats: SourceStats; issues: Issue[] };
export type SourceDecision = "accepted" | "changes_requested";
export type FinalDecision = "approved" | "rejected";
export type Classification = "internal" | "confidential";
export type SourceReview = { id: string; runId: string; source: Source; decision: SourceDecision; note: string; reviewerId: string; createdAt: Date; reviewer: Person };
export type SourcePolicy = { source: Source; ownerId: string; classification: Classification; description: string; updatedAt: Date; owner: Person & { role: Role; active: boolean } };
export type Snapshot = {
  id: string; fingerprint: string; createdAt: Date; status: "pending" | FinalDecision;
  importedById: string; importedBy: (Person & { role: Role }) | null;
  reviewedById: string | null; reviewedBy: Person | null; reviewedAt: Date | null; reviewNote: string | null;
  replacesId: string | null; stats: SourceStats; files: Receipt[]; sourceReviews: SourceReview[];
  issues: (Issue & { id: string; runId: string })[];
};
export type Room = { id: string; type: string };
export const rooms: Room[] = Array.from({ length: 10 }, (_, i) => ({ id: String(101 + i), type: i < 6 ? "Deluxe" : "Suite" }));
export type ReservationRecord = { sourceId: string; guestId: string; guestName: string; roomId: string; checkIn: string; checkOut: string; status: string };
export type HousekeepingRecord = { sourceId: string; roomId: string; status: string; updatedAt: string };
export type ChargeRecord = { sourceId: string; reservationSourceId: string; amountCentavos: number; postedAt: string; outlet: string };
export type HotelRecords = { rooms: Room[]; reservations: ReservationRecord[]; housekeeping: HousekeepingRecord[]; charges: ChargeRecord[] };
export type Session = { id: string; csrfToken: string; expiresAt: Date; user: User };
export type AuditEntry = { actorId: string | null; action: string; target: string; detail: string };
export type AuditEvent = AuditEntry & { id: string; createdAt: Date; actor: { name: string; role: Role } | null };

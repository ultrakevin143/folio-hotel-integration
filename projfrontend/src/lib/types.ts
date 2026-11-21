export type Source = "reservations" | "housekeeping" | "charges";
export type Role = "ADMIN" | "STEWARD" | "RECEPTION" | "HOUSEKEEPING" | "FINANCE";
export type User = { id: string; email: string; name: string; role: Role };
export const manageData = (user: User | null) => !!user && ["ADMIN", "STEWARD"].includes(user.role);
export type Policy = { source: Source; ownerId: string; classification: string; description: string; owner: { id: string; name: string; role: string } };
export type SourceReview = { id: string; source: Source; decision: string; note: string; reviewerId: string; reviewer: { id: string; name: string }; createdAt: string };
export const sources: Source[] = ["reservations", "housekeeping", "charges"];
export const sourceLabels: Record<Source, string> = { reservations: "Reservations", housekeeping: "Housekeeping", charges: "Restaurant charges" };
export type Stats = { total: number; accepted: number; rejected: number; duplicates: number };
export type ImportRun = { id: string; createdAt: string; status: string; importedById: string; replacesId: string | null; importedBy?: { id: string; name: string }; stats: Partial<Record<Source, Stats>>; files: { source: Source; name: string; bytes: number }[] };
export type Issue = { id: string; source: Source; rowNumber: number; kind: string; reason: string; raw: Record<string, string> };
export type ImportDetail = ImportRun & { issues: Issue[]; allowedSources: Source[]; ownedSource: Source | null; sourceReviews: SourceReview[]; policies: Policy[]; canPublish: boolean; allReviewed: boolean; reviewedBy: { name: string } | null; reviewedAt: string | null; reviewNote: string | null };
export type Reservation = { id: string; guestId: string; guestName: string; roomId: string; checkIn: string; checkOut: string; status: string; chargeCount: number; amountCentavos: number };
export type Charge = { id: string; reservationId: string; outlet: string; postedAt: string; amountCentavos: number };
export type Dashboard = ImportRun & {
  rooms: { id: string; type: string; status: string; updatedAt: string | null; stale: boolean | null }[];
  reservations: Reservation[]; charges: Charge[];
  summary: { reservations?: number; totalCentavos?: number; cleanRooms?: number; totalRooms?: number; chargeCount?: number };
};
export function totals(run: ImportRun): Stats {
  return Object.values(run.stats).reduce((sum, stats) => ({ total: sum.total + stats.total, accepted: sum.accepted + stats.accepted, rejected: sum.rejected + stats.rejected, duplicates: sum.duplicates + stats.duplicates }), { total: 0, accepted: 0, rejected: 0, duplicates: 0 });
}
export const money = (centavos: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(centavos / 100);
export const dateTime = (value: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(value));
export const shortDate = (value: string) => new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

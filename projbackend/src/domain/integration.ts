import { rooms } from "./models.js";
import type { Source, Row, Parsed, Issue, ParsedSources, PreparedImport } from "./models.js";
function reject<T>(source: Source, row: Row<T>, reason: string, parsed: Parsed<T>, issues: Issue[]) {
  parsed.stats.rejected++;
  issues.push({ source, rowNumber: row.rowNumber, kind: "rejected", reason, raw: row.raw });
}

function deduplicate<T>(source: Source, parsed: Parsed<T>, key: (v: T) => string, issues: Issue[]) {
  const groups = new Map<string, Row<T>[]>();
  for (const row of parsed.rows) {
    const id = key(row.value);
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  const kept: Row<T>[] = [];
  for (const [id, rows] of groups) {
    if (new Set(rows.map(r => JSON.stringify(r.value))).size > 1) {
      rows.forEach(row => reject(source, row, `Conflicting duplicate ID ${id}; all versions excluded. Correct the source export.`, parsed, issues));
      continue;
    }
    kept.push(rows[0]);
    rows.slice(1).forEach(row => {
      parsed.stats.duplicates++;
      issues.push({ source, rowNumber: row.rowNumber, kind: "duplicate", reason: `Identical duplicate ${id}; first record retained.`, raw: row.raw });
    });
  }
  parsed.rows = kept;
}

export function integrateRecords(parsed: ParsedSources): PreparedImport {
  const { reservations, housekeeping, charges, issues } = parsed;
  deduplicate("reservations", reservations, r => r.reservation_id, issues);
  deduplicate("housekeeping", housekeeping, r => r.update_id, issues);
  deduplicate("charges", charges, r => r.charge_id, issues);
  const roomIds = new Set(rooms.map(r => r.id));
  reservations.rows = reservations.rows.filter(row => {
    if (roomIds.has(row.value.room_id)) return true;
    reject("reservations", row, `Unknown room ${row.value.room_id}; supported rooms are 101–110.`, reservations, issues); return false;
  });
  const states = new Map<string, Set<string>>();
  for (const { value } of housekeeping.rows) {
    const key = `${value.room_id}@${value.updated_at}`;
    states.set(key, new Set([...(states.get(key) ?? []), value.status]));
  }
  housekeeping.rows = housekeeping.rows.filter(row => {
    const { value } = row;
    const reason = !roomIds.has(value.room_id) ? `Unknown room ${value.room_id}; supported rooms are 101–110.`
      : states.get(`${value.room_id}@${value.updated_at}`)!.size > 1 ? "Conflicting cleaning states at the same room and timestamp; correct the source export." : null;
    if (!reason) return true;
    reject("housekeeping", row, reason, housekeeping, issues); return false;
  });
  const reservationIds = new Set(reservations.rows.map(r => r.value.reservation_id));
  charges.rows = charges.rows.filter(row => {
    if (reservationIds.has(row.value.reservation_id)) return true;
    reject("charges", row, `Reservation ${row.value.reservation_id} is missing or rejected in this snapshot.`, charges, issues); return false;
  });
  reservations.stats.accepted = reservations.rows.length;
  housekeeping.stats.accepted = housekeeping.rows.length;
  charges.stats.accepted = charges.rows.length;
  const stats = { reservations: reservations.stats, housekeeping: housekeeping.stats, charges: charges.stats };
  return { reservations: reservations.rows.map(r => r.value), housekeeping: housekeeping.rows.map(r => r.value), charges: charges.rows.map(r => r.value), stats, issues };
}


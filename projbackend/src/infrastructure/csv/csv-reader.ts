import Papa from "papaparse";
import { z } from "zod";
import { RuleViolation } from "../../domain/errors.js";
import type { Row, Parsed, Stats, Issue, Uploads, ReservationInput, HousekeepingInput, ChargeInput } from "../../domain/models.js";
import type { CsvReader } from "../../application/ports.js";
import { headers, reservationSchema, housekeepingSchema, chargeSchema } from "./schemas.js";
import type { Source } from "../../domain/models.js";
function parseSource<T>(source: Source, buffer: Uint8Array, schema: z.ZodType<T>, issues: Issue[]): Parsed<T> {
  let content: string;
  try { content = new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { throw new RuleViolation(`${source}: save the file as UTF-8 CSV and try again.`); }
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true, skipEmptyLines: "greedy", transformHeader: h => h.replace(/^\uFEFF/, "").trim().toLowerCase(),
  });
  const missing = headers[source].filter(h => !parsed.meta.fields?.includes(h));
  if (missing.length) throw new RuleViolation(`${source}: missing columns ${missing.join(", ")}. Download the template and use its headers.`);
  if (parsed.meta.renamedHeaders && Object.keys(parsed.meta.renamedHeaders).length) throw new RuleViolation(`${source}: duplicate column headers are not allowed.`);
  const unexpected = (parsed.meta.fields ?? []).filter(h => !headers[source].includes(h));
  if (unexpected.length) throw new RuleViolation(`${source}: unexpected columns ${unexpected.join(", ")}. Use the provided template.`);
  if (parsed.errors.length) {
    const error = parsed.errors[0];
    throw new RuleViolation(`${source}: malformed CSV${error.row == null ? "" : ` at record ${error.row + 2}`}. ${error.message}`);
  }
  if (parsed.data.length > 10000) throw new RuleViolation(`${source}: maximum 10,000 records per file.`, "TOO_LARGE");
  const stats: Stats = { total: parsed.data.length, accepted: 0, rejected: 0, duplicates: 0 };
  const rows: Row<T>[] = [];
  parsed.data.forEach((raw, index) => {
    const result = schema.safeParse(raw);
    if (result.success) rows.push({ value: result.data, rowNumber: index + 2, raw });
    else {
      stats.rejected++;
      issues.push({ source, rowNumber: index + 2, kind: "rejected", raw, reason: result.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") });
    }
  });
  return { rows, stats };
}


export const csvReader: CsvReader = {
  parse(files: Uploads) {
    const issues: Issue[] = [];
    return {
      reservations: parseSource<ReservationInput>("reservations", files.reservations.buffer, reservationSchema, issues),
      housekeeping: parseSource<HousekeepingInput>("housekeeping", files.housekeeping.buffer, housekeepingSchema, issues),
      charges: parseSource<ChargeInput>("charges", files.charges.buffer, chargeSchema, issues), issues,
    };
  },
};

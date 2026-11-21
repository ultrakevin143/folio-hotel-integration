import { z } from "zod";

const id = z.string().trim().min(1, "Required identifier").max(80).transform(v => v.toUpperCase());
const date = z.iso.date({ error: "Use a valid YYYY-MM-DD date" });
const timestamp = z.iso.datetime({ offset: true, error: "Use an ISO timestamp with timezone, e.g. 2026-10-20T09:00:00+08:00" }).transform(v => new Date(v).toISOString());
const status = <T extends readonly [string, ...string[]]>(values: T) => z.string().trim().transform(v => v.toLowerCase().replace(/[ -]+/g, "_")).pipe(z.enum(values));

export const reservationSchema = z.object({
  reservation_id: id, guest_id: id, guest_name: z.string().trim().min(1).max(120), room_id: id,
  check_in: date, check_out: date,
  status: status(["confirmed", "checked_in", "checked_out", "cancelled"]),
}).refine(v => v.check_out > v.check_in, { path: ["check_out"], message: "Check-out must be after check-in" });

export const housekeepingSchema = z.object({
  update_id: id, room_id: id, status: status(["clean", "dirty", "out_of_service"]), updated_at: timestamp,
});

export const chargeSchema = z.object({
  charge_id: id, reservation_id: id,
  amount: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/, "Use a non-negative amount with at most 2 decimal places").transform(v => {
    const [whole, fraction = ""] = v.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  }),
  posted_at: timestamp, outlet: z.string().trim().min(1).max(100),
});

export { headers } from "../../domain/models.js";

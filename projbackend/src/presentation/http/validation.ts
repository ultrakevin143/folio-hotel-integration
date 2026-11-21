import { z } from "zod";
import { sourceNames } from "../../domain/models.js";
export const idSchema = z.string().regex(/^[a-z0-9]{20,40}$/);
const note = z.string().trim().min(10, "Explain the decision in at least 10 characters.").max(1500);
export const loginSchema = z.object({ email: z.email().max(160).transform(v => v.toLowerCase()), password: z.string().min(1).max(200) });
export const sourceSchema = z.enum(sourceNames);
export const reviewSchema = z.object({ source: sourceSchema, decision: z.enum(["accepted", "changes_requested"]), note });
export const decisionSchema = z.object({ decision: z.enum(["approved", "rejected"]), note });
export const ownershipSchema = z.object({ ownerId: idSchema, classification: z.enum(["internal", "confidential"]), reason: note });
export const pageSchema = z.coerce.number().int().min(1).max(100000);

export const createAccountSchema = z.object({ name: z.string().trim().min(1).max(100), email: z.email().max(160).transform(v => v.trim().toLowerCase()), role: z.enum(["ADMIN", "STEWARD", "RECEPTION", "HOUSEKEEPING", "FINANCE"]), password: z.string().min(12).max(200) });
export const emailSchema = z.object({ email: z.email().max(160).transform(v => v.trim().toLowerCase()) });
export const verificationSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) });

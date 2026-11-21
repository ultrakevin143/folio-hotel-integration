// Composition root: connects use cases to concrete adapters.
import type { Database } from "./infrastructure/persistence/db.js";
import { prismaRepositories, prismaUnitOfWork } from "./infrastructure/persistence/prisma-repositories.js";
import { csvReader } from "./infrastructure/csv/csv-reader.js";
import { passwords, tokens, fingerprints } from "./infrastructure/security/crypto.js";
import { createServices } from "./application/services.js";
import { brevoMailer } from "./infrastructure/security/verification-mailer.js";
import { createHttpApp } from "./presentation/http/routes.js";

export function createApplication(db: Database) {
  const setting = process.env.FOLIO_HOUSEKEEPING_MAX_AGE_HOURS?.trim();
  const hours = setting ? Number(setting) : undefined;
  if (hours !== undefined && (!Number.isFinite(hours) || hours <= 0)) throw new Error("FOLIO_HOUSEKEEPING_MAX_AGE_HOURS must be a positive number.");
  return createServices({ store: prismaRepositories(db), transactions: prismaUnitOfWork(db), csv: csvReader, passwords, tokens, fingerprints, clock: { now: () => new Date() } }, hours, brevoMailer());
}
export function secureCookiesForEnvironment(nodeEnv: string | undefined, setting: string | undefined) {
  const production = nodeEnv === "production";
  if (production && setting !== "true") throw new Error("Production requires secure cookies and HTTPS.");
  return production;
}
export function createApp(db: Database) {
  return createHttpApp(createApplication(db), { webOrigin: process.env.WEB_ORIGIN ?? "http://127.0.0.1:3100", secureCookies: secureCookiesForEnvironment(process.env.NODE_ENV, process.env.COOKIE_SECURE) });
}

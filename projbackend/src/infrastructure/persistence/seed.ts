import { createDb, type Database } from "./db.js";
import { rooms } from "../../domain/models.js";
import { hashPassword } from "../security/crypto.js";

export const demoAccounts = [
  { email: "admin@folio.local", name: "Alex · Administrator", role: "ADMIN" },
  { email: "steward@folio.local", name: "Sam · Data Steward", role: "STEWARD" },
  { email: "reception@folio.local", name: "Ria · Reception", role: "RECEPTION" },
  { email: "housekeeping@folio.local", name: "Kai · Housekeeping", role: "HOUSEKEEPING" },
  { email: "finance@folio.local", name: "Fran · Finance", role: "FINANCE" },
];
export async function seed(db: Database) {
  const cloud = process.env.FOLIO_CLOUD_SEED === "true";
  const passwords = demoAccounts.map(account => cloud ? process.env[`FOLIO_${account.role}_PASSWORD`] : process.env.DEMO_PASSWORD);
  if (passwords.some(password => !password || password.length < 12)) throw new Error(cloud ? "Set a separate FOLIO_<ROLE>_PASSWORD of at least 12 characters for each cloud demo account." : "Set DEMO_PASSWORD to at least 12 characters in private projbackend/.env before seeding. Existing account passwords are preserved.");
  if (cloud && new Set(passwords).size !== passwords.length) throw new Error("Each online demo account must have a different password.");
  for (const [index, account] of demoAccounts.entries()) {
    const passwordHash = await hashPassword(passwords[index]!);
    await db.user.upsert({ where: { email: account.email }, create: { ...account, passwordHash, emailVerified: true }, update: {} });
  }
  for (const room of rooms) await db.room.upsert({ where: { id: room.id }, create: room, update: {} });
  const configs = [
    { source: "reservations", role: "RECEPTION", classification: "confidential", description: "Guest identity, room assignment, and stay dates. Reception owns source corrections." },
    { source: "housekeeping", role: "HOUSEKEEPING", classification: "internal", description: "Room cleaning condition and update timestamps. Housekeeping owns source corrections." },
    { source: "charges", role: "FINANCE", classification: "confidential", description: "Restaurant amounts and reservation references. Finance owns source corrections." },
  ];
  for (const config of configs) {
    const owner = await db.user.findFirstOrThrow({ where: { role: config.role } });
    const { role: _role, ...policy } = config;
    await db.sourcePolicy.upsert({ where: { source: config.source }, create: { ...policy, ownerId: owner.id }, update: {} });
  }
}
if (process.argv[1]?.endsWith("seed.ts") || process.argv[1]?.endsWith("seed.js")) {
  const db = createDb();
  try { await seed(db); console.log("Hotel rooms, five demo users, and source ownership are ready. Existing passwords and policies were preserved."); }
  finally { await db.$disconnect(); }
}

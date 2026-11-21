import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Uploads } from "../../domain/models.js";
import type { PasswordHasher, TokenService, Fingerprinter } from "../../application/ports.js";
import { sourceNames } from "../../domain/models.js";
const scrypt = promisify(scryptCallback);
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, digest] = stored.split(":");
  if (!salt || !digest) return false;
  const derived = await scrypt(password, salt, 64) as Buffer;
  const expected = Buffer.from(digest, "hex");
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

export const passwords: PasswordHasher = { hash: hashPassword, verify: verifyPassword };
export const tokens: TokenService = { create: () => randomBytes(32).toString("hex"), hash: tokenHash };
// Change this whenever parsing, validation, or integration rules change.
export const IMPORT_RULESET_VERSION = "folio-import-rules-v2";
export function hashImportFiles(files: Uploads, rulesetVersion = IMPORT_RULESET_VERSION) {
  const hash = createHash("sha256");
  hash.update(`${rulesetVersion}:`);
  for (const source of sourceNames) hash.update(`${source}:${files[source].buffer.length}:`).update(files[source].buffer);
  return hash.digest("hex");
}
export const fingerprints: Fingerprinter = { hash: hashImportFiles };

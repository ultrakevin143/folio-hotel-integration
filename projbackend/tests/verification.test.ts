import { describe, expect, it, vi } from "vitest";
import { AccountService } from "../src/application/account-service.js";
import { brevoMailer } from "../src/infrastructure/security/verification-mailer.js";
import { AuthService } from "../src/application/auth-service.js";
import type { Dependencies, Repositories } from "../src/application/ports.js";
import type { Actor } from "../src/domain/models.js";
const admin: Actor = { id: "a", name: "Admin", email: "admin@example.com", role: "ADMIN" };
function setup() {
  const user = { id: "u", name: "Reception", email: "r@example.com", role: "RECEPTION" as const, active: true, emailVerified: false, passwordHash: "hash" };
  let hash: string | null = null; let expires: Date | null = null;
  const store = {
    findUserByEmail: async (email: string) => hash && email === user.email ? user : null,
    createUnverifiedUser: async (data: { verificationTokenHash: string; verificationExpiresAt: Date }) => { hash = data.verificationTokenHash; expires = data.verificationExpiresAt; return user; },
    replaceVerificationToken: async (_id: string, h: string, e: Date) => { hash = h; expires = e; },
    consumeVerificationToken: async (h: string, now: Date) => { if (!hash || hash !== h || !expires || expires <= now) return false; hash = null; user.emailVerified = true; return true; },
    appendAudit: async () => {},
  } as unknown as Repositories;
  let now = new Date("2026-11-21T00:00:00Z"); let serial = 0;
  const deps = { store, transactions: { run: async (f: (s: Repositories) => unknown) => f(store) }, passwords: { hash: async () => "hash", verify: async () => true }, tokens: { create: () => `token${++serial}`, hash: (t: string) => `hash:${t}` }, clock: { now: () => now } } as unknown as Dependencies;
  const send = vi.fn(async () => {});
  return { deps, send, user, advance: () => { now = new Date(now.getTime() + 25 * 3600000); } };
}
describe("email verification", () => {
  it("blocks login until verification and rejects a reused token", async () => {
    const t = setup(); const service = new AccountService(t.deps, { send: t.send });
    await service.create(admin, { name: "Reception", email: "r@example.com", role: "RECEPTION", password: "long-password" });
    await expect(new AuthService(t.deps).login("r@example.com", "long-password")).rejects.toThrow("Verify your email");
    await expect(service.verify("token1")).resolves.toEqual({ verified: true });
    await expect(service.verify("token1")).rejects.toThrow("invalid, expired, or already used");
  });
  it("rejects expired and superseded links and disallows non-admin account creation", async () => {
    const t = setup(); const service = new AccountService(t.deps, { send: t.send });
    await expect(service.create({ ...admin, role: "FINANCE" }, { name: "A", email: "r@example.com", role: "RECEPTION", password: "long-password" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await service.create(admin, { name: "A", email: "r@example.com", role: "RECEPTION", password: "long-password" });
    await service.resend(admin, "r@example.com");
    await expect(service.verify("token1")).rejects.toThrow("invalid, expired, or already used");
    t.advance(); await expect(service.verify("token2")).rejects.toThrow("invalid, expired, or already used");
  });
  it("reports mail delivery failure while leaving the account available for resend", async () => {
    const t = setup(); const service = new AccountService(t.deps, { send: async () => { throw new Error("offline"); } });
    expect((await service.create(admin, { name: "A", email: "r@example.com", role: "RECEPTION", password: "long-password" })).sent).toBe(false);
    expect(await t.deps.store.findUserByEmail("r@example.com")).not.toBeNull();
  });
});


describe("Brevo HTTPS delivery", () => {
  it("uses the configured sender and secure API without revealing the key in the body", async () => {
    const saved = { ...process.env };
    process.env.BREVO_API_KEY = "test-api-key"; process.env.BREVO_SENDER_EMAIL = "sender@example.test"; process.env.WEB_ORIGIN = "https://folio.example.test";
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 201 }));
    try {
      await brevoMailer().send("recipient@example.test", "test-token");
      expect(fetcher).toHaveBeenCalledOnce();
      const [url, options] = fetcher.mock.calls[0];
      expect(url).toBe("https://api.brevo.com/v3/smtp/email");
      expect(String(options?.body)).toContain("https://folio.example.test/verify-email#test-token");
      expect(String(options?.body)).not.toContain("test-api-key");
    } finally { fetcher.mockRestore(); process.env = saved; }
  });
});

import type { Dependencies } from "./ports.js";
import type { Actor, Role } from "../domain/models.js";
import { requireRole } from "../domain/policies.js";
import { RuleViolation } from "../domain/errors.js";

export interface VerificationMailer { send(email: string, token: string): Promise<void> }
export class AccountService {
  constructor(private readonly deps: Dependencies, private readonly mailer: VerificationMailer) {}
  async create(actor: Actor, data: { email: string; name: string; role: Role; password: string }) {
    requireRole(actor, "ADMIN");
    const { store, passwords, tokens, clock } = this.deps;
    if (await store.findUserByEmail(data.email)) throw new RuleViolation("This email already has an account.", "CONFLICT");
    const token = tokens.create();
    const passwordHash = await passwords.hash(data.password);
    const user = await store.createUnverifiedUser({ email: data.email, name: data.name, role: data.role, passwordHash, verificationTokenHash: tokens.hash(token), verificationExpiresAt: new Date(clock.now().getTime() + 24 * 3600000) });
    await store.appendAudit({ actorId: actor.id, action: "ACCOUNT_CREATED", target: user.id, detail: `Unverified ${user.role} account created.` });
    try { await this.mailer.send(user.email, token); } catch { return { sent: false, message: "Account created, but email could not be sent. Check SMTP settings and resend." }; }
    return { sent: true, message: "Account created. A verification email was sent." };
  }
  async resend(actor: Actor, email: string) {
    requireRole(actor, "ADMIN");
    const user = await this.deps.store.findUserByEmail(email);
    if (!user || !user.active || user.emailVerified) throw new RuleViolation("No active unverified account has that email.", "NOT_FOUND");
    const token = this.deps.tokens.create();
    await this.deps.store.replaceVerificationToken(user.id, this.deps.tokens.hash(token), new Date(this.deps.clock.now().getTime() + 24 * 3600000));
    await this.deps.store.appendAudit({ actorId: actor.id, action: "VERIFICATION_RESENT", target: user.id, detail: "Verification link replaced." });
    try { await this.mailer.send(user.email, token); } catch { throw new RuleViolation("Email could not be sent. Check SMTP settings and retry."); }
    return { sent: true, message: "A new verification email was sent." };
  }
  async verify(token: string) {
    const success = await this.deps.transactions.run(async tx => {
      const ok = await tx.consumeVerificationToken(this.deps.tokens.hash(token), this.deps.clock.now());
      if (ok) await tx.appendAudit({ actorId: null, action: "EMAIL_VERIFIED", target: "account", detail: "An email verification link was used." });
      return ok;
    });
    if (!success) throw new RuleViolation("This verification link is invalid, expired, or already used.");
    return { verified: true };
  }
}

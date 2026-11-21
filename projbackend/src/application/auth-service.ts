import type { Dependencies } from "./ports.js";
import type { Actor, Role } from "../domain/models.js";
import { safeUser, hasKnownRole } from "../domain/policies.js";
import { RuleViolation } from "../domain/errors.js";

export class AuthService {
  constructor(private readonly deps: Dependencies) {}
  async login(email: string, password: string, previousToken = "") {
    const { store, transactions, passwords, tokens, clock } = this.deps;
    const user = await store.findUserByEmail(email);
    const fallbackHash = "00000000000000000000000000000000:" + "00".repeat(64);
    const valid = await passwords.verify(password, user?.passwordHash ?? fallbackHash);
    if (!user || !user.active || !hasKnownRole(user.role) || !valid) {
      await store.appendAudit({ actorId: null, action: "LOGIN_FAILED", target: "authentication", detail: "Invalid credentials supplied." });
      throw new RuleViolation("Email or password is incorrect.", "UNAUTHENTICATED");
    }
    if (user.emailVerified === false) throw new RuleViolation("Verify your email before signing in. Ask your administrator to resend the verification link if needed.", "FORBIDDEN");
    const token = tokens.create(); const csrfToken = tokens.create();
    const expiresAt = new Date(clock.now().getTime() + 8 * 60 * 60 * 1000);
    await transactions.run(async tx => {
      if (previousToken) await tx.deleteSessionByHash(tokens.hash(previousToken));
      await tx.createSession({ tokenHash: tokens.hash(token), csrfToken, userId: user.id, expiresAt });
      await tx.appendAudit({ actorId: user.id, action: "LOGIN", target: "session", detail: "Signed in to the local workspace." });
    });
    return { user: safeUser(user), csrfToken, token, expiresAt };
  }
  async authenticate(token: string) {
    const session = token ? await this.deps.store.findSession(this.deps.tokens.hash(token)) : null;
    if (!session || session.expiresAt <= this.deps.clock.now() || !session.user.active || session.user.emailVerified === false || !hasKnownRole(session.user.role)) throw new RuleViolation("Your session has expired. Please sign in.", "UNAUTHENTICATED");
    return { actor: safeUser(session.user), sessionId: session.id, csrfToken: session.csrfToken };
  }
  async verifyCsrf(actor: Actor, expected: string, supplied: string | undefined, path: string) {
    if (supplied === expected) return;
    await this.denied(actor, path, "Missing or invalid request verification token.");
    throw new RuleViolation("Request verification failed. Refresh the page and retry.", "FORBIDDEN");
  }
  async authorize(actor: Actor, allowed: readonly Role[], path: string) {
    if (allowed.includes(actor.role)) return;
    await this.denied(actor, path, `Role ${actor.role} does not have this permission.`);
    throw new RuleViolation("Your department does not have permission for this action.", "FORBIDDEN");
  }
  async denied(actor: Actor, target: string, detail: string) { await this.deps.store.appendAudit({ actorId: actor.id, action: "ACCESS_DENIED", target, detail }); }
  async logout(actor: Actor, sessionId: string) {
    await this.deps.transactions.run(async tx => {
      await tx.deleteSession(sessionId);
      await tx.appendAudit({ actorId: actor.id, action: "LOGOUT", target: "session", detail: "Signed out." });
    });
    return { ok: true };
  }
}

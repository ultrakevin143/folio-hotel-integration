import type { RequestHandler } from "express";
import type { Services } from "../../application/services.js";
import { sourceNames, type Uploads } from "../../domain/models.js";
import { RuleViolation } from "../../domain/errors.js";
import { cookieName, cookieOptions, sessionToken } from "./middleware.js";
import { idSchema, sourceSchema, loginSchema, reviewSchema, decisionSchema, ownershipSchema, pageSchema, createAccountSchema, emailSchema, verificationSchema } from "./validation.js";

export function createControllers(services: Services, secureCookies: boolean) {
  const controllers = {
    health: async (_req, res) => { await services.health(); res.json({ status: "ok", database: "mysql" }); },
    login: async (req, res) => {
      const body = loginSchema.parse(req.body);
      const result = await services.auth.login(body.email, body.password, sessionToken(req));
      res.cookie(cookieName, result.token, { ...cookieOptions(secureCookies), expires: result.expiresAt }).json({ user: result.user, csrfToken: result.csrfToken });
    },
    verifyEmail: async (req, res) => { res.json(await services.accounts.verify(verificationSchema.parse(req.body).token)); },
    createAccount: async (req, res) => { res.status(201).json(await services.accounts.create(req.actor, createAccountSchema.parse(req.body))); },
    resendVerification: async (req, res) => { res.json(await services.accounts.resend(req.actor, emailSchema.parse(req.body).email)); },
    me: (req, res) => { res.json({ user: req.actor, csrfToken: req.csrfToken }); },
    logout: async (req, res) => { const result = await services.auth.logout(req.actor, req.sessionId); res.clearCookie(cookieName, cookieOptions(secureCookies)).json(result); },
    template: (req, res) => {
      const source = sourceNames.find(s => s === req.params.source);
      if (!source) throw new RuleViolation("Unknown CSV template.", "NOT_FOUND");
      res.attachment(`${source}.csv`).type("text/csv").send(services.imports.template(source, req.actor));
    },
    import: async (req, res) => {
      const received = req.files as Record<string, Express.Multer.File[]> | undefined;
      const files = {} as Uploads;
      for (const source of sourceNames) {
        const file = received?.[source]?.[0];
        if (!file) throw new RuleViolation(`Upload all three CSV files. Missing ${source}.`);
        files[source] = { name: file.originalname.replaceAll("\\", "/").split("/").pop()!, buffer: file.buffer };
      }
      const replacesId = req.body?.replacesId ? idSchema.parse(req.body.replacesId) : undefined;
      const result = await services.imports.execute(files, req.actor, replacesId);
      res.status(result.reused ? 200 : 201).json(result);
    },
    history: async (req, res) => { res.json(await services.reports.history(req.actor, req.query.published === "1")); },
    dashboard: async (req, res) => { res.json(await services.reports.dashboard(idSchema.parse(req.params.id), req.actor)); },
    results: async (req, res) => { res.json(await services.governance.qualityReview(idSchema.parse(req.params.id), req.actor)); },
    preview: async (req, res) => { res.json(await services.governance.preview(idSchema.parse(req.params.id), sourceSchema.parse(req.params.source), req.actor)); },
    review: async (req, res) => {
      const body = reviewSchema.parse(req.body);
      res.status(201).json(await services.governance.reviewSource(idSchema.parse(req.params.id), body.source, req.actor, body.decision, body.note));
    },
    decision: async (req, res) => {
      const body = decisionSchema.parse(req.body);
      res.json(await services.governance.decideSnapshot(idSchema.parse(req.params.id), req.actor, body.decision, body.note));
    },
    governance: async (req, res) => { res.json(await services.governance.settings(req.actor)); },
    ownership: async (req, res) => {
      const body = ownershipSchema.parse(req.body);
      res.json(await services.governance.assignOwner(sourceSchema.parse(req.params.source), req.actor, body.ownerId, body.classification, body.reason));
    },
    audit: async (req, res) => { res.json(await services.reports.audit(req.actor, pageSchema.parse(req.query.page ?? 1))); },
  } satisfies Record<string, RequestHandler>;
  return controllers;
}

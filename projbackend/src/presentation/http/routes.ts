import express from "express";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import type { Services } from "../../application/services.js";
import { sourceNames } from "../../domain/models.js";
import { RuleViolation } from "../../domain/errors.js";
import { createControllers } from "./controllers.js";
import { authentication, requireRoles, requestOrigin, errorHandler } from "./middleware.js";

export function createHttpApp(services: Services, config: { webOrigin: string; secureCookies: boolean }) {
  const app = express(); app.disable("x-powered-by");
  app.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff"); next(); });
  app.use(express.json({ limit: "16kb" })); app.use(requestOrigin(config.webOrigin));
  const c = createControllers(services, config.secureCookies);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 3, fields: 1, fieldSize: 100 } });
  const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Too many login attempts. Wait 15 minutes and retry." } });
  app.get("/api/health", c.health);
  app.post("/api/auth/login", loginLimit, c.login);
  app.post("/api/auth/verify-email", loginLimit, c.verifyEmail);
  app.use("/api", authentication(services));
  app.post("/api/accounts", requireRoles(services, ["ADMIN"]), c.createAccount);
  app.post("/api/accounts/resend-verification", requireRoles(services, ["ADMIN"]), c.resendVerification);
  app.get("/api/auth/me", c.me);
  app.post("/api/auth/logout", c.logout);
  app.get("/api/templates/:source", c.template);
  app.post("/api/imports", requireRoles(services, ["ADMIN", "STEWARD"]), upload.fields(sourceNames.map(name => ({ name, maxCount: 1 }))), c.import);
  app.get("/api/imports", c.history);
  app.get("/api/imports/:id/dashboard", c.dashboard);
  app.get("/api/imports/:id", c.results);
  app.get("/api/imports/:id/records/:source", c.preview);
  app.post("/api/imports/:id/source-reviews", c.review);
  app.post("/api/imports/:id/decision", requireRoles(services, ["STEWARD"]), c.decision);
  app.get("/api/governance", c.governance);
  app.patch("/api/governance/:source", requireRoles(services, ["ADMIN"]), c.ownership);
  app.get("/api/audit", requireRoles(services, ["ADMIN", "STEWARD"]), c.audit);
  app.use((_req, _res, next) => next(new RuleViolation("API endpoint not found.", "NOT_FOUND")));
  app.use(errorHandler);
  return app;
}

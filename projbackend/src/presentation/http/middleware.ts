import type { Request, Response, NextFunction, RequestHandler, ErrorRequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import type { Actor, Role } from "../../domain/models.js";
import type { Services } from "../../application/services.js";
import { RuleViolation, type ErrorCode } from "../../domain/errors.js";

declare global { namespace Express { interface Request { actor: Actor; sessionId: string; csrfToken: string } } }
export const cookieName = "folio_session";
export const cookieOptions = (secure: boolean) => ({ httpOnly: true, sameSite: "strict" as const, secure, path: "/" });
export function sessionToken(req: Request) {
  return (req.headers.cookie ?? "").split(";").map(v => v.trim()).find(v => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? "";
}
export function authentication(services: Services): RequestHandler {
  return async (req, _res, next) => {
    try {
      Object.assign(req, await services.auth.authenticate(sessionToken(req)));
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) await services.auth.verifyCsrf(req.actor, req.csrfToken, req.get("X-CSRF-Token"), req.path);
      next();
    } catch (error) { next(error); }
  };
}
export function requireRoles(services: Services, allowed: readonly Role[]): RequestHandler {
  return async (req, _res, next) => {
    try { await services.auth.authorize(req.actor, allowed, req.path); next(); }
    catch (error) { next(error); }
  };
}
export function requestOrigin(webOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.get("Origin");
      if ((origin && !new Set([webOrigin, "http://localhost:3100"]).has(origin)) || req.get("Sec-Fetch-Site") === "cross-site") {
        next(new RuleViolation("Cross-site requests are not allowed.", "FORBIDDEN")); return;
      }
    }
    next();
  };
}
const statuses: Record<ErrorCode, number> = { INVALID_INPUT: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, TOO_LARGE: 413 };
export const errorHandler: ErrorRequestHandler = (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof RuleViolation) { res.status(statuses[error.code]).json({ error: error.message }); return; }
  if (error instanceof multer.MulterError) { res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: error.code === "LIMIT_FILE_SIZE" ? "Each CSV must be 2 MB or smaller." : "Upload exactly one CSV for each of the three named sources." }); return; }
  if (error instanceof z.ZodError) { res.status(400).json({ error: error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ") }); return; }
  if (error && typeof error === "object" && "type" in error) {
    if (error.type === "entity.too.large") { res.status(413).json({ error: "JSON request must be 16 KB or smaller." }); return; }
    if (error.type === "charset.unsupported" || error.type === "encoding.unsupported") { res.status(415).json({ error: "Use supported UTF-8 JSON encoding." }); return; }
  }
  if (error instanceof SyntaxError) { res.status(400).json({ error: "Invalid JSON request." }); return; }
  console.error("Request failed:", error);
  res.status(500).json({ error: "The operation could not be completed. No partial write was committed. Check the API terminal and retry." });
};

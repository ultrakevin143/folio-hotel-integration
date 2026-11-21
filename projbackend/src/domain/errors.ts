export type ErrorCode = "INVALID_INPUT" | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "TOO_LARGE";
export class RuleViolation extends Error {
  constructor(message: string, public readonly code: ErrorCode = "INVALID_INPUT") { super(message); this.name = "RuleViolation"; }
}

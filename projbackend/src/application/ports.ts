import type { Actor, User, Uploads, ParsedSources, PreparedImport, Snapshot, Source, SourcePolicy, SourceReview, SourceDecision, FinalDecision, Classification, HotelRecords, Session, AuditEntry, AuditEvent, Receipt } from "../domain/models.js";

export interface AccountRepository {
  findUserByEmail(email: string): Promise<User | null>;
  createUnverifiedUser(data: { email: string; name: string; role: Actor["role"]; passwordHash: string; verificationTokenHash: string; verificationExpiresAt: Date }): Promise<User>;
  replaceVerificationToken(id: string, hash: string, expiresAt: Date): Promise<void>;
  consumeVerificationToken(hash: string, now: Date): Promise<boolean>;
  findUser(id: string): Promise<User | null>;
  listActiveUsers(): Promise<Pick<Actor, "id" | "name" | "role">[]>;
  findSession(hash: string): Promise<Session | null>;
  createSession(data: { tokenHash: string; csrfToken: string; userId: string; expiresAt: Date }): Promise<void>;
  deleteSession(id: string): Promise<void>;
  deleteSessionByHash(hash: string): Promise<void>;
}
export interface SnapshotRepository {
  findSnapshot(id: string): Promise<Snapshot | null>;
  findByFingerprint(fingerprint: string): Promise<Snapshot | null>;
  listSnapshots(publishedOnly: boolean): Promise<Snapshot[]>;
  saveSnapshot(data: { fingerprint: string; importedById: string; replacesId?: string; files: Receipt[]; prepared: PreparedImport }): Promise<string>;
  getHotelRecords(id: string): Promise<HotelRecords>;
}
export interface GovernanceRepository {
  listPolicies(): Promise<SourcePolicy[]>;
  lockSnapshot(id: string): Promise<void>;
  lockPendingSnapshots(): Promise<void>;
  saveSourceReview(data: { runId: string; source: Source; reviewerId: string; decision: SourceDecision; note: string; createdAt: Date }): Promise<SourceReview>;
  saveDecision(data: { runId: string; reviewerId: string; decision: FinalDecision; note: string; reviewedAt: Date }): Promise<void>;
  updatePolicy(source: Source, ownerId: string, classification: Classification): Promise<void>;
}
export interface AuditRepository {
  appendAudit(entry: AuditEntry): Promise<void>;
  readAudit(page: number): Promise<{ events: AuditEvent[]; total: number; page: number; pageSize: number }>;
}
export interface Repositories extends AccountRepository, SnapshotRepository, GovernanceRepository, AuditRepository {
  health(): Promise<void>;
}
export interface UnitOfWork {
  run<T>(work: (repositories: Repositories) => Promise<T>): Promise<T>;
}
export interface PasswordHasher { hash(password: string): Promise<string>; verify(password: string, stored: string): Promise<boolean> }
export interface TokenService { create(): string; hash(token: string): string }
export interface Clock { now(): Date }
export interface CsvReader { parse(files: Uploads): ParsedSources }
export interface Fingerprinter { hash(files: Uploads): string }
export type Dependencies = { store: Repositories; transactions: UnitOfWork; passwords: PasswordHasher; tokens: TokenService; clock: Clock; csv: CsvReader; fingerprints: Fingerprinter };

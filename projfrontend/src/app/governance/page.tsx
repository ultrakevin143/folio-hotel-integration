"use client";
import { ScrollTable } from "@/components/scroll-table";
import { useState } from "react";
import { PageHeading, Loading, ErrorState } from "@/components/workspace";
import { useAuth } from "@/components/auth";
import { api, useApi } from "@/lib/api";
import { sourceLabels } from "@/lib/types";
import type { Policy } from "@/lib/types";
type Person = { id: string; name: string; role: string };
type Governance = { policies: Policy[]; users: Person[] };
function OwnershipForm({ policy, users, refresh }: { policy: Policy; users: Person[]; refresh: () => void }) {
  const [ownerId, setOwner] = useState(policy.ownerId); const [classification, setClassification] = useState(policy.classification); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const department = { reservations: "RECEPTION", housekeeping: "HOUSEKEEPING", charges: "FINANCE" }[policy.source];
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api(`/api/governance/${policy.source}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ownerId, classification, reason }) }); refresh(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not save ownership."); } finally { setBusy(false); }
  }
  return <details className="ownership-editor"><summary>Manage responsibility</summary><form className="form-stack" onSubmit={save}><label>Assigned owner<select value={ownerId} onChange={e => setOwner(e.target.value)}>{users.filter(u => u.role === department).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label><label>Classification<select value={classification} onChange={e => setClassification(e.target.value)}><option value="internal">Internal</option><option value="confidential">Confidential</option></select></label><label>Reason for this update<textarea required minLength={10} maxLength={1500} value={reason} onChange={e => setReason(e.target.value)} rows={2} /></label><p>Department permissions still apply to both classifications. Previous decisions remain in the audit log; a new owner must review pending snapshots.</p><button className="button secondary" disabled={busy || reason.trim().length < 10}>{busy ? "Saving…" : "Save responsibility"}</button>{error && <p className="field-error" role="alert">{error}</p>}</form></details>;
}
function AccountManagement() {
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [role, setRole] = useState("RECEPTION"); const [password, setPassword] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try { const result = await api<{ message: string }>("/api/accounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, role, password }) }); setMessage(result.message); setPassword(""); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Account creation failed."); } finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true); setMessage("");
    try { const result = await api<{ message: string }>("/api/accounts/resend-verification", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }); setMessage(result.message); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to resend."); } finally { setBusy(false); }
  }
  return <section className="report-section"><div className="section-heading"><div><h2>Accounts and email verification</h2><p>Create an account with a real email address. The recipient must verify it before signing in.</p></div></div><form className="form-stack" style={{ maxWidth: 520 }} onSubmit={submit}><label>Full name<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label><label>Email address<input required type="email" value={email} onChange={e => setEmail(e.target.value)} /></label><label>Role<select value={role} onChange={e => setRole(e.target.value)}><option value="RECEPTION">Reception</option><option value="HOUSEKEEPING">Housekeeping</option><option value="FINANCE">Finance</option><option value="STEWARD">Data steward</option><option value="ADMIN">Administrator</option></select></label><label>Initial password<input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label><p>Share the password privately. Password changes are not yet available in Folio. Verification links expire after 24 hours.</p><button className="button primary" disabled={busy}>{busy ? "Working…" : "Create account and send email"}</button><button className="button secondary" type="button" disabled={busy || !email} onClick={resend}>Resend verification email</button>{message && <p role="status">{message}</p>}</form></section>;
}
const permissions = [
  ["Administrator", "All sources", "Import; assign owners; view audit", "Cannot publish"],
  ["Data steward", "All sources", "Import; approve or reject; view audit", "Cannot decide own import"],
  ["Reception", "Guest stays and room status", "Review assigned reservation data", "No restaurant amounts"],
  ["Housekeeping", "Cleaning records and room status", "Review assigned cleaning data", "No guest or financial records"],
  ["Finance", "Charges and reservation references", "Review assigned restaurant data", "No guest names or room numbers"],
];
export default function GovernancePage() {
  const { user } = useAuth(); const report = useApi<Governance>("/api/governance");
  return <><PageHeading title="Data governance" description="Who owns each source, who may access it, and who authorizes publication." />{report.error ? <ErrorState message={report.error} retry={report.refresh} /> : !report.data ? <Loading /> : <><section><div className="section-heading"><h2>Source ownership register</h2><span>Accountability by department</span></div><div className="ownership-register">{report.data.policies.map(policy => <article key={policy.source} className="ownership-row"><div><h3>{sourceLabels[policy.source]}</h3><p>{policy.description}</p></div><div><strong>{policy.owner.name}</strong><span className="owner-classification">{policy.classification}</span>{user?.role === "ADMIN" && <OwnershipForm policy={policy} users={report.data!.users} refresh={report.refresh} />}</div></article>)}</div></section><section className="report-section"><div className="section-heading"><h2>Departmental permissions</h2><span>Your role: {user?.role.toLowerCase()}</span></div><ScrollTable label="Departmental permissions" className="permission-table"><table><thead><tr><th>Role</th><th>Report access</th><th>Actions</th><th>Boundary</th></tr></thead><tbody>{permissions.map(([role, access, actions, boundary]) => <tr key={role}><td><strong>{role}</strong></td><td>{access}</td><td>{actions}</td><td>{boundary}</td></tr>)}</tbody></table></ScrollTable></section>{user?.role === "ADMIN" && <AccountManagement />}<section className="report-section governance-principles"><h2>From source to published record</h2><ol><li><strong>Import & validate</strong><span>Three exports become an isolated snapshot. Invalid rows are excluded with specific reasons.</span></li><li><strong>Review quality</strong><span>Each assigned owner inspects accepted and excluded records, then records a decision and note.</span></li><li><strong>Approve publication</strong><span>A separate steward publishes accepted snapshots. Corrections create a new snapshot; history remains available.</span></li></ol><p className="section-footnote">Login, imports, source previews, reviews, decisions, report views, ownership updates, and denied protected actions are recorded. Audit events have no edit or delete endpoint. Database administrators can still modify the database directly.</p></section></>}</>;
}

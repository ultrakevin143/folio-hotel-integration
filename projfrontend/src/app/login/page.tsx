"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { SquaresFour, ArrowRight, CircleNotch, ShieldCheck } from "@phosphor-icons/react";
import { useAuth } from "@/components/auth";
import { ThemeToggle } from "@/components/theme";
import { api } from "@/lib/api";
export default function LoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const auth = useAuth(); const router = useRouter();
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }), skipRedirect: true }); await auth.refresh(); router.replace("/"); }
    catch (error) { setError(error instanceof Error ? error.message : "Sign in failed."); } finally { setBusy(false); }
  }
  return <main className="login-page"><div className="login-panel"><div className="login-theme"><ThemeToggle /></div><div className="brand"><SquaresFour size={27} weight="fill" /><span>folio.</span></div><h1>Your hotel data,<br />with accountability.</h1><p>Sign in to access the records and reviews assigned to your role.</p><form onSubmit={submit} className="form-stack"><label>Email address<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="admin@folio.local" /></label><label>Password<input type="password" autoComplete="current-password" required maxLength={200} value={password} onChange={e => setPassword(e.target.value)} /></label>{error && <p className="field-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy ? <CircleNotch className="spin" size={18} /> : <ArrowRight size={18} />}{busy ? "Signing in…" : "Sign in"}</button></form><div className="login-note"><ShieldCheck size={22} /><span>Permissions are checked by the server.<br />Only approved snapshots reach the dashboard.</span></div><details className="demo-accounts"><summary>Classroom demo accounts</summary><p>Use the password configured privately during setup. Ask your project administrator for access.</p>{["admin", "steward", "reception", "housekeeping", "finance"].map(name => <button type="button" key={name} onClick={() => setEmail(`${name}@folio.local`)}>{name}@folio.local</button>)}<p>Administrator imports; department owners review; a separate steward publishes.</p></details></div></main>;
}

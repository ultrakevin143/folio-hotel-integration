"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
export default function VerifyEmailPage() {
  const [message, setMessage] = useState("Confirm that you want to verify this email address.");
  const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  async function verify() {
    const token = decodeURIComponent(window.location.hash.slice(1));
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) { setMessage("This link is missing its verification token. Ask your administrator for a new link."); return; }
    setBusy(true);
    try { await api("/api/auth/verify-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), skipRedirect: true }); setDone(true); setMessage("Your email is verified. You can now sign in."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Verification failed."); }
    finally { setBusy(false); }
  }
  return <main className="login-page"><section className="login-panel"><div className="brand">folio.</div><h1>Verify your email</h1><p role="status">{message}</p>{!done && <button className="button primary" disabled={busy} onClick={verify}>{busy ? "Verifying…" : "Verify email"}</button>}<p style={{marginTop: 24}}><Link href="/login">Return to sign in</Link></p></section></main>;
}

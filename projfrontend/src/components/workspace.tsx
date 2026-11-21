"use client";
import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SquaresFour, ChartBar, UploadSimple, CheckSquare, ClockCounterClockwise, CaretRight, ArrowUpRight, Desktop, CircleNotch, WarningCircle, ArrowClockwise, Database } from "@phosphor-icons/react";
import { useApi } from "@/lib/api";
import type { ImportRun } from "@/lib/types";
import { dateTime } from "@/lib/types";
import { ShieldCheck, ListChecks, SignOut } from "@phosphor-icons/react";
import { useAuth } from "./auth";
import { manageData } from "@/lib/types";
import { ThemeToggle } from "./theme";

type Workspace = { imports: ImportRun[]; loading: boolean; error: string | null; refresh: () => void; selectedId: string | null };
const Context = createContext<Workspace>({ imports: [], loading: true, error: null, refresh: () => {}, selectedId: null });
export function useWorkspace() { return useContext(Context); }

const links = [
  { href: "/", label: "Hotel Dashboard", icon: ChartBar },
  { href: "/import", label: "Import Data", icon: UploadSimple },
  { href: "/results", label: "Import Results", icon: CheckSquare },
  { href: "/history", label: "Import History", icon: ClockCounterClockwise },
  { href: "/governance", label: "Data Governance", icon: ShieldCheck },
  { href: "/audit", label: "Audit Log", icon: ListChecks },
];
export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { user, loading: authLoading, logout } = useAuth();
  const [revision, setRevision] = useState(0);
  const resource = useApi<ImportRun[]>(user ? `/api/imports?scope=${user.id}${pathname === "/" ? "&published=1" : ""}` : null, revision);
  const imports = resource.data ?? [];
  const selectedId = search.get("snapshot") || imports[0]?.id || null;
  const homeLabel = user?.role === "STEWARD" ? "Snapshot review" : user?.role === "RECEPTION" ? "Reservations desk" : user?.role === "HOUSEKEEPING" ? "Housekeeping board" : user?.role === "FINANCE" ? "Restaurant charges" : "Property operations";
  const currentPage = pathname === "/" ? homeLabel : links.find(l => l.href === pathname)?.label ?? "Hotel workspace";
  if (["/login", "/verify-email"].includes(pathname)) return <>{children}</>;
  if (authLoading || !user) return <Loading />;
  const visibleLinks = links.filter(link => (link.href !== "/import" || manageData(user)) && (link.href !== "/audit" || manageData(user)));
  return <Context.Provider value={{ imports, loading: resource.loading, error: resource.error, refresh: () => { resource.refresh(); setRevision(v => v + 1); }, selectedId }}>
    <a className="skip-link" href="#main">Skip to content</a>
    <div className="app-shell">
      <aside className="sidebar" aria-label="Workspace navigation">
        <Link href="/" className="brand" aria-label="Folio home"><span className="brand-mark"><SquaresFour size={26} weight="fill" /></span><span>folio<span className="brand-period">.</span></span></Link>
        <div className="workspace-name"><span className="hotel-monogram">F</span><div><strong>Hotel workspace</strong><span>Data integration project</span></div></div>
        <nav>{visibleLinks.map(({ href, label, icon: Icon }) => <Link key={href} href={`${href}${selectedId && href === "/results" ? `?snapshot=${selectedId}` : ""}`} className={`nav-link ${pathname === href ? "active" : ""}`} aria-current={pathname === href ? "page" : undefined}><Icon size={20} weight={pathname === href ? "fill" : "regular"} /><span>{href === "/" ? homeLabel : label}</span>{pathname === href && <CaretRight size={13} className="nav-caret" />}</Link>)}</nav>
        <div className="sidebar-note"><Database size={20} /><strong>Integration with accountability.</strong><p>Source owners review quality. A separate steward approves publication.</p><Link href="/governance">View ownership <ArrowUpRight size={15} /></Link></div>
        <div className="local-note"><Desktop size={17} /><div><strong>Local workspace</strong><span>Synthetic hotel data only</span></div></div>
      </aside>
      <div className="workspace-body">
        <header className="topbar"><div><span>Workspace</span><CaretRight size={12} /><strong>{currentPage}</strong></div><div className="user-controls"><ThemeToggle /><span>{user.name}</span><span className="status neutral">{user.role.toLowerCase()}</span><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => { void logout().catch(() => window.location.assign("/login")); }}><SignOut size={17} /></button></div></header>
        <main id="main" tabIndex={-1}>{children}</main>
        <footer className="app-footer"><span>Folio / Integration · Quality · Governance</span><span>{process.env.NEXT_PUBLIC_FOLIO_DEPLOYMENT ? `MySQL-compatible · ${process.env.NEXT_PUBLIC_FOLIO_DEPLOYMENT}` : "MySQL · Local classroom workspace"}</span></footer>
      </div>
    </div>
  </Context.Provider>;
}

export function SnapshotSelect() {
  const { imports, selectedId, loading } = useWorkspace();
  const router = useRouter(); const pathname = usePathname();
  return <label className="snapshot-control"><span>Snapshot</span><select aria-label="Snapshot" value={selectedId ?? ""} disabled={loading || imports.length === 0} onChange={event => router.push(`${pathname}?snapshot=${event.target.value}`)}>
    {imports.length === 0 && <option value="">{loading ? "Loading…" : "No imports yet"}</option>}
    {selectedId && !imports.some(r => r.id === selectedId) && <option value={selectedId}>Unknown snapshot</option>}
    {imports.map((run, index) => <option key={run.id} value={run.id}>{dateTime(run.createdAt)} · {run.id.slice(-6).toUpperCase()}{index === 0 ? " · Latest" : ""}</option>)}
  </select></label>;
}
export function PageHeading({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{children && <div className="heading-actions">{children}</div>}</div>;
}
export function Loading() { return <div className="loading-state" role="status"><CircleNotch className="spin" size={24} /><span>Opening your report…</span></div>; }
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) { return <div className="error-state" role="alert"><WarningCircle size={24} /><div><strong>We couldn’t load this view</strong><p>{message}</p>{retry && <button className="button secondary" onClick={retry}><ArrowClockwise size={16} />Try again</button>}</div></div>; }
export function EmptyState({ title = "Your first snapshot starts here", description = "Import the three hotel exports to connect reservations, cleaning updates, and restaurant charges." }: { title?: string; description?: string }) {
  const { user } = useAuth();
  return <div className="empty-state"><div className="empty-symbol"><Database size={32} weight="duotone" /></div><h2>{title}</h2><p>{description}</p>{manageData(user) ? <Link className="button primary" href="/import"><UploadSimple size={17} />Import hotel data</Link> : <Link className="button primary" href="/history">Review imports</Link>}<span>Reports become available after data-owner review and steward approval.</span></div>;
}
export function Status({ value }: { value: string }) {
  const tone = ["clean", "checked_in", "completed", "approved", "accepted"].includes(value) ? "positive" : ["dirty", "confirmed", "pending"].includes(value) ? "warning" : ["out_of_service", "rejected", "changes_requested"].includes(value) ? "negative" : "neutral";
  return <span className={`status ${tone}`}>{value.replaceAll("_", " ")}</span>;
}

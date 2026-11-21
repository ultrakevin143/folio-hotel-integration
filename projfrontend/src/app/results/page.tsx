"use client";
import { ScrollTable } from "@/components/scroll-table";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRight, CheckCircle, Copy, WarningCircle } from "@phosphor-icons/react";
import { PageHeading, SnapshotSelect, useWorkspace, EmptyState, ErrorState, Loading, Status } from "@/components/workspace";
import { SourceReceipt } from "@/components/source-receipt";
import { DataTable } from "@/components/data-table";
import { useAuth } from "@/components/auth";
import { api, useApi } from "@/lib/api";
import { dateTime, sourceLabels, totals, manageData, money } from "@/lib/types";
import type { ImportDetail, Issue, Source } from "@/lib/types";

function AcceptedRecords({ id, source }: { id: string; source: Source }) {
  const report = useApi<{ records: Record<string, string | number>[] }>(`/api/imports/${id}/records/${source}`);
  const records = report.data?.records ?? [];
  const columns = useMemo<ColumnDef<Record<string, string | number>>[]>(() => Object.keys(records[0] ?? {}).map(key => ({ accessorKey: key, header: key.replaceAll("_", " "), cell: ({ getValue }) => key === "amount_centavos" ? money(getValue<number>()) : String(getValue()) })), [records]);
  return report.error ? <ErrorState message={report.error} retry={report.refresh} /> : report.loading ? <Loading /> : records.length ? <DataTable columns={columns} data={records} label="accepted source records" /> : <p className="section-footnote">No accepted records for this source.</p>;
}

function ReviewActions({ data, refresh }: { data: ImportDetail; refresh: () => void }) {
  const { user } = useAuth(); const [note, setNote] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const ownReview = data.sourceReviews.find(r => r.source === data.ownedSource && r.reviewerId === user?.id);
  async function act(kind: "source-reviews" | "decision", decision: string) {
    setBusy(true); setError("");
    try { await api(`/api/imports/${data.id}/${kind}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: data.ownedSource, decision, note }) }); setNote(""); refresh(); }
    catch (error) { setError(error instanceof Error ? error.message : "The decision could not be saved."); } finally { setBusy(false); }
  }
  if (data.status !== "pending") return <div className="decision-receipt"><Status value={data.status} /><div><strong>{data.reviewedBy?.name ?? "Data steward"} · {data.reviewedAt && dateTime(data.reviewedAt)}</strong><p>{data.reviewNote}</p></div></div>;
  const ownerAction = data.ownedSource && !ownReview;
  const stewardAction = user?.role === "STEWARD" && data.importedBy?.id !== user.id;
  if (!ownerAction && !stewardAction) return <p className="section-footnote">{ownReview ? "Your source review is recorded. Corrections require a new file set and snapshot." : user?.role === "STEWARD" ? "You imported this snapshot. A different steward must make the final decision." : "The assigned source owners review first. A separate data steward then decides whether to publish."}</p>;
  return <div className="review-action"><h3>{ownerAction ? `Your review: ${sourceLabels[data.ownedSource!]}` : "Steward decision"}</h3><p>{ownerAction ? "Inspect the accepted records and excluded rows. Accept the validated subset, or request a corrected export. Excluded records stay out of the report." : "All three current owners must accept their sources before publication. You may reject a snapshot with a documented reason."}</p><label className="review-note">Decision note<textarea value={note} onChange={e => setNote(e.target.value)} minLength={10} maxLength={1500} rows={3} placeholder="Explain what you checked and why you are making this decision." /></label><div className="review-buttons">{ownerAction ? <><button className="button primary" disabled={busy || note.trim().length < 10} onClick={() => void act("source-reviews", "accepted")}>Accept validated source</button><button className="button secondary" disabled={busy || note.trim().length < 10} onClick={() => void act("source-reviews", "changes_requested")}>Request correction</button></> : <><button className="button primary" disabled={busy || note.trim().length < 10 || !data.canPublish} onClick={() => void act("decision", "approved")}>Approve & publish</button><button className="button secondary" disabled={busy || note.trim().length < 10} onClick={() => void act("decision", "rejected")}>Reject snapshot</button></>}</div>{stewardAction && !data.allReviewed && <p className="section-footnote">Publication is locked until all three sources have an acceptance from their current owner.</p>}{error && <p role="alert" className="field-error">{error}</p>}</div>;
}

export default function ResultsPage() {
  const workspace = useWorkspace(); const search = useSearchParams(); const { user } = useAuth();
  const [filter, setFilter] = useState("all"); const [preview, setPreview] = useState<Source | null>(null);
  const report = useApi<ImportDetail>(workspace.selectedId ? `/api/imports/${workspace.selectedId}` : null);
  const columns = useMemo<ColumnDef<Issue>[]>(() => [
    { accessorKey: "source", header: "Source", cell: ({ getValue }) => sourceLabels[getValue<Source>()] },
    { accessorKey: "rowNumber", header: "Record" },
    { accessorKey: "kind", header: "Outcome", cell: ({ getValue }) => <span className={`status ${getValue() === "rejected" ? "negative" : "neutral"}`}>{getValue() === "rejected" ? "Excluded" : "Duplicate skipped"}</span> },
    { accessorKey: "reason", header: "Finding", cell: ({ row }) => <div className="finding"><p>{row.original.reason}</p><details><summary>View source record</summary><dl>{Object.entries(row.original.raw).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || "(empty)"}</dd></div>)}</dl></details></div> },
  ], []);
  const data = report.data; const stats = data ? totals(data) : null;
  const issues = data?.issues.filter(i => filter === "all" || i.source === filter) ?? [];
  const refresh = () => { report.refresh(); workspace.refresh(); };
  return <>
    <PageHeading title="Import results" description="Validate the records. Review the sources. Approve publication."><SnapshotSelect /></PageHeading>
    {workspace.error ? <ErrorState message={workspace.error} retry={workspace.refresh} /> : workspace.loading ? <Loading /> : !workspace.selectedId ? <EmptyState title="No import to review yet" /> : report.error ? <ErrorState message={report.error} retry={report.refresh} /> : !data || !stats ? <Loading /> : <div className="report-enter" key={data.id}>
      {search.get("reused") === "1" && <div className="info-notice"><Copy size={18} /><span>This exact file set already exists. Its records and review history have been preserved.</span></div>}
      <div className="result-summary"><div className="result-icon"><CheckCircle size={30} weight="fill" /></div><div><h2>{data.status === "approved" ? "Approved for publication" : data.status === "rejected" ? "Snapshot rejected" : "Saved for review"}</h2><p>{stats.accepted} accepted · {stats.rejected} excluded · {stats.duplicates} {stats.duplicates === 1 ? "duplicate" : "duplicates"} skipped</p><span>{dateTime(data.createdAt)} · {data.id.slice(-8).toUpperCase()} · {manageData(user) ? "All sources" : "Your department only"}</span></div>{data.status === "approved" ? <Link className="button primary" href={`/?snapshot=${data.id}`}>Open dashboard <ArrowRight size={17} /></Link> : manageData(user) && <Link className="button secondary" href={`/import?replaces=${data.id}`}>Import a correction</Link>}</div>
      {data.replacesId && <p className="section-footnote">Correction of <Link href={`/results?snapshot=${data.replacesId}`}>{data.replacesId.slice(-8).toUpperCase()}</Link>. The previous snapshot is preserved.</p>}
      <SourceReceipt run={data} />
      <section className="report-section"><div className="section-heading"><h2>Source reconciliation</h2><span>Received = accepted + excluded + duplicates</span></div><ScrollTable label="Source reconciliation" className=""><table className="reconciliation"><thead><tr><th>Source</th><th>Received</th><th>Accepted</th><th>Excluded</th><th>Duplicates</th></tr></thead><tbody>{data.allowedSources.map(source => { const s = data.stats[source]!; return <tr key={source}><td><strong>{sourceLabels[source]}</strong></td><td>{s.total}</td><td className="positive-text">{s.accepted}</td><td>{s.rejected}</td><td>{s.duplicates}</td></tr>; })}</tbody><tfoot><tr><th scope="row">Total</th><td>{stats.total}</td><td>{stats.accepted}</td><td>{stats.rejected}</td><td>{stats.duplicates}</td></tr></tfoot></table></ScrollTable></section>
      <section className="report-section"><div className="section-heading"><div><h2>Accepted source records</h2><p>Standardized records retained for this snapshot. Choose a source to inspect it.</p></div></div><div className="source-tabs">{data.allowedSources.map(source => <button className={`button ${preview === source ? "primary" : "secondary"}`} key={source} onClick={() => setPreview(source)}>{sourceLabels[source]}</button>)}</div>{preview && data.allowedSources.includes(preview) && <AcceptedRecords key={`${data.id}-${preview}`} id={data.id} source={preview} />}</section>
      <section className="report-section"><div className="section-heading"><div><h2>Data quality findings</h2><p>Fix the original export, then submit all three files as a corrected snapshot.</p></div><label className="inline-select">Source<select aria-label="Filter findings by source" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Available sources</option>{data.allowedSources.map(source => <option key={source} value={source}>{sourceLabels[source]}</option>)}</select></label></div>
        {data.issues.length ? <DataTable key={`${data.id}-${filter}`} columns={columns} data={issues} label="data quality findings" placeholder="Search findings…" /> : <div className="all-clear"><CheckCircle size={22} /><div><strong>No validation findings</strong><p>Every record in your available sources passed the configured rules. Owners still verify its business accuracy.</p></div></div>}
        {!!data.issues.length && <p className="section-footnote"><WarningCircle size={15} />Record numbers count the CSV header as record 1. Blank records are skipped.</p>}
      </section>
      <section className="report-section"><div className="section-heading"><div><h2>Review & publication</h2><p>Named owners are accountable for their source data.</p></div><Status value={data.status} /></div><div className="review-register">{data.policies.map(policy => { const review = data.sourceReviews.find(r => r.source === policy.source); return <div className="review-register-row" key={policy.source}><div><strong>{sourceLabels[policy.source]}</strong><span>{policy.owner.name} · {policy.classification}</span></div><div>{review ? <><Status value={review.decision} /><p>{review.note}</p><span>{review.reviewer.name} · {dateTime(review.createdAt)}{review.reviewerId !== policy.ownerId && " · Previous owner; current owner review required"}</span></> : <Status value="awaiting owner" />}</div></div>; })}</div><ReviewActions key={data.id} data={data} refresh={refresh} /></section>
    </div>}
  </>;
}

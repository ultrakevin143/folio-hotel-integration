"use client";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useAuth } from "@/components/auth";
import { DataTable } from "@/components/data-table";
import { PageHeading, ErrorState, Loading } from "@/components/workspace";
import { useApi } from "@/lib/api";
import { dateTime, manageData } from "@/lib/types";
type Event = { id: string; createdAt: string; actor: { name: string; role: string } | null; action: string; target: string; detail: string };
export default function AuditPage() {
  const { user } = useAuth(); const [page, setPage] = useState(1);
  const report = useApi<{ events: Event[]; total: number; pageSize: number }>(manageData(user) ? `/api/audit?page=${page}` : null);
  const columns = useMemo<ColumnDef<Event>[]>(() => [
    { accessorKey: "createdAt", header: "Time", cell: ({ getValue }) => <span className="nowrap">{dateTime(getValue<string>())}</span> },
    { id: "actor", accessorFn: row => row.actor?.name ?? "Unauthenticated", header: "Actor", cell: ({ row, getValue }) => <div className="cell-primary"><strong>{getValue<string>()}</strong><span>{row.original.actor?.role.toLowerCase() ?? "No session"}</span></div> },
    { accessorKey: "action", header: "Event", cell: ({ getValue }) => <span className="audit-action">{getValue<string>().toLowerCase().replaceAll("_", " ")}</span> },
    { accessorKey: "target", header: "Target", cell: ({ getValue }) => <span className="audit-target" title={getValue<string>()}>{getValue<string>()}</span> },
    { accessorKey: "detail", header: "Recorded detail", cell: ({ getValue }) => <p className="audit-detail">{getValue<string>()}</p> },
  ], []);
  return <><PageHeading title="Audit log" description="A dated record of access, responsibility, imports, and publication decisions."><button className="button secondary" onClick={report.refresh}>Refresh log</button></PageHeading>{!manageData(user) ? <ErrorState message="Only administrators and data stewards may view audit events." /> : report.error ? <ErrorState message={report.error} retry={report.refresh} /> : !report.data ? <Loading /> : <><p className="audit-caption">{report.data.total} events · Newest first · Search applies to this batch of up to 50 events.</p><DataTable key={page} columns={columns} data={report.data.events} label="audit events" placeholder="Search this batch…" /><div className="audit-pagination"><button className="button secondary" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Newer events</button><span>Batch {page} of {Math.max(1, Math.ceil(report.data.total / report.data.pageSize))}</span><button className="button secondary" disabled={page * report.data.pageSize >= report.data.total} onClick={() => setPage(p => p + 1)}>Older events</button></div><p className="section-footnote">This screen is read-only. Notes describe actions; excluded CSV row contents are available only in the permitted source review.</p></>}</>;
}

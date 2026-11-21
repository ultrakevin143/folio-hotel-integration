"use client";
import { useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRight, UploadSimple, ClockCounterClockwise } from "@phosphor-icons/react";
import { PageHeading, useWorkspace, EmptyState, ErrorState, Loading } from "@/components/workspace";
import { DataTable } from "@/components/data-table";
import { dateTime, totals } from "@/lib/types";
import type { ImportRun } from "@/lib/types";
import { Status } from "@/components/workspace";
import { useAuth } from "@/components/auth";
import { manageData } from "@/lib/types";

export default function HistoryPage() {
  const workspace = useWorkspace();
  const { user } = useAuth();
  const columns = useMemo<ColumnDef<ImportRun>[]>(() => [
    { accessorKey: "createdAt", header: "Imported", cell: ({ row }) => <div className="cell-primary"><strong>{dateTime(row.original.createdAt)}</strong><span>{row.original.id.slice(-8).toUpperCase()}</span></div> },
    { id: "files", header: "Source files", accessorFn: row => row.files.map(f => f.name).join(", "), cell: ({ row }) => <div className="history-files">{row.original.files.map(file => <span key={file.source}>{file.name}</span>)}</div> },
    { id: "accepted", header: "Accepted", accessorFn: row => totals(row).accepted },
    { id: "excluded", header: "Excluded", accessorFn: row => totals(row).rejected, cell: ({ getValue }) => <span className={getValue<number>() ? "negative-text" : ""}>{getValue<number>()}</span> },
    { id: "duplicates", header: "Duplicates", accessorFn: row => totals(row).duplicates },
    { accessorKey: "status", header: "Publication", cell: ({ getValue }) => <Status value={getValue<string>()} /> },
    { id: "actions", header: "Review", enableSorting: false, cell: ({ row }) => <div className="row-actions"><Link href={`/results?snapshot=${row.original.id}`} aria-label={`Results for snapshot ${row.original.id.slice(-8)}`}>Results</Link>{row.original.status === "approved" && <Link href={`/?snapshot=${row.original.id}`} aria-label={`Dashboard for snapshot ${row.original.id.slice(-8)}`}>Dashboard <ArrowRight size={14} /></Link>}</div> },
  ], []);
  return <>
    <PageHeading title="Import history" description="Every snapshot stays separate. Only approved imports are published.">{manageData(user) && <Link className="button primary" href="/import"><UploadSimple size={17} />New import</Link>}</PageHeading>
    {workspace.error ? <ErrorState message={workspace.error} retry={workspace.refresh} /> : workspace.loading ? <Loading /> : !workspace.imports.length ? <EmptyState title="Your import history will live here" /> : <section className="report-section report-enter"><div className="section-heading"><h2>Saved snapshots</h2><span>{workspace.imports.length} {workspace.imports.length === 1 ? "import" : "imports"}</span></div><DataTable columns={columns} data={workspace.imports} label="import history" placeholder="Search snapshots or filenames…" /><p className="section-footnote"><ClockCounterClockwise size={15} />Identical file sets reuse their existing snapshot. Saved imports persist after restarting the application.</p></section>}
  </>;
}

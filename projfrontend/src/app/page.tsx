"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bed, CheckCircle, Receipt, UploadSimple, WarningCircle } from "@phosphor-icons/react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table";
import { PageHeading, SnapshotSelect, Status, EmptyState, ErrorState, Loading, useWorkspace } from "@/components/workspace";
import { SourceReceipt } from "@/components/source-receipt";
import { useApi } from "@/lib/api";
import { money, shortDate, dateTime, totals, sourceLabels } from "@/lib/types";
import type { Dashboard, ImportRun, Reservation, Charge, Role, Stats } from "@/lib/types";
import { useAuth } from "@/components/auth";

type Metric = { label: string; value: string | number; note?: string };

function SummaryStrip({ items }: { items: Metric[] }) {
  return <dl className="dashboard-summary" aria-label="Dashboard summary">
    {items.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd>{item.note && <span>{item.note}</span>}</div>)}
  </dl>;
}

function QualitySummary({ label, stats, snapshotId, sources }: { label: string; stats: Stats; snapshotId: string; sources?: Dashboard["stats"] }) {
  return <section className="quality-breakdown" aria-labelledby="quality-breakdown-heading">
    <div className="section-heading"><div><h2 id="quality-breakdown-heading">Data quality for {label}</h2><p>Row-level results from validation and integration.</p></div>
      <Link href={`/results?snapshot=${snapshotId}`}>Open DQM findings <ArrowRight size={15} /></Link>
    </div>
    <dl className="quality-counts">
      <div><dt>Rows received</dt><dd>{stats.total}</dd></div>
      <div><dt>Accepted</dt><dd>{stats.accepted}</dd></div>
      <div><dt>Excluded</dt><dd>{stats.rejected}</dd></div>
      <div><dt>Duplicate copies skipped</dt><dd>{stats.duplicates}</dd></div>
    </dl>
    {sources && <div className="table-scroll"><table className="quality-source-table"><thead><tr><th>Source</th><th>Received</th><th>Accepted</th><th>Excluded</th><th>Duplicates skipped</th></tr></thead><tbody>{Object.entries(sources).map(([source, counts]) => counts && <tr key={source}><td>{sourceLabels[source as keyof typeof sourceLabels]}</td><td>{counts.total}</td><td>{counts.accepted}</td><td>{counts.rejected}</td><td>{counts.duplicates}</td></tr>)}</tbody></table></div>}
  </section>;
}

function RoomBoard({ rooms }: { rooms: Dashboard["rooms"] }) {
  return <>
    <div className="room-grid">{rooms.map(room => <div className={`room-tile room-${room.status}`} key={room.id}>
      <div><Bed size={18} /><span>{room.type}</span></div><strong>{room.id}</strong><Status value={room.status} />
      <time dateTime={room.updatedAt ?? undefined}>{room.updatedAt ? dateTime(room.updatedAt) : "No update received"}</time>
      {room.updatedAt && room.stale && <span className="status warning">Update needs review</span>}
    </div>)}</div>
    <p className="section-footnote">Cleaning condition is separate from booking availability.</p>
  </>;
}

function StewardDashboard({ queue }: { queue: ImportRun[] | null }) {
  const columns = useMemo<ColumnDef<ImportRun>[]>(() => [
    { accessorKey: "id", header: "Snapshot", cell: ({ getValue }) => <span className="nowrap">{String(getValue()).slice(-8).toUpperCase()}</span> },
    { accessorKey: "createdAt", header: "Imported", cell: ({ getValue }) => dateTime(getValue<string>()) },
    { id: "importer", header: "Imported by", cell: ({ row }) => row.original.importedBy?.name ?? "Unknown" },
    { id: "sourceRows", header: "Source rows", cell: ({ row }) => totals(row.original).total },
    { accessorKey: "status", header: "Status", cell: ({ getValue }) => <Status value={getValue<string>()} /> },
    { id: "action", header: "Next step", enableSorting: false, cell: ({ row }) => <span className="row-actions"><Link href={`/results?snapshot=${row.original.id}`}>Open review <ArrowRight size={14} /></Link></span> },
  ], []);
  const runs = queue ?? [];
  const pending = runs.filter(run => run.status === "pending");
  const pendingRows = pending.reduce((sum, run) => sum + totals(run).total, 0);
  return <>
    <PageHeading title="Snapshot review" description="Check quality findings and source-owner decisions before publishing hotel data.">
      <Link className="button secondary" href="/import"><UploadSimple size={16} />Import records</Link>
    </PageHeading>
    {queue === null ? <Loading /> : <>
      <SummaryStrip items={[
        { label: "Snapshots in review", value: pending.length, note: "Waiting for review or publication" },
        { label: "Source rows in review", value: pendingRows, note: "Across pending snapshots" },
        { label: "Published snapshots", value: runs.filter(run => run.status === "approved").length, note: "Available to department dashboards" },
      ]} />
      <section className="report-section" aria-labelledby="review-queue-heading">
        <div className="section-heading"><div><h2 id="review-queue-heading">Review queue</h2><p>Open a snapshot to inspect owner decisions, rejected rows, and publication requirements.</p></div><span>{pending.length} pending</span></div>
        {pending.length ? <DataTable columns={columns} data={pending} label="pending snapshot review queue" placeholder="Search snapshot IDs or importers…" /> :
          <div className="all-clear"><CheckCircle size={23} /><div><strong>No snapshots are waiting for review.</strong><p>New imports will appear here while source owners review their data.</p></div></div>}
      </section>
      {runs.length === 0 && <p className="section-footnote">No imports have been submitted yet. Start with all three departmental CSV exports.</p>}
    </>}
  </>;
}

function HomeTitle(role: Role | undefined) {
  if (role === "STEWARD") return "Snapshot review";
  if (role === "RECEPTION") return "Reservations desk";
  if (role === "HOUSEKEEPING") return "Housekeeping board";
  if (role === "FINANCE") return "Restaurant charges";
  return "Property operations";
}

export default function DashboardPage() {
  const workspace = useWorkspace();
  const { user } = useAuth();
  const manager = user?.role === "ADMIN" || user?.role === "STEWARD";
  const queue = useApi<ImportRun[]>(manager ? "/api/imports" : null);
  const reportPath = user?.role !== "STEWARD" && workspace.selectedId ? `/api/imports/${workspace.selectedId}/dashboard` : null;
  const report = useApi<Dashboard>(reportPath);
  const [tab, setTab] = useState("reservations");
  const role = user?.role;
  const reservationColumns = useMemo<ColumnDef<Reservation>[]>(() => [
    { accessorKey: "guestName", header: "Guest", cell: ({ row }) => <div className="cell-primary"><strong>{row.original.guestName}</strong><span>{row.original.guestId}</span></div> },
    { accessorKey: "id", header: "Reservation" },
    { accessorKey: "roomId", header: "Room", cell: ({ getValue }) => <span className="room-number">{getValue<string>()}</span> },
    { accessorKey: "checkIn", header: "Stay", cell: ({ row }) => <span className="nowrap">{shortDate(row.original.checkIn)} – {shortDate(row.original.checkOut)}</span> },
    { accessorKey: "status", header: "Status", cell: ({ getValue }) => <Status value={getValue<string>()} /> },
    { accessorKey: "chargeCount", header: "Charges" },
    { accessorKey: "amountCentavos", header: "Restaurant total", cell: ({ getValue }) => <strong className="amount">{money(getValue<number>())}</strong> },
  ], []);
  const receptionColumns = useMemo<ColumnDef<Reservation>[]>(() => [
    { accessorKey: "guestName", header: "Guest", cell: ({ row }) => <div className="cell-primary"><strong>{row.original.guestName}</strong><span>{row.original.guestId}</span></div> },
    { accessorKey: "id", header: "Reservation" },
    { accessorKey: "roomId", header: "Room", cell: ({ getValue }) => <span className="room-number">{getValue<string>()}</span> },
    { accessorKey: "checkIn", header: "Check-in", cell: ({ getValue }) => shortDate(getValue<string>()) },
    { accessorKey: "checkOut", header: "Check-out", cell: ({ getValue }) => shortDate(getValue<string>()) },
    { accessorKey: "status", header: "Stay status", cell: ({ getValue }) => <Status value={getValue<string>()} /> },
  ], []);
  const chargeColumns = useMemo<ColumnDef<Charge>[]>(() => [
    { accessorKey: "id", header: "Charge" },
    { accessorKey: "reservationId", header: "Reservation" },
    { accessorKey: "outlet", header: "Outlet" },
    { accessorKey: "postedAt", header: "Posted", cell: ({ getValue }) => dateTime(getValue<string>()) },
    { accessorKey: "amountCentavos", header: "Amount", cell: ({ getValue }) => <strong className="amount">{money(getValue<number>())}</strong> },
  ], []);

  if (role === "STEWARD") {
    return workspace.error ? <ErrorState message={workspace.error} retry={workspace.refresh} /> : queue.error
      ? <><PageHeading title={HomeTitle(role)} description="Check quality findings and source-owner decisions before publishing hotel data." /><ErrorState message={queue.error} retry={queue.refresh} /></>
      : queue.loading || !queue.data ? <Loading /> : <StewardDashboard queue={queue.data} />;
  }

  const data = report.data;
  const quality = data ? totals(data) : null;
  const reservations = data?.reservations ?? [];
  const rooms = data?.rooms ?? [];
  const charges = data?.charges ?? [];
  const allRuns = queue.data ?? [];
  const confirmed = reservations.filter(item => item.status === "confirmed").length;
  const checkedIn = reservations.filter(item => item.status === "checked_in").length;
  const checkedOut = reservations.filter(item => item.status === "checked_out").length;
  const dirtyRooms = rooms.filter(room => room.status === "dirty").length;
  const outOfService = rooms.filter(room => room.status === "out_of_service").length;
  const noUpdate = rooms.filter(room => room.status === "unknown").length;
  const referencedReservations = new Set(charges.map(charge => charge.reservationId)).size;
  const pendingSnapshots = allRuns.filter(run => run.status === "pending").length;

  let description = "Review the latest approved hotel snapshot and its connected records.";
  if (role === "RECEPTION") description = "Review guest stays, room assignments, and reservation status.";
  if (role === "HOUSEKEEPING") description = "Check the latest cleaning report and rooms that need an update.";
  if (role === "FINANCE") description = "Review restaurant charges by reservation and outlet. Guest details are hidden.";

  return <>
    <PageHeading title={HomeTitle(role)} description={description}>
      {role === "ADMIN" ? <Link href="/import" className="button primary"><UploadSimple size={17} />New import</Link> :
        <Link href="/history" className="button secondary">Review your source <ArrowRight size={16} /></Link>}
    </PageHeading>
    {workspace.error ? <ErrorState message={workspace.error} retry={workspace.refresh} /> : workspace.loading ? <Loading /> :
      !workspace.selectedId ? <EmptyState
        title={role === "FINANCE" ? "No published restaurant charges" : role === "HOUSEKEEPING" ? "No published room updates" : role === "RECEPTION" ? "No published reservations" : "No approved hotel snapshot"}
        description={role === "ADMIN" ? "Import all three department exports. Owners review their sources before the steward publishes the snapshot." : "Your department view appears after source owners finish their checks and a steward approves the snapshot."}
      /> : report.error ? <ErrorState message={report.error} retry={report.refresh} /> : !data ? <Loading /> : <div className="report-enter" key={data.id}>
        <div className="report-toolbar"><div className="report-date"><CheckCircle size={17} weight="fill" /><span>Snapshot imported {dateTime(data.createdAt)}</span></div><SnapshotSelect /></div>
        {role !== "HOUSEKEEPING" && <SourceReceipt run={data} />}
        {!!quality?.rejected && <div className="quality-notice"><WarningCircle size={19} /><span><strong>{quality.rejected} records from your permitted sources were excluded.</strong> Published reports include accepted records only.</span><Link href={`/results?snapshot=${data.id}`}>Review findings <ArrowRight size={16} /></Link></div>}
        {quality && <QualitySummary label={role === "ADMIN" ? "all sources" : role === "RECEPTION" ? "reservations" : role === "HOUSEKEEPING" ? "housekeeping" : "restaurant charges"} stats={quality} snapshotId={data.id} sources={role === "ADMIN" ? data.stats : undefined} />}

        {role === "ADMIN" && <SummaryStrip items={[
          { label: "Reservations", value: data.summary.reservations ?? 0, note: "Linked to accepted source records" },
          { label: "Rooms clean", value: `${data.summary.cleanRooms ?? 0} of ${data.summary.totalRooms ?? 0}`, note: "Latest accepted room updates" },
          { label: "Restaurant charges", value: money(data.summary.totalCentavos ?? 0), note: `${data.summary.chargeCount ?? 0} purchases` },
          { label: "Snapshots in review", value: queue.loading ? "…" : queue.error ? "Unavailable" : pendingSnapshots, note: "Open Import History to inspect" },
        ]} />}

        {role === "RECEPTION" && <SummaryStrip items={[
          { label: "Reservations", value: reservations.length, note: "In this published snapshot" },
          { label: "Confirmed", value: confirmed, note: "Stay status" },
          { label: "Checked in", value: checkedIn, note: "Stay status" },
          { label: "Checked out", value: checkedOut, note: "Stay status" },
        ]} />}

        {role === "HOUSEKEEPING" && <SummaryStrip items={[
          { label: "Rooms clean", value: rooms.filter(room => room.status === "clean").length, note: "Latest reported status" },
          { label: "Need cleaning", value: dirtyRooms, note: "Latest reported status" },
          { label: "Out of service", value: outOfService, note: "Latest reported status" },
          { label: "No update", value: noUpdate, note: "No accepted status received" },
        ]} />}

        {role === "FINANCE" && <SummaryStrip items={[
          { label: "Restaurant charges", value: charges.length, note: "Accepted charge records" },
          { label: "Total posted", value: money(data.summary.totalCentavos ?? 0), note: "PHP, this snapshot" },
          { label: "Reservations charged", value: referencedReservations, note: "Distinct reservation references" },
          { label: "Restaurant outlets", value: new Set(charges.map(charge => charge.outlet)).size, note: "Outlets represented" },
        ]} />}

        {(role === "ADMIN" || role === "RECEPTION") && <section className="report-section" aria-labelledby="reservation-heading">
          <div className="section-heading"><div><h2 id="reservation-heading">{role === "RECEPTION" ? "Reservation register" : "Reservation ledger"}</h2><p>{role === "RECEPTION" ? "Guest and stay details from the reception export." : "Accepted stays linked with restaurant totals."}</p></div><span>{reservations.length} reservations</span></div>
          {role === "ADMIN" && <div className="ledger-summary"><div><Receipt size={19} /><span>Restaurant charges</span><strong>{money(data.summary.totalCentavos ?? 0)}</strong><span>across {data.summary.chargeCount ?? 0} purchases</span></div><span>Amounts in PHP</span></div>}
          {role === "ADMIN" && <div className="tabs" role="tablist" aria-label="Hotel reports"><button id="reservations-tab" role="tab" aria-controls="ledger-panel" aria-selected={tab === "reservations"} onClick={() => setTab("reservations")}>Reservations <span>{reservations.length}</span></button><button id="charges-tab" role="tab" aria-controls="ledger-panel" aria-selected={tab === "charges"} onClick={() => setTab("charges")}>Restaurant charges <span>{charges.length}</span></button></div>}
          <div id={role === "ADMIN" ? "ledger-panel" : undefined} role={role === "ADMIN" ? "tabpanel" : undefined} aria-labelledby={role === "ADMIN" ? (tab === "reservations" ? "reservations-tab" : "charges-tab") : undefined}>
            {role === "ADMIN" && tab === "charges" ? <DataTable key={`charges-${data.id}`} columns={chargeColumns} data={charges} label="restaurant charges" placeholder="Search charges, reservations, or outlets…" /> :
              <DataTable key={`reservations-${data.id}-${role}`} columns={role === "RECEPTION" ? receptionColumns : reservationColumns} data={reservations} label="reservations" placeholder={role === "RECEPTION" ? "Search guests, reservations, or rooms…" : "Search guest, room, or reservation…"} />}
          </div>
        </section>}

        {role === "ADMIN" && <section className="report-section" aria-labelledby="room-heading">
          <div className="section-heading"><div><h2 id="room-heading">Room condition</h2><p>Latest accepted housekeeping update for each room.</p></div><span>{data.summary.cleanRooms ?? 0} of {data.summary.totalRooms ?? 0} rooms clean</span></div>
          <RoomBoard rooms={rooms} />
        </section>}

        {role === "RECEPTION" && <section className="report-section" aria-labelledby="reception-rooms-heading">
          <div className="section-heading"><div><h2 id="reception-rooms-heading">Latest room cleaning status</h2><p>Use the status as a cleaning update, not as room availability.</p></div><span>{rooms.filter(room => room.status === "clean").length} rooms reported clean</span></div>
          <RoomBoard rooms={rooms} />
        </section>}

        {role === "HOUSEKEEPING" && <section className="report-section" aria-labelledby="housekeeping-heading">
          <div className="section-heading"><div><h2 id="housekeeping-heading">Room cleaning board</h2><p>Rooms are sorted with cleaning or missing updates first.</p></div><span>{dirtyRooms + noUpdate} need attention</span></div>
          <RoomBoard rooms={[...rooms].sort((a, b) => {
            const rank = (status: string) => status === "dirty" ? 0 : status === "unknown" ? 1 : status === "out_of_service" ? 2 : 3;
            return rank(a.status) - rank(b.status) || a.id.localeCompare(b.id, undefined, { numeric: true });
          })} />
        </section>}

        {role === "FINANCE" && <section className="report-section" aria-labelledby="charges-heading">
          <div className="section-heading"><div><h2 id="charges-heading">Restaurant charge register</h2><p>Charge ID, reservation reference, outlet, posting time, and amount.</p></div><span>{charges.length} accepted charges</span></div>
          <DataTable key={`finance-charges-${data.id}`} columns={chargeColumns} data={charges} label="restaurant charge register" placeholder="Search charge IDs, reservation references, or outlets…" />
        </section>}
      </div>}
  </>;
}

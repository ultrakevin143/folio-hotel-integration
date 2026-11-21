"use client";
import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth";
import { manageData } from "@/lib/types";
import { ArrowRight, CheckCircle, CircleNotch, DownloadSimple, FileCsv, Flask, UploadSimple, X, Info, WarningCircle } from "@phosphor-icons/react";
import { PageHeading, useWorkspace } from "@/components/workspace";
import { api } from "@/lib/api";
import { sourceLabels, sources } from "@/lib/types";
import type { Source } from "@/lib/types";

const descriptions: Record<Source, string> = {
  reservations: "Guest, room, stay dates, and reservation status.",
  housekeeping: "Room cleaning status and the time of each update.",
  charges: "Restaurant purchases linked to a reservation.",
};

function FileField({ source, file, onChange, disabled }: { source: Source; file?: File; onChange: (file?: File) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null); const [dragging, setDragging] = useState(false); const [error, setError] = useState("");
  function choose(file?: File) {
    setError("");
    if (file && (!file.name.toLowerCase().endsWith(".csv") || file.size > 2 * 1024 * 1024)) { setError("Choose a .csv file, up to 2 MB."); return; }
    onChange(file);
  }
  return <div className={`file-row ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`} onDragOver={e => { e.preventDefault(); if (!disabled) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); if (!disabled) choose(e.dataTransfer.files[0]); }}>
    <div className="file-symbol"><FileCsv size={26} /></div><div className="file-description"><h3>{sourceLabels[source]}</h3><p>{descriptions[source]}</p><a href={`/api/templates/${source}`} download><DownloadSimple size={14} />Download template</a>{error && <p className="field-error" role="alert">{error}</p>}</div>
    <div className="file-choice"><input ref={input} type="file" accept=".csv,text/csv" aria-label={`${sourceLabels[source]} CSV`} className="sr-only" tabIndex={-1} disabled={disabled} onChange={e => { choose(e.target.files?.[0]); e.target.value = ""; }} />
      {file ? <div className="chosen-file"><CheckCircle size={18} weight="fill" /><span title={file.name}><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB</small></span><button className="icon-button" aria-label={`Remove ${sourceLabels[source]} file`} onClick={() => choose(undefined)} disabled={disabled}><X size={16} /></button></div> : <><button className="button secondary" type="button" onClick={() => input.current?.click()} disabled={disabled}><UploadSimple size={16} />Choose CSV</button><small>or drop it here</small></>}
    </div>
  </div>;
}

export default function ImportPage() {
  const [files, setFiles] = useState<Partial<Record<Source, File>>>({});
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [action, setAction] = useState("");
  const router = useRouter(); const workspace = useWorkspace();
  const auth = useAuth(); const search = useSearchParams(); const replacesId = search.get("replaces");
  const complete = sources.every(source => files[source]);
  async function submit(sample = false) {
    setBusy(true); setError(""); setAction(sample ? "Loading sample…" : "Integrating records…");
    try {
      const body = new FormData();
      if (replacesId) body.append("replacesId", replacesId);
      for (const source of sources) {
        if (sample) {
          const response = await fetch(`/samples/${source}.csv`);
          if (!response.ok) throw new Error(`The ${source} sample could not be loaded. Download the sample files and try uploading them.`);
          body.append(source, new File([await response.blob()], `${source}.csv`, { type: "text/csv" }));
        } else body.append(source, files[source]!);
      }
      const result = await api<{ id: string; reused: boolean }>("/api/imports", { method: "POST", body });
      workspace.refresh(); router.push(`/results?snapshot=${result.id}${result.reused ? "&reused=1" : ""}`);
    } catch (error) { setError(error instanceof Error ? error.message : "Import failed. Check the files and try again."); }
    finally { setBusy(false); }
  }
  if (!manageData(auth.user)) return <div className="empty-state"><h1>Import permission required</h1><p>Administrators and stewards upload the three source exports. Your department reviews its own records in Import Results.</p></div>;
  return <>
    <PageHeading title="Bring your records together" description="Three source exports. One consistent hotel snapshot." />
    {replacesId && <div className="info-notice">Submitting a correction for snapshot {replacesId.slice(-8).toUpperCase()}. Original records and decisions will remain unchanged. The corrected snapshot needs fresh reviews.</div>}
    <div className="import-layout"><section className="upload-section" aria-labelledby="upload-title"><div className="section-heading"><h2 id="upload-title">Source files</h2><span>CSV · UTF-8 · up to 2 MB each</span></div>
      <div className="upload-files">{sources.map(source => <FileField key={source} source={source} file={files[source]} disabled={busy} onChange={file => setFiles(previous => ({ ...previous, [source]: file }))} />)}</div>
      {error && <div className="form-error" role="alert"><WarningCircle size={20} /><span>{error}</span></div>}
      <div className="upload-action"><span>{sources.filter(source => files[source]).length} of 3 files selected</span><button className="button primary" disabled={!complete || busy} onClick={() => submit()}>{busy && action !== "Loading sample…" ? <CircleNotch className="spin" size={17} /> : <ArrowRight size={17} />}{busy && action !== "Loading sample…" ? action : "Run integration"}</button></div>
    </section>
    <aside className="import-guide"><h2>What happens next</h2><ol><li><strong>Check the source records</strong><p>Validate identifiers, dates, amounts, and links between sources.</p></li><li><strong>Keep the usable data</strong><p>Exclude invalid records. Keep every finding with its source and record number.</p></li><li><strong>Save a new snapshot</strong><p>Connect accepted records without mixing them with previous imports.</p></li></ol><div className="guide-note"><Info size={18} /><p>Uploading the same file set again opens its existing snapshot.</p></div></aside></div>
    <section className="sample-section"><div className="sample-icon"><Flask size={26} /></div><div><h2>Try the sample hotel</h2><p>A fictional 10-room hotel, with a few intentional data issues to explore.</p><div className="sample-downloads">{sources.map(source => <a key={source} href={`/samples/${source}.csv`} download>{sourceLabels[source]} <DownloadSimple size={13} /></a>)}</div></div><button className="button secondary" disabled={busy} onClick={() => submit(true)}>{busy && action === "Loading sample…" ? <CircleNotch className="spin" size={17} /> : <ArrowRight size={17} />}{busy && action === "Loading sample…" ? action : "Load sample snapshot"}</button></section>
    <p className="privacy-note">Files are validated into MySQL as a pending snapshot. Department owners review quality; a separate steward must approve publication.</p>
  </>;
}

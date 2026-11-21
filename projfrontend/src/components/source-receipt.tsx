import { CheckCircle, FileCsv, ArrowRight } from "@phosphor-icons/react";
import { sourceLabels, sources } from "@/lib/types";
import type { ImportRun } from "@/lib/types";
import type { CSSProperties } from "react";
export function SourceReceipt({ run }: { run: ImportRun }) {
  return <div className="source-receipt" style={{ "--source-count": Object.keys(run.stats).length } as CSSProperties} aria-label="Snapshot data sources">{sources.filter(source => run.stats[source]).map(source => <div className="receipt-source" key={source}><FileCsv size={20} /><div><strong>{sourceLabels[source]}</strong><span title={run.files.find(f => f.source === source)?.name}>{run.files.find(f => f.source === source)?.name}</span></div><span className="receipt-count">{run.stats[source]!.accepted} linked</span></div>)}<div className="receipt-end"><ArrowRight size={19} /><CheckCircle size={21} weight="fill" /><span>{run.status === "approved" ? "Published" : run.status === "rejected" ? "Rejected" : "Under review"}</span></div></div>;
}

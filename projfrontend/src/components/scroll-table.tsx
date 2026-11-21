"use client";
import { useEffect, useId, useRef, useState } from "react";

export function ScrollTable({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  const region = useRef<HTMLDivElement>(null); const [overflow, setOverflow] = useState(false); const hintId = useId();
  useEffect(() => {
    const element = region.current; if (!element) return;
    const measure = () => setOverflow(element.scrollWidth > element.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element); if (element.firstElementChild) observer.observe(element.firstElementChild);
    measure(); return () => observer.disconnect();
  }, [children]);
  return <div>{overflow && <p className="table-scroll-hint" id={hintId}>Scroll sideways to see all columns.</p>}<div ref={region} className={`table-scroll ${className}`} role="region" aria-label={label} aria-describedby={overflow ? hintId : undefined} tabIndex={0}>{children}</div></div>;
}

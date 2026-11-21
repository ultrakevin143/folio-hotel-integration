"use client";
import { useEffect, useId, useRef, useState } from "react";
import { flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from "@tanstack/react-table";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { MagnifyingGlass, ArrowsDownUp, CaretLeft, CaretRight } from "@phosphor-icons/react";

export function DataTable<T>({ columns, data, label, placeholder = "Search records…" }: { columns: ColumnDef<T>[]; data: T[]; label: string; placeholder?: string }) {
  const [sorting, setSorting] = useState<SortingState>([]); const [filter, setFilter] = useState("");
  const region = useRef<HTMLDivElement>(null); const [overflow, setOverflow] = useState(false); const hintId = useId();
  useEffect(() => {
    const element = region.current; if (!element) return;
    const observer = new ResizeObserver(() => setOverflow(element.scrollWidth > element.clientWidth + 1));
    observer.observe(element); if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [columns, data]);
  const table = useReactTable({ data, columns, state: { sorting, globalFilter: filter }, onSortingChange: setSorting, onGlobalFilterChange: setFilter, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getPaginationRowModel: getPaginationRowModel(), initialState: { pagination: { pageSize: 10 } } });
  return <div className="data-table">
    <div className="table-tools"><label className="search-input"><MagnifyingGlass size={17} /><input aria-label={`Search ${label}`} placeholder={placeholder} value={filter} onChange={e => setFilter(e.target.value)} />{filter && <button onClick={() => setFilter("")} aria-label="Clear search">×</button>}</label><span>{table.getFilteredRowModel().rows.length} records</span></div>
    {overflow && <p className="table-scroll-hint" id={hintId}>Scroll sideways to see all columns.</p>}
    <div ref={region} className="table-scroll" role="region" aria-label={label} aria-describedby={overflow ? hintId : undefined} tabIndex={0}><table><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id} scope="col" aria-sort={header.column.getIsSorted() === "asc" ? "ascending" : header.column.getIsSorted() === "desc" ? "descending" : "none"}>{header.column.getCanSort() ? <button onClick={header.column.getToggleSortingHandler()}>{flexRender(header.column.columnDef.header, header.getContext())}<ArrowsDownUp size={12} /></button> : flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead><tbody>
    {table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}
    {!table.getRowModel().rows.length && <tr><td colSpan={columns.length} className="no-records">{filter ? "No matching records. Try another search." : "No accepted records in this snapshot."}</td></tr>}
    </tbody></table></div>
    <div className="table-footer"><span>Showing {table.getRowModel().rows.length} of {table.getFilteredRowModel().rows.length} records</span><div><button className="icon-button" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}><CaretLeft size={16} /></button><span>Page {table.getState().pagination.pageIndex + 1} of {Math.max(1, table.getPageCount())}</span><button className="icon-button" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}><CaretRight size={16} /></button></div></div>
  </div>;
}

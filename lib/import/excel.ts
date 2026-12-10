/**
 * Reads an Excel/CSV file into plain rows. Dates become "YYYY-MM-DD" text
 * without going through local-time JavaScript dates (no time-zone shifts).
 */
import * as XLSX from "xlsx";

import type { Cell, SheetData } from "./types";

export type { Cell, SheetData } from "./types";
export { parseLooseDate } from "./dates";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function cellValue(cell: XLSX.CellObject | undefined): Cell {
  if (!cell || cell.v === undefined || cell.v === null) return null;
  if (cell.t === "n" && typeof cell.v === "number" && cell.z && XLSX.SSF.is_date(cell.z)) {
    const d = XLSX.SSF.parse_date_code(cell.v);
    if (d && d.y > 1900) return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
  }
  if (cell.t === "d" && cell.v instanceof Date) {
    const v = cell.v;
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof cell.v === "string") {
    const t = cell.v.trim();
    return t === "" ? null : t;
  }
  if (typeof cell.v === "number" || typeof cell.v === "boolean") return cell.v;
  return String(cell.v);
}

function textCount(row: Cell[]): number {
  return row.filter((c) => typeof c === "string" && c.trim() !== "" && !/^\d+([.,]\d+)?$/.test(c)).length;
}

export function readWorkbook(data: ArrayBuffer | Uint8Array): SheetData[] {
  const wb = XLSX.read(data, { type: "array", cellDates: false, cellNF: true, raw: false, dense: false });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    if (!ws || !ws["!ref"]) return { name, headerRow: 0, headers: [], rows: [] };
    const range = XLSX.utils.decode_range(ws["!ref"]);
    const grid: Cell[][] = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row: Cell[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        row.push(cellValue(ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
      }
      grid.push(row);
    }
    // trim empty trailing columns
    let width = 0;
    for (const row of grid) {
      for (let c = row.length - 1; c >= 0; c--) {
        if (row[c] !== null) {
          width = Math.max(width, c + 1);
          break;
        }
      }
    }
    const rows = grid.map((r) => r.slice(0, width));

    // header = the row among the first 6 with the most text cells
    let headerRow = 0;
    let best = -1;
    for (let r = 0; r < Math.min(6, rows.length); r++) {
      const n = textCount(rows[r] ?? []);
      if (n > best) {
        best = n;
        headerRow = r;
      }
    }
    const own = rows[headerRow] ?? [];
    const above = headerRow > 0 ? (rows[headerRow - 1] ?? []) : [];
    const twoRow = textCount(above) >= 2;
    let group = "";
    const headers = Array.from({ length: width }, (_, c) => {
      const parent = above[c];
      if (twoRow && typeof parent === "string" && parent.trim()) group = parent.trim();
      const child = own[c];
      const childText = child === null || child === undefined ? "" : String(child).trim();
      if (!twoRow) return childText || `Column ${c + 1}`;
      if (childText && group) return `${group} / ${childText}`;
      if (childText) return childText;
      const p = typeof parent === "string" ? parent.trim() : "";
      return p || `Column ${c + 1}`;
    });

    const dataRows = rows
      .slice(headerRow + 1)
      .map((cells, i) => ({ rowNumber: range.s.r + headerRow + 2 + i, cells }))
      .filter((r) => r.cells.some((c) => c !== null));
    return { name, headerRow, headers, rows: dataRows };
  });
}

/** Builds an .xlsx file (as bytes) from sheets of rows. */
export function writeWorkbook(sheets: { name: string; rows: Record<string, string | number | null>[] }[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as Uint8Array;
}

/** Builds an .xlsx file from rows of cells, with columns wide enough to read and the first row kept as text. */
export function writeGrids(sheets: { name: string; rows: (string | null)[][]; widths?: number[] }[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    const columns = Math.max(...s.rows.map((r) => r.length));
    ws["!cols"] = Array.from({ length: columns }, (_, c) => ({ wch: s.widths?.[c] ?? Math.min(70, Math.max(12, ...s.rows.map((r) => (r[c] ?? "").length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as Uint8Array;
}

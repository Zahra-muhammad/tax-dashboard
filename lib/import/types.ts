export type Cell = string | number | boolean | null;

export interface SheetData {
  name: string;
  /** 0-based index of the (last) header row in the sheet */
  headerRow: number;
  headers: string[];
  /** data rows under the header, each with its 1-based Excel row number */
  rows: { rowNumber: number; cells: Cell[] }[];
}

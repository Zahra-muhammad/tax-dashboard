/** Section 5A (data protection): "Admin can export a client's data on request." */
import { describe, expect, it } from "vitest";
import { DATA_REQUEST_SHEETS, dataRequestSheets, type DataRequestSheet, type Part } from "@/lib/clients/data-request";

const all = (overrides: Partial<Record<DataRequestSheet, Part>> = {}): Record<DataRequestSheet, Part> =>
  Object.fromEntries(DATA_REQUEST_SHEETS.map((n) => [n, overrides[n] ?? { data: [], error: null }])) as Record<DataRequestSheet, Part>;

describe("a client's data request", () => {
  it("has one sheet for every kind of record FinApt holds about the client", () => {
    const built = dataRequestSheets(all({ Client: { data: [{ legal_name: "Al Noor Trading LLC", status: "active" }] }, Identity: { data: [{ emirates_id: "784-1990-1234567-1" }] } }));
    if ("failed" in built) throw new Error("should build");
    expect(built.sheets.map((s) => s.name)).toEqual(["Client", "Identity", "Contacts", "Documents", "Communication", "Tasks", "Proposals", "Invoices", "Payments"]);
    expect(built.sheets[1]?.rows).toEqual([{ emirates_id: "784-1990-1234567-1" }]); // the full number: it is the client's own data
  });

  it("keeps lists and objects readable as text", () => {
    const built = dataRequestSheets(all({ Tasks: { data: [{ stage: "Data", details: { a: 1 }, tags: ["x"], done: true }] } }));
    if ("failed" in built) throw new Error("should build");
    expect(built.sheets.find((s) => s.name === "Tasks")?.rows[0]).toEqual({ stage: "Data", details: '{"a":1}', tags: '["x"]', done: "true" });
  });

  it("makes no file at all if any part couldn't be read (never an export that silently leaves something out)", () => {
    expect(dataRequestSheets(all({ Documents: { data: null, error: { message: "timeout" } }, Payments: { data: null, error: { message: "timeout" } } }))).toEqual({ failed: ["Documents", "Payments"] });
  });
});

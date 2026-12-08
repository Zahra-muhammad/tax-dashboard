/** Phase 2: clients in the database (create, identity, documents, duplicates, import, history). */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let staff: string;
let head: string;
let clientId: string;

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "staff@test.local", "Staff One");
  head = await createUser(db, "head", "head@test.local", "Head");
});

describe("adding a client", () => {
  it("creates the client with Emirates ID, passport and contacts in one go (as Staff)", async () => {
    const res = await actAs(db, staff, () =>
      db.query<{ id: string }>(`select public.create_client($1::jsonb, $2, $3, $4::jsonb) as id`, [
        JSON.stringify({
          legal_name: "Test Trading LLC",
          legal_form: "juridical_person",
          client_type: "mainland",
          trade_license_no: "DED-123",
          trade_license_expiry: "2027-03-31",
          ct_trn: "101200000000001",
          financial_year_end_month: 12,
          financial_year_end_day: 31,
          tax_treatment: "standard",
          status: "active",
          last_12m_revenue_fils: 250_000_000,
        }),
        "784-1990-1234567-1",
        "N1234567",
        JSON.stringify([{ name: "Ahmed", email: "ahmed@test.test", is_primary: true }]),
      ]),
    );
    clientId = res.rows[0]?.id as string;
    const row = await db.query<{ owner_id: string; emirates_id_masked: string; passport_masked: string }>(
      `select owner_id, emirates_id_masked, passport_masked from public.clients where id = $1`,
      [clientId],
    );
    expect(row.rows[0]).toEqual({ owner_id: staff, emirates_id_masked: "784-****-****-71", passport_masked: "******567" });
    const contacts = await db.query(`select * from public.client_contacts where client_id = $1`, [clientId]);
    expect(contacts.rows.length).toBe(1);
  });

  it("stores MOA and AOA documents with expiry dates", async () => {
    await actAs(db, staff, () =>
      db.query(
        `insert into public.client_documents (client_id, doc_type, file_path, file_name, expiry_date)
         values ($1, 'MOA', 'clients/x/moa.pdf', 'moa.pdf', null), ($1, 'AOA', 'clients/x/aoa.pdf', 'aoa.pdf', null),
                ($1, 'Trade License', 'clients/x/tl.pdf', 'tl.pdf', '2027-03-31')`,
        [clientId],
      ),
    );
    const docs = await db.query<{ doc_type: string; expiry_date: string | null; uploaded_by: string }>(
      `select doc_type, expiry_date::text, uploaded_by from public.client_documents where client_id = $1 order by doc_type`,
      [clientId],
    );
    expect(docs.rows.map((d) => d.doc_type)).toEqual(["AOA", "MOA", "Trade License"]);
    expect(docs.rows.find((d) => d.doc_type === "Trade License")?.expiry_date).toBe("2027-03-31");
    expect(docs.rows.every((d) => d.uploaded_by === staff)).toBe(true);
  });

  it("refuses a second client with the same TRN or licence number", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(
          db.query(`select public.create_client($1::jsonb)`, [JSON.stringify({ legal_name: "Copy LLC", ct_trn: "101200000000001" })]),
        ),
      ).toMatch(/duplicate key|clients_ct_trn_key/);
      expect(
        await refused(
          db.query(`select public.create_client($1::jsonb)`, [JSON.stringify({ legal_name: "Copy LLC", trade_license_no: "ded-123" })]),
        ),
      ).toMatch(/duplicate key|clients_trade_license_key/);
    });
  });

  it("rolls back a whole contact list if one contact is invalid", async () => {
    await actAs(db, staff, async () => {
      await refused(
        db.query(`select public.create_client($1::jsonb, null, null, $2::jsonb)`, [
          JSON.stringify({ legal_name: "Half Saved LLC" }),
          JSON.stringify([{ name: "Ok" }, { name: "" }]),
        ]),
      );
    });
    const n = await db.query(`select 1 from public.clients where legal_name = 'Half Saved LLC'`);
    expect(n.rows.length).toBe(0);
  });
});

describe("editing a client", () => {
  it("updates details and identity together, and Staff still can't change the owner", async () => {
    await actAs(db, staff, () =>
      db.query(`select public.update_client($1, $2::jsonb, true, '784-1985-7654321-2', null)`, [
        clientId,
        JSON.stringify({ legal_name: "Test Trading LLC", status: "waiting_on_client", ct_trn: "101200000000001", owner_id: staff }),
      ]),
    );
    const row = await db.query<{ status: string; emirates_id_masked: string; passport_masked: string | null }>(
      `select status, emirates_id_masked, passport_masked from public.clients where id = $1`,
      [clientId],
    );
    expect(row.rows[0]).toEqual({ status: "waiting_on_client", emirates_id_masked: "784-****-****-12", passport_masked: null });

    await actAs(db, staff, async () => {
      expect(
        await refused(
          db.query(`select public.update_client($1, $2::jsonb)`, [clientId, JSON.stringify({ legal_name: "Test Trading LLC", owner_id: head })]),
        ),
      ).toMatch(/change a client's owner/);
    });
  });
});

describe("Excel import", () => {
  it("imports many clients in one transaction, and imports none if one is a duplicate", async () => {
    const ok = await actAs(db, staff, () =>
      db.query<{ n: number }>(`select public.import_clients($1::jsonb) as n`, [
        JSON.stringify([{ client: { legal_name: "Import One LLC", ct_trn: "101200000000011" } }, { client: { legal_name: "Import Two LLC" } }]),
      ]),
    );
    expect(ok.rows[0]?.n).toBe(2);
    await actAs(db, staff, async () => {
      expect(
        await refused(
          db.query(`select public.import_clients($1::jsonb)`, [
            JSON.stringify([{ client: { legal_name: "Import Three LLC" } }, { client: { legal_name: "Dup LLC", ct_trn: "101200000000011" } }]),
          ]),
        ),
      ).toMatch(/duplicate key/);
    });
    const three = await db.query(`select 1 from public.clients where legal_name = 'Import Three LLC'`);
    expect(three.rows.length).toBe(0);
  });
});

describe("client history", () => {
  it("lists the client's own changes and those of its contacts, documents and identity", async () => {
    const res = await actAs(db, staff, () =>
      db.query<{ entity: string; action: string }>(`select entity, action from public.client_history($1)`, [clientId]),
    );
    const entities = new Set(res.rows.map((r) => r.entity));
    expect([...entities].sort()).toEqual(["client_contacts", "client_documents", "client_identity", "clients"]);
    expect(res.rows.some((r) => r.action === "update")).toBe(true);
  });
});

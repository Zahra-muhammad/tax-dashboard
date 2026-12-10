/**
 * What `npm run assistant:index` does: puts the guide, the checklist, the tax rules and the
 * services into `assistant_chunks`, in small parts, with a "meaning" vector from our own model.
 * Only parts that changed are written again. Parts that are gone are archived, never deleted.
 */
import { createHash } from "node:crypto";
import type { SqlClient } from "../db/sql";
import { isoDate, type IsoDate } from "../tax-rules/dates";
import type { ReferenceStatus, RuleUnit } from "../tax-rules/rules";
import { docKey, ruleDocs, serviceDocs, type Doc, type GuidePage, type RuleText, type ServiceInfo } from "./knowledge";

type Row = Record<string, unknown>;
const text = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** The rules and services as the database has them now. */
export async function docsFromDatabase(sql: SqlClient, today: IsoDate): Promise<Doc[]> {
  const rules = await sql.query<Row>(
    `select id, key, name, value, unit, explanation, legal_reference, effective_from::text as effective_from, effective_to::text as effective_to, confirmed_by_tax_team, reference_status
     from public.tax_rules where archived_at is null order by key, effective_from`,
  );
  const services = await sql.query<Row>(
    `select s.id, s.code, s.name, s.short_name, s.tax, s.enabled, t.code as tracker_code, t.name as tracker_name, t.stages, t.expected_days, d.rule_type, d.event_label, d.description
     from public.services s join public.tracker_types t on t.id = s.tracker_type_id
     left join public.deadline_rules d on d.service_id = s.id and d.archived_at is null
     where s.archived_at is null order by s.sort_order`,
  );
  return [
    ...ruleDocs(
      rules.rows.map(
        (r): RuleText => ({
          id: String(r.id), key: String(r.key), name: String(r.name), value: String(r.value), unit: r.unit as RuleUnit, explanation: text(r.explanation), legalReference: String(r.legal_reference ?? ""), sourceUrl: null,
          effectiveFrom: isoDate(String(r.effective_from)), effectiveTo: r.effective_to ? isoDate(String(r.effective_to)) : null, confirmedByTaxTeam: r.confirmed_by_tax_team === true, referenceStatus: r.reference_status as ReferenceStatus,
        }),
      ),
      today,
    ),
    ...serviceDocs(
      services.rows.map(
        (s): ServiceInfo => ({
          id: String(s.id), code: String(s.code), name: String(s.name), shortName: String(s.short_name), tax: s.tax as ServiceInfo["tax"], enabled: s.enabled === true, trackerCode: String(s.tracker_code), trackerName: String(s.tracker_name),
          stages: (s.stages as string[] | null) ?? [], expectedDays: s.expected_days === null ? null : Number(s.expected_days), ruleType: text(s.rule_type), eventLabel: text(s.event_label), deadlineText: text(s.description),
        }),
      ),
    ),
  ];
}

export interface IndexResult {
  total: number;
  written: number;
  embedded: number;
  archived: number;
  /** parts that still have no vector (no local model answered): they are found by their words only */
  withoutVector: number;
}

export async function indexKnowledge(sql: SqlClient, input: { guides: readonly GuidePage[]; docs: readonly Doc[]; model: string; embed: ((texts: string[]) => Promise<number[][] | null>) | null }): Promise<IndexResult> {
  const pagesOf = new Map(input.guides.flatMap((g) => g.docs.map((d) => [docKey(d), g.pages] as const)));
  const all = [...input.guides.flatMap((g) => g.docs), ...input.docs];
  const before = await sql.query<Row>(`select source, ref, content_hash, embedding_model, embedding is not null as has_vector, archived_at is not null as archived from public.assistant_chunks`);
  const old = new Map(before.rows.map((r) => [`${String(r.source)}:${String(r.ref)}`, r]));

  let written = 0;
  const toEmbed: Doc[] = [];
  for (const d of all) {
    const pages = pagesOf.get(docKey(d)) ?? [];
    const hash = createHash("sha256").update(JSON.stringify([d.title, d.heading, d.body, d.link, pages, d.order])).digest("hex");
    const was = old.get(docKey(d));
    const same = was?.content_hash === hash && was.archived === false;
    if (!same) {
      await sql.query(
        `insert into public.assistant_chunks (source, ref, title, heading, body, link, pages, sort_order, content_hash)
         values ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9)
         on conflict (source, ref) do update set title = excluded.title, heading = excluded.heading, body = excluded.body, link = excluded.link, pages = excluded.pages,
           sort_order = excluded.sort_order, content_hash = excluded.content_hash, embedding = null, embedding_model = null, archived_at = null`,
        [d.source, d.ref, d.title, d.heading, d.body, d.link, `{${pages.map((p) => JSON.stringify(p)).join(",")}}`, d.order, hash],
      );
      written += 1;
    }
    if (!same || was?.has_vector !== true || was.embedding_model !== input.model) toEmbed.push(d);
  }
  const keep = new Set(all.map(docKey));
  const gone = [...old].filter(([key, r]) => !keep.has(key) && r.archived === false).map(([key]) => key);
  if (gone.length) await sql.query(`update public.assistant_chunks set archived_at = now() where source || ':' || ref = any ($1::text[])`, [`{${gone.map((g) => JSON.stringify(g)).join(",")}}`]);

  let embedded = 0;
  for (let i = 0; input.embed && i < toEmbed.length; i += 16) {
    const part = toEmbed.slice(i, i + 16);
    const vectors = await input.embed(part.map((d) => `${d.title}: ${d.heading}\n${d.body}`));
    if (!vectors) break; // the model stopped answering: the rest is found by words until the next run
    for (const [n, d] of part.entries()) {
      await sql.query(`update public.assistant_chunks set embedding = $1::extensions.vector, embedding_model = $2 where source = $3 and ref = $4`, [JSON.stringify(vectors[n]), input.model, d.source, d.ref]);
      embedded += 1;
    }
  }
  return { total: all.length, written, embedded, archived: gone.length, withoutVector: toEmbed.length - embedded };
}

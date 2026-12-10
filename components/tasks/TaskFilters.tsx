import { SlidingTabs } from "@/components/motion/SlidingTabs";
import { Input, Select } from "@/components/ui/form";
import { TASK_FILTERS } from "@/lib/tasks/model";

interface Option {
  value: string;
  label: string;
}

/** Filter bar for task lists (works without JavaScript: a plain GET form). */
export function TaskFilters({
  basePath,
  params,
  services,
  types,
  assignees,
  showTax = true,
  showView = true,
}: {
  basePath: string;
  params: Record<string, string>;
  services: Option[];
  /** types of work ("All Registration work"), listed above the single services */
  types?: Option[];
  assignees?: Option[];
  showTax?: boolean;
  showView?: boolean;
}) {
  const view = params.view === "board" ? "board" : "list";
  const viewHref = (v: string) => {
    const q = new URLSearchParams({ ...params, view: v });
    return `${basePath}?${q.toString()}`;
  };
  return (
    <div className="mb-4 space-y-2">
      <form className="grid gap-2 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1.4fr_1fr_1fr_1fr_auto]" role="search">
        {params.view ? <input type="hidden" name="view" value={params.view} /> : null}
        <Input name="q" defaultValue={params.q ?? ""} placeholder="Client or service" aria-label="Search" />
        <Select name="filter" defaultValue={params.filter ?? "open"} aria-label="Status">
          {Object.entries(TASK_FILTERS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </Select>
        {showTax ? (
          <Select name="tax" defaultValue={params.tax ?? ""} aria-label="Tax">
            <option value="">Any tax</option>
            <option value="CT">Corporate Tax</option>
            <option value="VAT">VAT</option>
            <option value="TP">Transfer Pricing</option>
            <option value="EINV">E-invoicing</option>
          </Select>
        ) : (
          <span className="hidden lg:block" />
        )}
        <Select name="service" defaultValue={params.service ?? ""} aria-label="Service">
          <option value="">Any service</option>
          {types?.length ? (
            <optgroup label="Type of work">
              {types.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label="One service">
            {services.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </optgroup>
        </Select>
        {assignees ? (
          <Select name="assignee" defaultValue={params.assignee ?? ""} aria-label="Assignee">
            <option value="">Anyone</option>
            <option value="none">Not assigned</option>
            {assignees.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </Select>
        ) : (
          <span className="hidden lg:block" />
        )}
        <Input name="due_from" type="date" defaultValue={params.due_from ?? ""} aria-label="Due from" />
        <Input name="due_to" type="date" defaultValue={params.due_to ?? ""} aria-label="Due to" />
        <button type="submit" className="h-9 rounded-[9px] bg-azure px-4 text-[12.5px] font-medium text-white hover:bg-azure-hover">
          Filter
        </button>
      </form>
      {showView ? (
        <SlidingTabs label="View" items={(["list", "board"] as const).map((v) => ({ key: v, href: viewHref(v), current: view === v, label: v === "list" ? "List" : "Board" }))} />
      ) : null}
    </div>
  );
}

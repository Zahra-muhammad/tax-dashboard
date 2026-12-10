import Link from "next/link";
import { cx, EmptyState, Pill, TaxDot, type PillTone } from "@/components/ui/basics";
import { Icon } from "@/components/ui/icons";
import { daysText, type ServiceState, type ServiceStatus } from "@/lib/clients/services";
import { dubaiDateOf, fmtDate } from "@/lib/format";

const TONE: Record<ServiceState, PillTone> = {
  overdue: "red",
  due_soon: "amber",
  waiting_on_client: "amber",
  with_fta: "blue",
  in_progress: "grey",
  done: "green",
  skipped: "grey",
};

/**
 * Every service the client has, each with its status (the overview's "Services" card):
 * the most pressing piece of work per service, its step, its deadline, who has it, and
 * whether it repeats. Each row opens that piece of work inside the client's profile.
 */
export function ServiceStatusList({ services, clientId }: { services: ServiceStatus[]; clientId: string }) {
  const open = services.filter((s) => s.open > 0).length;
  return (
    <section className="rounded-card border border-line bg-card" data-testid="client-services">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-3">
        <h2 className="text-[16px] font-semibold">Services</h2>
        <p className="text-[12.5px] text-muted">
          {services.length} {services.length === 1 ? "service" : "services"} · {open} with open work
          {" · "}
          <Link href={`/clients/${clientId}?tab=services`} className="font-medium text-azure-strong hover:underline">
            All work
          </Link>
        </p>
      </div>
      {services.length === 0 ? (
        <div className="border-t border-divider">
          <EmptyState title="No services yet">
            <Link className="underline" href={`/tasks/new?client=${clientId}&from=client`}>
              Create a task
            </Link>{" "}
            or build a proposal.
          </EmptyState>
        </div>
      ) : (
        <ul className="divide-y divide-divider border-t border-divider">
          {services.map((s) => {
            const finished = s.state === "done" || s.state === "skipped";
            return (
              <li key={s.serviceId}>
                <Link href={`/tasks/${s.task.id}`} className="block px-5 py-3 hover:bg-hover/60" data-service={s.code}>
                  <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium">
                      <TaxDot tax={s.tax} />
                      <span className="truncate">
                        {s.name}
                        {s.task.period ? <span className="font-normal text-muted"> · {s.task.period}</span> : null}
                      </span>
                    </span>
                    <Pill tone={TONE[s.state]}>{s.label}</Pill>
                  </span>

                  {finished ? (
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
                      <Icon name="check" size={13} className="text-green-text" />
                      {s.state === "skipped" ? "Skipped" : s.task.stage}
                      {s.task.finishedAt ? ` on ${fmtDate(dubaiDateOf(s.task.finishedAt))}` : ""}
                    </span>
                  ) : (
                    <>
                      <span className="mt-2 flex gap-1" aria-hidden>
                        {Array.from({ length: s.task.steps }, (_, i) => (
                          <span key={i} className={cx("h-1.5 flex-1 rounded-full", i < s.task.step - 1 ? "bg-ink" : i === s.task.step - 1 ? "bg-azure" : "bg-track")} />
                        ))}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted">
                        <span>
                          Step {s.task.step} of {s.task.steps}: <span className="text-ink-2">{s.task.stage}</span>
                        </span>
                        {s.task.deadline ? (
                          <span>
                            · due {fmtDate(s.task.deadline)}
                            {s.task.daysLeft !== null ? (
                              <span className={cx(s.task.daysLeft < 0 ? "font-medium text-red-text" : s.task.daysLeft <= 14 ? "text-amber-text" : "")}> ({daysText(s.task.daysLeft)})</span>
                            ) : null}
                          </span>
                        ) : null}
                        {s.task.assignee ? <span>· {s.task.assignee}</span> : null}
                      </span>
                    </>
                  )}

                  {s.repeats || s.open > 1 || s.done > 0 ? (
                    <span className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-faint">
                      {s.repeats ? <span>{s.repeats}</span> : null}
                      {s.open > 1 ? <span>{s.open} open</span> : null}
                      {s.done > 0 ? <span>{s.done} done</span> : null}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

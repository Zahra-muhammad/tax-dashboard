-- =============================================================================
-- Sidebar counts (approved design, 26 Nov 2026): the sidebar shows how many
-- clients there are, how many proposals are still in play, and the open tasks
-- for each tax. One call instead of six.
--
-- SECURITY INVOKER: it runs as the logged-in person, so Row Level Security
-- decides what is counted, exactly as on the pages the counts link to.
-- "Open" tasks are the same statuses the task lists call open.
-- =============================================================================
create or replace function public.sidebar_counts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'clients', (select count(*) from public.clients c where c.archived_at is null),
    'open_proposals', (
      select count(*) from public.proposals p
      where p.archived_at is null and p.status in ('draft', 'pending_approval', 'sent')
    ),
    'open_by_tax', coalesce((
      select jsonb_object_agg(x.tax, x.n)
      from (
        select s.tax, count(*) as n
        from public.tasks t
        join public.services s on s.id = t.service_id
        where t.archived_at is null and t.status in ('open', 'waiting_on_client', 'with_fta')
        group by s.tax
      ) x
    ), '{}'::jsonb)
  )
$$;
revoke execute on function public.sidebar_counts() from public, anon;
grant execute on function public.sidebar_counts() to authenticated, service_role;

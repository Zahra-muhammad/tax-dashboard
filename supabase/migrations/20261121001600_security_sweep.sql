-- =============================================================================
-- Phase 9 final security check (found by tests/db/security-sweep.test.ts).
--
-- 1. Postgres gives EXECUTE on every new function to PUBLIC (everyone,
--    including anonymous visitors). The per-schema rule in the Phase 1
--    migration can't remove that global default, so functions added in later
--    phases were callable by anonymous visitors (their own checks still refused
--    them, but there should be two locks, not one). Remove it for existing and
--    future functions. Logged-in users keep their explicit grants.
-- 2. Profiles and the daily job log can't be hard-deleted either. A profile
--    goes when its login is deleted, which is only allowed for the demo users
--    during "npm run seed:reset". Deactivate staff instead.
-- =============================================================================

alter default privileges revoke execute on functions from public;
revoke execute on all functions in schema public from public, anon;

create trigger profiles_no_delete before delete on public.profiles
  for each row execute function public.prevent_hard_delete();
create trigger job_runs_no_delete before delete on public.job_runs
  for each row execute function public.prevent_hard_delete();

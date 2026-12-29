-- =============================================================================
-- The client's trade licence expiry follows the newest trade licence uploaded
-- (user, 26 Dec 2026: the dashboard kept saying "expired" after the renewed
-- licence was uploaded, because only the client record's date was read).
--
-- When a Trade License document is saved with an expiry date LATER than the
-- client's (or the client has none), the client's date moves to it. It never
-- moves back: an old copy uploaded later changes nothing. Every way in (one
-- upload, drag and drop, the import, the calculator) goes through this.
-- The change is written to the audit log as made by the person who uploaded.
-- =============================================================================

create or replace function public.licence_expiry_from_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.doc_type = 'Trade License' and new.expiry_date is not null and new.archived_at is null then
    update public.clients
       set trade_license_expiry = new.expiry_date
     where id = new.client_id
       and (trade_license_expiry is null or trade_license_expiry < new.expiry_date);
  end if;
  return null;
end;
$$;

revoke all on function public.licence_expiry_from_document() from public, anon, authenticated;

create trigger client_documents_licence_expiry
  after insert or update of expiry_date, doc_type on public.client_documents
  for each row execute function public.licence_expiry_from_document();

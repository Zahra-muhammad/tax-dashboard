-- =============================================================================
-- Private storage for client documents (Emirates IDs, passports, MOA, AOA, ...)
-- The bucket is NOT public. Files open only through signed URLs created on the
-- server, which expire after 10 minutes (setting: signed_url_seconds).
-- Staff can upload and read. Nobody can overwrite or delete a stored file.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('client-documents', 'client-documents', false, 26214400)  -- 25 MB per file
on conflict (id) do update set public = false;

create policy "Staff can read client documents"
  on storage.objects for select to authenticated
  using (bucket_id = 'client-documents' and (select public.is_staff()));

create policy "Staff can upload client documents"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'client-documents' and (select public.is_staff()));

-- No update or delete policies: uploaded documents can't be replaced or removed
-- through the app. A wrong upload is archived on its client_documents row.

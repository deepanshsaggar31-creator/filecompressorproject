-- Migration: private Supabase Storage bucket for downloadable compressed archives
-- Each object is stored under: <user_id>/<job_id>.cmpz
-- RLS policies enforce strict per-user folder isolation using (select auth.uid()).

insert into storage.buckets (id, name, public, file_size_limit)
values ('compressed-files', 'compressed-files', false, 52428800)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

create policy "Users can view own compressed files"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'compressed-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can upload own compressed files"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'compressed-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete own compressed files"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'compressed-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

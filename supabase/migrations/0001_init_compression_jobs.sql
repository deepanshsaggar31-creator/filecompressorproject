-- Phase 2 migration: compression job history table with strict RLS
-- Follows Supabase Postgres best practices:
--   - Explicit TO authenticated role scoping (never auth.role())
--   - Scalar subquery (select auth.uid()) for initPlan caching
--   - Explicit least-privilege table grants (no anon access)
--   - Composite index matching user history pagination queries

create type public.compression_operation as enum ('compress', 'decompress');
create type public.compression_algorithm as enum ('huffman', 'lzw', 'bwt');

create table public.compression_jobs (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  operation           public.compression_operation not null,
  algorithm           public.compression_algorithm not null,
  original_filename   text not null check (char_length(original_filename) <= 255),
  original_size_bytes bigint not null check (original_size_bytes >= 0),
  output_size_bytes   bigint not null check (output_size_bytes >= 0),
  ratio               numeric(8, 4) not null,
  duration_ms         integer not null check (duration_ms >= 0),
  checksum_crc32      text not null,
  options             jsonb not null default '{}'::jsonb,
  status              text not null check (status in ('completed', 'failed')),
  error_message       text,
  storage_path        text,
  created_at          timestamptz not null default now()
);

create index idx_compression_jobs_user_created
  on public.compression_jobs (user_id, created_at desc);

-- Explicit Data API privileges (least privilege)
revoke all on table public.compression_jobs from anon;
grant select, insert, delete on table public.compression_jobs to authenticated;

-- Enable Row Level Security
alter table public.compression_jobs enable row level security;

create policy "Users can view own compression jobs"
  on public.compression_jobs
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own compression jobs"
  on public.compression_jobs
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own compression jobs"
  on public.compression_jobs
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

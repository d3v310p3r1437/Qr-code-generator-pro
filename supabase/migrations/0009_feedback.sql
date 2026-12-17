-- 0009 Feedback responses for the "feedback" QR type.
--   * One row per rating sent from the public page /f/{id}: 1-5 stars, an optional comment
--     and an optional contact, plus a hash of the sender's IP for spam checks (never the IP).
--   * Only the API (service role) writes and reads this table. Owners read their own
--     responses through the API, which checks ownership.
--   * Rows go with their QR code (on delete cascade).
-- Idempotent. Run it BEFORE deploying the matching server.

create table if not exists public.feedback_responses (
  id uuid primary key default gen_random_uuid(),
  qr_code_id uuid not null references public.qr_codes(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) between 1 and 1000),
  contact text check (contact is null or char_length(contact) between 1 and 120),
  ip_hash text,
  created_at timestamptz not null default now()
);

create index if not exists feedback_responses_qr_created_idx
  on public.feedback_responses (qr_code_id, created_at desc);

alter table public.feedback_responses enable row level security;

revoke all on public.feedback_responses from anon, authenticated;
grant all on public.feedback_responses to service_role;

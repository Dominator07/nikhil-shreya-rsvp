begin;

create table if not exists public.wedding_day_rsvps (
  id uuid primary key,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  attendance text not null check (attendance in ('attending', 'declined')),
  additional_guests integer not null default 0 check (additional_guests between 0 and 30),
  submitted_at timestamptz not null default now(),
  check (attendance = 'attending' or additional_guests = 0)
);

alter table public.wedding_day_rsvps
  add column if not exists edit_key_hash text,
  add column if not exists updated_at timestamptz;

alter table public.wedding_day_rsvps enable row level security;
revoke all on public.wedding_day_rsvps from public, anon, authenticated, service_role;
grant select, insert, delete on public.wedding_day_rsvps to service_role;
grant update (full_name, attendance, additional_guests, updated_at) on public.wedding_day_rsvps to service_role;

commit;

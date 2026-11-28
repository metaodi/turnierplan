-- Turnierplan: Schema, RLS
-- Einspielen: Supabase Dashboard → SQL Editor, oder `supabase db push`.
-- Läuft auch in einem bestehenden Projekt (z. B. zusammen mit der halloween-map):
-- alle Objekte haben eigene Namen (tournaments, turnier_admins).

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

create table public.turnier_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.tournaments (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique,
  name           text not null,
  team           text not null,
  category       text,
  date           date not null,
  start_time     time,
  location       text,
  address        text,
  published      boolean not null default false,
  -- Präfix für den localStorage im Browser (Resultate, Aufstellungen). Pro Turnier eindeutig.
  storage_prefix text not null unique,
  -- Kader, Gruppen, Spielplan, K.o.-Phase, Texte … (siehe src/lib/types.ts, TournamentConfig)
  config         jsonb not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint tournaments_slug_format     check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  constraint tournaments_prefix_format   check (storage_prefix ~ '^[a-z0-9_]{1,40}$'),
  constraint tournaments_name_len        check (char_length(name) between 1 and 120),
  constraint tournaments_team_len        check (char_length(team) between 1 and 120),
  constraint tournaments_category_len    check (category is null or char_length(category) <= 120),
  constraint tournaments_location_len    check (location is null or char_length(location) <= 200),
  constraint tournaments_address_len     check (address is null or char_length(address) <= 200),
  constraint tournaments_config_object   check (jsonb_typeof(config) = 'object'),
  constraint tournaments_config_size     check (pg_column_size(config) < 200000)
);

create index tournaments_date_idx on public.tournaments (date);

create function public.tournaments_touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tournaments_touch_updated_at
  before update on public.tournaments
  for each row execute function public.tournaments_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.tournaments    enable row level security;
alter table public.turnier_admins enable row level security;

revoke all on public.tournaments    from anon, authenticated;
revoke all on public.turnier_admins from anon, authenticated;

-- Alle (auch ohne Login) lesen veröffentlichte Turniere
grant select on public.tournaments to anon, authenticated;
create policy tournaments_public_read on public.tournaments
  for select to anon, authenticated
  using (published);

-- Admins: volle Rechte (Policy prüft die Tabelle turnier_admins, nicht den Client)
grant insert, update, delete on public.tournaments to authenticated;
create policy tournaments_admin_all on public.tournaments
  for all to authenticated
  using      (exists (select 1 from public.turnier_admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.turnier_admins a where a.user_id = (select auth.uid())));

-- Eingeloggte Nutzer dürfen nur prüfen, ob sie selbst Admin sind
grant select on public.turnier_admins to authenticated;
create policy turnier_admins_select_self on public.turnier_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

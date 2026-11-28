-- Turnierplan: gemeinsame Resultate, Schreiben nur mit Turnier-PIN oder als Admin
-- Einspielen: Supabase Dashboard → SQL Editor (nach 20261128000000_init.sql)

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

-- Ein Eintrag pro Spiel («g5») bzw. Penalty-Entscheid einer Gruppe («pen:A»).
-- value = null ist ein Löscheintrag (damit Geräte mit altem Stand ihn nicht wieder hochladen).
create table public.tournament_results (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  key           text not null,
  value         jsonb,
  updated_at    timestamptz not null default now(),
  primary key (tournament_id, key),
  constraint tournament_results_key_format check (key ~ '^(g[0-9]{1,4}|pen:[^\s]{1,12})$'),
  constraint tournament_results_value_size check (value is null or pg_column_size(value) < 4000)
);

-- PIN-Hash getrennt von tournaments, damit er nie öffentlich lesbar ist
create table public.tournament_pins (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  pin_hash      text not null,
  updated_at    timestamptz not null default now()
);

-- Fehlversuche für die Begrenzung (Schutz gegen Durchprobieren)
create table public.tournament_pin_failures (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  at            timestamptz not null default now()
);
create index tournament_pin_failures_idx on public.tournament_pin_failures (tournament_id, at);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.tournament_results      enable row level security;
alter table public.tournament_pins         enable row level security;
alter table public.tournament_pin_failures enable row level security;

revoke all on public.tournament_results      from anon, authenticated;
revoke all on public.tournament_pins         from anon, authenticated;
revoke all on public.tournament_pin_failures from anon, authenticated;

create function public.is_turnier_admin() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.turnier_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.is_turnier_admin() from public;
grant execute on function public.is_turnier_admin() to anon, authenticated;

-- Lesen: Resultate veröffentlichter Turniere für alle, Admins sehen alles
grant select on public.tournament_results to anon, authenticated;
create policy tournament_results_read on public.tournament_results
  for select to anon, authenticated
  using (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.published)
    or (select public.is_turnier_admin())
  );

-- Admins: Resultate zurücksetzen. Dafür value auf null setzen (Löscheintrag) statt die Zeile
-- zu löschen – sonst laden Geräte mit altem Stand ihre Resultate wieder hoch.
grant update (value, updated_at), delete on public.tournament_results to authenticated;
create policy tournament_results_admin_update on public.tournament_results
  for update to authenticated
  using ((select public.is_turnier_admin()))
  with check ((select public.is_turnier_admin()));
create policy tournament_results_admin_delete on public.tournament_results
  for delete to authenticated
  using ((select public.is_turnier_admin()));

-- Admins sehen, ob ein PIN gesetzt ist (Hash, nie den PIN)
grant select on public.tournament_pins to authenticated;
create policy tournament_pins_admin_read on public.tournament_pins
  for select to authenticated
  using ((select public.is_turnier_admin()));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Interne Prüfung: Admin, oder PIN stimmt. Fehlversuche werden gezählt;
-- nach 10 Fehlversuchen in 10 Minuten wird jede Prüfung abgelehnt.
create function public.result_pin_ok(p_tournament_id uuid, p_pin text) returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  if public.is_turnier_admin() then
    return true;
  end if;
  if (select count(*) from public.tournament_pin_failures f
      where f.tournament_id = p_tournament_id and f.at > now() - interval '10 minutes') >= 10 then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  select p.pin_hash into v_hash from public.tournament_pins p where p.tournament_id = p_tournament_id;
  if v_hash is not null and p_pin is not null and extensions.crypt(p_pin, v_hash) = v_hash then
    return true;
  end if;
  insert into public.tournament_pin_failures (tournament_id) values (p_tournament_id);
  return false;
end;
$$;
revoke all on function public.result_pin_ok(uuid, text) from public;

-- PIN prüfen (für die App: Eingabe freischalten)
create function public.check_result_pin(p_tournament_id uuid, p_pin text) returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  return public.result_pin_ok(p_tournament_id, p_pin);
end;
$$;

-- Resultat schreiben (value = null löscht). Gibt false zurück, wenn der PIN falsch ist
-- (kein raise, sonst würde der gezählte Fehlversuch zurückgerollt).
create function public.set_result(p_tournament_id uuid, p_pin text, p_key text, p_value jsonb) returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tournaments t where t.id = p_tournament_id) then
    raise exception 'unknown_tournament' using errcode = 'P0001';
  end if;
  if not public.result_pin_ok(p_tournament_id, p_pin) then
    return false;
  end if;
  -- Format prüfen: Spiel {a,b,saved[,pen]} bzw. Penalty-Reihenfolge [Team, …]
  if p_value is not null then
    if p_key like 'g%' then
      if jsonb_typeof(p_value) <> 'object'
         or jsonb_typeof(p_value->'a') <> 'number' or jsonb_typeof(p_value->'b') <> 'number'
         or (p_value->>'a')::numeric not between 0 and 99 or (p_value->>'b')::numeric not between 0 and 99
         or coalesce(jsonb_typeof(p_value->'saved'), 'boolean') <> 'boolean'
         or coalesce(p_value->>'pen', 'a') not in ('a', 'b') then
        raise exception 'invalid_value' using errcode = 'P0001';
      end if;
    elsif jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 16 then
      raise exception 'invalid_value' using errcode = 'P0001';
    end if;
  end if;
  insert into public.tournament_results (tournament_id, key, value, updated_at)
  values (p_tournament_id, p_key, p_value, now())
  on conflict (tournament_id, key) do update set value = excluded.value, updated_at = now();
  return true;
end;
$$;

-- PIN setzen oder entfernen (nur Admins; p_pin null/leer = entfernen)
create function public.set_result_pin(p_tournament_id uuid, p_pin text) returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.is_turnier_admin() then
    raise exception 'not_admin' using errcode = 'P0001';
  end if;
  if p_pin is null or p_pin = '' then
    delete from public.tournament_pins where tournament_id = p_tournament_id;
    return;
  end if;
  if char_length(p_pin) < 4 or char_length(p_pin) > 32 then
    raise exception 'pin_length' using errcode = 'P0001';
  end if;
  insert into public.tournament_pins (tournament_id, pin_hash, updated_at)
  values (p_tournament_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now())
  on conflict (tournament_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  delete from public.tournament_pin_failures where tournament_id = p_tournament_id;
end;
$$;

revoke all on function public.check_result_pin(uuid, text) from public;
revoke all on function public.set_result(uuid, text, text, jsonb) from public;
revoke all on function public.set_result_pin(uuid, text) from public;
grant execute on function public.check_result_pin(uuid, text) to anon, authenticated;
grant execute on function public.set_result(uuid, text, text, jsonb) to anon, authenticated;
grant execute on function public.set_result_pin(uuid, text) to authenticated;

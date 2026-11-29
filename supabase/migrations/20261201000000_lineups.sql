-- Turnierplan: geteilte Aufstellungen und Wechselpläne (nur Trainer-Modus)
-- Lesen und Schreiben nur über RPCs mit Trainer-PIN (bzw. ohne gesetzten PIN für alle, als Admin immer).
-- Einspielen: Supabase Dashboard → SQL Editor (nach 20261130000000_optional_pin.sql)

-- Ein Eintrag pro Spiel und Art: «lin:g5» Aufstellung, «mode:g5» Wechselmodus, «sched:g5» Wechselintervall.
-- value = null ist ein Löscheintrag (wie bei den Resultaten).
create table public.tournament_lineups (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  key           text not null,
  value         jsonb,
  updated_at    timestamptz not null default now(),
  primary key (tournament_id, key),
  constraint tournament_lineups_key_format check (key ~ '^(lin|mode|sched):g[0-9]{1,4}$'),
  constraint tournament_lineups_value_size check (value is null or pg_column_size(value) < 16000)
);

-- Kein direkter Zugriff: Aufstellungen enthalten Vornamen und sind nur für Trainer gedacht
alter table public.tournament_lineups enable row level security;
revoke all on public.tournament_lineups from anon, authenticated;

-- Alle Aufstellungen eines Turniers (inkl. Löscheinträge). null = kein Zugriff (PIN falsch).
-- Kein raise bei falschem PIN, sonst würde der gezählte Fehlversuch zurückgerollt.
create function public.get_lineups(p_tournament_id uuid, p_pin text) returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.result_pin_ok(p_tournament_id, p_pin) then
    return null;
  end if;
  return coalesce(
    (select jsonb_agg(jsonb_build_object('key', l.key, 'value', l.value, 'updated_at', l.updated_at))
     from public.tournament_lineups l where l.tournament_id = p_tournament_id),
    '[]'::jsonb);
end;
$$;

-- Aufstellung schreiben (value = null löscht). false = kein Zugriff (PIN falsch).
create function public.set_lineup(p_tournament_id uuid, p_pin text, p_key text, p_value jsonb) returns boolean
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
  if p_value is not null then
    if p_key like 'lin:%' then
      if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value->'blocks') <> 'array'
         or jsonb_array_length(p_value->'blocks') > 8 then
        raise exception 'invalid_value' using errcode = 'P0001';
      end if;
    elsif p_key like 'mode:%' then
      if jsonb_typeof(p_value) <> 'string' or p_value #>> '{}' not in ('blocks', 'carousel') then
        raise exception 'invalid_value' using errcode = 'P0001';
      end if;
    elsif jsonb_typeof(p_value) <> 'string' or char_length(p_value #>> '{}') > 40 then
      raise exception 'invalid_value' using errcode = 'P0001';
    end if;
  end if;
  insert into public.tournament_lineups (tournament_id, key, value, updated_at)
  values (p_tournament_id, p_key, p_value, now())
  on conflict (tournament_id, key) do update set value = excluded.value, updated_at = now();
  return true;
end;
$$;

revoke all on function public.get_lineups(uuid, text) from public;
revoke all on function public.set_lineup(uuid, text, text, jsonb) from public;
grant execute on function public.get_lineups(uuid, text) to anon, authenticated;
grant execute on function public.set_lineup(uuid, text, text, jsonb) to anon, authenticated;

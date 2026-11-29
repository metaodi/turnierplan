-- Turnierplan: Resultat-PIN optional
-- Ohne PIN darf jeder mit dem Link Resultate eines veröffentlichten Turniers eintragen.
-- Mit PIN wie bisher nur Trainer mit PIN und angemeldete Admins.
-- Einspielen: Supabase Dashboard → SQL Editor (nach 20261129000000_results.sql)

-- Ist für dieses Turnier ein PIN nötig? (verrät nur, ob einer gesetzt ist, nie den Hash)
create function public.result_pin_required(p_tournament_id uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.tournament_pins p where p.tournament_id = p_tournament_id);
$$;
revoke all on function public.result_pin_required(uuid) from public;
grant execute on function public.result_pin_required(uuid) to anon, authenticated;

-- Prüfung: Admin; ohne PIN jedes veröffentlichte Turnier; sonst PIN mit Begrenzung der Fehlversuche
create or replace function public.result_pin_ok(p_tournament_id uuid, p_pin text) returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  if public.is_turnier_admin() then
    return true;
  end if;
  select p.pin_hash into v_hash from public.tournament_pins p where p.tournament_id = p_tournament_id;
  if v_hash is null then
    return exists (select 1 from public.tournaments t where t.id = p_tournament_id and t.published);
  end if;
  if (select count(*) from public.tournament_pin_failures f
      where f.tournament_id = p_tournament_id and f.at > now() - interval '10 minutes') >= 10 then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  if p_pin is not null and extensions.crypt(p_pin, v_hash) = v_hash then
    return true;
  end if;
  insert into public.tournament_pin_failures (tournament_id) values (p_tournament_id);
  return false;
end;
$$;
revoke all on function public.result_pin_ok(uuid, text) from public;

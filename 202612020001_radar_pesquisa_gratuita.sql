begin;

create table public.radar_pesquisa_gratuita (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  pesquisa_id uuid not null,
  filtros jsonb not null check (jsonb_typeof(filtros) = 'object'),
  reservada_ate timestamptz not null,
  concluida_em timestamptz
);

alter table public.radar_pesquisa_gratuita enable row level security;
revoke all on public.radar_pesquisa_gratuita from public, anon, authenticated;

create function public.radar_reservar_pesquisa_gratuita(
  p_usuario uuid, p_pesquisa uuid, p_filtros jsonb
) returns text
language plpgsql
set search_path = ''
as $$
declare
  atual public.radar_pesquisa_gratuita;
begin
  insert into public.radar_pesquisa_gratuita (usuario_id, pesquisa_id, filtros, reservada_ate)
  values (p_usuario, p_pesquisa, p_filtros, now() + interval '90 seconds')
  on conflict (usuario_id) do nothing;
  if found then return 'reserved'; end if;

  select * into strict atual
  from public.radar_pesquisa_gratuita
  where usuario_id = p_usuario
  for update;

  if atual.concluida_em is not null then
    if atual.pesquisa_id = p_pesquisa and atual.filtros = p_filtros then
      return 'same_search';
    end if;
    return 'used';
  end if;

  if atual.reservada_ate > now() then return 'in_progress'; end if;

  update public.radar_pesquisa_gratuita
  set pesquisa_id = p_pesquisa, filtros = p_filtros,
      reservada_ate = now() + interval '90 seconds'
  where usuario_id = p_usuario;
  return 'reserved';
end;
$$;

create function public.radar_finalizar_pesquisa_gratuita(
  p_usuario uuid, p_pesquisa uuid, p_sucesso boolean
) returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.radar_pesquisa_gratuita
  set concluida_em = case when p_sucesso then now() else null end,
      reservada_ate = now()
  where usuario_id = p_usuario and pesquisa_id = p_pesquisa
    and concluida_em is null and reservada_ate > now();
  return found;
end;
$$;

revoke all on function public.radar_reservar_pesquisa_gratuita(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.radar_finalizar_pesquisa_gratuita(uuid, uuid, boolean) from public, anon, authenticated;
grant select, insert, update on public.radar_pesquisa_gratuita to service_role;
grant execute on function public.radar_reservar_pesquisa_gratuita(uuid, uuid, jsonb) to service_role;
grant execute on function public.radar_finalizar_pesquisa_gratuita(uuid, uuid, boolean) to service_role;

commit;

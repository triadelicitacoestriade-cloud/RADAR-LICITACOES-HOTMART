begin;
create table public.radar_admin_bloqueios (
  usuario_id uuid primary key references auth.users(id) on delete cascade
);
create table public.radar_admin_config (
  id boolean primary key default true check (id),
  mensagem_suporte text not null check (length(mensagem_suporte) <= 500)
);
create table public.radar_admin_auditoria (
  id bigint generated always as identity primary key,
  administrador uuid not null,
  acao text not null,
  usuario uuid,
  ocorrido_em timestamptz not null default now()
);

alter table public.radar_admin_bloqueios enable row level security;
alter table public.radar_admin_config enable row level security;
alter table public.radar_admin_auditoria enable row level security;
revoke all on public.radar_admin_bloqueios, public.radar_admin_config, public.radar_admin_auditoria from public, anon, authenticated;
grant select, insert, delete on public.radar_admin_bloqueios to service_role;
grant select, insert, update on public.radar_admin_config to service_role;
grant select, insert on public.radar_admin_auditoria to service_role;

create function public.radar_admin_usuarios(p_email text)
returns table (id uuid, email text, criado_em timestamptz, confirmado_em timestamptz, bloqueado boolean)
language sql stable security definer set search_path = ''
as $$
  select u.id, u.email::text, u.created_at, u.email_confirmed_at, b.usuario_id is not null
  from auth.users u
  left join public.radar_admin_bloqueios b on b.usuario_id = u.id
  where p_email = '' or lower(u.email) = p_email
  order by u.created_at desc limit 50;
$$;

create function public.radar_admin_alterar(
  p_admin uuid, p_acao text, p_usuario uuid, p_mensagem text
) returns void
language plpgsql set search_path = ''
as $$
begin
  if p_acao = 'bloquear' and p_usuario <> p_admin then
    insert into public.radar_admin_bloqueios values (p_usuario) on conflict do nothing;
  elsif p_acao = 'desbloquear' and p_usuario <> p_admin then
    delete from public.radar_admin_bloqueios where usuario_id = p_usuario;
  elsif p_acao = 'configurar' and p_usuario is null then
    insert into public.radar_admin_config (id, mensagem_suporte) values (true, p_mensagem)
    on conflict (id) do update set mensagem_suporte = excluded.mensagem_suporte;
  else
    raise exception 'Operação inválida';
  end if;
  insert into public.radar_admin_auditoria (administrador, acao, usuario)
  values (p_admin, p_acao, p_usuario);
end;
$$;

revoke all on function public.radar_admin_usuarios(text) from public, anon, authenticated;
revoke all on function public.radar_admin_alterar(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function public.radar_admin_usuarios(text), public.radar_admin_alterar(uuid,text,uuid,text) to service_role;
commit;

create table public.radar_checkout (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  plano text not null check (plano in ('mensal', 'trimestral', 'anual')),
  mp_id text unique,
  criando boolean not null default false,
  encerrado boolean not null default false
);

create unique index radar_checkout_aberto
  on public.radar_checkout (usuario_id) where not encerrado;

create table public.radar_pagamentos (
  pagamento_id text primary key,
  checkout_id uuid not null references public.radar_checkout(id) on delete cascade,
  atualizado_em timestamptz not null,
  acesso_ate timestamptz,
  estornado boolean not null
);

create index radar_pagamentos_checkout on public.radar_pagamentos (checkout_id);

alter table public.radar_checkout enable row level security;
alter table public.radar_pagamentos enable row level security;
revoke all on public.radar_checkout, public.radar_pagamentos from public, anon, authenticated;
grant select, insert, update on public.radar_checkout, public.radar_pagamentos to service_role;

create function public.radar_tem_pagamento(p_usuario uuid)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.radar_pagamentos p
    join public.radar_checkout c on c.id = p.checkout_id
    where c.usuario_id = p_usuario and not p.estornado and p.acesso_ate > now()
  );
$$;

create function public.radar_registrar_pagamento(
  p_pagamento text, p_checkout uuid, p_atualizado timestamptz,
  p_acesso_ate timestamptz, p_estornado boolean
)
returns void
language sql security invoker set search_path = ''
as $$
  insert into public.radar_pagamentos values (
    p_pagamento, p_checkout, p_atualizado, p_acesso_ate, p_estornado
  )
  on conflict (pagamento_id) do update
    set atualizado_em = excluded.atualizado_em,
        acesso_ate = excluded.acesso_ate,
        estornado = excluded.estornado
    where radar_pagamentos.checkout_id = excluded.checkout_id
      and (radar_pagamentos.atualizado_em < excluded.atualizado_em
        or (radar_pagamentos.atualizado_em = excluded.atualizado_em and excluded.estornado));
$$;

revoke all on function public.radar_tem_pagamento(uuid) from public, anon, authenticated;
revoke all on function public.radar_registrar_pagamento(text, uuid, timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.radar_tem_pagamento(uuid) to service_role;
grant execute on function public.radar_registrar_pagamento(text, uuid, timestamptz, timestamptz, boolean) to service_role;

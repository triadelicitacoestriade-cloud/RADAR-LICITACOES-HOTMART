begin;
create table public.radar_hotmart_eventos (
  origem text not null default 'hotmart' check (origem = 'hotmart'),
  evento_id text primary key,
  tipo text not null,
  ocorrido_em timestamptz not null,
  recebido_em timestamptz not null default now(),
  resultado text not null check (resultado in ('registrado', 'ignorado')),
  produto text not null,
  oferta text,
  transacao text,
  assinante text,
  email text,
  pago_ate timestamptz
);
create index radar_hotmart_email_idx on public.radar_hotmart_eventos (produto, email);
create index radar_hotmart_transacao_idx on public.radar_hotmart_eventos (produto, transacao);
alter table public.radar_hotmart_eventos enable row level security;
revoke all on public.radar_hotmart_eventos from public, anon, authenticated;
grant select, insert on public.radar_hotmart_eventos to service_role;

create function public.radar_hotmart_acesso(p_email text, p_produto text)
returns timestamptz
language sql stable set search_path = ''
as $$
  select max(a.pago_ate)
  from public.radar_hotmart_eventos a
  where a.email = p_email and a.produto = p_produto
    and a.resultado = 'registrado' and a.tipo = 'PURCHASE_APPROVED'
    and a.pago_ate > now()
    and not exists (
      select 1 from public.radar_hotmart_eventos r
      where r.produto = a.produto and r.transacao = a.transacao
        and r.oferta = a.oferta and r.resultado = 'registrado'
        and r.tipo in ('PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK')
    );
$$;
revoke all on function public.radar_hotmart_acesso(text,text) from public, anon, authenticated;
grant execute on function public.radar_hotmart_acesso(text,text) to service_role;
commit;

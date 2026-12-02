# Radar de Licitações — Tríade V3.0 (TESTE)

## O que está pronto
- Tela de login com autenticação Supabase Auth; conta da proprietária gratuita quando o perfil no Supabase for `proprietaria`.
- API `/api/pncp` protegida por token e consulta administrativa de perfil ou assinatura ativa e não vencida.
- Pesquisa, filtros, CSV e PDF da V2.3 preservados.
- Página comercial pública, três planos recorrentes e checkout autenticado. O acesso é liberado com a confirmação do pagamento.


## Variáveis de ambiente da Vercel — TESTE e Production

O Radar de Licitações utiliza o Supabase para autenticação e controle de acesso.

As seguintes variáveis devem estar configuradas na Vercel:

1. `SUPABASE_URL`: URL do projeto Supabase.
2. `SUPABASE_PUBLISHABLE_KEY`: chave pública `sb_publishable_` utilizada na autenticação dos usuários.
3. `SUPABASE_SECRET_KEY`: chave administrativa `sb_secret_` utilizada exclusivamente pelo servidor.

### Ambientes

- **Preview — branch TESTE:** utilizado para testes e validação das alterações.
- **Production — branch main:** utilizado pela versão oficial do Radar.

As três variáveis devem estar disponíveis no respectivo ambiente.

### Segurança

- Nunca inserir `SUPABASE_SECRET_KEY` no GitHub, HTML, JavaScript do navegador ou qualquer código público.
- A chave administrativa deve ser acessada somente pelas funções do servidor no diretório `api/`.
- Nas consultas administrativas ao Supabase, a chave `sb_secret_` é enviada pelo cabeçalho `apikey`, sem utilizá-la como token `Authorization: Bearer`.
- O servidor verifica o perfil do usuário na tabela `profiles` e a situação da assinatura na tabela `assinaturas`.
- O perfil `proprietaria` possui acesso independentemente de assinatura paga.
- Os demais usuários precisam possuir assinatura ativa e não vencida.
- Não desativar as políticas de segurança RLS para permitir acesso público às tabelas.
- Alterações nas variáveis da Vercel exigem uma nova implantação para entrar em vigor.

### Publicação

Todas as alterações devem ser testadas inicialmente na branch `TESTE`.

A branch `main` somente deve ser atualizada após a validação da autenticação, autorização e funcionalidades principais.

## Testes antes da publicação
1. Aplicar a migração de recorrência ao Supabase de teste e usar um deploy Preview da branch TESTE.
2. Verificar que `/api/pncp?dataFinal=20261119&pagina=1` sem token retorna HTTP 401, sem dados.
3. Fazer login com conta proprietária **que tenha senha definida no Supabase Auth**, confirmar busca normal e geração do PDF.
4. Criar conta cliente de teste sem assinatura: o login autentica a conta, mas a API responde HTTP 403 até o pagamento ser aprovado.
5. Revisar tratamento de recuperação de senha, proteção contra abuso, rate limiting, contas de cliente e cobrança antes de lançar.

## Ainda não implementado
- Recuperação completa de senha via redirecionamento autenticado, e-mails de produção e confirmação.
- Painel administrativo, termos e política de privacidade/LGPD, controles antiabuso.
- Hospedagem apta ao uso comercial: Vercel Hobby não permite produção comercial.

**Não fazer merge na main nem cobrar clientes nesta versão.**

## Validação de recorrência no Preview

Execute os testes com APIs simuladas usando "node --test tests/*.test.js".

- Aplique `supabase/migrations/202611260001_radar_recorrencia.sql` no Supabase de teste que já contém `profiles` e `assinaturas`.
- Configure `RADAR_PUBLIC_URL` com o endereço HTTPS do Preview, `MERCADOPAGO_ACCESS_TOKEN` com a credencial da integração de teste e `MP_WEBHOOK_SECRET` com a chave de assinatura dos eventos. Autorize a URL de redirecionamento do cadastro no Supabase Auth.
- No Mercado Pago, aponte o webhook para `/api/mercadopago-webhook` no Preview. Ative os eventos de pagamento e pagamento recorrente autorizado (`payment` e `subscription_authorized_payment`).
- Com contas de teste distintas, confirme os três valores e periodicidades no checkout. Após a aprovação, use **Verificar acesso** e confirme que o Radar e a API de pesquisa são liberados. Verifique uma notificação repetida, um pagamento recusado e um estorno.
- Se a criação do checkout sofrer uma falha de resultado incerto, o Radar procura a contratação existente pelo e-mail da conta e pela referência única. Se ela não aparecer nas próximas tentativas, confira essa referência no Mercado Pago antes de encerrar o registro pendente no Supabase.

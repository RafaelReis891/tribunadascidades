# Configuração do Asaas para a loja do Tribuna

A loja usa Pix convencional. O anunciante escolhe um plano e a quantidade, gera o Pix e acompanha a compra em **Tickets de compra**. A liberação acontece quando o servidor consulta o Asaas e encontra o estado RECEIVED. O estado CONFIRMED ainda pode representar um saldo bloqueado, por isso fica como **Em processamento**. [Referência de cobranças Pix](https://docs.asaas.com/reference/criar-nova-cobranca)

## 1. Abra uma conta Sandbox

1. Acesse [Asaas Sandbox](https://sandbox.asaas.com/) e crie uma conta de testes. O cadastro é separado do [Asaas de produção](https://www.asaas.com/).
2. Depois de entrar no Sandbox, procure **Integrações → Chaves de API**. Crie uma chave identificada como Tribuna Sandbox. Se a interface mudar, siga a localização indicada no guia oficial.
3. Copie a chave para o gerenciador de segredos. Ela será usada no Supabase. Use contatos autorizados e dados aceitos pelo ambiente de testes. [Sandbox Asaas](https://docs.asaas.com/docs/sandbox) · [Chaves de API](https://docs.asaas.com/docs/chaves-de-api)

## 2. Prepare um projeto Supabase de testes

1. Abra o [Dashboard do Supabase](https://supabase.com/dashboard) e selecione um projeto de homologação. Ele precisa ter o esquema de classificados até a atualização 008. Em sua cópia local do portal, aponte config/supabase.js para a URL e a chave pública desse projeto.
2. No **SQL Editor**, aplique [009_loja_classificados_pix.sql](supabase/migrations/manual/009_loja_classificados_pix.sql). Ela adiciona catálogo, pedidos, itens, licenças temporárias e eventos. As vagas de contrato já existentes continuam disponíveis durante sua vigência.
3. Por **Table Editor → classified_shop_products**, confira preço, nome, categoria e duração. Os quatro planos de 30 dias começam **desativados**. O preço inicial de exemplo é 1000 centavos por vaga. Ative os planos desejados em active para testá-los. Para outros períodos, crie uma linha por categoria e duração.
4. Aplique [010_admin_planos_loja.sql](supabase/migrations/manual/010_admin_planos_loja.sql) para gerenciar os planos no painel e [011_renovacao_licenca_anunciante.sql](supabase/migrations/manual/011_renovacao_licenca_anunciante.sql) para habilitar a renovação da conta. Em **Configurações → Renovação de licença**, informe o preço e ative os períodos que deseja oferecer. Os quatro períodos começam desativados.

## 3. Publique as duas Edge Functions no Supabase

**Faça esta etapa antes de cadastrar o webhook no Asaas.** Se o formulário do Asaas já estiver aberto, deixe-o sem salvar por enquanto.

1. No painel do Supabase, abra o **projeto de testes → Project Settings → General** e copie o **Reference ID**. Ele também aparece no endereço do painel, depois de `/project/`.
2. Abra o PowerShell na pasta do Tribuna. Rode os comandos abaixo e cole o Reference ID quando o PowerShell pedir. A referência precisa ser informada de novo se você abrir outro terminal. Se o login abrir o navegador, conclua a autenticação e volte ao terminal.

```powershell
cd C:\projetos\tribuna-das-cidades
$tribunaProjectRef = (Read-Host 'Cole o Reference ID do projeto Supabase de testes').Trim()
if ($tribunaProjectRef -notmatch '^[a-z0-9]{20}$') { throw 'Reference ID inválido. Copie o valor no painel do Supabase.' }
npx.cmd supabase login
npx.cmd supabase functions deploy classified-shop "--remote=$tribunaProjectRef" --use-api --no-verify-jwt
npx.cmd supabase functions deploy asaas-classified-webhook "--remote=$tribunaProjectRef" --use-api --no-verify-jwt
```

Os comandos criam ou atualizam as funções com os arquivos do repositório. O parâmetro `--use-api` permite publicar sem Docker e inclui o módulo compartilhado em `supabase/functions/_shared/`. O checkout valida a sessão do anunciante e o webhook valida o token do Asaas dentro da própria função. [Publicação pelo CLI](https://supabase.com/docs/guides/functions/quickstart)

3. Volte ao Supabase, abra **Edge Functions** e verifique se aparecem **classified-shop** e **asaas-classified-webhook**. Abra **asaas-classified-webhook** e copie a **Endpoint URL**. Ela tem o formato abaixo. Se a função ainda não aparecer, confira a saída do comando de publicação e o projeto selecionado.

```text
https://REFERENCIA_DO_PROJETO_DE_TESTES.supabase.co/functions/v1/asaas-classified-webhook
```

## 4. Configure os Secrets e cadastre o webhook no Asaas

1. No **Asaas Sandbox → Integrações → Webhooks**, abra **Adicionar Webhook**. No campo **Token de autenticação**, clique em **Gerar token** e copie o valor. Mantenha o formulário aberto.
2. Em outra aba, abra **Supabase → Edge Functions → Secrets** no mesmo projeto de testes e salve as três variáveis abaixo. Se você já cadastrou um token dedicado no Supabase, use esse mesmo valor no formulário do Asaas. A chave de API e o token são valores diferentes. [Variáveis de ambiente das Edge Functions](https://supabase.com/docs/guides/functions/secrets)

| Secret | Valor no teste |
| --- | --- |
| `ASAAS_ENV` | `sandbox` |
| `ASAAS_API_KEY` | Chave de API gerada no Asaas Sandbox na etapa 1 |
| `ASAAS_WEBHOOK_TOKEN` | O mesmo token do campo **Token de autenticação** do webhook |

3. Volte ao formulário do Asaas e preencha os campos.

| Campo no Asaas | Valor |
| --- | --- |
| Este webhook ficará ativo? | **Sim** |
| Nome do webhook | `TribunaWhook` |
| URL do webhook | **Endpoint URL** da função **asaas-classified-webhook**, copiada na etapa 3 |
| E-mail | Um e-mail que você acompanha para receber alertas de erro |
| Versão da API | **v3** |
| Token de autenticação | O mesmo valor salvo em `ASAAS_WEBHOOK_TOKEN` |
| Tipo de envio | **Não sequencial** |
| Fila de sincronização ativada? | **Sim** |
| Adicionar eventos | **Cobranças**, com os eventos listados abaixo |

```text
PAYMENT_CREATED
PAYMENT_UPDATED
PAYMENT_CONFIRMED
PAYMENT_RECEIVED
PAYMENT_OVERDUE
PAYMENT_DELETED
PAYMENT_RESTORED
PAYMENT_REFUNDED
PAYMENT_PARTIALLY_REFUNDED
PAYMENT_REFUND_IN_PROGRESS
PAYMENT_REFUND_DENIED
```

4. Salve o webhook. Confira a primeira entrega no histórico do Asaas e em **Supabase → Edge Functions → asaas-classified-webhook → Logs** ao executar a compra de teste da próxima etapa. Um acesso à URL pela barra do navegador pode retornar **405**, pois a função recebe notificações por **POST**. [Criar webhook no painel Asaas](https://docs.asaas.com/docs/criar-novo-webhook-pela-aplicacao-web) · [Eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas)

## 5. Faça a primeira compra de teste

1. Cadastre um anunciante de teste no Tribuna, confirme a conta se necessário e faça login em **Área do anunciante**. Uma conta aguardando aprovação pode usar a loja. A suspensão impede compras e publicação.
2. Abra **Loja e compras**. Escolha **Imóveis · 30 dias**, adicione quatro vagas e confirme o total de R$ 40,00 se o preço unitário for R$ 10,00.
3. Preencha o documento do pagador aceito no Sandbox e clique em **Gerar Pix**. O documento é enviado para o Asaas ao criar ou localizar o pagador e fica fora do banco da loja.
4. Confira QR Code, Pix copia e cola e ticket **Aguardando Pix**. As vagas ainda devem estar zeradas. Se a emissão falhar, abra o ticket. Use **Atualizar situação** e, quando disponível, **Continuar emissão do Pix** para retomar o mesmo pedido.
5. No painel Sandbox, abra a cobrança criada e use a opção de confirmar pagamento. Ela simula o recebimento sem movimentar dinheiro. Aguarde o webhook e confira **Pago** no ticket. Depois volte a **Meus anúncios** e confirme as quatro vagas e o limite de publicação. [Confirmação de cobrança no Sandbox](https://docs.asaas.com/docs/como-adicionar-dinheiro-para-testes)
6. No ticket pago, clique em **Renovar com Pix**. A loja mantém os planos e quantidades do pedido e mostra os preços atuais. Se a licença estiver vigente, o período comprado começa no vencimento atual do pacote. Se estiver vencida, começa na confirmação. Uma compra nova adiciona vagas simultâneas em vez de renovar as antigas.
7. Para testar a prorrogação automática, aplique [015_renovacao_sandbox_homologacao.sql](supabase/migrations/manual/015_renovacao_sandbox_homologacao.sql) no Supabase de homologação. No SQL Editor desse projeto, cadastre o anunciante de teste, substituindo o e-mail do exemplo:

```sql
insert into classified_testing.account_renewals (client_id)
select id
from public.classified_clients
where email = 'anunciante-teste@example.com'
  and status = 'active'
on conflict (client_id) do nothing;
```

8. Use uma conta de teste já liberada, com pelo menos uma vaga concedida pelo admin, e abra **Painel do anunciante → Renovar licença**. Gere um novo Pix e confirme-o no Sandbox. Confira o ticket **Pago**, a nova validade no painel e se a vaga voltou a permitir publicação. Pedidos de teste já conciliados antes da habilitação não são reaplicados. Se houver estorno de uma renovação já aplicada, o ticket fica **Em revisão** para ajuste administrativo da data.
7. Siga o [checklist de homologação](ASAAS_TESTING.md), incluindo estorno, vencimento e reenvio do mesmo evento.

Se um pedido ficar reservado depois de uma falha incerta do Asaas, o sistema busca a cobrança pela referência do pedido antes de qualquer nova tentativa. Quando o Asaas ainda não confirma se criou a cobrança, a reserva fica bloqueada. Confira o ticket e os logs. Se for preciso recuperar manualmente, confirme na conta Asaas que a referência ainda não tem cobrança antes de liberar a reserva no projeto de testes. Nunca libere vagas manualmente com base apenas em um QR Code emitido.

## 6. Preparação para produção

1. Crie e valide a conta no [Asaas de produção](https://www.asaas.com/), incluindo os dados e documentos exigidos para habilitar o recebimento.
2. No projeto Supabase de produção, aplique a migração, mantenha os planos desativados, configure ASAAS_ENV como production e gere uma chave e um token novos nesse ambiente. A função seleciona a URL oficial de produção a partir dessa configuração.
3. Publique as funções e cadastre o webhook de produção apontando para o projeto Supabase de produção. Use projetos separados para Sandbox e produção. Vagas Sandbox são válidas no banco de homologação para testar o fluxo completo.
4. Valide valores, catálogo, permissão de acesso, tratamento de falhas, auditoria e procedimentos de estorno. Ative os planos e publique o portal somente depois da aprovação da homologação. [Ambientes da API](https://docs.asaas.com/reference/comece-por-aqui)

Em um estorno total, a licença originada naquela compra é revogada. Um estorno parcial ou em andamento sinaliza **Em revisão** para tratamento pelo Tribuna. Os anúncios continuam cadastrados e voltam a aparecer se houver vagas vigentes suficientes. As vagas mais antigas em uso têm prioridade na vitrine.

## 7. Pix Automático e notificações

Nesta versão, cada compra ou renovação exige pagamento pelo anunciante. Uma assinatura com Pix pode gerar cobranças periodicamente. Para debitar automaticamente, é necessário o **Pix Automático** e a autorização expressa do pagador.

Os requisitos do Asaas incluem conta Pessoa Jurídica aprovada, sem pendências, com CNPJ ativo pelo prazo exigido e sem restrições no Pix. Consulte a elegibilidade atual da conta. Na futura integração, será preciso registrar a autorização, ouvir os eventos de ativação, recusa e cancelamento e reconciliar cada pagamento com a licença. A validade da vaga pode ser diferente da periodicidade da cobrança. [Pix Automático](https://docs.asaas.com/docs/pix-automatico) · [Critérios de elegibilidade](https://docs.asaas.com/docs/faq-2)

A view classified_shop_notice_candidates oferece candidatos a lembretes 7, 3 e 1 dia antes do vencimento e no dia em que a licença expira. Um processo futuro pode deduplicar por notice_key e ligar esses eventos a e-mail ou WhatsApp. O checkout registra falhas e mudanças de situação. A recorrência e o envio externo de notificações ainda não estão habilitados.

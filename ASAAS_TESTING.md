# Checklist de homologação da loja Pix

Use o [guia de configuração](ASAAS_SETUP.md) e um projeto Supabase de teste ligado ao Asaas Sandbox. Marque as etapas conforme validar no ambiente de homologação.

## Catálogo, carrinho e permissões

- [ ] Visitante sem sessão vê orientação para entrar e o endpoint de checkout responde 401.
- [ ] A conta A vê só os próprios pedidos e licenças. Tentar ler, consultar ou retomar pelo ID de outra conta falha.
- [ ] Inserir pedido, gravar status pago, aplicar evento ou criar licença diretamente pelo navegador falha.
- [ ] Planos inativos ficam fora da loja. ID inválido, plano repetido, quantidade zero, negativa, fracionária ou maior que 50 é recusado.
- [ ] Quatro vagas de R$ 10,00 totalizam R$ 40,00. Alterar o preço em uma requisição ou na tela não altera o valor calculado no banco.
- [ ] Conta suspensa não cria nem retoma cobranças novas. O painel administrativo continua podendo controlar vagas manuais.

## Pix e tickets

- [ ] Emita uma cobrança para um anunciante de teste sem vagas manuais. Confira QR Code, copia e cola, total e data de expiração.
- [ ] Abra o ticket em uma nova sessão. A mesma cobrança reaparece.
- [ ] Envie o mesmo checkout duas vezes com a mesma chave. Confirme um pedido e uma cobrança. Simule falha depois da criação e confirme a recuperação por referência sem criar uma segunda cobrança.
- [ ] Antes do pagamento, o ticket mostra **Aguardando Pix** e nenhuma vaga é liberada.
- [ ] Simule vencimento e cancelamento. A situação do ticket muda e nenhuma vaga é liberada.
- [ ] Desative temporariamente a chave Sandbox e confirme que a loja exibe erro compreensível e preserva o ticket para acompanhamento.
- [ ] Restaure a chave do Sandbox e concilie o mesmo ticket, sem duplicar cobrança.

## Webhook e liberação

- [ ] Evento sem token ou com token inválido retorna 401.
- [ ] Evento autenticado é conferido por consulta à API do Asaas. Referência, ID, cliente, ambiente, valor e tipo Pix precisam corresponder.
- [ ] Um pagamento em CONFIRMED aparece **Em processamento** e ainda fica sem vagas.
- [ ] Simule RECEIVED. Confira ticket **Pago**, itens, início e vencimento. Para quatro vagas pagas, a quinta publicação sem capacidade adicional deve falhar.
- [ ] Reenvie o webhook original e rode **Atualizar situação** várias vezes. A mesma cobrança gera um único período por item.
- [ ] Faça a conciliação de um pagamento após perder o webhook de propósito. A consulta pelo ticket recupera o estado efetivo.
- [ ] Confira o registro em classified_shop_events sem CPF, Pix copia e cola, token ou conteúdo bruto do webhook.
- [ ] Teste estorno total. O ticket aparece **Estornado**, as vagas são revogadas e o cadastro dos anúncios continua acessível ao anunciante.
- [ ] Teste estorno parcial, caso disponível no cenário Sandbox. O ticket indica **Em revisão** para tratamento pelo Tribuna.

## Vigência e compatibilidade

- [ ] Compra nova de outra categoria libera vagas somente nessa categoria.
- [ ] Escolha **Renovar com Pix** em um ticket vigente. O novo período começa no fim do atual e a quantidade não dobra.
- [ ] Renove um pacote vencido. O novo período começa após a confirmação.
- [ ] No projeto de testes, simule o fim da validade por dados de teste e consulte a vitrine. Anúncios excedentes ficam ocultos. Um contrato manual vigente continua oferecendo a sua capacidade.
- [ ] Oferta de comércio vencida continua fora da vitrine, inclusive com vagas disponíveis.
- [ ] Teste com celular e computador. Confira filtros, botões, menu e navegação até os tickets.
- [ ] Confira que a view de lembretes retorna os intervalos previstos e que nenhuma mensagem externa é disparada.

## Liberação para produção

- [ ] Checklist executado em Sandbox e aprovado pelo responsável pelo Tribuna.
- [ ] Ambientes e credenciais separados. O repositório e o navegador não contêm chaves privadas.
- [ ] Catálogo, preços e duração revisados antes de ativar os planos.
- [ ] Webhook monitorado e procedimento definido para pagamentos em revisão, estornos e pedidos com cobrança incerta.

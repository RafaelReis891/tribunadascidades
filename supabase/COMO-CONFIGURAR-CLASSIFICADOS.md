# Configuração inicial dos classificados

1. No painel do Supabase, abra **SQL Editor** e execute [001_classificados_base.sql](migrations/manual/001_classificados_base.sql).
2. Abra `/classificados/cadastro.html` no site e crie sua própria conta de administrador. Confirme o e-mail se o Supabase solicitar.
3. No SQL Editor, encontre o UUID da sua conta:

   ```sql
   select user_id, email from public.classified_clients where email = 'SEU-EMAIL';
   ```

4. Promova essa conta ao papel de administrador, usando o UUID retornado:

   ```sql
   update public.classified_profiles
   set role = 'admin'
   where id = 'UUID-DA-SUA-CONTA';
   ```

5. Acesse `/admin/classificados-admin.html` com esse e-mail e senha. Os cadastros dos anunciantes aparecerão como aguardando liberação. Defina as vagas de cada categoria, uma data de validade e mude o acesso para **Liberado**.
6. O anunciante acessa `/classificados/cliente.html`. Pode publicar até o limite contratado e editar ou substituir os próprios anúncios. Ao vencer o prazo, os anúncios deixam de aparecer publicamente; ao reduzir vagas, os anúncios excedentes são mantidos como rascunhos.

Os clientes se cadastram em `/classificados/cadastro.html`. A conta começa pendente e não pode publicar até ser liberada no painel geral.

## Atualizações em bancos existentes

Use os arquivos abaixo somente quando a funcionalidade correspondente ainda estiver pendente. A base atual já incorpora partes desses scripts. Confira a sequência e as dependências na [lista de migrações](migrations/README.md).

### Logo, fotos e imóveis

Se o banco já estava configurado, execute [003_classificados_fotos_logo.sql](migrations/manual/003_classificados_fotos_logo.sql) no SQL Editor para adicionar a logo do anunciante e a galeria de até seis fotos por anúncio. Em uma instalação nova, use a versão atualizada de [001_classificados_base.sql](migrations/manual/001_classificados_base.sql) e não precisa executar a migração separada.

Se o banco ainda usa o gatilho antigo de fotos, aplique [002_classificados_filtros_imoveis.sql](migrations/manual/002_classificados_filtros_imoveis.sql) antes de [003_classificados_fotos_logo.sql](migrations/manual/003_classificados_fotos_logo.sql). Se a vitrine de comércios já estiver ativa, confira antes a versão do gatilho para preservar o tratamento dos campos de ofertas. Anúncios antigos continuam aparecendo; edite-os no painel do anunciante para preencher cidade, bairro, tipo e preço numérico e incluí-los nesses filtros.

Se anúncios continuarem aparecendo depois do vencimento ou suspensão do cliente, execute [006_classificados_vigencia.sql](migrations/manual/006_classificados_vigencia.sql) no SQL Editor e publique os arquivos atualizados do site. A migração atualiza a regra de validade usando a data de São Paulo, recria as políticas de leitura e instala a função usada pelo catálogo. O catálogo sempre verifica status ativo e prazo vigente, inclusive quando um administrador está logado. Os anúncios ficam ocultos, sem apagar os dados; ao renovar o contrato, voltam a aparecer se ainda estiverem publicados.

Para cadastrar motos separadas de carros, execute [004_classificados_motos_eletricas.sql](migrations/manual/004_classificados_motos_eletricas.sql) no SQL Editor. Depois disso, a categoria Motos Elétricas aparece nos menus e nos limites de vagas dos clientes.

### Vitrine de comércios e ofertas

Se o banco já está configurado, execute [005_classificados_comercios.sql](migrations/manual/005_classificados_comercios.sql) no SQL Editor. A vitrine de comércio inclui filtros por produto/categoria, anunciante, cidade e faixa de preço, além de ordenação por preço e ofertas. Os anúncios aceitam preço promocional, preço normal e data final da oferta.

Para carregar os exemplos, desative temporariamente a confirmação de e-mail em **Authentication → Sign In / Providers → Email**. Crie três contas em `/classificados/cadastro.html` com estes endereços (use uma senha de demonstração que você possa guardar):

- `mercado.demo@tribunadascidades.test` — Mercado Bom Vizinho (DEMO)
- `padaria.demo@tribunadascidades.test` — Padaria Pão da Praça (DEMO)
- `casaecia.demo@tribunadascidades.test` — Casa & Cia Mogi (DEMO)

Em seguida, execute [demo-comercios.sql](seeds/demo-comercios.sql) no SQL Editor. Ele ativa essas contas por 90 dias, libera quatro vagas de comércio por cliente e cria 12 produtos demonstrativos. Os produtos e preços são fictícios; as imagens são URLs ilustrativas externas. Para operar com anunciantes reais, substitua os exemplos por dados e fotos autorizados.

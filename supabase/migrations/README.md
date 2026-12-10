# Migrações do Supabase

Os SQLs históricos ficam em [manual/](manual/). Eles foram aplicados pelo SQL Editor e receberam números para indicar a ordem de referência. A numeração leva em conta as dependências entre os arquivos e as orientações de instalação. O histórico do Git reúne várias dessas mudanças no mesmo commit.

| Arquivo original | Arquivo atual | Pré-requisito |
| --- | --- | --- |
| classificados.sql | [001_classificados_base.sql](manual/001_classificados_base.sql) | Projeto Supabase com Auth e Storage |
| classificados-filtros-imoveis.sql | [002_classificados_filtros_imoveis.sql](manual/002_classificados_filtros_imoveis.sql) | Base de classificados |
| classificados-fotos-logo.sql | [003_classificados_fotos_logo.sql](manual/003_classificados_fotos_logo.sql) | Base e campos do filtro de imóveis |
| classificados-motos-eletricas.sql | [004_classificados_motos_eletricas.sql](manual/004_classificados_motos_eletricas.sql) | Base de classificados |
| classificados-comercios.sql | [005_classificados_comercios.sql](manual/005_classificados_comercios.sql) | Base e atualização de fotos e logo em instalações antigas |
| classificados-vigencia-anuncios.sql | [006_classificados_vigencia.sql](manual/006_classificados_vigencia.sql) | Base com os campos de ofertas, fotos, imóveis e validade |
| portal.sql | [007_portal_configuracoes.sql](manual/007_portal_configuracoes.sql) | Base de classificados, tabelas existentes articles e ads e bucket news-images |
| Nova migração | [008_classificados_ofertas_vencidas.sql](manual/008_classificados_ofertas_vencidas.sql) | Catálogo de classificados com validade e campo offer_ends_at |
| Loja Pix | [009_loja_classificados_pix.sql](manual/009_loja_classificados_pix.sql) | Classificados com a atualização 008 aplicada |
| Gestão de planos | [010_admin_planos_loja.sql](manual/010_admin_planos_loja.sql) | Loja Pix com a migração 009 aplicada |
| Menu das categorias de matérias | [012_portal_menus_categorias.sql](manual/012_portal_menus_categorias.sql) | Configurações do portal com a migração 007 aplicada |
| Gerenciador de contas do portal | [013_admin_contas_portal.sql](manual/013_admin_contas_portal.sql) | Base de classificados e loja Pix |
| Categorias e vagas de comércio | [014_categorias_comercio.sql](manual/014_categorias_comercio.sql) | Gestão de planos (010) e menus de categorias (012) |
| Menu público com conteúdo | [020_menu_publico_com_conteudo.sql](manual/020_menu_publico_com_conteudo.sql) | Menu de Classificados no banco (017) |

A base 001 disponível no repositório já incorpora mudanças feitas depois da primeira instalação. Em bancos existentes, consulte o [guia de classificados](../COMO-CONFIGURAR-CLASSIFICADOS.md) e confira se a mudança realmente está pendente antes de usar o SQL Editor. Os scripts 003 e 005 redefinem o gatilho de validação dos anúncios. Quando ambos forem necessários, a atualização de comércios vem depois da de fotos. Os scripts de demonstração em [seeds/](../seeds/) destinam-se a ambientes de demonstração.

## Novas migrações

No fluxo manual, crie o próximo arquivo numerado em manual/, documente o pré-requisito e aplique o SQL uma vez no ambiente correto pelo SQL Editor. Registre quais ambientes receberam a mudança.

Para adotar o Supabase CLI futuramente, compare primeiro o esquema implantado com o histórico remoto e defina uma linha de base. Mantenha em supabase/migrations/ apenas os arquivos que farão parte desse fluxo com versões reais do CLI, normalmente geradas por supabase migration new. Os SQLs históricos ficam um nível abaixo para evitar que seus novos prefixos sejam tratados como versões pendentes. [Migrações no Supabase](https://supabase.com/docs/guides/deployment/database-migrations)


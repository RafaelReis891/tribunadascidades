# Tribuna das Cidades

Portal estático em HTML, CSS e JavaScript. O Supabase armazena notícias, categorias, vídeos, anúncios e classificados e cuida da autenticação dos painéis.

## Estrutura

```text
tribuna-das-cidades/
├── index.html                       Página inicial
├── pages/                           Categoria e leitura de notícia
├── admin/                           Notícias, publicidade, configurações e classificados
├── classificados/                   Vitrine, cadastro e área do anunciante
├── assets/
│   ├── css/                         Estilos do portal e dos painéis
│   ├── js/                          Código das páginas e módulos compartilhados
│   ├── images/                      Imagens locais
│   └── icons/                       Ícones das redes sociais
├── config/
│   └── supabase.js                  Configuração pública do cliente Supabase
├── supabase/
│   ├── migrations/manual/           SQLs históricos numerados para o SQL Editor
│   ├── seeds/                       Dados de demonstração
│   ├── functions/portal-weather/    Edge Function da previsão do tempo
│   └── config.toml                   Configuração da Edge Function
├── tools/                           Ferramentas de desenvolvimento
├── .htaccess                         Rotas antigas e proteção de arquivos no Apache
└── .env.local                        Variáveis locais ignoradas pelo Git
```

## Endereços e módulos

| Área | Endereço | Código principal |
| --- | --- | --- |
| Página inicial | / | assets/js/script.js e módulos portal-* |
| Categorias | /pages/categoria.html?cidade=... | assets/js/categoria.js |
| Matérias | /pages/noticia.html?id=... | assets/js/noticia.js |
| Editor de notícias | /admin/ | assets/js/admin.js |
| Configurações | /admin/portal-admin.html | assets/js/portal-admin.js |
| Contas e e-mails | /admin/portal-admin.html#portal-accounts-card | assets/js/portal-accounts.js |
| Publicidade | /admin/ads.html | assets/js/ads.js |
| Gestão de classificados | /admin/classificados-admin.html | assets/js/classificados-admin.js |
| Vitrine | /classificados/index.html?categoria=... | assets/js/classificados.js |
| Cadastro | /classificados/cadastro.html | assets/js/classificados-cadastro.js |
| Área do anunciante | /classificados/cliente.html | assets/js/classificados-cliente.js |
| Loja e tickets de compra | /classificados/loja.html | assets/js/classificados-loja.js |

A navegação pública usa assets/js/portal-public.js e assets/js/mobile-nav.js. O cliente do Supabase e a resolução de endereços compartilhados ficam em [config/supabase.js](config/supabase.js). Use ali somente a URL do projeto e a chave publishable ou anon. Guarde variáveis de desenvolvimento em .env.local e segredos da previsão no Supabase.

## Banco e integrações

Veja a [ordem, a correspondência e os pré-requisitos dos SQLs](supabase/migrations/README.md). A reorganização dos arquivos não é uma nova migração. Os arquivos históricos continuam destinados a execução manual quando a alteração ainda estiver pendente.

O portal usa as tabelas existentes articles e ads, o bucket news-images e o perfil administrativo dos classificados. O [guia dos classificados](supabase/COMO-CONFIGURAR-CLASSIFICADOS.md) explica o cadastro e a liberação de acesso. Em **Configurações**, administre categorias, vídeos, redes sociais, WhatsApp, cidade da previsão, GA4 e o intervalo da rotação de banners.

A previsão usa a [função portal-weather](supabase/functions/portal-weather/index.ts), com a configuração em [supabase/config.toml](supabase/config.toml). O secret PORTAL_WEATHER_USER_AGENT identifica o portal para o MET Norway e deve incluir um contato válido. A função é pública e usa o cache indicado pelo provedor. [Termos do MET Norway](https://docs.api.met.no/doc/TermsOfService) · [Publicação de Edge Functions](https://supabase.com/docs/guides/functions/deploy)

O GA4 usa o ID de medição do painel e é carregado após o consentimento. O compartilhamento editorial gera legenda, link e acesso à imagem para publicação manual nas redes. O portal usa **Veículos** para reunir os anúncios de carros e motos, com as categorias originais disponíveis como filtros.

Em **Publicidade**, a referência para os criativos é 728 × 90 no topo, 1300 × 190 entre notícias e 300 × 600 na lateral. A posição de meio usa o identificador histórico de rodapé. A vigência conta as datas de início e fim no horário de São Paulo, e a menor ordem tem prioridade. Um anúncio indicado como fixo ocupa a posição quando tem prioridade no período.

## Loja de anúncios e Pix

A loja libera vagas por categoria e período após o recebimento confirmado no Asaas. Veja [como configurar o Sandbox e o webhook](ASAAS_SETUP.md) e use o [checklist de homologação](ASAAS_TESTING.md) antes de disponibilizar o checkout.

## Publicação e conferência

O portal não usa build. Publique index.html, .htaccess e as pastas admin/, classificados/, pages/, assets/ e config/ na pasta pública do portal. Para publicação em um subdiretório como /tribunadascidades/, coloque o .htaccess na própria pasta tribunadascidades, ao lado de index.html. Mantenha .env.local, .git/, supabase/ e as ferramentas de desenvolvimento no ambiente de trabalho. Substitua os HTML antigos na hospedagem pelos novos diretórios para evitar cópias desatualizadas.

No Apache, o [.htaccess](.htaccess) precisa estar habilitado, com mod_rewrite e permissão para as diretivas usadas. As URLs antigas com e sem extensão são encaminhadas aos novos caminhos, preservando parâmetros como id e categoria. A rota curta /categoria/mogi-mirim também é encaminhada para a categoria correspondente. Se usar outro servidor, reproduza os redirecionamentos e as regras de proteção nele.

Em **Supabase → Authentication → URL Configuration**, mantenha a Site URL no endereço público do portal, incluindo o subdiretório quando houver. Inclua também o endereço público completo de `classificados/cliente.html` em **Redirect URLs**. O cadastro usa esse endereço para retornar à área do anunciante após a confirmação de e-mail.

Para ativar **Contas e e-mails**, aplique a [migração 013](supabase/migrations/manual/013_admin_contas_portal.sql) e publique a função Edge com `supabase functions deploy portal-accounts`. O convite usa o SMTP do Supabase e retorna à área do anunciante para definir uma senha. A função usa o endereço do sgames.site por padrão. Ao migrar de domínio, configure `PORTAL_ACCOUNT_REDIRECT_URL` nos segredos das Edge Functions com a nova URL completa de `classificados/cliente.html` e permita essa URL no Supabase Auth.

Para vincular categorias do menu a anúncios, aplique a [migração 014](supabase/migrations/manual/014_categorias_comercio.sql) antes de publicar os arquivos. Em **Configurações → Categorias do portal**, escolha **Classificados** para incluir o link no menu e o filtro em Comércios. A categoria cria um plano de 30 dias em rascunho. Em **Planos da loja**, defina o valor e a validade e marque **Disponível para compra**. O administrador também pode conceder vagas por categoria no painel **Classificados**. O slug `pet` reutiliza a categoria `pets` existente. As vagas dedicadas só permitem publicar na categoria comprada, e as vagas gerais continuam atendendo às subcategorias antigas.

Para a revisão manual, abra a página inicial, uma notícia por link novo e antigo, uma categoria pela rota curta e a vitrine com filtro. Confira o CSS e o JavaScript das páginas internas, o acesso aos painéis e o bloqueio HTTP de .env.local. O caminho da Edge Function não depende da reorganização do site.

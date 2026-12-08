# Tribuna das Cidades

Site estático em HTML, CSS e JavaScript, com Supabase para notícias, publicidade e classificados.

## Estrutura

```text
/
├── index.html, categoria.html, noticia.html   Páginas do portal
├── admin.html                                 Editor de notícias
├── ads.html                                   Gestão de publicidade
├── classificados*.html                        Vitrine e painéis de classificados
├── assets/
│   ├── css/site.css                           Estilos do portal e das páginas públicas
│   ├── css/admin.css                          Estilos isolados dos painéis administrativos
│   ├── js/                                    Aplicação, páginas e configuração do Supabase
│   └── images/                                Logos e imagens locais
├── supabase/                                  Esquema, migrações e dados de demonstração
└── tools/                                     Páginas auxiliares de diagnóstico
```

As páginas HTML permanecem na raiz para manter os endereços existentes. Os arquivos de interface agora ficam agrupados em `assets/`; atualize essa pasta junto com as páginas quando publicar uma versão.

## Páginas principais

- `index.html`: início e notícias recentes.
- `categoria.html`: listagem de notícias por categoria.
- `noticia.html`: leitura de uma notícia.
- `admin.html`: editor para criar notícias.
- `ads.html`: administração de espaços publicitários.
- `classificados.html?categoria=...`: vitrine pública de anúncios.
- `classificados-admin.html`: gestão de anunciantes, contratos e vagas.
- `classificados-cliente.html`: painel de cada anunciante.
- `classificados-cadastro.html`: entrada e solicitação de acesso.

## Supabase

O cliente público do Supabase está configurado em `assets/js/config.js`. Scripts SQL, migrações e instruções ficam em `supabase/`; aplique as migrações correspondentes no SQL Editor antes de usar os recursos que adicionam.

## Publicação

Não há etapa de build: publique os arquivos mantendo a estrutura relativa das pastas. A página `tools/teste-admin.html` é um utilitário manual e não faz parte do fluxo normal do portal.

## Melhorias do portal

Aplique [supabase/portal.sql](supabase/portal.sql) no SQL Editor antes de publicar os arquivos atualizados. A migração usa as tabelas existentes 'articles' e 'ads', o bucket público 'news-images' e a função 'classified_is_admin()' do esquema de classificados. Ela adiciona vínculos entre categorias e matérias sem excluir matérias, anúncios ou registros de classificados. O campo de categoria original das matérias antigas continua disponível, e os slugs editados continuam resolvendo para a mesma categoria. O endereço público de Veículos em Classificados reúne os anúncios das duas categorias existentes, que continuam disponíveis como filtros.

Entre no painel com a conta administrativa do Supabase Auth já usada em Classificados. Para autorizar uma nova conta, associe seu ID à função administrativa em 'classified_profiles', seguindo as instruções em [supabase/classificados.sql](supabase/classificados.sql). O login administrativo passa a ser exigido também no editor de notícias e na gestão de publicidade.

Em **Configurações**, informe os endereços de Facebook, Instagram e YouTube, o telefone comercial com DDI e DDD, a cidade e suas coordenadas, o Measurement ID do GA4 e o intervalo dos banners. Cadastre as categorias e os vídeos nessa mesma tela. A audiência só é medida após o aceite do leitor. O rodapé permite rever essa escolha.

Em **Publicidade**, cadastre os criativos de topo (728 × 90), meio da página (1300 × 190) e lateral (300 × 600). Os anúncios existentes mantêm os mesmos identificadores de posição. O antigo espaço de rodapé passa a aparecer entre as notícias. Datas de vigência são inclusivas no horário de São Paulo. A menor ordem aparece primeiro. Um anúncio marcado como fixo ocupa a posição quando tem prioridade no período.

### Previsão do tempo

Publique a Edge Function 'portal-weather' no mesmo projeto Supabase. O arquivo 'supabase/config.toml' define essa função como pública. Ela consulta apenas a cidade escolhida no painel e usa a API Locationforecast do MET Norway. Configure o secret 'PORTAL_WEATHER_USER_AGENT' com um texto que identifique o portal e inclua um endereço de contato válido. A integração usa o cache indicado pelo provedor. [Termos do MET Norway](https://docs.api.met.no/doc/TermsOfService) · [Publicação de Edge Functions](https://supabase.com/docs/guides/functions/deploy)

### Compartilhamento editorial

Ao publicar uma matéria, o painel gera legenda, link e acesso à imagem de capa para publicação assistida. A legenda aceita edição, hashtags e menções. O editor pode copiar o material para a conta do jornal e escolher qual rede abrir. A interface informa o resultado da cópia.

A publicação por API exigiria um serviço com armazenamento seguro de tokens e acompanhamento dos resultados. Para Facebook, é necessário um token da Página com permissão de publicação, como 'pages_manage_posts'. Para Instagram, é necessária uma conta profissional e permissão para publicação de conteúdo. A modalidade com Facebook Login exige uma Página vinculada. Instagram Login permite vinculação direta à conta profissional. O Instagram precisa conseguir acessar a URL pública da mídia. [Facebook Pages API](https://developers.secure.facebook.com/docs/graph-api/reference/page/feed) · [Instagram API](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api) · [Instagram Login](https://developers.facebook.com/docs/instagram/platform/instagram-api/changelog/)

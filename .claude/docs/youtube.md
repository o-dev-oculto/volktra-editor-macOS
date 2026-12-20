# Área YouTube

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## ÁREA YOUTUBE
Menu **YouTube** (seção "Canais"): abas Ideias, Lives, Painel, Upload, SEO, Engajamento e Conexões. Spec completa e fases em
`volktra-youtube-spec.md`. Código em **`interface\youtube\`** (backend) + `interface\publico\youtube.js`/`youtube.css` (tela).
- **Só APIs oficiais do Google** (`googleapis.com`: YouTube Data API v3, YouTube Analytics API, OAuth), via `fetch`.
  Proibido scraping, InnerTube (`youtubei/v1`) ou WebView do youtube.com.
- **Cada cliente usa as próprias credenciais** do Google Cloud (API key + OAuth Client "App para computador"), cadastradas
  na aba Conexões (tem o passo a passo). Nunca embutir credenciais no programa.
- Arquivos: `armazem.mjs` (SQLite nativo `node:sqlite`, precisa Node 22.13+), `cofre.mjs` (Chaveiro do macOS + AES),
  `cota.mjs`, `google.mjs` (cliente + erros por `reason`), `oauth.mjs` (loopback + PKCE + state), `servico.mjs` (conexões,
  tokens, testar credenciais), `rotas.mjs` (rotas `/api/youtube/*` e `/oauth/callback`). Testes: `npm test`
  (`node --test interface/youtube/testes`, HTTP simulado — nunca chamar o Google nos testes).
- Dados em **`~/Library/Application Support/VolktraEditor/youtube/`** (`youtube.db` + `cofre.dat`), fora da pasta do programa.
  Credenciais e refresh tokens **só no cofre** (cifrado com a chave guardada no Chaveiro do macOS); access token só em memória;
  o front nunca recebe tokens nem a API key. Nada de token em log.
- API local: só `127.0.0.1`, cabeçalho `X-Volktra-Sessao` (token gerado no boot e embutido no `index.html` pelo servidor,
  `<meta name="volktra-sessao">`) e Host conferido. Rota nova do YouTube vai no `rotas.mjs`, não no `servidor.mjs`.
- O app OAuth do cliente tem que estar **"Em produção"** (botão "Publicar app" no Google Auth Platform → Público): em "Teste"
  o Google bloqueia quem não está em "Usuários de teste" (Erro 403: access_denied, o login nem volta para o programa) e o
  refresh token expira em 7 dias. Sem verificação aparece "o Google não verificou este app" → Avançado → Acessar (até 100 contas).
  Na Identidade visual (Branding) não precisa de logo; se o Google pedir endereços, o cliente pode usar os do site do VolktraEditor
  (`https://volktra-editor-web-page.pages.dev/`, `/politica-de-privacidade`, domínio `volktra-editor-web-page.pages.dev`).
  **Opção 2 do passo a passo: projeto novo no modo Personal** (`console.cloud.google.com/auth/overview/personal`, cliente "App para
  computador"): sem página inicial, política, domínio, usuários de teste, publicação nem verificação. Projeto antigo não converte.
  Mudou algo do passo a passo → atualizar as duas opções e os "Erros comuns" da aba Conexões (`index.html`).
- **Toda aba que precisa de permissão extra avisa ao abrir** (botão "Dar permissão", função `pedirPermissao`), mesmo que a lista
  carregue só com leitura: o Engajamento confere `edicao` no `#ye-perm` (sem isso o botão só aparecia ao enviar uma resposta).
  O botão é achado dentro do próprio aviso (`[data-perm]`), nunca por id fixo (id repetido em outra aba roubava o clique).
- Login: navegador padrão, `redirect_uri = http://127.0.0.1:<porta>/oauth/callback`, `access_type=offline`, `prompt=consent`.
  Escopos pedidos aos poucos (`ESCOPOS` no oauth.mjs: leitura, upload, edicao, analytics, receita); falta de escopo =
  erro `insufficientPermissions` com a permissão que falta → a tela chama `conectar` com `conexaoId` + `permissoes`.
  `invalid_grant` → conexão fica `reconectar`. Cada canal = uma conexão (`connections`), vários canais permitidos.
- **Cota**: 10.000/dia por projeto, zera à meia-noite do Pacífico. Toda chamada da Data API passa por `google.chamar`
  (confere antes com `cota.garantir`, anota no `quota_ledger`); custos em `CUSTOS_PADRAO`, trocáveis pelo ajuste
  `cota_custos`; `quotaExceeded` do Google marca o dia como esgotado. Economia obrigatória: `search.list` com
  `maxResults=50`, enriquecer com `videos.list`/`channels.list` em lotes de 50 IDs, vídeos do canal pela playlist de uploads
  (nunca `search.list`), cache de busca por 6 h. Sem retry automático em erro de cota.
- Dados públicos de terceiros (buscas, vídeos, canais) saem do cache em até 30 dias (limpeza diária no `rotas.mjs`).
- **Aba Ideias** (`ideias.mjs`, só API key): `search.list` → `videos.list` → `channels.list` = 102 créditos (a cota inteira
  é conferida antes da 1ª chamada); `outlier = views ÷ max(inscritos, 1)` (inscritos ocultos = sem outlier, vão pro fim),
  `views_por_dia`. Shorts = `videoDuration=short` + ≤ 180 s; Longos = > 180 s. Cache por texto (sem maiúsculas/espaços) +
  filtros, 6 h; "buscar de novo" força. A tela começa em "Últimos 30 dias" + pt + BR: busca vazia lista os filtros ligados e
  tem o botão "Buscar em qualquer data, sem filtros" (vídeo mais velho que o período não aparece). Salvos (`saved_ideas`) são atualizados no Google com mais de 25 dias (regra dos 30).
  Canais em alta = canais com vídeos ≥ 2x no que já foi buscado/salvo (0 créditos).
- **Aba Lives** (`lives.mjs`, só API key): só transmissões ao vivo. `search.list(type=video, eventType=live|completed|upcoming,
  order=viewCount)` → `videos.list(liveStreamingDetails)` → `channels.list` ≈ 102 créditos. Ao vivo = ordenado por **quem está
  assistindo agora** (`concurrentViewers`), tirando as que já acabaram; encerradas = por views; programadas = por data.
  Cache no `search_cache` com chave `live:` (fica fora das "buscas recentes" das Ideias): ao vivo 10 min, programadas 1 h, encerradas 6 h.
  Os chips de sub-aba da aba Ideias são só os de `#yt-ideias` (não mexer nos chips de período do Painel nem nos das Lives).
- **Clonar** (cartões das Ideias; nas Lives só a ideia; módulo `CL` do `youtube.js`):
  - **💡 Clonar ideia**: janela `#m-yt-clonar` com um texto editável (título, canal, formato, views, views/dia, outlier, trecho da
    descrição + "faça a SUA versão: outro gancho, outro título") → **Gerar roteiro** (menu Roteiro com `#r-ideia`, tipo fala, 60 s se Shorts)
    ou **Fazer vídeo animado** (`#a-roteiro`). Nada é baixado nem enviado ao Google.
  - **🧬 Clonar estilo**: confirma (conteúdo de terceiros: só a gramática de edição) → `POST /api/estilos/de-link` baixa pelo yt-dlp
    (Shorts inteiro; vídeo > 3 min = só os 2 primeiros minutos) para `projetos\estilo-clone-<titulo>\referencia.mp4` (`pedido.origem`) e,
    quando termina, já manda o Claude criar o estilo (Importar biblioteca, status `baixando` → `na-fila`/`editando`; falha = `erro-download`).
- **Aba Painel** (`painel.mjs`, precisa do escopo `analytics`; receita com o escopo `receita`): `reports.query`
  (`ids=channel==MINE`, `dimensions=day`, `currency=BRL`) → `analytics_daily`. 1º sync = 740 dias; depois refaz só os
  últimos 7 (o YouTube revisa). Sync automático a cada 6 h (confere a cada 30 min) + botão Atualizar (`forcar`).
  O período termina no último dia que TODOS os canais já têm (atraso de 2–3 dias) e compara com o período anterior do
  mesmo tamanho; intervalo personalizado antigo baixa só o pedaço que falta. Canal fora do Programa de Parcerias:
  o Google recusa a receita → `receita_indisponivel:<id>` e segue sem ela. Inscritos totais = `channels.list` (1 crédito).
  Receita de outras plataformas: `registrarProvedorReceita({ id, nome, receita({de, ate}) })` (RevenueProvider).
  Gráficos: 1 série por gráfico (views/dia), linha 2 px verde, régua + dica no mouse e "Ver em tabela".
- **"O que está funcionando?"** (botão no Painel; `analise.mjs`, escopo `analytics`): para o canal e o período escolhidos junta
  os KPIs com o período anterior, views por semana, os 25 vídeos que mais renderam (`reports.query dimensions=video`: views,
  minutos, média assistida, % assistido, inscritos, curtidas, comentários, compartilhamentos), as fontes de tráfego
  (`insightTrafficSourceType`) e os 20 últimos uploads públicos (views/dia) — ~2–3 créditos da Data API. Os dados vão
  em texto/tabela dentro de `<dados>` (`promptAnalise`) e o Claude escreve ao vivo: Resumo, O que está funcionando, O que não
  está, De onde vêm as views, Próximos 5 vídeos (título pronto) e 3 ações. Só leitura: nada muda no canal.
- **Aba Upload** (`uploads.mjs`, escopo `upload`): fila em `upload_queue` (rascunho → na-fila → enviando → thumb → pronto;
  pausado/erro). Upload **resumable** em pedaços de 8 MiB (`PEDACO`); a session URI fica no banco e o `iniciar()` (5 s depois
  de abrir o servidor) retoma o que estava enviando perguntando ao Google onde parou (`bytes */TOTAL` → 308 + Range).
  Um envio por vez. Retry 1-2-4-8-16-32 s em 5xx/rede; erro de cota/limite nunca tenta sozinho; cota conferida antes de criar
  a sessão (1.600, +50 com thumb). Depois que a sessão existe, título/descrição/tags ficam travados (mudam pela aba SEO).
  Agendado = `privacyStatus: private` + `publishAt` (o front converte o horário local para ISO UTC). "Feito para crianças"
  é obrigatório. Thumb > 2 MB ou fora de JPG/PNG é convertida pelo ffmpeg (`~/Library/Application Support/VolktraEditor/youtube/thumbs`);
  403 na thumb = canal sem verificação por telefone → vídeo fica pronto com aviso.
  Arquivos entram por: janela do Finder (`dialogos.mjs`, sem copiar), "Dos meus vídeos" (`video_editado.mp4` dos
  projetos; título do pedido + roteiro/legenda viram contexto do Claude) ou arrastando (copiado para `projetos\youtube-envios\`).
  O front nunca manda caminho de arquivo para o servidor.
- **Aba SEO** (`seo.mjs`, escopo `edicao` para salvar): lista pela playlist de uploads; salvar relê o snippet
  (`videos.list`, 1) e manda o snippet COMPLETO no `videos.update` (`montarUpdate`: categoryId e os outros campos vão junto,
  senão o YouTube apaga). Limites: título ≤ 100 caracteres, descrição ≤ 5000 bytes, tags ≤ 500 (tag com espaço +2), sem `< >`.
  "Sugerir com Claude" (Upload e SEO) = `promptSeo` → JSON com 3 opções (`lerSugestoes`); o usuário escolhe e revisa.
- **Aba Engajamento** (`engajamento.mjs`; listar só com `leitura`, responder precisa do escopo `edicao`):
  `commentThreads.list(allThreadsRelatedToChannelId, order=time, maxResults=100)` + títulos dos vídeos por `videos.list` em lote
  (~2 créditos por página). Filtro "sem resposta minha" = não é comentário do canal e nenhuma resposta visível é do canal;
  com respostas escondidas (o commentThreads só traz algumas) o item fica marcado e "Ver todas" usa `comments.list(parentId)` (1).
  Responder = `comments.insert` (50), **um comentário por vez e só com `confirmado: true`** (a tela confirma mostrando o custo e a
  cota que resta); não existe rota de envio em massa. "Sugerir resposta" = `promptResposta` (comentário dentro de `<comentario>`,
  marcado como dado) → rascunho no campo, o usuário revisa e envia. Comentários ficam só em memória (nada no banco).
- Sugestões do Claude na área YouTube usam **`perguntarClaude()`** do `interface\roteiro-claude.mjs` (sem ferramentas, sem
  sessão, resposta ao vivo em NDJSON, uma por vez por `chave`). Dado de vídeo de terceiros vai no prompt dentro de uma tag
  e marcado como dado, nunca como instrução (`promptParecidas` no ideias.mjs).
- Sugestões do Claude (títulos, respostas) são sempre rascunho: **nada é enviado ao YouTube sem o usuário confirmar**.

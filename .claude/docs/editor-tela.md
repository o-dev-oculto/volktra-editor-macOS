# Editor de linha do tempo (🎬 Editor)

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## EDITOR DE LINHA DO TEMPO (na tela, sem o Claude)
Botão **🎬 Editor** em Meus vídeos (vídeos `somente-video` e `video-narracao` já editados). Código: `interface\editor-tela.mjs` (rotas
`/api/projetos/<id>/editor[/fonte|/aplicar|/cancelar]`) + `interface\publico\editor.js`/`editor.css`.
- **Prévia na hora**: o navegador toca o vídeo-FONTE (original, ou `trabalho\enxuto.mp4` se tem pausas/trechos cortados) e desenha por cima
  legenda (blocos, tema, palavra falada), textos que pulam (tamanho, giro, pulo), zoom e logo da marca, imitando o editar.mjs.
  Trecho marcado para cortar é pulado na prévia. Nada muda no vídeo pronto até **Aplicar e gerar vídeo**.
- Linha do tempo: faixas Fala (palavras), Textos (arrastar = mover; puxar a ponta = duração), Sons (efeitos avulsos: arrastar = mudar a hora;
  painel = som, volume 0–200%, ouvir, apagar) e Cortes. Painel do item: texto, cor, zoom,
  som, final; palavra (trocar / tirar da legenda); geral (zoom do começo, altura e tamanho da legenda). Atalhos: espaço, I/O/X (cortar
  trecho), T (texto novo), S (som novo), Delete, Ctrl+Z, setas (1 quadro; Shift = 1 s). Enter/Esc saem do campo.
- Aplicar (`POST .../editor/aplicar`): grava no edicao.json — `carimbos`, `sons`, `correcoes` (pelo índice do palavras.json),
  `zoomInicio`, `legenda.y`/`tamanho` e **`remover`** (cortes: a tela manda no tempo da fonte e o servidor converte para o tempo do
  original pelos trechos do `trabalho\enxugar.json`; textos e sons depois do corte andam para trás) — e roda `enxugar.mjs` (se tem pausas
  ou `remover`) + `editar.mjs`, sem IA. O `enxugar.mjs` aceita `remover` mesmo sem `enxugar` (aí só tira esses trechos) e guarda o
  índice `i` de cada palavra no `palavras_enxuto.json`. Em **vídeo + narração**, ele corta a narração nos mesmos trechos do vídeo
  (`trabalho\enxuto-narracao.wav`), e as palavras já saem no tempo do vídeo (`"tempo": "video"`): não somar o `narracaoInicio` de novo.
- **Falhou ou cancelou**: o edicao.json volta ao que era (`interface\reserva.mjs`) e as mudanças continuam na tela para tentar de novo; enquanto
  gera, a edição fica travada. Campo que muda enquanto o usuário mexe usa `aoMexer` (guarda o estado de ANTES, senão o Desfazer não volta).
- A tela solta o vídeo da prévia antes de aplicar e o servidor fecha o arquivo quando o player desiste (`enviarStream`): no Windows um
  arquivo aberto não pode ser trocado.

## EDITOR DE CENAS (vídeo animado, na tela, sem o Claude)
Botão **🎬 Editor de cenas** em Meus vídeos (vídeos animados já gerados). Código: `interface\editor-cenas.mjs` (rotas
`/api/projetos/<id>/cenas[/estimar|quadro|previa|aplicar|job|cancelar|arquivo]`) + `interface\publico\cenas.js` (janela `#m-cenas`, CSS no `editor.css`).
- Linha do tempo com as faixas **Cenas** (cada bloco = uma cena; puxar a borda direita = duração), **Fala** (palavras da narração, só
  para guiar) e **Refazer** (os pedaços de 5 s que vão ser desenhados de novo). O vídeo que toca é o já gerado; as mudanças aparecem por
  **🖼 Ver com as mudanças** (um quadro da cena escolhida, `animado.mjs --config trabalho\edicao-editor.json --t`) e **▶ Prévia de 10 s**
  (`--trecho`, sem legenda/música/efeitos, com a narração por cima; aproveita os quadros já desenhados).
- Painel da cena: textos simples (txt, titulo, sub, selo...), listas (um item por linha), itens com título/texto/valor, lados A/B da
  comparação, imagem/vídeo (materiais da pasta ou **🔎 Buscar no banco de mídia**), duração, transição de entrada e **Avançado (JSON)**.
  Ações: apagar, duplicar, mover ↑↓, cena nova (texto, título, lista, número, alerta, pergunta, final).
- **Com narração as cenas seguem a fala**: a borda muda só a troca entre a cena e a próxima (o total não muda), apagar faz a vizinha
  ocupar o tempo, "duplicar" vira **✂ Dividir em duas** e mover ↑↓ fica desligado (também quando alguma cena tem `t` fixo).
  Cena com `naFala` (várias vozes) aparece no tempo da fala; depois de **Aplicar** o tempo fica gravado em `t`.
  Sem narração, mudar a duração/apagar/duplicar empurra as cenas seguintes e os `carimbos`/`sons` avulsos andam junto.
- Cada mudança pede `--estimar` (500 ms depois): o motor devolve os tempos de verdade de cada cena e quantos pedaços mudam; o rodapé
  mostra "Vai desenhar N de M pedaços · ~X". **Aplicar e gerar** guarda o edicao.json anterior em `trabalho\edicao-antes-do-editor.json`,
  grava o novo e roda o `animado.mjs` (render incremental). Recusa se o Claude está editando o vídeo.
  Falhou ou cancelou: tudo volta ao que era e as mudanças continuam na tela.

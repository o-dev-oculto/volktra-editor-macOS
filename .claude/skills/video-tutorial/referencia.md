# Vídeo tutorial — detalhes técnicos

> Parte do CLAUDE.md do VolktraEditor (as regras gerais continuam lá). Ler antes de mexer nesta área.

## VÍDEO TUTORIAL
Gravações de tela → vídeo vertical estilo tutorial. Pedido vem da interface ("Vídeo tutorial") com
`pedido.json` (`tipo: "tutorial"`, `passos`, `fala`: narracao|gravacao|nenhuma, `efeitos`, `chamadaFinal`).
Modelo de `edicao.json`: **`exemplos\tutorial\edicao.json`** (todos os campos explicados no topo do `motor\tutorial.mjs`).
- Layout: fundo preto com brilho/grade verde; no topo o título (início) e depois "PASSO N DE X" + texto;
  no meio a gravação dentro de uma "janela" com borda verde que cresce quando dá zoom; legenda da fala em y≈1500;
  textos que pulam em y≈1180; final com chamada dourada + flash + boom.
- Efeitos: câmera com zoom/pan suave (`camera`), setas verdes que balançam (`setas`, som pop),
  anéis de clique (`cliques`, som de clique), destaque que escurece o resto (`destaques`), whoosh a cada passo.
- Música padrão "alegre" mais baixa (0,22 → 0,08). Com narração, o som da gravação fica mudo (`somTela`).
- Como fazer:
  1. Montar `edicao.json` com os `trechos` (cortar começo/fim, `vel` 2–4 nas esperas/carregamentos).
  2. `node motor\tutorial.mjs --pasta video-X --ate tela` → junta a tela.
  3. `node motor\folha.mjs --pasta video-X` (grade com coordenadas a cada 2 s; `--t 12.5` = um quadro grande;
     `--quadros N` = N quadros espalhados; vídeo de mais de 10 min ou `--cada` ≥ 5 pula direto a cada horário, sem ler o vídeo todo)
     → olhar as folhas e achar ONDE estão os botões/campos e QUANDO cada clique acontece.
  4. Preencher `passos`, `camera`, `setas`, `cliques`, `destaques`, `carimbos` (tempos do vídeo final, x/y em px da tela).
  5. `node motor\tutorial.mjs --pasta video-X` → `video_editado.mp4`; conferir com `folha.mjs --de final --cada 0.75`.
  6. Atalho `projetos/video-X/Editar video do X.command` (bash, LF e executável: ver "Atalho de um vídeo" no CLAUDE.md).
- Cada etapa é refeita só se mudou (render em pedaços de 5 s, 3 em paralelo, retoma se parar).
  `trabalho\quadros` e `trabalho\render` ocupam espaço (~200 MB por minuto); pode apagar `trabalho\`.
- Avisar o usuário se a gravação tiver resolução baixa (zoom borra) e se aparecer e-mail/senha/dado pessoal
  na tela (oferecer cortar ou cobrir).

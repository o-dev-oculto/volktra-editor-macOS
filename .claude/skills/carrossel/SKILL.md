---
name: carrossel
description: Cria carrossel/post em imagens do VolktraEditor (Instagram feed 4:5, Stories/TikTok foto 9:16) — escreve os slides a partir do assunto, escolhe o tipo de cada slide (capa, texto, lista, passos, número, citação, comparação, imagem, final), gera carrossel\01.png… + legenda do post e confere a folha. Use quando o pedido.json tiver tipo "carrossel" ou pedirem carrossel, post em imagem, slides para Instagram.
---

# Carrossel / post (VolktraEditor)

> **Kit Premium:** paletas e fontes extras e os modelos prontos de carrossel (`pedido.modelo`, `premium\carrossel\`) vêm do kit; sem ele, use a paleta `volktra`
> e as fontes do programa (montserrat-900, poppins-500).

Regras gerais no CLAUDE.md; detalhes técnicos em `referencia.md` (nesta pasta). Campos de cada slide: topo do `motor\carrossel.mjs`.

> **Marca** (`pedido.marca`): copie `"marca": "<id>"` para o edicao.json. Logo, vinhetas e (animado/carrossel) cores, fontes e @ saem sozinhos
> (motormarca.mjs). Use as `hashtags` do pedido na legenda do post. O que o pedido trouxer explícito (cores, fonte, chamada) vence a marca.

## 1. Preparar
- `pedido.json`: `formatoPost` (feed|stories), `visual` (paleta), `slides` (auto|5|7|10), `fonteTitulo`, `perfil`,
  `chamadaFinal`, `materiais` (imagens em `materiais\`) e o `roteiro.txt` (assunto, tópicos ou o texto pronto).
- `edicao.json` a partir de `exemplos\carrossel\edicao.json`: `formato` = formatoPost, `paleta` = visual,
  `fonteTitulo` (se veio), `perfil`.

## 2. Escrever os slides
- **Slide 1 = capa com gancho**: promessa clara e específica ("3 erros que *travam* sua restituição"), `etiqueta`
  com o tema, `subtitulo` que dá vontade de arrastar. É o slide que decide se a pessoa arrasta.
- **Uma ideia por slide.** Texto corrido até ~30 palavras; lista até 5 itens curtos; títulos até ~8 palavras.
  Texto grande demais o script diminui (e avisa): aí divida em 2 slides.
- Varie os tipos (lista, número, passos, comparação, citação) para o carrossel não ficar repetitivo.
- `*palavra*` = cor de destaque (1–2 por slide), `{palavra}` = marca-texto, `|` = quebra de linha.
- Ícones: nome da lista (`node motor\visuais.mjs`), emoji ou `materiais/arquivo.png`. Imagens do usuário em slides `imagem`
  ou como fundo da capa (`imagem`).
- **Último slide = `final`** com a chamada (do pedido ou uma que combine: salvar, comentar, compartilhar, seguir).
- Quantidade: `slides` do pedido; "auto" = 5 a 8 (mínimo 3; o Instagram aceita até 20, mas mais de 10 cansa).
- `legendaPost`: 2–4 frases que complementam (não repetem) os slides + pergunta para comentar; `hashtags`: 5–10.
- Números, leis, prazos e dados que o usuário não escreveu: use só se tiver certeza e **avise para conferir**.

## 3. Gerar e conferir
`node motor\carrossel.mjs --pasta video-X` → olhe `trabalho\carrossel-folha.jpg` (Read) e, se precisar, um slide
inteiro (`carrossel\03.png`). Confira: texto legível, nada cortado, destaque no lugar certo, ritmo entre os slides.
Corrija e refaça (`--so N` refaz um slide).

## 4. Atalho
`projetos/video-X/Editar video do X.command` (bash, LF e executável: ver "Atalho de um vídeo" no CLAUDE.md; roda `node motor/carrossel.mjs --pasta video-X`
e abre a pasta com `open "projetos/video-X/carrossel"`).

## Última mensagem
Quantos slides, o tema de cada um em 1 linha, a legenda do post e os dados que o usuário precisa conferir.
